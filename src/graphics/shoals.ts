/**
 * shoals.ts — river chars (sandbars) and small islands (v13).
 *
 * Why it exists: the river was open water with only one shallow bar. Real Bangladeshi rivers are full of chars that appear around
 * villages, so this module scatters sandbars next to the village houses and a few grassy islands mid-river. Each one is BOTH:
 *   • a visual (sand mound + lighter shallow-water ring + reeds / palms on islands), and
 *   • a gameplay hazard returned in the `Shoal[]` list: boats whose draft is bigger than `depth` drag on the sand ("aground"),
 *     and solid islands also block the hull (collision). relief.ts reads this list in step() and in the minimap.
 * Locations avoid every objective, the ferry line, the ship channel and the heli sites so no level is ever blocked.
 */
import { tropicalGrove } from './riverArt';
import type { TreePlacement } from '../world/mapData';
import * as THREE from 'three';

export interface Shoal { x: number; z: number; r: number; depth: number; solid: boolean; kind: 'bar' | 'island'; }
export interface AvoidZone { x: number; z: number; r: number; }

const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export function buildShoals(scene: THREE.Scene, houses: [number, number][], avoid: AvoidZone[], seed = 13): Shoal[] {
  const rnd = mulberry(seed), out: Shoal[] = [];
  const free = (x: number, z: number, r: number) =>
    avoid.every(a => Math.hypot(x - a.x, z - a.z) > a.r + r) && out.every(o => Math.hypot(x - o.x, z - o.z) > o.r + r + 6);
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xb9a574, roughness: 1 });
  const wetSand = new THREE.MeshStandardMaterial({ color: 0x8f7c52, roughness: 1 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x6f8a3c, roughness: 1 });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xa28e5e, transparent: true, opacity: 0.3, depthWrite: false });
  const trees: TreePlacement[] = [];
  const reedGeo = new THREE.ConeGeometry(0.045, 0.82, 4); reedGeo.translate(0, 0.41, 0);
  const reedPlaces: { x: number; z: number; s: number }[] = [];

  const mound = (s: Shoal) => {
    // lumpy sand mound: a flattened cylinder whose rim is perturbed so no two chars look alike
    const g = new THREE.CylinderGeometry(s.r * 0.72, s.r, s.solid ? 1.0 : 0.5, 32, 3);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)); const k = 1 + 0.12 * Math.sin(a * 3 + s.x) + 0.07 * Math.sin(a * 7 + s.z); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, sandMat); m.position.set(s.x, s.solid ? 0.2 : -0.1, s.z); m.receiveShadow = true; scene.add(m);
    const wet = new THREE.Mesh(new THREE.CircleGeometry(s.r * 1.08, 32), wetSand); wet.rotation.x = -Math.PI / 2; wet.position.set(s.x, 0.04, s.z); scene.add(wet);
    const ring = new THREE.Mesh(new THREE.CircleGeometry(s.r * 1.6, 36), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.set(s.x, 0.07, s.z); scene.add(ring);
    if (s.solid) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.6, s.r * 0.72, 0.4, 28), grassMat); cap.position.set(s.x, 0.88, s.z); scene.add(cap);
      // Space stems across the dry interior. The crown and trunk share one transform.
      const count = 1 + Math.floor(rnd() * 6);
      const sector=rnd()*Math.PI*2;
      for (let i = 0; i < count; i++) {
        const angle = sector + (rnd()-.5)*3.9;
        const distance = (.18 + .31 * rnd()) * s.r;
        trees.push({ x: s.x + Math.cos(angle) * distance, z: s.z + Math.sin(angle) * distance,
          scale: .78 + rnd() * .39, rotationY: rnd() * Math.PI * 2,
          kind: rnd()<.45 ? 'coconut' : rnd()<.5 ? 'banana' : 'mango' });
      }
    }
    // reeds around the rim
    const rn = Math.floor(s.r * (s.solid ? 1.6 : 1.1));
    for (let i = 0; i < rn; i++) { const a = rnd() * 6.28, d = s.r * (0.7 + rnd() * 0.45); reedPlaces.push({ x: s.x + Math.cos(a) * d, z: s.z + Math.sin(a) * d, s: 0.7 + rnd() * 0.9 }); }
  };

  // 1) sandbars hugging each village house: one on a random side plus one downstream of it
  for (const [hx, hz] of houses) {
    for (let k = 0; k < 2; k++) {
      for (let tries = 0; tries < 14; tries++) {
        const a = rnd() * 6.28, d = 20 + rnd() * 12 + k * 14, r = 8 + rnd() * 6, x = hx + Math.cos(a) * d, z = hz + Math.sin(a) * d;
        if (!free(x, z, r * 1.6)) continue;
        const s: Shoal = { x, z, r, depth: 0.28 + rnd() * 0.1, solid: false, kind: 'bar' }; out.push(s); mound(s); break;
      }
    }
  }
  // 2) larger islands in open water
  for (const [ix, iz, r] of [[-20, -430, 16], [190, -230, 14], [40, -640, 20], [455, -585, 18], [215, -90, 12], [560, -400, 15]] as [number, number, number][]) {
    if (!free(ix, iz, r * 1.7)) continue;
    const s: Shoal = { x: ix, z: iz, r, depth: 0.22, solid: true, kind: 'island' }; out.push(s); mound(s);
  }
  // all reeds in one instanced mesh
  const reeds = new THREE.InstancedMesh(reedGeo, new THREE.MeshStandardMaterial({ color: 0x5d7d3a, roughness: 0.9 }), reedPlaces.length || 1);
  const o = new THREE.Object3D();
  reedPlaces.forEach((rp, i) => { o.position.set(rp.x, -0.05, rp.z); o.rotation.set((rnd() - 0.5) * 0.2, rnd() * 6, (rnd() - 0.5) * 0.2); o.scale.set(1, rp.s, 1); o.updateMatrix(); reeds.setMatrixAt(i, o.matrix); });
  reeds.frustumCulled = false; scene.add(reeds);
  const grove = tropicalGrove(trees);
  grove.position.y = 1.08;
  scene.add(grove);
  return out;
}
