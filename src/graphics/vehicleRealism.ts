import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { batchHouse } from './riverArt';
import { detailedMaterial, weatheredPanel } from './vehicleSurfaces';

export interface VehicleVisualState {
  time: number;
  dt?: number;
  speed?: number;
  steering?: number;
  rain?: number;
  night?: boolean;
  emergency?: boolean;
  rpm?: number;
}
const updates = new WeakMap<T.Object3D, (state: VehicleVisualState) => void>();
const detailGroups = new WeakMap<T.Object3D, T.Object3D[]>();
const variantDetails = new WeakMap<T.Object3D, (variant: number) => void>();
export function registerVehicleDetail(root:T.Object3D,groups:T.Object3D[]):void {detailGroups.set(root,[...(detailGroups.get(root)||[]),...groups]);}
/** Decorative meshes only; seats, collisions, controls and gameplay parents never change. */
export function setVehicleDetail(root:T.Object3D,detail:'Low'|'Medium'|'High'|'Ultra'|'Cinematic'):void {
  for(const group of detailGroups.get(root)||[])group.visible=detail!=='Low';
}
export function registerVehicleRealism(root: T.Object3D, update: (state: VehicleVisualState) => void): void { updates.set(root, update); }
/** O(1) lookup: never traverses an expedition scene during a frame. */
export function updateVehicleRealism(root: T.Object3D, state: VehicleVisualState): void { updates.get(root)?.(state); }
/** Fit decorative equipment around the original garage body options; never touches their visibility or physics. */
export function setVehicleVariantDetails(root:T.Object3D,variant:number):void {
  variantDetails.get(root)?.(variant===1||variant===2?variant:0);
}

const box = (g: T.Object3D, m: T.Material, x: number, y: number, z: number, w: number, h: number, d: number, r = .025) => {
  const mesh = new T.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 3, h / 3, d / 3)), m);
  mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); return mesh;
};
export function detailTube(g: T.Object3D, points: number[][], radius: number, material: T.Material, segments = 12): T.Mesh {
  const path = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p as [number, number, number])));
  const mesh = new T.Mesh(new T.TubeGeometry(path, segments, radius, 6, false), material);
  mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); return mesh;
}
export function detailLabel(text: string, width: number, height: number, color = '#ebe9dc', background = '#183a3c'): T.Mesh {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
  const c = canvas.getContext('2d')!; c.fillStyle = background; c.fillRect(0, 0, 512, 128);
  c.strokeStyle = color; c.lineWidth = 3; c.strokeRect(7, 7, 498, 114);
  c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 60px sans-serif'; c.fillText(text, 256, 66, 470);
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshStandardMaterial({ map, roughness: .72 }));
  return mesh;
}

/** Batch only fixed direct meshes; wheels, steering, children and instancing stay intact. */
export function batchVehicleShell(root: T.Group): void {
  const fixed = new T.Group(); fixed.name = 'Batched fixed bodywork'; root.add(fixed);
  for (const child of [...root.children]) if (child instanceof T.Mesh && !(child instanceof T.InstancedMesh) && !child.userData.animated) fixed.add(child);
  batchHouse(fixed);
}

export function installTruckDetails(root: T.Group, flatbed: T.Group, wipers: T.Group[], steering: T.Object3D, longBed: boolean): void {
  const fixed = new T.Group(); fixed.name = 'Rescue truck mechanical fittings'; root.add(fixed);
  const alloy = detailedMaterial(0xa4aca6, 'metal', .37, .84), steel = detailedMaterial(0x293035, 'metal', .68, .65);
  const black = detailedMaterial(0x212927, 'rubber', .88, 0), fabric = detailedMaterial(0x2f444b, 'fabric', .9, 0);
  const mud = detailedMaterial(0x63503b, 'deck', .96, 0), accent = detailedMaterial(0xe8dfb2, 'paint', .52, .25);
  // Seats fit behind the existing driver/passenger anchors, with no seat-height change.
  for (const x of [-.52, .52]) {
    box(fixed, fabric, x, 2.20, -1.34, .55, .15, .53, .065);
    box(fixed, fabric, x, 2.62, -1.015, .54, .72, .12, .055).rotation.x = -.06;
    box(fixed, black, x, 3.02, -1.00, .29, .18, .12, .035);
    detailTube(fixed, [[x-.22,2.26,-1.17],[x-.22,2.7,-1.1],[x+.12,2.94,-1.075]], .014, black);
  }
  box(fixed, black, 0, 2.51, -1.83, 2.04, .18, .35, .055);
  const panelCanvas = document.createElement('canvas'); panelCanvas.width = 512; panelCanvas.height = 128;
  const ctx = panelCanvas.getContext('2d')!; ctx.fillStyle = '#172423'; ctx.fillRect(0,0,512,128);
  for (const x of [120, 305]) {
    ctx.strokeStyle = '#e4dac2'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x,65,51,.7,Math.PI*2.3); ctx.stroke();
    for(let k=0;k<11;k++){const a=.7+k*.5;ctx.beginPath();ctx.moveTo(x+Math.cos(a)*41,65+Math.sin(a)*41);ctx.lineTo(x+Math.cos(a)*49,65+Math.sin(a)*49);ctx.stroke();}
    ctx.strokeStyle='#ee814c';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(x,65);ctx.lineTo(x-30,42);ctx.stroke();
  }
  ctx.fillStyle='#7dbf98';ctx.fillRect(404,37,72,29);ctx.fillStyle='#101e18';ctx.font='19px monospace';ctx.fillText('BD 024',407,59);
  const map = new T.CanvasTexture(panelCanvas); map.colorSpace = T.SRGBColorSpace;
  const panel = new T.Mesh(new T.PlaneGeometry(.82,.205),new T.MeshStandardMaterial({map,emissive:0x658d75,emissiveMap:map,emissiveIntensity:.1,roughness:.4}));
  panel.position.set(.39,2.62,-1.684);panel.rotation.x=-.47;fixed.add(panel);
  detailTube(fixed,[[.52,2.24,-1.59],[.52,2.44,-1.64],[.52,2.54,-1.69]],.027,steel);
  detailTube(fixed,[[.04,2.33,-1.2],[.04,2.48,-1.27],[.04,2.58,-1.27]],.018,black);
  box(fixed,black,.04,2.59,-1.27,.055,.07,.055);
  // Door seams, hinges, serrated steps, straps and realistic mirror faces.
  for (const side of [-1,1]) {
    detailTube(fixed,[[side*1.215,2.36,-2.3],[side*1.215,1.2,-2.3],[side*1.215,1.15,-.99],[side*1.215,2.39,-.99]],.011,steel);
    for(const y of [1.38,2.12])box(fixed,alloy,side*1.229,y,-1.01,.05,.16,.075);
    for(const z of [-1.50,-1.41,-1.32,-1.23,-1.14])box(fixed,black,side*1.24,.812,z,.12,.012,.024,.002);
    const mirror = box(fixed,new T.MeshPhysicalMaterial({color:0xb7cdd0,metalness:1,roughness:.08}),side*1.55,2.62,-1.932,.081,.305,.007,.002);
    mirror.name='Rear-view mirror reflective face';
    detailTube(fixed,[[side*.76,.85,-1.9],[side*.85,.59,-1.61]],.05,alloy,5);
    detailTube(fixed,[[side*.75,.98,1.2],[side*.92,.64,1.65]],.055,alloy,5);
    for(const z of [.3,1.6,2.9,4.2]) {
      box(flatbed,accent,side*1.282,1.66,z,.012,.075,.31,.002);
      box(flatbed,steel,side*1.286,1.82,z,.018,.19,.08,.005);
    }
    const text=detailLabel('FG · উদ্ধার',.72,.18);text.position.set(side*1.222,2.05,-1.54);text.rotation.y=side*Math.PI/2;fixed.add(text);
    box(fixed,accent,side*1.223,1.84,-1.60,.012,.18,1.12,.004);
    box(fixed,steel,side*1.231,1.84,-1.18,.015,.18,.07,.003);
  }
  detailTube(fixed,[[0,.70,-.4],[0,.63,1.64],[0,.63,longBed?6.8:3.18]],.07,steel,8);
  // Weathering is a single instanced patch draw, fixed to lower painted panels.
  const spots = new T.InstancedMesh(new T.CircleGeometry(1,5),mud,64), stamp=new T.Object3D();
  spots.name='Lower-body mud spatter';let seed=193;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let i=0;i<64;i++){
    const side=i%2?1:-1;stamp.position.set(side*1.222,1.12+rand()*.35,-2.32+rand()*1.25);stamp.rotation.set(0,side*Math.PI/2,rand()*6);
    stamp.scale.set(.008+rand()*.043,.012+rand()*.06,1);stamp.updateMatrix();spots.setMatrixAt(i,stamp.matrix);
  }
  root.add(spots);
  // Keep the bar independent of fixed-shell batching so it can sit on the
  // original rapid-response carrier roof without being buried inside it.
  const lightbar=new T.Group();lightbar.name='Roof-mounted rescue lightbar';
  box(lightbar,steel,0,3.475,-1.02,1.72,.08,.25);
  const warning=[0x2a7ab4,0xd74623].map(c=>new T.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:1.5,roughness:.22}));
  for(const [i,side] of [-1,1].entries())for(let k=0;k<4;k++)box(lightbar,warning[i],side*(.45+k*.075),3.57,-1.02,.064,.14,.23,.015);
  box(lightbar,accent,0,3.56,-1.02,.24,.13,.22);
  batchHouse(fixed);batchHouse(flatbed);batchHouse(lightbar);fixed.add(lightbar);
  variantDetails.set(root,variant=>{lightbar.position.y=variant===1?.34:0;});
  registerVehicleDetail(root,[fixed,spots]);
  let wiperPhase=0;
  registerVehicleRealism(root,state=>{
    const wet=T.MathUtils.clamp(state.rain||0,0,1),dt=Math.min(.12,Math.max(0,state.dt??1/60));
    if(wet>.08)wiperPhase+=dt*(1.2+wet*3.1);
    const sweep=wet>.08?.30+.82*Math.sin(wiperPhase):1.10;
    for(const wiper of wipers)wiper.rotation.z=T.MathUtils.damp(wiper.rotation.z,sweep,14,dt);
    steering.rotation.z=-(state.steering||0)*2.1;
    const enabled=state.emergency!==false, phase=((state.time%1.2)+1.2)%1.2;
    warning.forEach((m,i)=>m.emissiveIntensity=enabled&&((i===0?phase:phase-.6)+1.2)%1.2<.15?4.3: .16);
    (panel.material as T.MeshStandardMaterial).emissiveIntensity=state.night?.6:.06;
  });
}

export function installRescueBoatDetails(root:T.Group):void {
  if(root.userData.rescueDetailsInstalled)return;root.userData.rescueDetailsInstalled=true;
  const fixed=new T.Group();fixed.name='Launch rescue and navigation equipment';root.add(fixed);
  const fenders=new T.Group();fenders.name='Launch hanging side fenders';
  const metal=detailedMaterial(0xabb8b4,'metal',.31,.86),rubber=detailedMaterial(0x28322e,'rubber',.85,0);
  const rope=detailedMaterial(0xb8a37a,'fabric',.88,0),paint=weatheredPanel(0xee8b32,5),red=detailedMaterial(0x9d3628,'paint',.53,.2);
  for(const side of [-1,1]){
    // Foredeck rails stop ahead of every original passenger seat and lifting eye.
    detailTube(fixed,[[side*.43,.76,-2.36],[side*.45,1.02,-2.25],[side*.72,1.04,-1.91],[side*.80,.76,-1.76]],.022,metal);
    const fender=new T.Mesh(new T.CapsuleGeometry(.075,.22,3,10),rubber);fender.position.set(side*1.21,.42,.35);fenders.add(fender);
    detailTube(fenders,[[side*1.13,.77,.32],[side*1.22,.59,.34]],.012,rope,4);
    box(fixed,rubber,side*.98,.30,.12,.18,.026,1.35,.01);
  }
  // Boathook and rescue throw bag lie against the port gunwale, outside seated hips.
  detailTube(fixed,[[-1.02,.62,-.72],[-1.02,.63,.62]],.021,metal,4);
  detailTube(fixed,[[-1.02,.63,.62],[-1.02,.65,.76],[-.95,.65,.79]],.018,metal,5);
  box(fixed,paint,-.91,.44,1.65,.29,.24,.27,.065);
  detailTube(fixed,[[-.99,.56,1.62],[-.91,.62,1.59],[-.81,.56,1.62]],.016,rope,6);
  // Extinguisher, fuel line, throttle quadrant and electronics do not occupy rescue places.
  const extinguisher=new T.Mesh(new T.CylinderGeometry(.065,.065,.29,12),red);extinguisher.position.set(.91,.52,1.68);fixed.add(extinguisher);
  box(fixed,rubber,.91,.71,1.68,.08,.07,.04);
  detailTube(fixed,[[.88,.71,1.68],[.80,.63,1.67],[.81,.46,1.67]],.014,rubber,7);
  detailTube(fixed,[[0,.53,2.1],[.44,.35,1.94],[.87,.34,1.65]],.013,rubber,9);
  box(fixed,rubber,.71,.92,-.63,.08,.12,.17);
  detailTube(fixed,[[.71,.97,-.63],[.71,1.10,-.71]],.012,metal,3);
  const compass=new T.Mesh(new T.SphereGeometry(.048,12,8),new T.MeshPhysicalMaterial({color:0x304947,clearcoat:1,roughness:.12}));compass.position.set(.37,1.055,-.77);fixed.add(compass);
  const radio=box(fixed,rubber,.13,1.02,-.73,.12,.065,.13);radio.rotation.x=-.12;
  detailTube(fixed,[[.08,1.05,-.77],[.08,1.31,-.77]],.005,metal,3);
  const sideLabels:T.Mesh[]=[];
  for(const side of [-1,1]){
    const mark=detailLabel('উদ্ধার · RESCUE',1.02,.17);mark.position.set(side*1.177,.57,-.23);mark.rotation.y=side*Math.PI/2;fixed.add(mark);
    sideLabels.push(mark);
  }
  const nav=[new T.MeshStandardMaterial({color:0xcd3b2c,emissive:0xff2c17,emissiveIntensity:.5}),new T.MeshStandardMaterial({color:0x39a77b,emissive:0x20d98c,emissiveIntensity:.5})];
  for(const [i,side] of [-1,1].entries())box(fixed,nav[i],side*.62,.89,-2.09,.08,.065,.12,.025);
  const stern=new T.MeshStandardMaterial({color:0xf3eee3,emissive:0xe4f5ff,emissiveIntensity:.4});
  detailTube(fixed,[[.93,.72,1.75],[.93,1.52,1.75]],.014,metal,4);box(fixed,stern,.93,1.55,1.75,.055,.08,.055,.02);
  batchHouse(fixed);batchHouse(fenders);fixed.add(fenders);
  variantDetails.set(root,variant=>{
    fenders.visible=variant!==2;
    sideLabels.forEach((label,i)=>{label.position.x=(i===0?-1:1)*(variant===2?1.412:1.177);});
  });
  registerVehicleDetail(root,[fixed]);
  registerVehicleRealism(root,state=>{for(const m of [...nav,stern])m.emissiveIntensity=state.night?2.3:.35;});
}

export function installMaritimeDetails(root:T.Group,kind:'ferry'|'ship',half:number,deckY:number):void {
  const fixed=new T.Group();fixed.name='Maritime safety and working deck fittings';root.add(fixed);
  const steel=detailedMaterial(0x34443e,'metal',.72,.55),alloy=detailedMaterial(0xb9c2b8,'metal',.38,.75);
  const rope=detailedMaterial(0xc0af83,'fabric',.92,0),orange=detailedMaterial(0xe27531,'paint',.62,.1),white=detailedMaterial(0xe1e0d0,'paint',.62,.2);
  const beam=kind==='ship'?4.25:6.8, bridgeZ=kind==='ship'?-11.2:-half*.28,bridgeTop=kind==='ship'?deckY+5.15:9.4;
  for(const side of [-1,1]){
    for(const z of [-half*.6,half*.64]){
      const coil=new T.Group();coil.position.set(side*(beam-.57),deckY+.10,z);fixed.add(coil);
      for(let i=0;i<5;i++){const r=new T.Mesh(new T.TorusGeometry(.19+i*.035,.016,5,20),rope);r.rotation.x=Math.PI/2;r.position.y=i*.009;coil.add(r);}
      box(fixed,steel,side*(beam-.63),deckY+.08,z+.67,.62,.10,.28);
      for(const dx of [-.18,.18]){const post=new T.Mesh(new T.CylinderGeometry(.07,.09,.28,8),steel);post.position.set(side*(beam-.63)+dx,deckY+.24,z+.67);fixed.add(post);}
    }
    const ring=new T.Mesh(new T.TorusGeometry(.30,.085,8,20),orange);ring.position.set(side*(kind==='ship'?3.39:4.43),bridgeTop-1.52,bridgeZ+.73);ring.rotation.y=Math.PI/2;fixed.add(ring);
    for(let k=0;k<4;k++){const strap=new T.Mesh(new T.TorusGeometry(.30,.088,5,5,Math.PI*.15),white);strap.position.copy(ring.position);strap.rotation.set(0,Math.PI/2,k*Math.PI/2);fixed.add(strap);}
    const plate=detailLabel(kind==='ship'?'বন্যা সহায়তা · ০৫':'জরুরি পারাপার',kind==='ship'?2.9:3.4,.45);
    plate.position.set(side*(kind==='ship'?3.33:4.43),bridgeTop-3.1,bridgeZ+.2);plate.rotation.y=side*Math.PI/2;fixed.add(plate);
  }
  // Radar and aerials are visual-only and sit clear of all original control points.
  const radar=new T.Group();radar.name='Rotating marine radar';radar.position.set(0,bridgeTop+.55,bridgeZ);root.add(radar);
  box(radar,white,0,0,0,1.7,.18,.20);box(fixed,steel,0,bridgeTop+.25,bridgeZ,.25,.46,.25);
  for(const side of [-1,1])detailTube(fixed,[[side*1.65,bridgeTop,bridgeZ],[side*1.65,bridgeTop+1.75,bridgeZ]],.02,alloy,4);
  // Winch drums, chain guide and ventilators frame rather than fill the working lane.
  for(const side of [-1,1]){
    const drum=new T.Mesh(new T.CylinderGeometry(.24,.24,.55,14),steel);drum.rotation.z=Math.PI/2;drum.position.set(side*(beam-1),deckY+.38,half-2.1);fixed.add(drum);
    for(const end of [-1,1]){const flange=new T.Mesh(new T.CylinderGeometry(.33,.33,.045,14),alloy);flange.rotation.z=Math.PI/2;flange.position.set(side*(beam-1)+end*.29,deckY+.38,half-2.1);fixed.add(flange);}
    detailTube(fixed,[[side*(beam-1),deckY+.26,half-1.85],[side*(beam-.6),deckY+.14,half-.8]],.033,steel,5);
  }
  batchHouse(fixed);batchHouse(radar);
  registerVehicleDetail(root,[fixed]);
  registerVehicleRealism(root,state=>{radar.rotation.y=state.time*.58;});
}

export interface CraneDetailLayout {x:number;legZ:number;legDX:number;zMin:number;zMax?:number;carriageY:number;}
export function installCraneDetails(root:T.Group,layout:CraneDetailLayout,carriage:T.Object3D,hook:T.Group):void {
  const fixed=new T.Group();fixed.name='Portal crane service and mechanical fittings';root.add(fixed);
  const steel=detailedMaterial(0x3f4947,'metal',.68,.65),zinc=detailedMaterial(0xb0b7a8,'metal',.42,.76);
  const enamel=weatheredPanel(0xd69d32,23),black=detailedMaterial(0x292f29,'rubber',.89,0);
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=64;const brush=canvas.getContext('2d')!;
  brush.fillStyle='#e5b549';brush.fillRect(0,0,256,64);brush.fillStyle='#323b34';
  for(let x=-64;x<300;x+=48){brush.beginPath();brush.moveTo(x,0);brush.lineTo(x+24,0);brush.lineTo(x+88,64);brush.lineTo(x+64,64);brush.fill();}
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;
  const hazard=new T.MeshStandardMaterial({map:tex,roughness:.72});
  for(const side of [-1,1]){
    const x=layout.x+side*layout.legDX,z=layout.legZ;
    for(const dx of [-.84,.84])for(const dz of [-.84,.84]){
      box(fixed,steel,x+dx,1.78,z+dz,.27,.08,.27,.01);
      const stud=new T.Mesh(new T.CylinderGeometry(.068,.068,.17,6),zinc);stud.position.set(x+dx,1.91,z+dz);fixed.add(stud);
    }
    const band=new T.Mesh(new T.PlaneGeometry(1.19,.42),hazard);band.position.set(x,2.25,z+.607);fixed.add(band);
    for(let y=2.2;y<10.9;y+=1.75){box(fixed,steel,x,y,z+.614,1.08,.025,.022,.004);}
  }
  const lx=layout.x+layout.legDX+.78,lz=layout.legZ;
  for(const dx of [-.28,.28])detailTube(fixed,[[lx+dx,1.7,lz],[lx+dx,11.45,lz]],.035,zinc,4);
  for(let y=1.9;y<11.4;y+=.32)detailTube(fixed,[[lx-.28,y,lz],[lx+.28,y,lz]],.025,zinc,3);
  for(let y=4.8;y<11.4;y+=1.35){
    const cage=new T.Mesh(new T.TorusGeometry(.48,.022,5,18,Math.PI*1.38),steel);cage.rotation.x=Math.PI/2;cage.rotation.z=-.59;cage.position.set(lx,y,lz+.12);fixed.add(cage);
  }
  for(const side of [-1,1]){
    detailTube(fixed,[[layout.x+side*.62,11.48,layout.legZ],[layout.x+side*.62,11.48,layout.zMin-2]],.04,zinc,4);
    for(let z=layout.zMin-2;z<layout.legZ;z+=3.5)detailTube(fixed,[[layout.x+side*.62,10.82,z],[layout.x+side*.62,11.48,z]],.028,zinc,3);
  }
  const plate=detailLabel('সতর্কতা · KEEP CLEAR',3.9,.62,'#ece4c3','#34443d');plate.position.set(layout.x,11.22,layout.legZ+.667);fixed.add(plate);
  const moving=new T.Group();moving.name='Hoist motor, drum and guide sheaves';carriage.add(moving);
  box(moving,steel,.24,.06,0,.55,.65,1.12,.07);
  const rotor=new T.Group();rotor.position.set(-.38,-.1,0);moving.add(rotor);
  const drum=new T.Mesh(new T.CylinderGeometry(.26,.26,.60,16),steel);drum.rotation.z=Math.PI/2;rotor.add(drum);
  for(const side of [-1,1]){const flange=new T.Mesh(new T.CylinderGeometry(.33,.33,.045,16),zinc);flange.rotation.z=Math.PI/2;flange.position.x=side*.32;rotor.add(flange);}
  const sheaves:T.Object3D[]=[];
  for(const side of [-1,1]){
    const wheel=new T.Mesh(new T.TorusGeometry(.19,.047,6,16),zinc);wheel.rotation.y=Math.PI/2;wheel.position.set(side*.38,-.43,.45);moving.add(wheel);sheaves.push(wheel);
    detailTube(moving,[[side*.44,-.2,.45],[side*.44,-.52,.45]],.029,steel,3);
  }
  // Power festoon and hydraulic/service hoses remain outside the trolley rail.
  for(let z=layout.zMin;z<layout.legZ-3;z+=3.6)detailTube(fixed,[[layout.x+.82,10.65,z],[layout.x+.83,9.76,z+1.8],[layout.x+.82,10.65,z+3.6]],.025,black,9);
  const forged=new T.Mesh(new T.TorusGeometry(.135,.038,7,22,Math.PI*1.55),zinc);forged.rotation.z=-.42;forged.position.set(0,-.04,0);hook.add(forged);
  box(hook,enamel,0,.23,0,.24,.17,.23,.035);
  batchHouse(fixed);batchHouse(rotor);
  registerVehicleDetail(root,[fixed]);
  let lastHoist=hook.position.y,lastTrolley=carriage.position.z;
  registerVehicleRealism(root,()=>{
    rotor.rotation.x+=(hook.position.y-lastHoist)/.26;
    for(const sheave of sheaves)sheave.rotation.x+=(carriage.position.z-lastTrolley)/.19;
    lastHoist=hook.position.y;lastTrolley=carriage.position.z;
  });
}
