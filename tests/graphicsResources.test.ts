import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { FloodWaterSurface, WakeParticlePool } from '../src/graphics/waterAndEffects';
import { createTerrainTiles, setTerrainDetail } from '../src/graphics/terrainTiles';

// Geometry/resource assertions, not a rendered FPS benchmark.
test('water releases its reflection framebuffer once without disposing a borrowed normal map', () => {
  const normal = new T.DataTexture(new Uint8Array([128,128,255,255]),1,1);
  const water = new FloodWaterSurface('High',normal), scene = new T.Scene();
  scene.add(water.mesh,water.reflection);
  const texture = water.reflection.material.uniforms.mirrorSampler.value as T.Texture;
  assert.ok(texture.renderTarget);
  let targets=0, normals=0;
  texture.renderTarget.addEventListener('dispose',()=>targets++);
  normal.addEventListener('dispose',()=>normals++);
  water.dispose();water.dispose();
  assert.equal(targets,1);assert.equal(normals,0);assert.equal(scene.children.length,0);
  normal.dispose();
});

test('wake pool submits living particles only and frees its owned texture and instance buffer', () => {
  const previous = globalThis.document;
  globalThis.document = {createElement:()=>({width:0,height:0,getContext:()=>({
    fillStyle:'',createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
  })})} as unknown as Document;
  let wake: WakeParticlePool;
  try { wake=new WakeParticlePool(8); }
  finally { if(previous)globalThis.document=previous;else delete (globalThis as {document?:Document}).document; }
  assert.equal(wake.instancedMesh.count,0);
  wake.spawnAtBoat(20,40,.5,8,.1,'High');wake.update(.1,1);
  assert.equal(wake.instancedMesh.count,3);
  wake.spawnAtBoat(20,40,.5,8,.1,'High');wake.update(.1,1.1);
  assert.equal(wake.instancedMesh.count,6);
  wake.update(2,3.1);
  assert.equal(wake.instancedMesh.count,0);assert.equal(wake.instancedMesh.visible,false);
  wake.spawnAtBoat(20,40,.5,8,.1,'High');wake.update(.1,3.2);
  assert.equal(wake.instancedMesh.count,3,'expired pool slots must be reusable');
  wake.reset();assert.equal(wake.instancedMesh.count,0);
  const map=(wake.instancedMesh.material as T.MeshBasicMaterial).map!;
  let textures=0,instances=0;
  map.addEventListener('dispose',()=>textures++);
  wake.instancedMesh.addEventListener('dispose',()=>instances++);
  wake.dispose();wake.dispose();
  assert.equal(textures,1);assert.equal(instances,1);
});

test('terrain tiles preserve the complete survey, shared attributes, seams and both detail budgets', () => {
  const columns=288, rows=206, source=new T.PlaneGeometry(1152,824,columns,rows);
  source.rotateX(-Math.PI/2);
  const pos=source.getAttribute('position');
  for(let i=0;i<pos.count;i++)pos.setY(i,Math.sin(pos.getX(i)*.02)*Math.cos(pos.getZ(i)*.01));
  source.computeVertexNormals();
  const tiles=createTerrainTiles(source,columns,rows);
  const triangles = new Set<string>();
  for(const tile of tiles){
    assert.equal(tile.geometry.getAttribute('position'),pos);
    assert.equal(tile.geometry.getAttribute('normal'),source.getAttribute('normal'));
    const index=tile.geometry.index!;
    for(let i=0;i<tile.fineCount;i+=3){
      const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
      triangles.add(`${a},${b},${c}`);
      for(const vertex of [a,b,c])assert.ok(tile.geometry.boundingBox!.containsPoint(new T.Vector3().fromBufferAttribute(pos,vertex)));
    }
  }
  assert.equal(triangles.size,source.index!.count/3);
  for(let i=0;i<source.index!.count;i+=3)
    assert.ok(triangles.has(`${source.index!.getX(i)},${source.index!.getX(i+1)},${source.index!.getX(i+2)}`));
  const buffers=tiles.map(t=>t.geometry.index);
  setTerrainDetail(tiles,true);
  assert.equal(tiles.reduce((n,t)=>n+t.geometry.drawRange.count,0),source.index!.count/4);
  setTerrainDetail(tiles,false);
  tiles.forEach((t,i)=>assert.equal(t.geometry.index,buffers[i],'detail switches must not allocate another GPU index buffer'));
  tiles.forEach(t=>t.geometry.dispose());source.dispose();
});

test('a close terrain camera can reject distant tiles instead of submitting the entire world', () => {
  const source=new T.PlaneGeometry(1152,824,288,206);source.rotateX(-Math.PI/2);
  const tiles=createTerrainTiles(source,288,206), camera=new T.PerspectiveCamera(54,16/9,.15,420);
  camera.position.set(0,14,380);camera.lookAt(0,0,260);camera.updateMatrixWorld();
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const visible=tiles.filter(t=>frustum.intersectsSphere(t.geometry.boundingSphere!));
  const submitted=visible.reduce((n,t)=>n+t.fineCount,0);
  assert.ok(visible.length>0);assert.ok(submitted<source.index!.count*.6,'local view must reject most distant terrain');
  tiles.forEach(t=>t.geometry.dispose());source.dispose();
});
