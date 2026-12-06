/**
 * Constructs trucks and trailers around local axles, the cargo bed and hitch. Callers rotate wheel pivots and update brake and reverse lights.
 * Referenced by: relief.ts.
 */
import {batchHouse} from './riverArt';
import {cargoGateFinish} from './riverFleetFinish';
import { batchVehicleShell, detailTube, installTruckDetails } from './vehicleRealism';
import { detailedMaterial, weatheredPanel } from './vehicleSurfaces';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Detailed relief truck. Local space: forward is -Z, up is +Y, ground contact at y = 0.
 * Cab spans z -2.65..-0.85, flatbed z -0.55..4.7 (deck top y ≈ 1.52) so existing cargo anchors still fit.
 */
export interface TruckRig {
  root: THREE.Group;
  frontPivots: THREE.Group[]; // rotate .y to steer
  spinners: THREE.Object3D[]; // rotate .x to roll
  spinnersRear: THREE.Object3D[];
  thirdAxle: THREE.Group;
  flatbed: THREE.Group; // deck, headboard, side boards, tail lights (hidden when a trailer is hitched)
  fifthWheel: THREE.Group;
  brakeMat: THREE.MeshStandardMaterial;
  reverseMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  headLights: THREE.SpotLight[];
  setHeadlights(on: boolean): void;
  setBrake(on: boolean): void;
  setReverse(on: boolean): void;
}

const rb = (w: number, h: number, d: number, r = 0.04, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, r);

export function tyreGeometry(radius: number, width: number) {
  // Lathe profile (r, y): rounded sidewalls with a flatter tread. Axis = Y, rotated to X afterwards.
  const hw = width / 2,
    rim = radius * 0.58;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rim, -hw * 0.92),
    new THREE.Vector2(radius * 0.86, -hw),
    new THREE.Vector2(radius * 0.97, -hw * 0.78),
    new THREE.Vector2(radius, -hw * 0.45),
    new THREE.Vector2(radius, hw * 0.45),
    new THREE.Vector2(radius * 0.97, hw * 0.78),
    new THREE.Vector2(radius * 0.86, hw),
    new THREE.Vector2(rim, hw * 0.92),
  ];
  const g = new THREE.LatheGeometry(pts, 28);
  g.rotateZ(Math.PI / 2);
  return g;
}

export function createTruck(longBed = false): TruckRig {
  const root = new THREE.Group();
  root.name = 'ReliefTruck';

  const paint = weatheredPanel(0xd7ad42, 2);
  const paintDark = weatheredPanel(0x205590, 3);
  const steel = detailedMaterial(0x2f3a3f, 'metal', .62, .55);
  const chrome = detailedMaterial(0xb9c4c2, 'metal', .24, .9);
  const rubber = detailedMaterial(0x1c1e20, 'rubber', .92, 0);
  const glass = new THREE.MeshPhysicalMaterial({
    transparent:true,opacity:.30,depthWrite:false,color: 0x9db3b5,
    roughness: 0.06,
    metalness: 0.1,
    transmission: 0,
    clearcoat: 1,
    side: THREE.DoubleSide,
  });
  const wood = detailedMaterial(0x8b6a45, 'deck', .82, 0);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff2cf,
    emissive: 0xffe2a0,
    emissiveIntensity: 0.15,
    roughness: 0.2,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x8e1b14,
    emissive: 0xff1a0a,
    emissiveIntensity: 0.12,
    roughness: 0.3,
  });
  const reverseMat = new THREE.MeshStandardMaterial({
    color: 0xcfd8dc,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xc27a12,
    emissive: 0xff9a1a,
    emissiveIntensity: 0.1,
    roughness: 0.3,
  });

  const add = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    parent: THREE.Object3D = root,
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // --- chassis ---------------------------------------------------------------------------------
  for (const s of [-1, 1]) add(rb(0.16, 0.22, 7.3, 0.03), steel, s * 0.72, 0.98, 1.1);
  for (const z of [-2.3, -0.4, 1.2, 3.0, 4.6]) add(rb(1.6, 0.12, 0.18, 0.02), steel, 0, 0.96, z);
  add(rb(0.5, 0.5, 1.2, 0.08), steel, -0.95, 0.72, 0.35); // fuel tank
  add(new THREE.CylinderGeometry(0.06, 0.06, 1.7, 10), chrome, 1.12, 1.9, -0.82); // exhaust stack
  add(rb(2.5, 0.28, 0.42, 0.06), paintDark, 0, 0.72, -2.78); // front bumper
  add(rb(0.9, 0.2, 0.06, 0.02), chrome, 0, 0.74, -3.0); // bumper plate

  // --- cab ---------------------------------------------------------------------------------------
  const w = 2.3;
  const prof = new THREE.Shape();
  const P: [number, number][] = [
    [-2.65, 1.05],
    [-2.65, 2.2],
    [-2.5, 2.44],
    [-1.95, 2.48],
    [-0.85, 2.48],
    [-0.85, 1.05],
  ];
  prof.moveTo(P[0][0], P[0][1]);
  for (const p of P.slice(1)) prof.lineTo(p[0], p[1]);
  prof.closePath();
  const cabGeo = new THREE.ExtrudeGeometry(prof, {
    depth: w,
    bevelEnabled: true,
    bevelSize: 0.06,
    bevelThickness: 0.06,
    bevelSegments: 3,
  });
  cabGeo.rotateY(-Math.PI / 2);
  cabGeo.translate(w / 2, 0, 0);
  add(cabGeo, paint, 0, 0, 0);
  // wheel-arch cut-in look: dark fender lips + inner wells
  const wheelZ = longBed ? [-1.72, 5.35, 6.85] : [-1.72, 1.65, 3.18];
  const frontPivots: THREE.Group[] = [],
    spinners: THREE.Object3D[] = [],
    spinnersRear: THREE.Object3D[] = [];
  const thirdAxle = new THREE.Group();
  root.add(thirdAxle);

  // The upper cabin is hollow so the driver is visible through both panes.
  add(rb(2.34,.11,.89,.04),paint,0,3.33,-1.33);
  add(rb(2.24,.84,.08,.025),paint,0,2.89,-.89);
  for(const side of [-1,1]){
    add(rb(.075,.99,.09,.015),rubber,side*1.09,2.88,-1.73).rotation.x=.487;
    add(rb(.085,.86,.085,.015),paint,side*1.09,2.89,-.96);
  }
  add(rb(2.12,.12,.34,.025),rubber,0,2.48,-1.82);
  const steering = new THREE.Group();steering.name='Animated cab steering wheel';steering.position.set(.52,2.54,-1.69);steering.rotation.x=-.6;root.add(steering);
  add(new THREE.TorusGeometry(.19,.022,8,24),rubber,0,0,0,steering);
  for(let i=0;i<3;i++){
    const spoke=add(rb(.018,.15,.018,.006),chrome,Math.sin(i*Math.PI*2/3)*.08,Math.cos(i*Math.PI*2/3)*.08,0,steering);
    spoke.rotation.z=-i*Math.PI*2/3;
  }
  add(new THREE.CylinderGeometry(.047,.047,.027,12),rubber,0,0,.005,steering).rotation.x=Math.PI/2;
  // windshield
  const ws = add(new THREE.BoxGeometry(2.05, 0.98, 0.03), glass, 0, 2.88, -1.73);
  ws.rotation.x = 0.487;
  ws.position.z -= 0.02 * 0.884;
  ws.position.y += 0.02 * 0.468;
  // side glass (explicit trapezoids)
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + 0.075);
    const v = new Float32Array([x, 2.52, -1.9, x, 3.22, -1.5, x, 3.26, -1.02, x, 2.52, -1.02]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(v, 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    add(g, glass, 0, 0, 0);
    add(rb(0.05, 0.05, 0.9, 0.01), chrome, x + s * 0.01, 2.5, -1.46); // window sill
    add(rb(0.1, 0.12, 0.62, 0.03), paintDark, s * (w / 2 + 0.12), 1.72, -1.75); // door handle recess block (subtle)
    // mirrors with stays
    add(rb(0.12, 0.38, 0.22, 0.04), steel, s * 1.55, 2.62, -2.05);
    const stay = add(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6), chrome, s * 1.33, 2.62, -2.05);
    stay.rotation.z = Math.PI / 2;
    // headlight, indicator
    add(rb(0.44, 0.26, 0.1, 0.05), headMat, s * 0.82, 1.78, -2.7);
    add(rb(0.2, 0.12, 0.08, 0.03), amberMat, s * 1.05, 1.5, -2.69);
    // grille slats
  }
  add(rb(1.2, 0.62, 0.06, 0.03), steel, 0, 1.72, -2.7);
  for (let i = 0; i < 6; i++) add(rb(1.12, 0.035, 0.05, 0.01), chrome, 0, 1.5 + i * 0.09, -2.74);
  add(rb(0.5, 0.12, 0.04, 0.02), chrome, 0, 2.08, -2.69); // badge bar
  add(rb(2.0, 0.07, 0.02, 0.01), rubber, 0, 2.44, -2.67); // plate/visor line
  add(rb(2.45, 0.12, 0.8, 0.04), paintDark, 0, 3.38, -1.3).scale.y = 0.55; // sun visor/roof cap
  // Pressed bonnet shoulders catch oblique light instead of reading as a flat block.
  for(const side of [-1,1]){
    const shoulder=add(rb(.38,.065,.51,.031,3),paint,side*.73,2.485,-2.23);
    shoulder.rotation.x=.025;
    for(let i=0;i<4;i++)add(rb(.024,.015,.19,.004),steel,side*(.49+i*.07),2.527,-2.16);
  }
  // number plate (bengali-style plate colour)
  add(
    rb(0.62, 0.2, 0.03, 0.01),
    new THREE.MeshStandardMaterial({ color: 0xf2e8c5, roughness: 0.6 }),
    0,
    0.95,
    -3.03,
  );
  // Enamel sign and hand-lined nose panel share the bonnet rather than floating above it.
  const board=document.createElement('canvas');board.width=768;board.height=96;
  const brush=board.getContext('2d')!;
  brush.fillStyle='#155456';brush.fillRect(0,0,768,96);
  brush.strokeStyle='#e8c77c';brush.lineWidth=5;brush.strokeRect(5,5,758,86);
  brush.fillStyle='#fff3cd';brush.textAlign='center';brush.font='bold 57px sans-serif';
  brush.fillText('বাংলাদেশ বন্যা ত্রাণ',384,67,690);
  const signTexture=new THREE.CanvasTexture(board);signTexture.colorSpace=THREE.SRGBColorSpace;
  add(new THREE.PlaneGeometry(1.93,.24),new THREE.MeshStandardMaterial({map:signTexture,roughness:.38}),0,2.20,-2.715).rotation.y=Math.PI;
  for(const side of [-1,1]){
    add(rb(.55,.35,.09,.045),rubber,side*.83,1.78,-2.68);
    for(const offset of [-.12,.12]){
      const lamp=add(new THREE.CylinderGeometry(.104,.094,.08,18),headMat,side*.83+offset,1.78,-2.75);
      lamp.rotation.x=Math.PI/2;
    }
    add(rb(.29,.06,.12,.02),chrome,side*.83,1.56,-2.70);
  }
  // cab steps
  for (const s of [-1, 1]) add(rb(0.12, 0.05, 0.5, 0.01), chrome, s * 1.24, 0.78, -1.3);

  // Wiper arms follow the lower windshield and the amber clearance lamps mark cab width.
  const wipers:THREE.Group[]=[];
  for(const side of [-1,1]){
    const wiper=new THREE.Group();wiper.name='Sweeping windshield wiper';wiper.position.set(side*.51,2.49,-2.015);wiper.rotation.set(.487,0,1.1);root.add(wiper);wipers.push(wiper);
    add(rb(.025,.54,.023,.008),steel,0,.27,0,wiper);
    add(rb(.035,.33,.026,.007),rubber,.012,.50,-.018,wiper);
    batchHouse(wiper);
    add(rb(.22,.085,.16,.03),amberMat,side*.94,3.44,-1.48);
  }
  // --- flatbed -----------------------------------------------------------------------------------
  const flatbed = new THREE.Group();
  root.add(flatbed);
  const fifthWheel = new THREE.Group();
  root.add(fifthWheel);
  fifthWheel.visible = false;
  add(rb(1.5, 0.12, 1.5, 0.05), steel, 0, 1.3, 3.9, fifthWheel);
  add(new THREE.CylinderGeometry(0.12, 0.12, 0.22, 12), chrome, 0, 1.42, 4.9, fifthWheel);
  add(rb(2.5, 0.2, 5.3, 0.04), wood, 0, 1.42, 2.075, flatbed);
  add(rb(2.46, 1.05, 0.12, 0.04), paintDark, 0, 2.0, -0.55, flatbed); // headboard
  for (const s of [-1, 1]) {
    add(rb(0.1, 0.55, 5.3, 0.03), paintDark, s * 1.22, 1.78, 2.075, flatbed); // side boards
    for (let z = -0.4; z <= 4.6; z += 1.25) add(rb(0.1, 0.78, 0.1, 0.02), steel, s * 1.22, 1.9, z, flatbed); // stake posts
    for (let z = 0.2; z <= 4.4; z += 1.05)
      add(new THREE.TorusGeometry(0.05, 0.015, 5, 10), chrome, s * 1.29, 1.55, z, flatbed).rotation.y =
        Math.PI / 2; // tie-down rings
  }
  add(rb(2.5, 0.5, 0.1, 0.03), paintDark, 0, 1.68, 4.72, flatbed); // tail board
  const enamel=cargoGateFinish();
  for(const side of [-1,1]){
    const gate=add(new THREE.PlaneGeometry(5.18,.52),enamel,side*1.276,1.78,2.075,flatbed);gate.rotation.y=side*Math.PI/2;
    for(const y of [2.27,2.56])add(new THREE.BoxGeometry(.06,.055,5.2),paintDark,side*1.22,y,2.075,flatbed);
  }
  for (const s of [-1, 1]) {
    add(rb(0.28, 0.14, 0.06, 0.03), brakeMat, s * 0.98, 1.55, 4.8, flatbed);
    add(rb(0.16, 0.12, 0.06, 0.03), reverseMat, s * 0.7, 1.55, 4.8, flatbed);
    add(rb(0.6, 0.34, 0.04, 0.02), rubber, s * 0.96, 0.62, 4.45); // mudflap
  }

  // --- axles, springs, wheels --------------------------------------------------------------------
  const R = 0.56;
  wheelZ.forEach((z, i) => {
    const parent = i === 2 ? thirdAxle : root;
    const axle = add(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 10), steel, 0, 0.57, z, parent);
    axle.rotation.z = Math.PI / 2;
    if (i === 1 || i === 2)
      add(new THREE.SphereGeometry(0.22, 12, 8), steel, 0, 0.58, z, parent).scale.set(1.3, 0.9, 1); // differential
    for (const s of [-1, 1]) {
      add(rb(0.12, 0.07, 1.25, 0.02), steel, s * 0.72, 0.9, z, parent); // leaf spring pack
      add(rb(0.1, 0.05, 1.0, 0.02), steel, s * 0.72, 0.84, z, parent);
      const pivot = new THREE.Group();
      pivot.position.set(s * 1.17, 0.57, z);
      parent.add(pivot);
      const spin = new THREE.Group();
      pivot.add(spin);
      const tyre = new THREE.Mesh(tyreGeometry(R, 0.4), rubber);
      tyre.castShadow = true;
      spin.add(tyre);
      const rimMesh = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.6, R * 0.6, 0.36, 18), steel);
      rimMesh.rotation.z = Math.PI / 2;
      spin.add(rimMesh);
      const rimLip=new THREE.Mesh(new THREE.TorusGeometry(.310,.027,7,28),chrome);rimLip.rotation.y=Math.PI/2;rimLip.position.x=s*.196;spin.add(rimLip);
      const dish=new THREE.Mesh(new THREE.CylinderGeometry(.275,.245,.026,24),chrome);dish.rotation.z=Math.PI/2;dish.position.x=s*.193;spin.add(dish);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 16), chrome);
      hub.rotation.z = Math.PI / 2;
      hub.position.x = s * 0.2;
      spin.add(hub);
      for (let k = 0; k < 8; k++) {
        // lug nuts: visible rotation cue
        const a = (k / 8) * Math.PI * 2;
        const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.05, 6), chrome);
        nut.rotation.z = Math.PI / 2;
        nut.position.set(s * 0.21, Math.sin(a) * 0.14, Math.cos(a) * 0.14);
        spin.add(nut);
      }
      for (let k = 0; k < 26; k++) for(const treadSide of [-1,1]) {
        // Staggered shoulder/tread blocks, baked into each rotating wheel batch.
        const a = ((k + (treadSide>0?.35:0)) / 26) * Math.PI * 2;
        const lug = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.027, 0.073), rubber);
        lug.position.set(treadSide*.095, Math.sin(a) * (R + 0.008), Math.cos(a) * (R + 0.008));
        lug.rotation.x = -a + Math.PI / 2;
        lug.rotation.y=treadSide*.18;
        spin.add(lug);
      }
      const sidewall = new THREE.Mesh(new THREE.TorusGeometry(.455,.009,5,28),rubber);sidewall.rotation.y=Math.PI/2;sidewall.position.x=s*.204;spin.add(sidewall);
      for(let k=0;k<6;k++){
        const a=k*Math.PI/3;
        const vent=new THREE.Mesh(new THREE.CylinderGeometry(.039,.039,.012,10),rubber);vent.rotation.z=Math.PI/2;vent.position.set(s*.211,Math.sin(a)*.237,Math.cos(a)*.237);spin.add(vent);
      }
      batchHouse(spin);
      spinners.push(spin);
      if (i === 0) frontPivots.push(pivot);
      else spinnersRear.push(spin);
      // wheel arch lip
      const arch = new THREE.Mesh(new THREE.TorusGeometry(R + 0.12, 0.045, 6, 22, Math.PI), paintDark);
      arch.rotation.y = Math.PI / 2;
      arch.position.set(s * 1.17, 0.57, z);
      parent.add(arch);
      if (i === 0) {
        const well = new THREE.Mesh(
          new THREE.CylinderGeometry(R + 0.1, R + 0.1, 0.44, 18, 1, true, -Math.PI / 2, Math.PI),
          rubber,
        );
        well.rotation.z = Math.PI / 2;
        well.position.set(s * 1.17, 0.57, z);
        well.rotation.x = 0;
        parent.add(well);
      }
    }
  });
  thirdAxle.visible = false;

  // --- lights ------------------------------------------------------------------------------------
  const headLights: THREE.SpotLight[] = [];
  for (const s of [-1, 1]) {
    const sl = new THREE.SpotLight(0xffe7b8, 0, 55, 0.5, 0.55, 1.6);
    sl.position.set(s * 0.82, 1.78, -2.75);
    sl.target.position.set(s * 0.6, 0.6, -22);
    root.add(sl, sl.target);
    headLights.push(sl);
  }

  installTruckDetails(root,flatbed,wipers,steering,longBed);
  batchVehicleShell(root);
  batchVehicleShell(thirdAxle);

  return {
    root,
    frontPivots,
    spinners,
    spinnersRear,
    thirdAxle,
    flatbed,
    fifthWheel,
    brakeMat,
    reverseMat,
    headMat,
    headLights,
    setHeadlights(on) {
      headMat.emissiveIntensity = on ? 3.2 : 0.15;
      for (const l of headLights) l.intensity = on ? 120 : 0;
    },
    setBrake(on) {
      brakeMat.emissiveIntensity = on ? 3.0 : 0.12;
    },
    setReverse(on) {
      reverseMat.emissiveIntensity = on ? 2.2 : 0;
    },
  };
}

/**
 * Low-bed boat trailer. Local space origin = centre of the tandem axles; forward (-Z) points to the hitch.
 * Deck top is at y = 1.05. Spinners roll with distance; brake/reverse materials are shared with the truck.
 */
export interface TrailerRig {
  root: THREE.Group;
  spinners: THREE.Object3D[];
  deckTop: number;
  lashings: THREE.Group;
  legs: THREE.Group;
}
export function createTrailer(brakeMat: THREE.Material, reverseMat: THREE.Material): TrailerRig {
  const root = new THREE.Group();
  root.name = 'LowBedTrailer';
  const steel = detailedMaterial(0x2c363a,'metal',.6,.55);
  const paint = weatheredPanel(0x1f6b57,6);
  const wood = detailedMaterial(0x8b6a45,'deck',.85,0);
  const rubber = detailedMaterial(0x1c1e20,'rubber',.92,0);
  const chrome = detailedMaterial(0xb9c4c2,'metal',.25,.9);
  const amber = new THREE.MeshStandardMaterial({
    color: 0xc27a12,
    emissive: 0xff9a1a,
    emissiveIntensity: 0.12,
  });
  const add = (
    g: THREE.BufferGeometry,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
    p: THREE.Object3D = root,
  ) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    p.add(o);
    return o;
  };
  for (const s of [-1, 1]) add(rb(0.2, 0.3, 10.8, 0.03), steel, s * 1.1, 0.82, -0.55); // main beams
  for (let z = -5.4; z <= 4.2; z += 1.2) add(rb(2.3, 0.14, 0.16, 0.02), steel, 0, 0.84, z); // cross members
  add(rb(3.0, 0.12, 9.8, 0.03), wood, 0, 0.99, -0.3); // deck planks
  for (const s of [-1, 1]) {
    add(rb(0.12, 0.34, 9.8, 0.03), paint, s * 1.5, 1.16, -0.3);
  } // side curbs
  // draw bar (A-frame) to the hitch eye at z = -6.4
  for (const s of [-1, 1]) {
    const bar = add(rb(0.14, 0.14, 2.2, 0.03), steel, s * 0.45, 0.88, -5.6);
    bar.rotation.y = -s * 0.2;
  }
  add(new THREE.TorusGeometry(0.17, 0.045, 8, 16), chrome, 0, 0.88, -6.42).rotation.x = Math.PI / 2;
  // bunks for the boat
  for (const z of [-2.6, -0.5, 1.6])
    for (const s of [-1, 1]) {
      const b = add(
        rb(0.35, 0.28, 1.1, 0.06),
        new THREE.MeshStandardMaterial({ color: 0x3b2f27, roughness: 1 }),
        s * 0.8,
        1.2,
        z,
      );
      b.rotation.z = s * 0.18;
    }
  // tandem axles with dual wheels (they roll and share the brake lights)
  const spinners: THREE.Object3D[] = [];
  for (const az of [-0.55, 0.55]) {
    const axle = add(new THREE.CylinderGeometry(0.07, 0.07, 2.7, 10), steel, 0, 0.5, az);
    axle.rotation.z = Math.PI / 2;
    for (const s of [-1, 1])
      for (const dual of [0, 1]) {
        const spin = new THREE.Group();
        spin.position.set(s * (1.28 + dual * 0.42), 0.5, az);
        root.add(spin);
        const tyre = new THREE.Mesh(tyreGeometry(0.5, 0.36), rubber);
        tyre.castShadow = true;
        spin.add(tyre);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 14), chrome);
        hub.rotation.z = Math.PI / 2;
        hub.position.x = s * 0.18;
        spin.add(hub);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 6), chrome);
          nut.rotation.z = Math.PI / 2;
          nut.position.set(s * 0.19, Math.sin(a) * 0.1, Math.cos(a) * 0.1);
          spin.add(nut);
        }
        batchHouse(spin);
      spinners.push(spin);
      }
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.1, 0.07, 1.2), paint, s * 1.52, 1.08, az); // fenders
  }
  // lights
  for (const s of [-1, 1]) {
    add(rb(0.3, 0.16, 0.06, 0.03), brakeMat, s * 1.25, 0.95, 4.5);
    add(rb(0.16, 0.12, 0.06, 0.03), reverseMat, s * 0.95, 0.95, 4.5);
    add(rb(0.12, 0.08, 0.06, 0.02), amber, s * 1.5, 1.0, -5.0);
    add(rb(0.65, 0.4, 0.04, 0.02), rubber, s * 1.1, 0.62, 4.0); // mud flaps
  }
  // landing legs (retracted while hitched)
  const legs = new THREE.Group();
  root.add(legs);
  for (const s of [-1, 1]) add(rb(0.14, 0.7, 0.14, 0.02), steel, s * 0.9, 0.55, -4.8, legs);
  // lashing straps over the load (hidden when the load is released)
  const lashings = new THREE.Group();
  root.add(lashings);
  const strapMat = new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.7 });
  for (const z of [-1.4, 0.6]) {
    const strap = add(rb(3.1, 0.04, 0.12, 0.01), strapMat, 0, 2.05, z, lashings);
    strap.scale.set(1, 1, 1);
    for (const s of [-1, 1]) {
      add(rb(0.04, 1.0, 0.12, 0.01), strapMat, s * 1.5, 1.55, z, lashings);
      add(rb(.07,.17,.16,.015),chrome,s*1.54,1.30,z,lashings);
      add(rb(.08,.035,.13,.01),steel,s*1.59,1.29,z,lashings);
    }
  }
  for(const side of [-1,1]){
    detailTube(root,[[side*.18,.93,-6.25],[side*.30,.65,-5.65],[side*.50,.90,-5.05]],.026,steel,12);
    add(rb(.35,.05,.38,.015),steel,side*.9,.18,-4.8,legs);
    detailTube(root,[[side*1.12,.9,-.8],[side*1.30,.51,-.55]],.052,chrome,4);
    for(let z=-4.4;z<4.3;z+=1.15){
      const ring=add(new THREE.TorusGeometry(.066,.015,5,12),chrome,side*1.56,1.13,z);ring.rotation.y=Math.PI/2;
    }
  }
  batchHouse(lashings);batchHouse(legs);batchVehicleShell(root);
  return { root, spinners, deckTop: 1.05, lashings, legs };
}
