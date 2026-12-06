/** Local presentation over the original collision/terrain survey. Decorative
 * details never become obstacles, mission objects or replicated entities. */
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import { roadRise } from '../roadSurface';
import { riverLand, terminals } from '../world/atlasRiver';
import type { EnvironmentSample } from '../world/environment';
import { RainFront } from './rainFront';
import { sampleWaterHeight } from './waterAndEffects';

export interface EnvironmentRealismOptions {
  missionId: number;
  quality: string;
  roadX: (z: number) => number;
  roadHalf: number;
  startZ: number;
  roadMaterial?: T.MeshStandardMaterial;
  bypassX?: (z: number) => number;
}

const QUALITY = { Low: 0, Medium: 1, High: 2, Ultra: 3, Cinematic: 4 } as const;
const scratch = new T.Object3D();
const tint = new T.Color();

function randomSource(seed: number) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

/** Soft, irregular puddle shore; alpha has no rectangular border. One shared
 * 128² RGBA texture serves every puddle and is released with the system. */
function puddleMask() {
  const n = 128, bytes = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / (n - 1) * 2 - 1, v = y / (n - 1) * 2 - 1;
    const angle = Math.atan2(v, u), r = Math.hypot(u, v);
    const rim = .80 + .045 * Math.sin(angle * 5) + .055 * Math.sin(angle * 9 + 1.7);
    const alpha = 1 - T.MathUtils.smoothstep(rim - .15, rim, r);
    const k = (y * n + x) * 4;
    bytes[k] = bytes[k + 1] = bytes[k + 2] = 255;
    bytes[k + 3] = Math.round(alpha * 255);
  }
  const map = new T.DataTexture(bytes, n, n, T.RGBAFormat);
  map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.needsUpdate = true;
  return map;
}

type WetMaterial = { material: T.MeshStandardMaterial; color: T.Color; roughness: number; environment: number; response: number };
type FloatingDetail = { x: number; z: number; bed: number; yaw: number; sx: number; sy: number; sz: number };

export class EnvironmentRealism {
  readonly root = new T.Group();
  private readonly rain: RainFront;
  private readonly wetMaterials = new Map<T.MeshStandardMaterial, WetMaterial>();
  private readonly foliageMaterials = new Set<T.MeshStandardMaterial>();
  private readonly materialHooks = new Map<T.MeshStandardMaterial, {compile: T.MeshStandardMaterial['onBeforeCompile']; key: T.MeshStandardMaterial['customProgramCacheKey']}>();
  private readonly foliageMeshes = new Map<T.InstancedMesh, number>();
  private readonly windTime = { value: 0 };
  private readonly windVector = { value: new T.Vector2() };
  private readonly rainAmount = { value: 0 };
  private readonly puddleTexture = puddleMask();
  private readonly puddleMaterial = new T.MeshStandardMaterial({
    name: 'Rain-fed asphalt pools', color: 0x59615a, map: this.puddleTexture,
    transparent: true, opacity: .22, roughness: .13, metalness: .12,
    envMapIntensity: .85, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  private readonly ripples: T.InstancedMesh;
  private readonly rippleMaterial = new T.MeshBasicMaterial({
    color: 0xb8c9bd, transparent: true, opacity: 0, depthWrite: false,
    side: T.DoubleSide, fog: true, toneMapped: true,
  });
  private readonly debris: T.InstancedMesh;
  private readonly debrisSites: FloatingDetail[] = [];
  private readonly detailGroups: T.Group[] = [];
  private quality = 2;
  private weatherEnabled = true;
  private particleDensity = 1;
  private vegetationDensity = 1;
  private materialClock = 0;
  private decorationClock = 0;
  private readonly impactBeds = new Float32Array(160);
  private impactX = NaN;
  private impactZ = NaN;
  private impactCount = 0;
  private disposed = false;

  constructor(private readonly scene: T.Scene, private readonly options: EnvironmentRealismOptions) {
    this.root.name = 'Bangladesh environment detail';
    scene.add(this.root);
    this.rain = new RainFront(scene);
    this.buildRoadDetail();
    this.buildDrainageDetail();

    const ring = new T.RingGeometry(.79, 1, 18, 1);
    ring.rotateX(-Math.PI / 2);
    this.ripples = new T.InstancedMesh(ring, this.rippleMaterial, 160);
    this.ripples.name = 'Pooled rain impacts';
    this.ripples.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.ripples.frustumCulled = false;
    this.ripples.renderOrder = 2;
    this.root.add(this.ripples);

    const wood = new T.MeshStandardMaterial({ name: 'Waterlogged driftwood', color: 0x544c36, roughness: .88 });
    const log = new T.CylinderGeometry(.16, .20, 1, 6);
    log.rotateZ(Math.PI / 2);
    this.debris = new T.InstancedMesh(log, wood, 90);
    this.debris.name = 'Shoreline driftwood';
    this.debris.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.debris.receiveShadow = true;
    const random = randomSource(87177 + options.missionId);
    for (let tries = 0; tries < 3200 && this.debrisSites.length < 90; tries++) {
      const x = -210 + random() * 870, z = -145 - random() * 590;
      const bed = riverLand(x, z);
      // Restrict submerged twigs to bank edges, outside the navigable channel
      // and the actual player/NPC landing and helicopter approach envelopes.
      if (bed < -.12 || bed > .48 || Object.values(terminals).some(p => Math.hypot(p[0] - x, p[1] - z) < 30) ||
        Math.hypot(x + 60, z + 560) < 35 || Math.hypot(x - 285, z + 640) < 35) continue;
      this.debrisSites.push({ x, z, bed, yaw: random() * 6.28, sx: .7 + random() * 1.8, sy: .38 + random() * .48, sz: .55 + random() * .6 });
    }
    this.debris.count = this.debrisSites.length;
    for(let i=0;i<this.debris.count;i++){
      const p=this.debrisSites[i];scratch.position.set(p.x,Math.max(p.bed,sampleWaterHeight(p.x,p.z,0))+.035,p.z);
      scratch.rotation.set(0,p.yaw,0);scratch.scale.set(p.sx,p.sy,p.sz);scratch.updateMatrix();this.debris.setMatrixAt(i,scratch.matrix);
    }
    this.debris.computeBoundingSphere();
    // Positions only bob/tilt in place; an expanded fixed bound covers every
    // wave phase without rebuilding bounds for the complete bank each tick.
    this.debris.boundingSphere!.radius += 1;
    this.root.add(this.debris);
    this.refreshMaterials();
    this.setQuality(options.quality);
  }

  /** Call once after async architectural assets arrive. Update never traverses
   * the scene: moisture and wind operate on these cached material references. */
  refreshMaterials() {
    this.scene.traverse(node => {
      if (!(node instanceof T.Mesh)) return;
      if (node instanceof T.InstancedMesh && !this.foliageMeshes.has(node) &&
        (node.userData.environmentDensity || node.parent instanceof T.Group &&
          node.parent.children.some(child => child.userData.selectFoliage)))
        this.foliageMeshes.set(node, node.count);
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (!(material instanceof T.MeshStandardMaterial)) continue;
        const role = material.userData.pbrRole as string | undefined;
        if (!this.wetMaterials.has(material) && !material.transparent &&
          (role && ['wood', 'bark', 'concrete', 'plaster', 'bamboo', 'tin', 'soil'].includes(role) || material === this.options.roadMaterial)) {
          this.wetMaterials.set(material, { material, color: material.color.clone(), roughness: material.roughness,
            environment: material.envMapIntensity, response: role === 'tin' ? .48 : role === 'plaster' ? .42 : .72 });
        }
        if ((node.userData.selectFoliage || node.userData.environmentWind) && node instanceof T.InstancedMesh && material.side === T.DoubleSide && !this.foliageMaterials.has(material)) {
          this.foliageMaterials.add(material);
          this.materialHooks.set(material,{compile:material.onBeforeCompile,key:material.customProgramCacheKey});
          const previous = material.onBeforeCompile.bind(material), key = material.customProgramCacheKey();
          material.onBeforeCompile = (shader, renderer) => {
            previous(shader, renderer);
            shader.uniforms.worldWindTime = this.windTime;
            shader.uniforms.worldWindVector = this.windVector;
            shader.vertexShader = 'uniform float worldWindTime; uniform vec2 worldWindVector;\n' + shader.vertexShader;
            shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
              vec4 groveOrigin = vec4(0.,0.,0.,1.);
              #ifdef USE_INSTANCING
                groveOrigin = instanceMatrix * groveOrigin;
              #endif
              groveOrigin = modelMatrix * groveOrigin;
              float windPhase = groveOrigin.x*.041 + groveOrigin.z*.029;
              float leafTip = clamp(max(length(position.xz)*.25,position.y*.65),0.,1.);
              float sway = sin(worldWindTime*1.25 + windPhase) + .34*sin(worldWindTime*2.7+position.x*1.8);
              transformed.xz += worldWindVector * (.025 + .048*leafTip) * sway;
              transformed.y += leafTip*.055*sin(worldWindTime*2.1 + windPhase + position.z);`);
          };
          material.customProgramCacheKey = () => key + ':floodguard-wind-v2';
          material.needsUpdate = true;
        } else if(material.userData.environmentCloth && !this.foliageMaterials.has(material)) {
          this.foliageMaterials.add(material);
          this.materialHooks.set(material,{compile:material.onBeforeCompile,key:material.customProgramCacheKey});
          const previous=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey();
          material.onBeforeCompile=(shader,renderer)=>{
            previous(shader,renderer);shader.uniforms.worldWindTime=this.windTime;shader.uniforms.worldWindVector=this.windVector;
            shader.vertexShader='uniform float worldWindTime; uniform vec2 worldWindVector;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
              float loose=clamp(.41-position.y,0.,.82);
              transformed.z+=loose*loose*sin(position.x*8.+worldWindTime*2.3)*min(.13,.04+length(worldWindVector)*.02);`);
          };
          material.customProgramCacheKey=()=>key+':floodguard-cloth-v1';material.needsUpdate=true;
        }
      }
    });
  }

  private buildRoadDetail() {
    const { roadX, roadHalf, startZ, missionId } = this.options;
    const random = randomSource(1769 + missionId * 73);
    const gravelMat = new T.MeshStandardMaterial({ name: 'Exposed roadside aggregate', color: 0xa89b7f, roughness: .97 });
    const gravelGeo = new T.DodecahedronGeometry(.11, 0);
    const grassGeo = new T.BufferGeometry();
    const leaves: number[] = [], leafUV: number[] = [];
    for(let leaf=0;leaf<5;leaf++){
      const a=leaf*2.4,dx=Math.cos(a),dz=Math.sin(a),h=.55+(leaf%3)*.16;
      leaves.push(-dz*.045,0,dx*.045,dz*.045,0,-dx*.045,dx*.16,h*.65,dz*.16,
        dz*.045,0,-dx*.045,dx*.28,h,dz*.28,dx*.16,h*.65,dz*.16);
      leafUV.push(0,0,1,0,.5,.65,1,0,.5,1,.5,.65);
    }
    grassGeo.setAttribute('position',new T.Float32BufferAttribute(leaves,3));
    grassGeo.setAttribute('uv',new T.Float32BufferAttribute(leafUV,2));grassGeo.computeVertexNormals();
    const grassMat=new T.MeshStandardMaterial({name:'Embankment reed clumps',color:0x758247,roughness:.88,side:T.DoubleSide});
    const erosionMat=new T.MeshStandardMaterial({name:'Exposed riverbank silt',color:0xb39e72,roughness:.98,vertexColors:true,side:T.DoubleSide});
    const footprint = new T.PlaneGeometry(1, 1, 2, 8);
    footprint.rotateX(-Math.PI / 2);
    for (let z0 = 126; z0 < startZ + 10; z0 += 125) {
      const tile = new T.Group(); tile.name = 'Road weathering tile';
      tile.userData.detailCentre = new T.Vector3(roadX(z0 + 60), 0, z0 + 60);
      const stones = new T.InstancedMesh(gravelGeo, gravelMat, 90);
      for (let i = 0; i < 90; i++) {
        const z = Math.min(startZ + 20, z0 + random() * 125), side = i % 2 ? 1 : -1;
        scratch.position.set(roadX(z) + side * (roadHalf + .5 + random() * 1.8), 1.16 + roadRise(z, missionId), z);
        scratch.rotation.set(random(), random() * 6, random());
        scratch.scale.set(.7 + random(), .2 + random() * .45, .6 + random()); scratch.updateMatrix();
        stones.setMatrixAt(i, scratch.matrix);
        tint.setHSL(.10, .12, .22 + random() * .16); stones.setColorAt(i, tint);
      }
      stones.receiveShadow = true; stones.computeBoundingSphere(); tile.add(stones);

      const grass=new T.InstancedMesh(grassGeo,grassMat,240);
      grass.userData.environmentDensity=grass.userData.environmentWind=true;
      let grassCount=0;
      for(let i=0;i<240;i++){
        const z=Math.min(startZ+22,z0+random()*125),side=i%2?1:-1;
        const shoulder=roadHalf+1.5+random()*5.8;
        const x=roadX(z)+side*shoulder;
        if(this.options.bypassX && z>=505 && z<=675 && Math.abs(x-this.options.bypassX(z))<roadHalf+1)continue;
        const y=shoulder<roadHalf+3?1.14:1.15-(shoulder-roadHalf-3)/4.5*1.75;
        scratch.position.set(x,y+roadRise(z,missionId)-.03,z);
        scratch.rotation.set(0,random()*6.28,side*random()*.13);
        const scale=.55+random()*1.3;scratch.scale.set(scale,scale,scale);scratch.updateMatrix();grass.setMatrixAt(grassCount,scratch.matrix);
        tint.setHSL(.18+random()*.035,.20+random()*.15,.20+random()*.18);grass.setColorAt(grassCount++,tint);
      }
      grass.count=grassCount;
      grass.receiveShadow=true;grass.computeBoundingSphere();tile.add(grass);

      // Thin strips of exposed erosion follow, rather than replace, the
      // existing embankment slope. A vertex mask breaks up their silt colour.
      const bankParts:T.BufferGeometry[]=[];
      for(const side of [-1,1]){
        const geo=new T.PlaneGeometry(4.5,120,5,30);geo.rotateX(-Math.PI/2);
        const pos=geo.getAttribute('position'),colors:number[]=[];
        for(let j=0;j<pos.count;j++){
          const z=z0+60+pos.getZ(j),s=(pos.getX(j)+2.25)/4.5;
          pos.setXYZ(j,roadX(z)+side*(roadHalf+3+s*4.5),1.171-s*1.75+roadRise(z,missionId)*(s<.65?1:0),z);
          const g=.65+.16*Math.sin(z*.62+s*18)+.15*Math.sin(z*.12);
          colors.push(g,g*.98,g*.85);
        }
        geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
        bankParts.push(geo);
      }
      const bank=new T.Mesh(mergeGeometries(bankParts)!,erosionMat);bank.receiveShadow=true;tile.add(bank);
      bankParts.forEach(part=>part.dispose());

      // Survey-following deformed puddles never bridge over a grade or cover
      // median kerbs. The original road remains the only physical surface.
      const poolParts:T.BufferGeometry[]=[];
      for (let i = 0; i < 5; i++) {
        const z = Math.min(startZ + 15, z0 + 12 + random() * 106), side = i % 2 ? 1 : -1;
        const off = side * (roadHalf * (.55 + random() * .24));
        const w = 1.6 + random() * 2.4, length = 4 + random() * 9;
        const geo = footprint.clone(), position = geo.getAttribute('position');
        for (let j = 0; j < position.count; j++) {
          const zz = z + position.getZ(j) * length;
          position.setXYZ(j, roadX(zz) + off + position.getX(j) * w, 1.326 + roadRise(zz, missionId), zz);
        }
        geo.computeVertexNormals(); geo.computeBoundingSphere();
        poolParts.push(geo);
      }
      const puddles=new T.Mesh(mergeGeometries(poolParts)!,this.puddleMaterial);puddles.renderOrder=1;tile.add(puddles);
      poolParts.forEach(part=>part.dispose());
      this.detailGroups.push(tile); this.root.add(tile);
    }
    footprint.dispose();
  }

  private buildDrainageDetail() {
    const { roadX, roadHalf, startZ, missionId } = this.options;
    const sacksMat = new T.MeshStandardMaterial({ name: 'Flood response jute sacks', color: 0x9d8966, roughness: .99 });
    const seamsMat = new T.MeshStandardMaterial({ color: 0x66553c, roughness: 1 });
    const sackGeo = new T.SphereGeometry(1, 10, 6);
    const seamGeo = new T.BoxGeometry(.78, .018, .016);
    // Stacks sit on the raised outer embankment, 3 m beyond the paved edge.
    // The documented vehicle corridor and depot approach remain unobstructed.
    const bags = new T.InstancedMesh(sackGeo, sacksMat, 72);
    const seams = new T.InstancedMesh(seamGeo, seamsMat, 72);
    const stations = [startZ - 16, 708, 262, 111];
    let k = 0;
    for (let station = 0; station < stations.length; station++) for (let layer = 0; layer < 3; layer++) for (let j = 0; j < 6; j++) {
      const z = stations[station] + j * .76 + (layer % 2) * .34;
      const x = roadX(z) + (station % 2 ? -1 : 1) * (roadHalf + 2.85);
      const y = 1.19 + roadRise(z, missionId) + layer * .28;
      scratch.position.set(x, y, z); scratch.rotation.set(0, Math.PI / 2 + .07 * Math.sin(j), 0);
      scratch.scale.set(.48, .17, .33); scratch.updateMatrix(); bags.setMatrixAt(k, scratch.matrix);
      scratch.position.y += .145; scratch.scale.set(1, 1, 1); scratch.updateMatrix(); seams.setMatrixAt(k++, scratch.matrix);
    }
    bags.castShadow = bags.receiveShadow = true; bags.computeBoundingSphere(); seams.computeBoundingSphere();
    this.root.add(bags, seams);

    if ([1, 2, 6].includes(missionId)) {
      const vertices: number[] = [];
      for (let z = 60; z + 48 < startZ + 20; z += 48) for (const cross of [-.88, 0, .88]) {
        const ax = roadX(z) + roadHalf + 1.6, bx = roadX(z + 48) + roadHalf + 1.6;
        for (let j = 0; j < 12; j++) for (const n of [j, j + 1]) {
          const t = n / 12;
          vertices.push(T.MathUtils.lerp(ax, bx, t), 8.38 - .85 * Math.sin(t * Math.PI), z + 48 * t + cross);
        }
      }
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
      const wires = new T.LineSegments(geo, new T.LineBasicMaterial({ name: 'Village distribution wires', color: 0x313b35 }));
      this.root.add(wires);
    }
  }

  setQuality(quality: string) {
    this.quality = QUALITY[quality as keyof typeof QUALITY] ?? 2;
    this.rain.setQuality(quality);
    this.applyDensity();
  }

  setEffects(effects: {weather: boolean; particles: number; vegetation: number}) {
    this.weatherEnabled = effects.weather;
    this.particleDensity = T.MathUtils.clamp(effects.particles, 0, 1);
    this.vegetationDensity = T.MathUtils.clamp(effects.vegetation, 0, 1);
    this.rain.setEffects(this.weatherEnabled, this.particleDensity);
    this.applyDensity();
  }

  private applyDensity() {
    this.ripples.count = Math.floor([20, 50, 90, 125, 160][this.quality] * this.particleDensity);
    this.debris.count = Math.ceil(this.debrisSites.length * [.22, .5, .75, 1, 1][this.quality] * this.particleDensity);
    for (const [mesh, count] of this.foliageMeshes) mesh.count = Math.floor(count * this.vegetationDensity);
  }

  private impactGround(x: number, z: number) {
    if (z > 21 && z < this.options.startZ + 40 && Math.abs(x - this.options.roadX(z)) < this.options.roadHalf)
      return 1.34 + roadRise(z, this.options.missionId);
    if (x >= 73 && x <= 185 && z >= -100 && z <= 6) return 1.17;
    const ground = z < -100 ? riverLand(x, z) : -.5;
    return ground + .025;
  }

  update(dt: number, elapsed: number, camera: T.Camera, weather: EnvironmentSample) {
    if (this.disposed) return;
    this.windTime.value = elapsed;
    this.windVector.value.set(weather.windX, weather.windZ);
    this.rainAmount.value = weather.rain;
    this.rain.update(camera, elapsed, camera.position.x, this.quality === 0, weather);
    this.materialClock += dt;
    if (this.materialClock > .2) {
      this.materialClock = 0;
      for (const entry of this.wetMaterials.values()) {
        const wet = weather.wetness * entry.response;
        entry.material.color.copy(entry.color).multiplyScalar(1 - wet * .2);
        entry.material.roughness = Math.max(.21, entry.roughness * (1 - wet * .45));
        entry.material.envMapIntensity = entry.environment * (1 + wet * .28);
      }
      this.puddleMaterial.opacity = .08 + .5 * weather.wetness;
      const range = [85, 145, 210, 270, 330][this.quality];
      for (const tile of this.detailGroups) {
        const centre = tile.userData.detailCentre as T.Vector3;
        tile.visible = Math.hypot(centre.x - camera.position.x, centre.z - camera.position.z) < range;
      }
    }
    this.ripples.visible = this.weatherEnabled && weather.rain > .025 && camera.position.y < 45;
    this.rippleMaterial.opacity = weather.rain * .34;
    if (this.ripples.visible) {
      const span = 31, cx = Math.floor(camera.position.x / 8) * 8, cz = Math.floor(camera.position.z / 8) * 8;
      // River survey lookups are static. Refresh only when the local impact
      // grid or particle budget changes; moving waves still update each frame.
      if (cx !== this.impactX || cz !== this.impactZ || this.ripples.count !== this.impactCount) {
        this.impactX=cx;this.impactZ=cz;this.impactCount=this.ripples.count;
        for(let i=0;i<this.ripples.count;i++) {
          const x=cx+((i*17.738)%span)-span*.5,z=cz+((i*11.931)%span)-span*.5;
          this.impactBeds[i]=this.impactGround(x,z);
        }
      }
      for (let i = 0; i < this.ripples.count; i++) {
        const age = ((elapsed * 1.7 + i * .618033) % 1 + 1) % 1;
        const x = cx + ((i * 17.738) % span) - span * .5, z = cz + ((i * 11.931) % span) - span * .5;
        const radius = .025 + age * .31;
        scratch.position.set(x, Math.max(this.impactBeds[i],sampleWaterHeight(x,z,elapsed)+.025), z);
        scratch.rotation.set(0, i, 0); scratch.scale.set(radius, .001, radius); scratch.updateMatrix();
        this.ripples.setMatrixAt(i, scratch.matrix);
        tint.setScalar((1 - age) * .75 + .1); this.ripples.setColorAt(i, tint);
      }
      this.ripples.instanceMatrix.needsUpdate = true;
      if (this.ripples.instanceColor) this.ripples.instanceColor.needsUpdate = true;
    }
    // Tiny bank debris is animated at 10 Hz; no per-frame allocations, queries
    // or networking. Its placement is outside all mission interaction zones.
    this.decorationClock += dt;
    if (this.decorationClock > .1) {
      this.decorationClock = 0;
      for (let i = 0; i < this.debris.count; i++) {
        const p = this.debrisSites[i];
        scratch.position.set(p.x, Math.max(p.bed, sampleWaterHeight(p.x, p.z, elapsed)) + .035, p.z);
        scratch.rotation.set(.035 * Math.sin(elapsed + i), p.yaw, .035 * Math.cos(elapsed * .7 + i));
        scratch.scale.set(p.sx, p.sy, p.sz); scratch.updateMatrix(); this.debris.setMatrixAt(i, scratch.matrix);
      }
      this.debris.instanceMatrix.clearUpdateRanges();
      if(this.debris.count)this.debris.instanceMatrix.addUpdateRange(0,this.debris.count*16);
      this.debris.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.rain.dispose();
    const geometry = new Set<T.BufferGeometry>(), materials = new Set<T.Material>();
    this.root.traverse(node => {
      if (!(node instanceof T.Mesh || node instanceof T.LineSegments)) return;
      if(node instanceof T.InstancedMesh)node.dispose();
      geometry.add(node.geometry);
      for (const m of Array.isArray(node.material) ? node.material : [node.material]) materials.add(m);
    });
    geometry.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); this.puddleTexture.dispose();
    for(const entry of this.wetMaterials.values()){
      entry.material.color.copy(entry.color);entry.material.roughness=entry.roughness;entry.material.envMapIntensity=entry.environment;
    }
    for(const [material,hook] of this.materialHooks){material.onBeforeCompile=hook.compile;material.customProgramCacheKey=hook.key;material.needsUpdate=true;}
    for(const [mesh,count] of this.foliageMeshes)mesh.count=count;
    this.materialHooks.clear();
    this.root.removeFromParent(); this.wetMaterials.clear(); this.foliageMaterials.clear(); this.foliageMeshes.clear();
  }
}
