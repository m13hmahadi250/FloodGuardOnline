/**
 * Builds the cargo ship and publishes deck positions. The crane uses its cradle and slot coordinates to place the launch and supplies.
 * Referenced by: relief.ts.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { batchVehicleShell, detailTube, installMaritimeDetails } from './vehicleRealism';
import { detailedMaterial, planarHullUV, weatheredPanel } from './vehicleSurfaces';

/** River cargo ship. Local space: forward (bow) is -Z, origin at midship on the waterline, deck top at y = deckY. */
export interface ShipRig {
  root: THREE.Group;
  deckY: number;
  slotZ: number[];
  cradleZ: number;
  hullHalfBeam: number;
}
export function createCargoShip(): ShipRig {
  const root = new THREE.Group();
  root.name = 'CargoShip';
  const deckY = 3.15;
  const rb = (w: number, h: number, d: number, r = 0.06) => new RoundedBoxGeometry(w, h, d, 2, r);
  const std = (c: number, r = 0.7, m = 0.2) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    root.add(o);
    return o;
  };
  // Each painted band follows the ship's sections, including the flared bow.
  // A rectangular boot stripe or a rectangular deck protrudes past the stem.
  const sections = [[-17.8,.06],[-16.4,1.55],[-14,3.25],[-8,4.25],[9,4.25],[14,4.12],[17,3.82]];
  const rings = [[-2.1,.55],[-.3,.87],[.25,.93],[.42,.94],[deckY,1]];
  const shellMats=[weatheredPanel(0x783c34,11),weatheredPanel(0x854234,12),weatheredPanel(0xbbab8e,13),weatheredPanel(0x315451,14)];
  for(let i=0;i<rings.length-1;i++){
    const positions:number[]=[];
    const triangle=(a:number[],b:number[],c:number[])=>positions.push(...a,...b,...c);
    for(const side of [-1,1]){
      for(let j=1;j<sections.length;j++){
        const [az,aw]=sections[j-1],[bz,bw]=sections[j];
        const [y,w]=rings[i],[h,v]=rings[i+1];
        const a=[side*aw*w,y,az],b=[side*bw*w,y,bz],c=[side*bw*v,h,bz],d=[side*aw*v,h,az];
        if(side===1){triangle(a,c,b);triangle(a,d,c);}else{triangle(a,b,c);triangle(a,c,d);}
      }
    }
    for(const [z,width] of [sections[0],sections[sections.length-1]]){
      const [y,w]=rings[i],[h,v]=rings[i+1];
      const a=[-width*w,y,z],b=[width*w,y,z],c=[width*v,h,z],d=[-width*v,h,z];
      triangle(a,b,c);triangle(a,c,d);
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.computeVertexNormals();planarHullUV(g,9,4);shellMats[i].side=THREE.DoubleSide;add(g,shellMats[i],0,0,0);
  }
  const deck=new THREE.Shape();
  sections.forEach(([z,w],i)=>i===0?deck.moveTo(-w,-z):deck.lineTo(-w,-z));
  for(const [z,w] of [...sections].reverse())deck.lineTo(w,-z);
  deck.closePath();
  const top=new THREE.ShapeGeometry(deck);top.rotateX(-Math.PI/2);
  add(top,detailedMaterial(0x857861,'deck',.9,0),0,deckY+.01,0);
  const white=weatheredPanel(0xe8e6de,15);
  // Bulwarks trace the actual deck edge and meet at the bow.
  for(let j=1;j<sections.length;j++)for(const side of [-1,1]){
    const [az,aw]=sections[j-1],[bz,bw]=sections[j];
    const dx=side*(bw-aw),dz=bz-az;
    const wall=add(rb(.14,.74,Math.hypot(dx,dz)),white,side*(bw+aw)/2,deckY+.37,(az+bz)/2);
    wall.rotation.y=Math.atan2(dx,dz);
  }
  add(rb(8.1, 0.95, 0.16, 0.03), white, 0, deckY + 0.5, 16.6);
  // bridge house forward, funnel and mast; the stern stays clear for the crane
  add(rb(6.6, 2.6, 4.2, 0.12), white, 0, deckY + 1.5, -11.2);
  // Hollow upper bridge keeps the original operator anchor visible through glazing.
  add(rb(5.6,.13,3.4,.05),white,0,deckY+2.89,-11.2);
  add(rb(5.6,.78,.12,.04),white,0,deckY+3.31,-12.85);
  add(rb(5.6,.41,.12,.04),white,0,deckY+4.88,-12.85);
  add(rb(5.6,2.2,.12,.05),white,0,deckY+3.98,-9.52);
  for(const side of [-1,1]){
    add(rb(.12,.78,3.4,.04),white,side*2.75,deckY+3.31,-11.2);
    add(rb(.12,.41,3.4,.04),white,side*2.75,deckY+4.88,-11.2);
    for(const z of [-12.86,-11.75,-10.65,-9.53])add(rb(.13,1.11,.095,.02),white,side*2.75,deckY+4.14,z);
  }
  const bridgeGlass=new THREE.MeshPhysicalMaterial({color:0x829c9e,roughness:.10,metalness:.08,clearcoat:1,transparent:true,opacity:.28,depthWrite:false,side:THREE.DoubleSide});
  add(rb(5.39,0.83,.025,.008),bridgeGlass,0,deckY+4.2,-12.928);
  const fun = add(new THREE.CylinderGeometry(0.8, 0.95, 2.6, 14), std(0xc62d2a, 0.6), 0, deckY + 6.2, -9.6);
  add(new THREE.CylinderGeometry(0.04, 0.06, 4.2, 8), std(0xcfd6d8, 0.3, 0.8), 0, deckY + 7.9, -11.6);
  fun.name='Ventilated funnel';
  const pane=bridgeGlass,trim=std(0x27645b);
  for(const side of [-1,1]) for(const dz of [-1.05,0,1.05])
    add(rb(.08,.72,.77,.03),pane,side*2.81,deckY+4.2,-11.2+dz);
  for(const px of [-2,-1,0,1,2])add(rb(.072,1.06,.10),white,px,deckY+4.14,-13.0);
  add(rb(6.2,.16,4.05),trim,0,deckY+5.15,-11.2);
  add(rb(2.6,.12,.18),white,0,deckY+9.6,-11.6);
  const bridgeInterior=detailedMaterial(0x294b46,'metal',.68,.2);
  add(rb(3.6,.73,.55,.09),bridgeInterior,0,deckY+3.35,-12.18);
  add(rb(.65,.12,.64,.05),detailedMaterial(0x344943,'fabric',.88,0),0,3.15+3.12,-11.2);
  add(rb(.65,.74,.13,.05),bridgeInterior,0,3.15+3.55,-10.88);
  const wheel=add(new THREE.TorusGeometry(.24,.027,7,24),bridgeInterior,0,deckY+3.84,-11.81);wheel.rotation.x=-.38;
  for(const x of [-1.2,-.55,.55,1.2])add(rb(.27,.17,.02,.015),std(0x183b39,.45),x,deckY+3.77,-11.88);
  // deck gear: bollards and tyre fenders along the sides
  // Shared fittings use two draw calls. Keep each tyre outside the local hull section.
  const bollards=new THREE.InstancedMesh(new THREE.CylinderGeometry(.18,.2,.5,10),std(0x303835,.65,.45),8);
  const fenders=new THREE.InstancedMesh(new THREE.TorusGeometry(.34,.12,7,14),std(0x262a28,.95,0),18);
  const stamp=new THREE.Object3D();let ni=0,fi=0;
  for(const z of [-6,0,6,12])for(const side of [-1,1]){
    stamp.position.set(side*3.7,deckY+.45,z);stamp.updateMatrix();bollards.setMatrixAt(ni++,stamp.matrix);
  }
  stamp.rotation.y=Math.PI/2;
  for(let z=-12;z<=14;z+=3.2)for(const side of [-1,1]){
    const j=sections.findIndex(s=>s[0]>=z);
    const [a,w]=sections[j-1],[b,v]=sections[j];
    stamp.position.set(side*(w+(v-w)*(z-a)/(b-a)+.06),1.58,z);
    stamp.updateMatrix();fenders.setMatrixAt(fi++,stamp.matrix);
  }
  fenders.count=fi;root.add(fenders,bollards);
  for(const side of [-1,1]){
    const lamp=new THREE.MeshStandardMaterial({color:0xf2ebd1,emissive:side<0?0xc7432c:0x459a70,emissiveIntensity:1.2});
    add(new THREE.CylinderGeometry(.12,.14,.26,8),lamp,side*2.94,deckY+5.37,-11.9);
  }
  // marked pallet slots (yellow frames) and the launch cradle (two bunks)
  const slotZ = [15, 11, 7],
    cradleZ = 2.5,
    yel = new THREE.MeshBasicMaterial({ color: 0xf2c230 });
  for (const z of slotZ)
    for (const [w, d, ox, oz] of [
      [1.9, 0.09, 0, -0.95],
      [1.9, 0.09, 0, 0.95],
      [0.09, 1.9, -0.95, 0],
      [0.09, 1.9, 0.95, 0],
    ] as [number, number, number, number][]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), yel);
      m.position.set(ox, deckY + 0.1, z + oz);
      root.add(m);
    }
  for (const dz of [-1.4, 1.4]) add(rb(2.4, 0.4, 0.5, 0.08), std(0x3b2f27, 1), 0, deckY + 0.28, cradleZ + dz);
  // Exposed plate joints and welded rub rails follow the real hull outline.
  const rail=detailedMaterial(0x243d39,'metal',.75,.45);
  for(const side of [-1,1]){
    const points=sections.map(([z,w])=>[side*w*.976,2.15,z]);detailTube(root,points,.045,rail,28);
    for(let z=-7;z<15;z+=2.4){
      const index=sections.findIndex(section=>section[0]>=z),[az,aw]=sections[index-1],[bz,bw]=sections[index];
      const width=aw+(bw-aw)*(z-az)/(bz-az);
      detailTube(root,[[side*width*.943,.48,z],[side*width*.998,2.95,z]],.012,rail,3);
    }
    for(let i=0;i<10;i++)add(rb(.68,.055,.28,.01),white,side*3.51,deckY+.25+i*.29,-6.6-i*.27);
    add(rb(.81,.08,.8,.015),white,side*3.51,deckY+2.97,-9.3);
    detailTube(root,[[side*3.91,deckY+1.18,-6.6],[side*3.91,deckY+3.95,-9.3]],.032,white,4);
  }
  installMaritimeDetails(root,'ship',17,deckY);
  batchVehicleShell(root);
  return { root, deckY, slotZ, cradleZ, hullHalfBeam: 4.25 };
}
