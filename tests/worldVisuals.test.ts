import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { EnvironmentRealism } from '../src/graphics/environmentRealism';
import { FloodWaterSurface, sampleWaterHeight } from '../src/graphics/waterAndEffects';
import { environmentForMission, sampleEnvironment } from '../src/world/environment';
import { roadX, bypassX, ROAD_STYLES, riverLand } from '../shared/expeditionMap';
import { levelOf } from '../src/levels';

function visual(mission: number, scene = new T.Scene(), roadMaterial?: T.MeshStandardMaterial) {
  return new EnvironmentRealism(scene, {
    missionId: mission, quality: 'High', roadHalf: ROAD_STYLES[mission - 1].half,
    startZ: 960 + mission * 18, roadX: z => roadX(mission, z),
    bypassX: levelOf(mission).bypass ? z => bypassX(mission, z) : undefined, roadMaterial,
  });
}

test('water detail changes actual GPU geometry independently of reflections and preserves hull heights', () => {
  const normal = new T.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  const water = new FloodWaterSurface('High', normal);
  const originalHeight = sampleWaterHeight(137, -280, 38);
  let oldDisposed = 0;
  water.mesh.geometry.addEventListener('dispose', () => oldDisposed++);
  water.setDetail('Low');
  assert.equal(water.mesh.geometry.getAttribute('position').count, 49 * 49);
  assert.equal(water.reflection.geometry.getAttribute('position').count, 49 * 49);
  assert.equal(oldDisposed, 1);
  const lowGeometry = water.mesh.geometry;
  water.setDetail('Low');
  assert.equal(water.mesh.geometry, lowGeometry, 'unchanged settings must not allocate new GPU buffers');
  water.setDetail('Cinematic');
  assert.equal(water.mesh.geometry.getAttribute('position').count, 193 * 193);
  water.setQuality('Low');
  assert.equal(water.mesh.visible, true);
  assert.equal(water.reflection.visible, false);
  assert.equal(water.mesh.geometry.getAttribute('position').count, 193 * 193);
  water.setWeather(sampleEnvironment(environmentForMission(6), 38, 137, -280));
  water.setTime(38);
  assert.equal(water.time, 38);
  assert.equal(sampleWaterHeight(137, -280, 38), originalHeight);
  water.dispose(); normal.dispose();
});

test('auxiliary normal and depth passes cannot overwrite the water colour reflection', () => {
  const normal = new T.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  const water = new FloodWaterSurface('High', normal), scene = new T.Scene(), camera = new T.PerspectiveCamera();
  // An auxiliary pass must not access the mirror renderer at all. This checks
  // the public Three.js callback contract without pretending to test pixels.
  const auxiliaryRenderer = new Proxy({}, { get() { throw new Error('unexpected nested mirror rendering'); } }) as T.WebGLRenderer;
  for (const override of [new T.MeshNormalMaterial(), new T.MeshDepthMaterial()]) {
    scene.overrideMaterial = override;
    assert.doesNotThrow(() => water.reflection.onBeforeRender(
      auxiliaryRenderer, scene, camera, water.reflection.geometry, water.reflection.material, null!,
    ));
    override.dispose();
  }
  water.dispose(); normal.dispose();
});

for (let mission = 1; mission <= 6; mission++) {
  test(`mission ${mission}: new roadside reeds and river debris stay outside drivable approaches`, () => {
    const world = visual(mission), matrix = new T.Matrix4(), position = new T.Vector3();
    let reeds = 0, driftwood = 0;
    world.root.traverse(node => {
      if (!(node instanceof T.InstancedMesh)) return;
      if (node.userData.environmentDensity) {
        for (let i = 0; i < node.count; i++) {
          node.getMatrixAt(i, matrix); position.setFromMatrixPosition(matrix); reeds++;
          assert.ok(Math.abs(position.x - roadX(mission, position.z)) > ROAD_STYLES[mission - 1].half + 1.4);
          if (levelOf(mission).bypass && position.z >= 505 && position.z <= 675)
            assert.ok(Math.abs(position.x - bypassX(mission, position.z)) >= ROAD_STYLES[mission - 1].half + .99);
        }
      }
      if (node.name === 'Shoreline driftwood') {
        for (let i = 0; i < node.count; i++) {
          node.getMatrixAt(i, matrix); position.setFromMatrixPosition(matrix); driftwood++;
          assert.ok(riverLand(position.x, position.z) > -.13, 'driftwood must remain at the bank, away from the channel');
        }
      }
    });
    assert.ok(reeds > 1200);
    assert.ok(driftwood > 10);
    world.dispose();
  });
}

test('weather/particle/vegetation controls alter real populations and dispose restores shared materials', () => {
  const scene = new T.Scene();
  const road = new T.MeshStandardMaterial({ color: 0x92978e, roughness: .88 });
  const originalColor = road.color.clone(), originalRoughness = road.roughness;
  scene.add(new T.Mesh(new T.PlaneGeometry(20, 20), road));
  const world = visual(6, scene, road);
  const camera = new T.PerspectiveCamera(); camera.position.set(roadX(6, 1020), 5, 1020);
  const weather = sampleEnvironment(environmentForMission(6), 100, camera.position.x, camera.position.z);
  world.update(.21, 100, camera, weather);
  assert.ok(road.roughness < originalRoughness);
  assert.ok(road.color.r < originalColor.r);
  const rain = scene.getObjectByName('Wind-driven monsoon rain') as T.LineSegments;
  const impacts = scene.getObjectByName('Pooled rain impacts') as T.InstancedMesh;
  assert.equal(rain.visible, true);
  assert.ok(impacts.count > 0);
  world.setEffects({ weather: false, particles: 0, vegetation: 0 });
  world.update(.21, 100.21, camera, weather);
  assert.equal(rain.visible, false);
  assert.equal(impacts.visible, false);
  assert.equal(impacts.count, 0);
  world.root.traverse(node => {
    if (node instanceof T.InstancedMesh && node.userData.environmentDensity) assert.equal(node.count, 0);
  });
  world.setEffects({ weather: true, particles: 1, vegetation: 1 });
  world.setQuality('Cinematic'); world.update(.21, 100.42, camera, weather);
  assert.equal(impacts.count, 160);
  assert.ok(rain.geometry.drawRange.count <= 720 * 2);
  world.dispose(); world.dispose();
  assert.equal(scene.getObjectByName('Bangladesh environment detail'), undefined);
  assert.equal(scene.getObjectByName('Wind-driven monsoon rain'), undefined);
  assert.equal(road.roughness, originalRoughness);
  assert.deepEqual(road.color, originalColor);
});

test('local presentation is deterministic for the same mission time and camera', () => {
  const aScene = new T.Scene(), bScene = new T.Scene(), a = visual(4, aScene), b = visual(4, bScene);
  const camera = new T.PerspectiveCamera(); camera.position.set(150, 8, -330);
  const weather = sampleEnvironment(environmentForMission(4), 221, 150, -330);
  a.update(.21, 221, camera, weather); b.update(.21, 221, camera, weather);
  const aRain = aScene.getObjectByName('Wind-driven monsoon rain') as T.LineSegments;
  const bRain = bScene.getObjectByName('Wind-driven monsoon rain') as T.LineSegments;
  assert.deepEqual(aRain.geometry.getAttribute('position').array, bRain.geometry.getAttribute('position').array);
  const aRipples = a.root.getObjectByName('Pooled rain impacts') as T.InstancedMesh;
  const bRipples = b.root.getObjectByName('Pooled rain impacts') as T.InstancedMesh;
  assert.deepEqual(aRipples.instanceMatrix.array, bRipples.instanceMatrix.array);
  a.dispose(); b.dispose();
});
