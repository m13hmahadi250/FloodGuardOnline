import {batchHouse} from './riverArt';
/**
 * humanFigure.ts — realistic, proportioned human characters (v13).
 *
 * Replaces the old toy-like villager. Everything is built from smooth shapes (lathe limbs, ellipsoids, capsules) with real
 * proportions: ~7.5 heads tall, shoulder width ≈ 2 head-widths, neck, jaw, nose, brows, ears, eyes, lips, hair, hands with
 * individual fingers, shoes, and cloth with soft folds. Skin tone, age and body build vary by character.
 *
 * It keeps the exact node names the rest of the game relies on:
 *   lowerBody > standingLegs / seatedLegs,  upperBody > lifeJacket,  leftArmPivot / rightArmPivot  (arm swing, waving),
 *   and userData.characterConfig, so setVillagerPostureAndVest() and the animation code in relief.ts keep working.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { detailedMaterial, surfaceMicroMaps } from './vehicleSurfaces';
import { detailLabel, detailTube } from './vehicleRealism';
import { registerHumanRealism } from './humanMotion';
export { updateHumanRealism } from './humanMotion';

export type Outfit = 'lungi_shirt' | 'saree' | 'salwar' | 'tupi_kurta';
export interface HumanOptions {
  outfit: Outfit;
  primary: number;
  secondary: number;
  lifeJacket?: boolean;
  seated?: boolean;
  orangeCap?: boolean;
  uniform?: boolean;
  skin?: number;      // skin tone hex
  build?: number;     // 0.85 slim .. 1.2 heavy
  height?: number;    // metres, default 1.7
  age?: 'child' | 'adult' | 'elder';
  female?: boolean;
  seed?: number;      // varies hair / face a little
}

const SKINS = [0xc68a5b, 0xb87a4d, 0xa96d42, 0xd09a6e, 0x9a6038];
const lathe = (pts: [number, number][], seg = 18) => new THREE.LatheGeometry((pts[0][1] > pts[pts.length - 1][1] ? pts.slice().reverse() : pts).map(([r, y]) => new THREE.Vector2(r, y)), seg);
/** A limb segment: tapered capsule-like lathe from (r0 at y=0) down to (r1 at y=-len). */
function limb(r0: number, r1: number, len: number, seg = 14): THREE.BufferGeometry {
  const pts: [number, number][] = [[0.0001, r0 * 0.9], [r0 * 0.7, r0 * 0.78], [r0, 0], [(r0 * 0.55 + r1 * 0.45), -len * 0.3], [(r0 * 0.25 + r1 * 0.75), -len * 0.7], [r1, -len], [r1 * 0.7, -len - r1 * 0.7], [0.0001, -len - r1 * 0.95]];
  return lathe(pts, seg);
}
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function clothTexture(kind: 'plain' | 'check' | 'floral' | 'stripe', base: number, accent: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
  g.fillStyle = hex(base); g.fillRect(0, 0, 128, 128);
  g.strokeStyle = hex(accent); g.fillStyle = hex(accent);
  if (kind === 'check') { g.lineWidth = 3; g.globalAlpha = .55; for (let i = 0; i < 128; i += 21) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); } }
  else if (kind === 'stripe') { g.globalAlpha = .5; for (let i = 0; i < 128; i += 16) g.fillRect(i, 0, 5, 128); }
  else if (kind === 'floral') { g.globalAlpha = .55; for (let y = 10; y < 128; y += 26) for (let x = (y / 26 % 2) * 13 + 8; x < 128; x += 26) { g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); } }
  // woven noise so cloth never looks like flat plastic
  const im = g.getImageData(0, 0, 128, 128), d = im.data; let s = 99;
  for (let i = 0; i < d.length; i += 4) { s = (s * 16807) % 2147483647; const n = (s / 2147483647 - .5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(4, 4); t.anisotropy = 4; return t;
}

/** Hand with palm, thumb and four fingers (slightly curled). Origin at the wrist, fingers point along -Y. */
function makeHand(skin: THREE.Material, s: number): THREE.Group {
  const h = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), skin); palm.scale.set(.043*s,.056*s,.022*s); palm.position.y = -.055 * s; h.add(palm);
  const fl = [.062, .072, .068, .052];
  fl.forEach((L, i) => {
    const f = new THREE.Group(); f.position.set((-.027 + i * .018) * s, -.1 * s, 0); h.add(f);
    const a = new THREE.Mesh(limb(.0075 * s, .0062 * s, L * .55 * s, 6), skin); a.position.y = 0; f.add(a);
    const b = new THREE.Group(); b.position.y = -L * .55 * s; b.rotation.x = -.35; f.add(b);
    const bm = new THREE.Mesh(limb(.0062 * s, .005 * s, L * .45 * s, 6), skin); b.add(bm);
  });
  const thumb = new THREE.Group(); thumb.position.set(.043 * s, -.05 * s, .004 * s); thumb.rotation.z = .6; thumb.rotation.x = -.2; h.add(thumb);
  thumb.add(new THREE.Mesh(limb(.0085 * s, .0065 * s, .05 * s, 6), skin));
  batchHouse(h); // Fingers remain curled as one rigid hand under the wrist.
  return h;
}

export function createHuman(o: HumanOptions): THREE.Group {
  const R = rnd(o.seed ?? 7);
  const age = o.age ?? 'adult';
  const female = !!o.female || o.outfit === 'saree' || o.outfit === 'salwar';
  const H = (o.height ?? (age === 'child' ? 1.22 : age === 'elder' ? 1.62 : female ? 1.58 : 1.7));
  const s = H / 1.7;                                   // global scale so every proportion stays consistent
  const build = (o.build ?? 1.08) * (female ? .94 : 1);
  const skinHex = o.skin ?? SKINS[Math.floor(R() * SKINS.length)];
  const skin = new THREE.MeshPhysicalMaterial({ color: skinHex, roughness: .58, metalness: 0, sheen:.08, sheenColor:0xd1a081, normalMap:surfaceMicroMaps('paint').normal, normalScale:new THREE.Vector2(.045,.045) });
  const lip = new THREE.MeshStandardMaterial({ color: new THREE.Color(skinHex).lerp(new THREE.Color(0x8a3b35), .45), roughness: .5 });
  const hairHex = age === 'elder' ? 0xd9d6cf : [0x14110f, 0x1c1714, 0x2a1d15][Math.floor(R() * 3)];
  const hairMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: .85 });
  const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf3efe6, roughness: .3 });
  const iris = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: .2 });
  const kind = o.outfit === 'lungi_shirt' ? 'check' : o.outfit === 'saree' ? 'floral' : o.outfit === 'tupi_kurta' ? 'stripe' : 'plain';
  const topMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: clothTexture(o.outfit === 'saree' ? 'plain' : 'plain', o.orangeCap ? 0x2a3f4d : o.primary, o.secondary), roughness: .82, side: THREE.DoubleSide });
  const lowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: clothTexture(o.orangeCap || o.uniform ? 'plain' : kind, o.orangeCap || o.uniform ? 0x233844 : o.primary, o.secondary), roughness: .85, side: THREE.DoubleSide });
  const sareeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: clothTexture('floral', o.primary, o.secondary), roughness: .78, side: THREE.DoubleSide });
  const boots = !!(o.uniform || o.orangeCap);
  const sandals = !boots && (o.outfit === 'lungi_shirt' || o.outfit === 'saree');
  const shoeMat = detailedMaterial(boots ? 0x292b28 : sandals ? 0x573828 : o.secondary,'rubber',.86,0);
  const clothMicro=surfaceMicroMaps('fabric');
  for(const material of [topMat,lowMat,sareeMat]){material.normalMap=clothMicro.normal;material.normalScale.set(.22,.22);material.roughnessMap=clothMicro.roughness;material.userData.humanCloth=true;}
  const seams=detailedMaterial(0x767d70,'fabric',.9,0);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => { const x = new THREE.Mesh(g, m); x.castShadow = true; p.add(x); return x; };

  function footwear(parent: THREE.Group) {
    const sole = mesh(new THREE.SphereGeometry(1, 12, 8), shoeMat, parent);
    sole.scale.set(.05, sandals ? .012 : .023, .116);
    sole.position.set(0, -.04, -.049);
    const upper = mesh(new THREE.SphereGeometry(1, 12, 8), sandals ? skin : shoeMat, parent);
    upper.scale.set(.046, boots ? .065 : .03, .093);
    upper.position.set(0, -.015, -.045);
    if (sandals) {
      const strap = mesh(new THREE.SphereGeometry(1, 10, 6), shoeMat, parent);
      strap.scale.set(.048, .032, .025); strap.position.set(0, -.014, -.068);
    } else if(boots) {
      const shaft=mesh(limb(.038,.042,.12,12),shoeMat,parent);shaft.position.y=.115;
      for(let k=0;k<4;k++)detailTube(parent,[[-.029,.02+k*.014,-.085],[.030,.033+k*.014,-.067]],.0025,seams,3);
      for(let k=0;k<5;k++){const tread=mesh(new THREE.BoxGeometry(.093,.007,.015),shoeMat,parent);tread.position.set(0,-.062,-.12+k*.035);}
      const cap=mesh(new THREE.SphereGeometry(1,12,8),shoeMat,parent);cap.scale.set(.048,.024,.041);cap.position.set(0,-.003,-.112);
    }
    batchHouse(parent);
  }
  // Waterlogged hems retain a darker tone than the dry shoulder cloth.
  if(!o.uniform && !o.orangeCap){lowMat.color.setHex(0xc6c9c5);lowMat.roughness=.69;}
  const root = new THREE.Group();
  root.userData.motionSeed=o.seed??7;
  root.userData.characterConfig = { outfit: o.outfit, primaryColorHex: o.primary, secondaryColorHex: o.secondary, wearingLifeJacket: !!o.lifeJacket, isSeated: !!o.seated, hasOrangeCap: !!o.orangeCap, realistic: true };

  // ---- proportions (metres at height 1.7; the whole figure is scaled by s) ----------------------------------------------------
  const legLen = .87, thigh = .45, shin = .42, hipY = legLen;           // hip joint height
  const torsoH = .56, shoulderY = hipY + torsoH, neckH = .085, headH = .235;
  const shW = (female ? .19 : .215) * build, hipW = (female ? .105 : .09) * build;
  const scaleGroup = new THREE.Group(); scaleGroup.name = 'humanRig'; scaleGroup.scale.setScalar(s); scaleGroup.rotation.y = Math.PI; root.add(scaleGroup);   // the face points to +Z like the legacy characters

  // ---- lower body --------------------------------------------------------------------------------------------------------------
  const lower = new THREE.Group(); lower.name = 'lowerBody'; scaleGroup.add(lower);
  const standing = new THREE.Group(); standing.name = 'standingLegs'; lower.add(standing);
  const seatedLegs = new THREE.Group(); seatedLegs.name = 'seatedLegs'; lower.add(seatedLegs);
  const longSkirt = !o.orangeCap && !o.uniform && (o.outfit === 'saree' || o.outfit === 'lungi_shirt');        // draped cloth to the ankles (saree / lungi)
  const legMat = o.uniform || o.orangeCap || o.outfit === 'salwar' || o.outfit === 'tupi_kurta' ? lowMat : skin;
  for (const side of [-1, 1]) {
    // standing leg: thigh -> knee -> shin -> foot
    const leg = new THREE.Group(); leg.name = 'leg' + (side < 0 ? 'L' : 'R'); leg.position.set(side * hipW, hipY, 0); standing.add(leg);
    mesh(limb(.075 * build, .052 * build, thigh, 14), legMat, leg);
    const knee = new THREE.Group(); knee.name = side < 0 ? 'kneeL' : 'kneeR'; knee.position.y = -thigh; leg.add(knee);
    mesh(limb(.052 * build, .036 * build, shin, 12), legMat, knee);
    const foot = new THREE.Group(); foot.name=side<0?'footL':'footR';foot.position.y = -shin - .02; knee.add(foot);
    footwear(foot);
    // seated leg: thigh forward, shin down
    const sl = new THREE.Group(); sl.position.set(side * hipW, hipY, 0); seatedLegs.add(sl);
    const th = new THREE.Group(); th.rotation.x = Math.PI / 2 - .12; sl.add(th); mesh(limb(.075 * build, .052 * build, thigh, 14), legMat, th);
    const kn = new THREE.Group(); kn.position.y = -thigh; kn.rotation.x = -(Math.PI / 2 - .12) - .1; th.add(kn); mesh(limb(.052 * build, .036 * build, shin, 12), legMat, kn);
    const sf = new THREE.Group(); sf.position.y = -shin - .02; kn.add(sf);
    footwear(sf);
  }
  seatedLegs.visible = !!o.seated; standing.visible = !o.seated;
  // draped lower garment (lungi / saree petticoat+pleats): a smooth lathe with vertical fold ripples
  if (longSkirt) {
    const pts: [number, number][] = [[.0001, hipY + .05], [hipW * 2.25, hipY + .02], [hipW * 2.45, hipY - .12], [hipW * 2.75, hipY - .38], [hipW * 3.0, .3], [hipW * 3.05, .14], [hipW * 2.95, .04], [.0001, .04]];
    const g = lathe(pts, 40); const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)); const k = 1 + (.05 + .03 * (1 - p.getY(i))) * Math.sin(a * 11 + p.getY(i) * 2.2) * (1 - p.getY(i) / 1.1); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k * 1.1); }
    g.computeVertexNormals();
    const skirt = mesh(g, o.outfit === 'saree' ? sareeMat : lowMat, standing); skirt.scale.set(1, 1, .92);
    // The cloth follows the lap in the seated pose, leaving clearance beneath the bench.
    // One folded fabric shell runs from the seated waist across the knees.
    const lapGeo=lathe([[.16,hipY-.35],[.20,hipY-.18],[.21,hipY-.04],[.17,hipY+.055]],32);
    const v=lapGeo.attributes.position;
    for(let i=0;i<v.count;i++){
      const t=THREE.MathUtils.smoothstep(v.getY(i),hipY-.13,hipY+.055);
      v.setZ(i,v.getZ(i)*(.48+.2*t)-.37*(1-t));
    }
    lapGeo.computeVertexNormals();mesh(lapGeo,skirt.material,seatedLegs);
  }
  // pelvis
  const pelvis = mesh(new THREE.SphereGeometry(1, 18, 12), o.outfit === 'saree' || longSkirt ? lowMat : legMat, lower); pelvis.scale.set(hipW * 1.35, .105, .1 * build); pelvis.position.set(0, hipY + .03, 0);

  // ---- upper body --------------------------------------------------------------------------------------------------------------
  const upper = new THREE.Group(); upper.name = 'upperBody'; scaleGroup.add(upper);
  // torso: ribcage + waist, slightly leaning forward when old
  const tp: [number, number][] = [[.0001, hipY + .02], [hipW * 1.65, hipY + .04], [.105 * build * (female ? .9 : 1), hipY + .2], [.118 * build * (female ? .86 : 1), hipY + .34], [shW * .78, hipY + .47], [shW * .86, shoulderY - .03], [shW * .55, shoulderY + .02], [.07, shoulderY + .035], [.0001, shoulderY + .04]];
  const tg = lathe(tp, 28); const tpos = tg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tpos.count; i++) { tpos.setZ(i, tpos.getZ(i) * (.62 + .1 * (tpos.getY(i) - hipY))); }
  tg.computeVertexNormals();
  const upperMat = o.outfit === 'saree' ? new THREE.MeshStandardMaterial({ color: 0xffffff, map: clothTexture('plain', o.secondary, o.primary), roughness: .8 }) : topMat;
  upperMat.normalMap=clothMicro.normal;upperMat.normalScale.set(.22,.22);upperMat.roughnessMap=clothMicro.roughness;upperMat.userData.humanCloth=true;
  const torso = mesh(tg, upperMat, upper); torso.name = 'torso';
  // A continuous woven panel follows the torso profile from waist to shoulder.
  if (female) {
    const cloth = new THREE.PlaneGeometry(1,1,10,20);
    const vertices = cloth.attributes.position;
    for(let i=0;i<vertices.count;i++){
      const t=vertices.getY(i)+.5, u=vertices.getX(i);
      const width=(.19+.06*Math.sin(Math.PI*t))*build;
      const x=(t-.44)*.16*build+u*width;
      const depth=.09*build+.012*Math.sin(Math.PI*t)-.028*(x/build)**2/.025;
      vertices.setXYZ(i,x,hipY+.055+t*.505,-depth-.008*Math.cos(u*22+t*2));
    }
    cloth.computeVertexNormals();
    const panel=mesh(cloth,o.outfit==='saree'?sareeMat:lowMat,upper);
    panel.name='Woven shoulder drape';
  }
  // kurta / shirt skirt hem
  if (!o.uniform && (o.outfit === 'tupi_kurta' || o.outfit === 'salwar')) { const hem = mesh(lathe([[.0001, hipY - .02], [hipW * 2.0, hipY - .02], [hipW * 2.25, hipY - .25], [hipW * 2.3, hipY - .31], [.0001, hipY - .31]], 30), upperMat, upper); hem.scale.z = .8; }
  // neck and head
  const neck = mesh(limb(.05 * build, .047 * build, neckH, 12), skin, upper); neck.position.set(0, shoulderY + .06, 0);
  const head = new THREE.Group(); head.name = 'head'; head.position.set(0, shoulderY + neckH + .015, 0); upper.add(head);
  const cran = mesh(new THREE.SphereGeometry(1, 28, 22), skin, head); cran.scale.set(.092, .118, .105); cran.position.y = .12;            // cranium
  const jaw = mesh(new THREE.SphereGeometry(1, 22, 16), skin, head); jaw.scale.set(.074, .074, .088); jaw.position.set(0, .04, -.018);         // jaw / chin
  const cheekL = mesh(new THREE.SphereGeometry(1, 14, 10), skin, head), cheekR = mesh(new THREE.SphereGeometry(1, 14, 10), skin, head);
  for (const [c, sx] of [[cheekL, -1], [cheekR, 1]] as [THREE.Mesh, number][]) { c.scale.set(.034, .03, .03); c.position.set(sx * .052, .07, -.078); }
  const nose = mesh(new THREE.SphereGeometry(1, 12, 10), skin, head); nose.scale.set(.016, .026, .03); nose.position.set(0, .09, -.108);
  const noseTip = mesh(new THREE.SphereGeometry(1, 10, 8), skin, head); noseTip.scale.set(.018, .014, .016); noseTip.position.set(0, .071, -.124);
  for (const sx of [-1, 1]) {
    const eye=new THREE.Group();eye.name=sx<0?'leftEye':'rightEye';eye.position.set(sx*.036,.118,-.099);head.add(eye);
    const eyeW = mesh(new THREE.SphereGeometry(1, 12, 10), eyeWhite, eye); eyeW.scale.set(.0165, .011, .008);
    const irs = mesh(new THREE.SphereGeometry(1, 10, 8), iris, eye); irs.scale.set(.008, .008, .004); irs.position.z=-.007;
    const brow = mesh(new THREE.BoxGeometry(.04, .006, .008), hairMat, head); brow.position.set(sx * .037, .139, -.101); brow.rotation.z = sx * .12;
    const ear = mesh(new THREE.SphereGeometry(1, 10, 8), skin, head); ear.scale.set(.01, .024, .016); ear.position.set(sx * .092, .11, -.005);
    const earFold=mesh(new THREE.TorusGeometry(.011,.0025,5,9,Math.PI*1.5),lip,head);earFold.position.set(sx*.101,.111,-.006);earFold.rotation.y=Math.PI/2;
  }
  const mouth = mesh(new THREE.SphereGeometry(1, 12, 8), lip, head); mouth.scale.set(.028, .007, .01); mouth.position.set(0, .043, -.104);
  // hair, beard and caps
  if (!o.orangeCap) {
    if (age === 'elder' && !female) { const bald = mesh(new THREE.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, Math.PI * .45), hairMat, head); bald.scale.set(.094, .115, .108); bald.position.set(0, .125, .006); bald.visible = false; }
    else { const hair = mesh(new THREE.SphereGeometry(1, 26, 18, 0, Math.PI * 2, 0, Math.PI * (female ? .62 : .52)), hairMat, head); hair.scale.set(.098, .124, .112); hair.position.set(0, .124, .006); }
    if (female) { const bun = mesh(new THREE.SphereGeometry(.05, 12, 10), hairMat, head); bun.position.set(0, .12, .112); const braid = mesh(limb(.03, .015, .26, 8), hairMat, head); braid.position.set(0, .06, .1); }
  }
  if (o.outfit === 'tupi_kurta') {            // white prayer cap (tupi)
    const cap = mesh(new THREE.SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI * .5), new THREE.MeshStandardMaterial({ color: 0xf5f3ea, roughness: .9 }), head); cap.scale.set(.097, .062, .108); cap.position.set(0, .2, .004);
    if (age !== 'child') { const beard = mesh(new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, Math.PI * .45, Math.PI * .5), age === 'elder' ? hairMat : new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: .9 }), head); beard.scale.set(.07, .07, .075); beard.position.set(0, .035, -.04); }
  }
  if (o.orangeCap) {                            // rescue helmet with rim, padding and retained safety strap
    const helmet=detailedMaterial(0xea8a23,'paint',.45,.08),webbing=detailedMaterial(0x273734,'fabric',.9,0);
    const cap = mesh(new THREE.SphereGeometry(1, 26, 16, 0, Math.PI * 2, 0, Math.PI * .55), helmet, head); cap.scale.set(.108, .085, .120); cap.position.set(0, .195, .004);
    const rim=mesh(new THREE.TorusGeometry(.108,.009,6,24),helmet,head);rim.rotation.x=Math.PI/2;rim.scale.y=1.15;rim.position.set(0,.185,.004);
    const peak = mesh(new RoundedBoxGeometry(.125,.010,.065,2,.004),helmet,head); peak.position.set(0, .191, -.117); peak.rotation.x = -.10;
    detailTube(head,[[-.094,.18,-.015],[-.085,.058,-.024],[0,-.006,-.047],[.085,.058,-.024],[.094,.18,-.015]],.0045,webbing,15);
    for(const sx of [-1,1]){
      const stripe=mesh(new THREE.BoxGeometry(.006,.018,.085),new THREE.MeshStandardMaterial({color:o.primary,roughness:.45}),head);stripe.position.set(sx*.105,.217,-.014);stripe.rotation.z=sx*.15;
      const vent=mesh(new THREE.BoxGeometry(.006,.008,.034),webbing,head);vent.position.set(sx*.10,.249,.01);
    }
  }
  // gamchha (cotton scarf) over the shoulder for adult men in lungi
  if (o.outfit === 'lungi_shirt' && !o.orangeCap && !o.uniform) { const g = mesh(new THREE.BoxGeometry(.11, .5, .012), new THREE.MeshStandardMaterial({ color: 0xe9e4d2, roughness: .9 }), upper); g.position.set(shW * .6, shoulderY - .28, -.05); g.rotation.z = .06; }

  // ---- arms (named pivots, animated by relief.ts) ------------------------------------------------------------------------------
  const armL = (side: -1 | 1) => {
    const pivot = new THREE.Group(); pivot.name = side < 0 ? 'leftArmPivot' : 'rightArmPivot'; pivot.position.set(side * shW * .93, shoulderY - .03, 0); upper.add(pivot);
    const sleeveMat = o.outfit === 'tupi_kurta' || o.outfit === 'lungi_shirt' || o.outfit === 'salwar' ? upperMat : skin;
    mesh(new THREE.SphereGeometry(.058 * build, 12, 10), upperMat, pivot);                         // shoulder
    const upperArm = mesh(limb(.058 * build, .043 * build, .3, 14), sleeveMat, pivot);
    const fore = new THREE.Group(); fore.name = side < 0 ? 'leftElbow' : 'rightElbow'; fore.position.y = -.3; pivot.add(fore); fore.rotation.x = o.seated ? -.65 : -.14;
    mesh(limb(.043 * build, .032 * build, .26, 14), o.outfit === 'tupi_kurta' || o.outfit === 'salwar' ? upperMat : skin, fore);
    const hand = makeHand(skin, 1); hand.scale.x = -side; hand.position.y = -.265; fore.add(hand);
    pivot.rotation.z = side * .06; void upperArm;
    return pivot;
  };
  armL(-1); armL(1);

  // Tailoring and responder equipment follow the actual articulated torso.
  const tailoring=new THREE.Group();tailoring.name='Tailored clothing and response equipment';upper.add(tailoring);
  const fabricTrim=detailedMaterial(o.secondary,'fabric',.88,0),webbing=detailedMaterial(0x26312c,'fabric',.90,0);
  for(const side of [-1,1]){
    detailTube(tailoring,[[side*.17*build,1.39,-.085],[side*.12*build,1.22,-.098],[side*.10*build,1.00,-.097]],.003,fabricTrim,9);
    const collar=mesh(new RoundedBoxGeometry(.075,.065,.010,2,.007),upperMat,tailoring);collar.position.set(side*.055,1.397,-.074);collar.rotation.z=side*.28;
    if(o.uniform||o.orangeCap){
      const pocket=mesh(new RoundedBoxGeometry(.080,.10,.018,2,.008),topMat,tailoring);pocket.position.set(side*.076,1.23,-.11);
      const flap=mesh(new RoundedBoxGeometry(.088,.026,.023,2,.006),fabricTrim,tailoring);flap.position.set(side*.076,1.28,-.115);
    }
  }
  for(let i=0;i<4;i++){const button=mesh(new THREE.SphereGeometry(.004,6,4),fabricTrim,tailoring);button.position.set(0,1.02+i*.075,-.108);}
  if(o.uniform||o.orangeCap){
    const belt=mesh(new THREE.TorusGeometry(.13*build,.015,5,24),webbing,tailoring);belt.rotation.x=Math.PI/2;belt.scale.y=.72;belt.position.y=.965;
    const buckle=mesh(new RoundedBoxGeometry(.036,.034,.012,1,.004),detailedMaterial(0xa6b1a8,'metal',.4,.65),tailoring);buckle.position.set(0,.966,-.102);
    const radio=mesh(new RoundedBoxGeometry(.052,.085,.025,2,.008),webbing,tailoring);radio.position.set(-.126,1.322,-.118);radio.rotation.z=-.1;
    detailTube(tailoring,[[-.142,1.355,-.117],[-.144,1.455,-.112]],.003,webbing,4);
    detailTube(tailoring,[[-.117,1.285,-.125],[-.09,1.21,-.136],[-.06,1.26,-.145]],.003,webbing,9);
  }
  batchHouse(tailoring);

  // ---- life jacket (orange, with reflective bands and buckles) ----------------------------------------------------------------
  const vest = new THREE.Group(); vest.name = 'lifeJacket'; upper.add(vest); vest.visible = !!o.lifeJacket;
  const vestMat = detailedMaterial(0xe97222,'fabric',.80,0);vestMat.userData.humanCloth=true;
  const vg = lathe([[.0001, hipY + .16], [.128 * build, hipY + .17], [.148 * build, hipY + .33], [shW * .9, shoulderY - .02], [shW * .7, shoulderY + .02], [.0001, shoulderY + .02]], 26);
  const vp = vg.attributes.position as THREE.BufferAttribute; for (let i = 0; i < vp.count; i++) vp.setZ(i, vp.getZ(i) * .74);
  vg.computeVertexNormals(); const vm = mesh(vg, vestMat, vest); vm.scale.set(1.05, 1, 1.15);
  for (const y of [hipY + .24, hipY + .36]) { const band = mesh(new THREE.CylinderGeometry(.15 * build, .15 * build, .028, 26, 1, true), new THREE.MeshStandardMaterial({ color: 0xdfe5e8, roughness: .35, metalness: .2, side: THREE.DoubleSide }), vest); band.position.y = y; band.scale.set(1.08, 1, .82 * 1.15); }
  const buckle = mesh(new THREE.BoxGeometry(.03, .04, .01), new THREE.MeshStandardMaterial({ color: 0x20262a, roughness: .4 }), vest); buckle.position.set(0, hipY + .3, -.115);
  const collar = mesh(new THREE.TorusGeometry(.085, .028, 8, 18, Math.PI * 1.5), vestMat, vest); collar.position.set(0, shoulderY + .02, .02); collar.rotation.x = Math.PI / 2 - .2;
  // slim rope handle and a whistle, for realism
  const whistle = mesh(new THREE.CylinderGeometry(.008, .008, .035, 8), new THREE.MeshStandardMaterial({ color: 0xc0c6c9, metalness: .6, roughness: .3 }), vest); whistle.position.set(.05, hipY + .4, -.12); whistle.rotation.z = Math.PI / 2;

  for(const side of [-1,1]){
    const foam=mesh(new RoundedBoxGeometry(.11*build,.27,.045,3,.022),vestMat,vest);foam.position.set(side*.085*build,1.235,-.127);foam.rotation.z=side*.10;
    for(const y of [1.11,1.26]){const strap=mesh(new RoundedBoxGeometry(.115,.022,.013,1,.004),webbing,vest);strap.position.set(side*.084*build,y,-.156);}
    const reflector=mesh(new RoundedBoxGeometry(.043,.071,.009,2,.004),new THREE.MeshStandardMaterial({color:0xdedfc8,roughness:.31,metalness:.18}),vest);reflector.position.set(side*.104*build,1.36,-.135);reflector.rotation.z=side*.11;
  }
  const rescuePatch=detailLabel(o.uniform||o.orangeCap?'উদ্ধার':'LIFE JACKET',.17,.042,'#eae9d8','#34433a');rescuePatch.position.set(0,1.35,.16);vest.add(rescuePatch);
  const pullLoop=mesh(new THREE.TorusGeometry(.04,.006,5,14,Math.PI),webbing,vest);pullLoop.position.set(0,1.42,.15);
  batchHouse(vest);

  // Batch only rigid pieces inside each articulated segment. Named joints,
  // blink groups, the torso and seated/standing switches remain independent.
  const rigidParents:THREE.Object3D[]=[];root.traverse(node=>{if(node instanceof THREE.Group && node!==root)rigidParents.push(node);});
  for(const parent of rigidParents){
    const direct=parent.children.filter(node=>node instanceof THREE.Mesh && node.name!=='torso');
    if(direct.length<2)continue;
    const fixed=new THREE.Group();fixed.name='Batched anatomical detail';parent.add(fixed);for(const mesh of direct)fixed.add(mesh);batchHouse(fixed);
  }

  poseHuman(root, !!o.seated, !!o.lifeJacket);
  registerHumanRealism(root);
  return root;
}

// Boat anchors describe the bench surface. Translate the complete skeleton so the
// hip, shoulders and neck keep their anatomical offsets when switching posture.
export function poseHuman(root: THREE.Group, seated: boolean, vest: boolean) {
  const rig = root.getObjectByName('humanRig')!;
  const config = root.userData.characterConfig;
  config.isSeated = seated;
  config.wearingLifeJacket = vest;
  rig.position.y = rig.scale.y * (seated ? -.79 : .07);
  rig.getObjectByName('seatedLegs')!.visible = seated;
  rig.getObjectByName('standingLegs')!.visible = !seated;
  for (const joint of ['legL','legR','kneeL','kneeR']) rig.getObjectByName(joint)!.rotation.set(0,0,0);
  rig.getObjectByName('lifeJacket')!.visible = vest;
  for (const side of ['left', 'right']) {
    const pilot = seated && config.hasOrangeCap;
    const shoulder = rig.getObjectByName(side + 'ArmPivot')!;
    shoulder.rotation.set(pilot ? -.18 : seated ? .19 : .04, 0, (side === 'left' ? -1 : 1) * .07);
    rig.getObjectByName(side + 'Elbow')!.rotation.set(pilot ? 2.28 : seated ? 1.06 : .13, 0, 0);
  }
}
