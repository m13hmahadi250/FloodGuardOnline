import { roadRise } from '../roadSurface';
/**
 * Builds the ferry passenger deck, markets, pedestrians and road traffic. Its update callback advances local movement as the player travels.
 * Referenced by: relief.ts.
 */
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createVillagerCharacterMesh } from './proceduralAssets';

const mat = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.75 });
const plank = mat(0x835f41),
  tin = mat(0x89999b),
  ivory = mat(0xf2dfbd),
  dark = mat(0x263439),
  glass = mat(0x486571);
function part(
  parent: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  m: T.Material,
  r = 0,
) {
  const mesh = new T.Mesh(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function sign(parent: T.Group, name: string) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#144e50';
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#fff4d6';
  g.font = 'bold 52px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 256, 49, 490);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const q = new T.Mesh(new T.PlaneGeometry(5, 0.95), new T.MeshStandardMaterial({ map }));
  q.position.set(0, 3.1, 2.55);
  parent.add(q);
}
export function dressGhat(scene: T.Scene, ferry: T.Group, half: number, roadX: (z: number) => number, roadEnd:number, level=1) {
  const obstacles:{name:string,minx:number,maxx:number,minz:number,maxz:number}[]=[];
  function footprint(mesh:T.Object3D,name:string){
    mesh.updateWorldMatrix(true,false);
    const b=new T.Box3().setFromObject(mesh);
    obstacles.push({name,minx:b.min.x,maxx:b.max.x,minz:b.min.z,maxz:b.max.z});
  }
  const outfits = ['saree', 'tupi_kurta', 'salwar', 'lungi_shirt'] as const;
  const colours = [0xa55562, 0xddd4ac, 0x307e78, 0x5279a1, 0x977e46, 0x814586];
  const walkers: {
    g: T.Group;
    x: number;
    z: number;
    phase: number;
    range: number;
    pace: number;
    legs: (T.Object3D | undefined)[];
    arms: (T.Object3D | undefined)[];
  }[] = [];
  function person(parent: T.Object3D, x: number, y: number, z: number, i: number, range: number) {
    const g = createVillagerCharacterMesh(outfits[i % 4], colours[i % 6], colours[(i + 2) % 6]);
    g.scale.set(0.92 + (i % 4) * 0.06, 0.91 + (i % 5) * 0.042, 1);
    g.traverse((n) => {
      if (n instanceof T.Mesh && n.material?.color?.getHex() === 0xc68652)
        n.material.color.setHex([0xae734f, 0x915f43, 0xc88c62, 0xb77d55][i % 4]);
    });
    g.position.set(x, y, z);
    parent.add(g);
    walkers.push({
      g,
      x,
      z,
      phase: i * 1.83,
      range,
      pace: 0.18 + (i % 4) * 0.024,
      legs: [g.getObjectByName('legL'), g.getObjectByName('legR')],
      arms: [g.getObjectByName('leftArmPivot'), g.getObjectByName('rightArmPivot')],
    });
  }
  function stalls(x: number, z: number, angle: number, names: string[], seed: number) {
    const quay = new T.Group();
    scene.add(quay);
    quay.position.set(x, 1.15, z);
    quay.rotation.y = angle;
    names.forEach((name, i) => {
      const shop = new T.Group();
      shop.position.x = i * 7.2;
      quay.add(shop);
      const wall=part(shop, 0, 1.25, -0.35, 5.5, 2.5, 3.5, plank);
      if(x<0)footprint(wall,name);
      const counter=part(shop, 0, 0.94, 1.85, 5.4, 1.1, 0.9, ivory);
      if(x<0)footprint(counter,name);
      part(shop, 0, 2.75, 0.4, 6, 0.14, 4.8, tin);
      const fabric = mat(colours[(seed + i) % 6]);
      for (let k = 0; k < 8; k++)
        part(shop, (k - 3.5) * 0.72, 2.55, 2.55, 0.72, 0.1, 1.4, k % 2 ? ivory : fabric).rotation.x = 0.16;
      for (const side of [-1, 1]) part(shop, side * 2.66, 1.2, 2.7, 0.1, 2.4, 0.1, plank);
      for (let j = 0; j < 4; j++)
        part(shop, (j - 1.5) * 0.84, 1.63, 1.86, 0.6, 0.32, 0.51, j % 2 ? fabric : plank, 0.06);
      sign(shop, name);
      person(quay, i * 7.2, 0, 4.35 + (i % 2) * 1.8, i + seed, 1.1);
    });
  }
  // The inland terminal occupies the raised back edge, outside the vehicle turning area.
  part(scene, 151, -1.25, -3, 100, 4.7, 32, mat(0x7d7651));
  stalls(134, -9, 0, ['ঘাটের চা', 'নদীর বাজার', 'ফেরির টিকিট', 'মুদির দোকান'], 0);
  const west=roadX(0);
  const quays=[{x:west-18,z:53,w:34,d:62},{x:west+35,z:91,w:28,d:46}];
  for(const q of quays)part(scene,q.x,-1.25,q.z,q.w,4.7,q.d,mat(0x887755));
  stalls(west-20,66,Math.PI/2,['চা ও নাশতা','ফেরির টিকিট','মুদির দোকান','ভাতের হোটেল'],6);
  stalls(west+38,74,-Math.PI/2,['ডাব ও ফল','পানের দোকান','মাছের আড়ত'],3);
  // Masonry steps lead down to the water beside the landing.
  for(let i=0;i<8;i++)
    part(scene,west-15,1.08-i*.16,22-i*.48,6,.34,.55,tin);
  const bamboo=mat(0x998358);
  for(const side of [-1,1])for(const z of [32,40,50]){
    const post=part(scene,roadX(z)+side*(6+(z-32)*.15),1.98,z,.14,1.4,.14,bamboo);
    part(scene,post.position.x,2.55,z,.19,.16,.19,ivory);
  }
  // The outfall drains the market quay into the river. Its mouth shares the water shader's source.
  const pipe=new T.Mesh(new T.CylinderGeometry(.48,.48,2.6,20,1,true),mat(0x7d7565));
  pipe.rotation.x=Math.PI/2;pipe.position.set(west-8,.37,21);scene.add(pipe);
  const mouth=new T.Mesh(new T.CircleGeometry(.44,24),dark);
  mouth.rotation.y=Math.PI;mouth.position.set(west-8,.37,19.74);scene.add(mouth);
  const length = half * 1.32,
    deckY = 3.75;
  part(ferry, -3.65, deckY, 0, 2.75, 0.23, length, ivory);
  part(ferry, -3.65, deckY + 2.18, 0, 2.95, 0.15, length + 0.25, mat(0x38786b));
  for (const side of [-1, 1]) {
    for (const z of [-length / 2, 0, length / 2]) {
      part(ferry, -3.65 + side * 1.24, 2.39, z, 0.13, 2.64, 0.13, ivory);
      part(ferry, -3.65 + side * 1.24, deckY + 1.1, z, 0.085, 2.18, 0.085, ivory);
    }
    part(ferry, -3.65 + side * 1.24, deckY + 0.98, 0, 0.08, 0.08, length, tin);
  }
  for (let i = 0; i < 3; i++)
    person(ferry, -3.65 + (i % 2) * 0.55, deckY + 0.12, (i - 1) * length * 0.28, 8 + i, 0.65);
  // Construct road vehicles once; the returned update function moves these same meshes each frame.
  const traffic = Array.from({ length: 6+level }, (_, i) => {
    const g = new T.Group(),
      kind = i % 3,
      bus = kind === 0,
      truck = kind === 1,
      l = bus ? 8.2 : truck ? 6.8 : 4.3,
      w = bus || truck ? 2.3 : 1.8,
      paint = mat(colours[i % 6]);
    part(g, 0, 0.62, 0, w, 0.45, l, dark, 0.14);
    if (truck) {
      part(g, 0, 1.28, 0.65, w, 1.28, l - 1.9, paint, 0.08);
      part(g, 0, 1.55, -2.35, w, 1.92, 1.95, ivory, 0.16);
      part(g, 0, 1.92, -3.34, w * 0.83, 0.69, 0.04, glass);
    } else {
      part(g, 0, 1.04, 0, w, bus ? 1.55 : 0.66, l, paint, 0.19);
      const roof = bus ? 2 : 1.56;
      part(g, 0, roof, 0, w * 0.94, bus ? 1.2 : 0.78, l * (bus ? 0.94 : 0.6), paint, 0.2);
      part(g, 0, roof, -l * (bus ? 0.47 : 0.3), w * 0.8, bus ? 0.76 : 0.48, 0.06, glass);
      for (const side of [-1, 1])
        for (let k = 0; k < (bus ? 7 : 2); k++)
          part(
            g,
            side * w * 0.47,
            roof + 0.04,
            bus ? (k - 3) * 1.03 : (k - 0.5) * 1.1,
            0.04,
            bus ? 0.72 : 0.45,
            bus ? 0.87 : 0.95,
            glass,
          );
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wheel = new T.Mesh(new T.CylinderGeometry(0.45, 0.45, 0.26, 12), dark);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(sx * w * 0.46, 0.45, sz * l * 0.31);
        g.add(wheel);
      }
      part(g, sx * w * 0.35, 1, -l / 2 - 0.03, 0.28, 0.18, 0.06, ivory);
    }
    scene.add(g);
    return { g, dir: i % 2 ? 1 : -1, z: 110 + i * (roadEnd-180)/(6+level), pace:8, v: 8 + (i % 5), length: l, width:w };
  });
  function update(
    dt: number,
    time: number,
    player: T.Vector3,
    onRoad: boolean,
    closed: boolean,
    bypass: (z: number) => number,
  ) {
    for (const a of walkers) {
      a.g.visible = Math.abs(player.z - (a.g.parent?.position.z || 0) - a.z) < 240;
      if (!a.g.visible) continue;
      const t = time * a.pace + a.phase,
        step = Math.sin(t);
      a.g.position.z = a.z + step * a.range;
      a.g.rotation.y = Math.atan2(0.08, Math.cos(t));
      a.legs.forEach((leg, i) => {
        if (leg) leg.rotation.x = (i ? -1 : 1) * Math.sin(time * 3 + a.phase) * .27 * Math.abs(Math.cos(t));
      });
      a.arms.forEach((arm, i) => {
        if (arm) arm.rotation.x = (i ? 1 : -1) * Math.sin(time * 3 + a.phase) * 0.24 * Math.abs(Math.cos(t));
      });
    }
    for (const a of traffic) {
      const lane = (z: number) => (closed ? bypass(z) : roadX(z)) + a.dir * 5.4;
      const ahead = (player.z - a.z) * a.dir;
      // A flooded bottleneck releases vehicles in waves. Keep a gap to the leader.
      const gap=traffic.reduce((best,b)=>b!==a && b.dir===a.dir && (b.z-a.z)*a.dir>0 ? Math.min(best,(b.z-a.z)*a.dir-(a.length+b.length)/2) : best,Infinity);
      const jam=a.z>175 && a.z<250 && (time%16)<5+level*.5;
      const desired=Math.min(jam?1.8:a.v, Math.max(0,(gap-3)*.8));
      a.pace=T.MathUtils.damp(a.pace,desired,2,dt);
      if (!(onRoad && ahead >= 0 && ahead < a.length * 0.5 + 9 && Math.abs(player.x - lane(a.z)) < 2.5))
        a.z += a.dir * Math.min(a.pace*dt,Math.max(0,gap-2));
      if (a.z > roadEnd+15) a.z = 70;
      if (a.z < 70) a.z = roadEnd+15;
      a.g.position.set(lane(a.z), 1.32+roadRise(a.z,level), a.z);
      a.g.rotation.y = Math.atan2(lane(a.z + 1) - lane(a.z - 1), 2) + (a.dir > 0 ? Math.PI : 0);
      a.g.visible = Math.abs(player.z - a.z) < 425;
    }
    return traffic;
  }
  return Object.assign(update,{obstacles,onQuay:(x:number,z:number)=>quays.some(q=>Math.abs(x-q.x)<=q.w/2 && Math.abs(z-q.z)<=q.d/2)});
}
