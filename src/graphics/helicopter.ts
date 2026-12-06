/**
 * Builds the helicopter body, rotor assemblies, hook and cable. The campaign places these meshes using the state computed by heliSim.
 * Referenced by: relief.ts.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { batchHouse } from './riverArt';
import { batchVehicleShell, detailLabel, detailTube, registerVehicleRealism } from './vehicleRealism';
import { detailedMaterial, weatheredPanel } from './vehicleSurfaces';

/** Procedural medium rescue helicopter (white with a red stripe, open cabin door, side winch). Origin = ground contact, nose = -Z. */
export interface HeliRig {
  root: THREE.Group; // position/yaw here; pitch/roll on `body`
  body: THREE.Group;
  setRpm(rpm: number, t: number): void;
  winch: THREE.Vector3; // winch arm tip in `body` space
  cable: THREE.Line; // world-space line, updated by the caller
  hook: THREE.Mesh;
}
const rb = (w: number, h: number, d: number, r = 0.12) => new RoundedBoxGeometry(w, h, d, 3, r);
export function createHelicopter(): HeliRig {
  const root = new THREE.Group();
  root.name = 'RescueHelicopter';
  const body = new THREE.Group();
  root.add(body);
  const white = weatheredPanel(0xf6c52e, 9);
  white.roughness=.39;white.clearcoat=.65;
  const red = detailedMaterial(0xc42b2a,'paint',.45,.2);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x7195a0,
    roughness: 0.05,
    metalness: 0.2,
    clearcoat: 1,
    transparent: true,
    opacity: .34,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const grey = detailedMaterial(0x4b545b,'metal',.55,.6);
  const dark = detailedMaterial(0x1c2024,'rubber',.8,0);
  const add = (
    g: THREE.BufferGeometry,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
    p: THREE.Object3D = body,
  ) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    p.add(o);
    return o;
  };
  // The same external envelope now surrounds an actual cabin. The original
  // solid upper fuselage used to occlude every pilot and passenger inside it.
  add(rb(2.5, .73, 6.4, .30), white, 0, 1.79, .2);
  add(rb(2.46,.25,5.85,.12),white,0,3.66,.32);
  add(rb(2.43,1.55,1.15,.32),white,0,2.81,2.83);
  add(rb(2.22,.09,4.15,.04),dark,0,2.17,.28);
  for(const side of [-1,1]){
    add(rb(.13,.48,4.75,.055),white,side*1.19,2.42,.2);
    for(const z of [-2.5,-1.43,-.18])add(rb(.105,1.0,.10,.03),white,side*1.19,3.12,z);
  }
  const nose = add(new THREE.SphereGeometry(1.2, 28, 18,0,Math.PI*2,Math.PI*.44,Math.PI*.56), white, 0, 2.5, -3.0);
  nose.scale.set(1.04, 0.95, 1.35);
  add(rb(2.52, 0.18, 4.6, 0.07), red, 0, 2.0, 0.6); // red belly stripe
  add(rb(2.50, 0.10, 5.75, 0.04), red, 0, 3.55, 0.32); // roof accent
  const wind = add(
    new THREE.SphereGeometry(1.0, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2.1),
    glass,
    0,
    2.9,
    -3.1,
  );
  wind.scale.set(1.0, 0.85, 1.3);
  wind.rotation.x = -0.5;
  for (const s of [-1, 1]) {
    add(rb(0.05, 0.8, 0.9, 0.02), glass, s * 1.28, 3.0, -2.0);
    add(rb(0.05, 0.8, 1.0, 0.02), glass, s * 1.28, 3.0, -0.8);
  }
  // open cabin door on the left (-x): dark interior + sliding door rail
  // Open doorway: rear folded seats and the opposite panel remain visible.
  add(rb(.09,1.23,2.04,.04),white,1.19,2.86,1.15);
  add(rb(0.12, 0.08, 2.3, 0.02), grey, -1.3, 3.25, 1.35);
  add(rb(0.12, 0.08, 2.3, 0.02), grey, -1.3, 1.95, 1.35);
  const seatFabric=detailedMaterial(0x355450,'fabric',.88,0);
  for(const x of [-.62,.62])for(const z of [-1.1,1]){
    add(rb(.53,.12,.55,.06),seatFabric,x,2.20,z);
    add(rb(.52,.70,.13,.06),seatFabric,x,2.61,z+.31).rotation.x=-.07;
    add(rb(.30,.18,.13,.045),dark,x,3.04,z+.34);
    detailTube(body,[[x-.18,2.29,z+.17],[x-.15,2.88,z+.26],[x+.17,2.30,z+.17]],.018,dark,10);
  }
  // Instrument binnacle and dual cyclic/collective controls in the glazed cockpit.
  add(rb(1.99,.37,.56,.13),dark,0,2.65,-2.04);
  for(const x of [-.60,.60]){
    const display=detailLabel('ALT  024   RPM  100',.48,.17,'#91d8b5','#112a27');display.position.set(x,2.78,-1.73);display.rotation.x=-.3;body.add(display);
    detailTube(body,[[x,2.19,-1.45],[x,2.52,-1.47],[x,2.62,-1.56]],.022,dark,6);
    detailTube(body,[[x+.27,2.19,-1.03],[x+.28,2.42,-1.15]],.018,grey,4);
  }
  detailTube(body,[[0,2.49,-4.37],[0,3.33,-3.72],[0,3.70,-2.46]],.039,grey,12);
  for(const side of [-1,1]){
    detailTube(body,[[side*.94,2.43,-3.89],[side*1.11,3.09,-3.26],[side*1.07,3.65,-2.45]],.039,grey,12);
    detailTube(body,[[side*1.265,2.46,-2.43],[side*1.265,3.46,-2.43],[side*1.265,3.46,-1.48],[side*1.265,2.46,-1.48]],.015,dark,10);
    add(rb(.09,.035,.21,.012),grey,side*1.285,2.51,-1.64);
  }
  // Door runner, external step and search lamp remain fixed to the banking fuselage.
  add(rb(.11,.09,1.85,.03),grey,-1.51,1.61,1.25);
  for(const z of [.52,1.98])add(rb(.47,.08,.09,.02),grey,-1.31,1.62,z);
  const lamp=add(new THREE.SphereGeometry(.32,14,10),grey,.62,1.66,-2.78);
  lamp.scale.z=1.3;
  const lens=add(new THREE.CircleGeometry(.23,16),new THREE.MeshStandardMaterial({color:0xffefc7,emissive:0xffc67a,emissiveIntensity:.65}),.62,1.65,-3.09);
  lens.rotation.y=Math.PI;
  // engines, mast, hub
  add(rb(1.5, 0.8, 2.2, 0.25), grey, 0, 3.55, 0.6);
  for (const s of [-1, 1]) {
    const ex = add(new THREE.CylinderGeometry(0.22, 0.28, 0.9, 12), dark, s * 0.45, 3.6, 1.8);
    ex.rotation.x = Math.PI / 2;
    const intake=add(new THREE.CylinderGeometry(.22,.25,.21,16),dark,s*.45,3.72,-.52);intake.rotation.x=Math.PI/2;
    const lip=add(new THREE.TorusGeometry(.23,.033,6,20),grey,s*.45,3.72,-.64);lip.rotation.x=0;
    for(let i=0;i<5;i++)add(rb(.33,.012,.015,.003),grey,s*.45,3.61+i*.05,-.66);
  }
  add(new THREE.CylinderGeometry(0.18, 0.22, 0.8, 12), grey, 0, 4.1, 0.4);
  // tail boom and fins
  const boom = add(new THREE.CylinderGeometry(0.18, 0.5, 6.2, 14), white, 0, 2.9, 6.6);
  boom.rotation.x = Math.PI / 2;
  add(rb(0.12, 1.5, 1.2, 0.05), red, 0, 3.7, 9.4);
  const hs = add(rb(2.2, 0.08, 0.7, 0.03), white, 0, 3.0, 9.2);
  void hs;
  // main rotor (4 blades) with a translucent blur disc that fades in with rpm
  const rotor = new THREE.Group();
  rotor.position.set(0, 4.55, 0.4);
  body.add(rotor);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x23282c, roughness: 0.6, metalness: 0.4, transparent:true,depthWrite:false });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0xc42b2a,transparent:true,depthWrite:false });
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = (i * Math.PI) / 2;
    rotor.add(arm);
    const bl = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.06, 0.42), bladeMat);
    bl.position.x = 3.7;
    bl.castShadow = true;
    arm.add(bl);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.065, 0.43), tipMat);
    tip.position.x = 6.9;
    arm.add(tip);
    detailTube(rotor,[[0,-.22,0],[Math.cos(i*Math.PI/2)*.42,-.15,Math.sin(i*Math.PI/2)*.42]],.035,grey,4);
  }
  add(new THREE.CylinderGeometry(.37,.29,.16,16),grey,0,4.47,.4);
  const hub=add(new THREE.SphereGeometry(.27,16,10),grey,0,4.59,.4);hub.scale.y=.42;
  const discMat = new THREE.MeshBasicMaterial({
    color: 0xd8dde0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const blurCanvas=document.createElement('canvas');blurCanvas.width=blurCanvas.height=256;const blurContext=blurCanvas.getContext('2d')!;
  const fade=blurContext.createRadialGradient(128,128,7,128,128,125);fade.addColorStop(0,'rgba(255,255,255,0)');fade.addColorStop(.15,'rgba(255,255,255,.25)');fade.addColorStop(.78,'rgba(255,255,255,.58)');fade.addColorStop(.95,'rgba(255,255,255,.26)');fade.addColorStop(1,'rgba(255,255,255,0)');
  blurContext.fillStyle=fade;blurContext.fillRect(0,0,256,256);
  for(let i=0;i<8;i++){blurContext.strokeStyle='rgba(255,255,255,.18)';blurContext.lineWidth=1;blurContext.beginPath();blurContext.arc(128,128,38+i*11,0,Math.PI*2);blurContext.stroke();}
  discMat.map=new THREE.CanvasTexture(blurCanvas);discMat.map.colorSpace=THREE.SRGBColorSpace;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(7.3, 48), discMat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(0, 4.58, 0.4);
  body.add(disc);
  // tail rotor
  const tail = new THREE.Group();
  tail.position.set(0.35, 3.9, 9.5);
  body.add(tail);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.16), bladeMat);
    b.position.y = 0.45;
    const g = new THREE.Group();
    g.rotation.x = (i * Math.PI) / 2;
    g.add(b);
    tail.add(g);
  }
  const tailBlurMaterial=discMat.clone();tailBlurMaterial.opacity=0;
  const tailBlur=new THREE.Mesh(new THREE.CircleGeometry(.93,28),tailBlurMaterial);tailBlur.rotation.y=Math.PI/2;tailBlur.position.copy(tail.position);tailBlur.position.x+=.025;body.add(tailBlur);
  // Rescue hoist gearbox, fairlead and cable drum remain at the original winch anchor.
  add(rb(.46,.33,.34,.08),grey,-1.47,3.13,1.2);
  const hoistDrum=add(new THREE.CylinderGeometry(.14,.14,.32,16),dark,-1.48,3.16,1.2);hoistDrum.rotation.z=Math.PI/2;
  for(const sx of [-1.67,-1.27])add(new THREE.CylinderGeometry(.18,.18,.035,14),grey,sx,3.16,1.2).rotation.z=Math.PI/2;
  // wheeled undercarriage like the reference aircraft
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 8), grey, s * 0.9, 1.35, 0.7).rotation.z = s * 0.3;
    const w = add(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 16), dark, s * 1.05, 0.3, 0.7);
    w.rotation.z = Math.PI / 2;
  }
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 8), grey, 0, 1.3, -2.4);
  const nw = add(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 14), dark, 0, 0.25, -2.4);
  nw.rotation.z = Math.PI / 2;
  add(rb(2.0, 0.1, 0.6, 0.03), grey, 0, 1.55, 0.7);
  // winch arm on the door side and a hook
  const winch = new THREE.Vector3(-1.8, 3.05, 1.2);
  add(rb(0.9, 0.12, 0.12, 0.03), grey, -1.5, 3.1, 1.2);
  add(rb(0.14, 0.5, 0.14, 0.03), grey, -1.05, 2.9, 1.2);
  add(new THREE.SphereGeometry(0.12, 10, 8), red, -1.95, 3.05, 1.2);
  // anti-collision light
  const beacon = add(
    new THREE.SphereGeometry(0.11, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff1a1a, emissiveIntensity: 2 }),
    0,
    3.28,
    4.2,
  );
  const curveHook=new THREE.TorusGeometry(.12,.03,7,22,Math.PI*1.6);curveHook.rotateZ(-.4);curveHook.translate(0,-.08,0);
  const hookStem=new THREE.CylinderGeometry(.027,.03,.17,8);hookStem.translate(0,.05,0);
  const hookGeometry=mergeGeometries([curveHook.toNonIndexed(),hookStem.toNonIndexed()])!;
  curveHook.dispose();hookStem.dispose();
  const hook = new THREE.Mesh(
    hookGeometry,
    new THREE.MeshStandardMaterial({ color: 0xe9a022, roughness: 0.5, metalness: 0.6 }),
  );
  hook.visible = false;
  const cable = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]),
    new THREE.LineBasicMaterial({ color: 0xdfe3e6 }),
  );
  cable.frustumCulled = false;
  cable.visible = false;
  const nav=[new THREE.MeshStandardMaterial({color:0xd9452e,emissive:0xf42f15,emissiveIntensity:.4}),new THREE.MeshStandardMaterial({color:0x42ad83,emissive:0x25db8b,emissiveIntensity:.4})];
  for(const [i,side] of [-1,1].entries()){
    add(new THREE.SphereGeometry(.07,10,7),nav[i],side*1.26,3.48,-.09);
    const mark=detailLabel('বন্যা উদ্ধার',1.64,.37,'#fff4cd','#8a3024');mark.position.set(side*1.267,2.40,1.03);mark.rotation.y=side*Math.PI/2;body.add(mark);
    const warning=detailLabel('DANGER',.72,.18,'#f9e9c3','#9e3428');warning.position.set(side*.20,3.45,8.52);warning.rotation.y=side*Math.PI/2;body.add(warning);
  }
  // Static body is batched without freezing the independent rotor assemblies.
  batchVehicleShell(body);
  registerVehicleRealism(root,state=>{for(const m of nav)m.emissiveIntensity=state.night?2.2:.4;});
  let lastRotorTime=0;
  return {
    root,
    body,
    winch,
    cable,
    hook,
    setRpm(rpm, t) {
      const dt=Math.min(.12,Math.max(0,t-lastRotorTime));lastRotorTime=t;
      rotor.rotation.y-=dt*rpm*38;tail.rotation.x+=dt*rpm*70;
      const blur=THREE.MathUtils.smoothstep(rpm,.28,.92);
      discMat.opacity = blur*.23;tailBlurMaterial.opacity=blur*.25;
      bladeMat.opacity=1-blur*.60;tipMat.opacity=1-blur*.68;
      const blink = Math.sin(t * 7) > 0.55;
      (beacon.material as THREE.MeshStandardMaterial).emissiveIntensity = blink ? 3 : 0.2;
    },
  };
}
