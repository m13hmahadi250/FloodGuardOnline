/**
 * Constructs village buildings, boats, people and materials from geometry. Named pivots let callers animate posture, arms and mechanical parts.
 * Referenced by: ghat.ts, npcSystem.ts, relief.ts, sceneManager.ts.
 */
import { batchHouse, buildHull, tropicalGrove } from './riverArt';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as THREE from 'three';
import { createHuman, poseHuman } from './humanFigure';
import { BreakablePropDef, HouseDefinition } from '../types/game';
import {
  BambooWalkwayDef,
  CANAL_BRIDGE_CONFIG,
  DebrisDef,
  LAND_ISLANDS,
  MEDICAL_DEPOT_CONFIG,
  SHELTER_CONFIG,
  TreePlacement,
} from '../world/mapData';
import { LoadedPbrMaterialMaps } from './assetPipeline';

// Deterministic surface grain is authored locally; no fetched textures or
// per-house random variation can change the collision/layout survey.
function surfaceRandom(seed:number){return()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);}
function corrugatedShading(material:THREE.MeshStandardMaterial){
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      #ifdef USE_MAP
        float ribPhase=vMapUv.x*134.04;
        float ribDetail=1.-smoothstep(.32,2.1,fwidth(ribPhase));
        vec3 dp1=dFdx(-vViewPosition),dp2=dFdy(-vViewPosition);
        vec2 du1=dFdx(vMapUv),du2=dFdy(vMapUv);
        vec3 ribTangent=normalize(dp1*du2.y-dp2*du1.y+vec3(.00001));
        normal=normalize(normal+ribTangent*sin(ribPhase)*.22*ribDetail);
      #endif`);
  };
  material.customProgramCacheKey=()=> 'FloodGuard-corrugated-metal-v2';
}

/**
 * Generates a realistic weathered corrugated tin roof texture (টিনের চাল)
 * with galvanized metal ribs and reddish-brown rust patches matching the reference image.
 */
export function createCorrugatedTinTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#b4bec8';
  ctx.fillRect(0, 0, 512, 512);

  // Corrugation ribs
  for (let x = 0; x < 512; x += 12) {
    const grad = ctx.createLinearGradient(x, 0, x + 12, 0);
    grad.addColorStop(0, '#7d8792');
    grad.addColorStop(0.45, '#dce3ea');
    grad.addColorStop(0.85, '#6c7680');
    grad.addColorStop(1, '#7d8792');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 12, 512);
  }

  // Authentic weathered rust streaks & patches (matching reference tin roofs)
  const rustPatches = [
    [40, 20, 95, 220],
    [180, 0, 110, 310],
    [340, 60, 130, 260],
    [90, 280, 140, 210],
    [290, 310, 160, 190],
  ];
  for (const [rx, ry, rw, rh] of rustPatches) {
    const rGrad = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
    rGrad.addColorStop(0, 'rgba(138, 58, 34, 0.0)');
    rGrad.addColorStop(0.3, 'rgba(146, 62, 36, 0.72)');
    rGrad.addColorStop(0.7, 'rgba(118, 46, 26, 0.65)');
    rGrad.addColorStop(1, 'rgba(138, 58, 34, 0.0)');
    ctx.fillStyle = rGrad;
    ctx.fillRect(rx, ry, rw, rh);
  }

  // Horizontal overlapping sheet seams
  ctx.strokeStyle = 'rgba(45, 35, 30, 0.45)';
  ctx.lineWidth = 3;
  for (const y of [170, 340]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const random=surfaceRandom(617);
  // Speckled oxidation breaks up the broad streaks. Galvanised fixing heads
  // follow each overlap, with narrow vertical drips below the older screws.
  for(let i=0;i<5300;i++){
    const x=random()*512,y=random()*512,r=.25+random()*1.15;
    ctx.fillStyle=i%4?'rgba(55,47,35,.10)':'rgba(228,231,213,.20)';
    ctx.fillRect(x,y,r,r*(1+random()*2));
  }
  for(const y of [12,174,344,499])for(let x=17;x<512;x+=36){
    ctx.fillStyle='rgba(51,54,49,.65)';ctx.beginPath();ctx.ellipse(x,y,2.2,1.6,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='rgba(214,217,199,.82)';ctx.fillRect(x-.6,y-.8,1.8,.9);
    ctx.fillStyle='rgba(103,59,31,.24)';ctx.fillRect(x-.5,y+2,1,5+random()*18);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates a warm diagonal woven bamboo mat texture (বাঁশের চাটাই / বেড়া)
 * matching the left foreground house wall in the reference image.
 */
export function createBambooWeaveTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c89d66';
  ctx.fillRect(0, 0, 256, 256);

  const step = 16;
  for (let y = -256; y < 512; y += step) {
    ctx.strokeStyle = (y / step) % 2 === 0 ? '#d8b17a' : '#ad814c';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 256);
    ctx.stroke();

    ctx.strokeStyle = (y / step) % 2 === 0 ? '#b58952' : '#e0bc87';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(256, y);
    ctx.lineTo(0, y + 256);
    ctx.stroke();
  }

  // Subtle wood framing border
  ctx.strokeStyle = '#7c5832';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);
  const random=surfaceRandom(1081);
  for(let i=0;i<1300;i++){
    const x=random()*256,y=random()*256;
    ctx.strokeStyle=i%2?'rgba(78,61,31,.13)':'rgba(251,230,175,.20)';
    ctx.lineWidth=.5;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+5+random()*15,y+5+random()*15);ctx.stroke();
  }
  const damp=ctx.createLinearGradient(0,150,0,256);damp.addColorStop(0,'rgba(45,65,35,0)');damp.addColorStop(1,'rgba(45,65,35,.40)');
  ctx.fillStyle=damp;ctx.fillRect(0,150,256,106);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates a weathered mud/cement plaster wall texture with damp flood-line shading.
 */
export function createPlasterWallTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#c6baa9');
  grad.addColorStop(0.75, '#b5a795');
  grad.addColorStop(1, '#8c7f70');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical framing lines
  ctx.strokeStyle = 'rgba(90, 75, 60, 0.25)';
  ctx.lineWidth = 3;
  for (let x = 64; x < 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  const random=surfaceRandom(25319);
  for(let i=0;i<8000;i++){
    ctx.fillStyle=i%3?'rgba(75,66,46,.075)':'rgba(255,249,213,.14)';
    ctx.fillRect(random()*256,random()*256,.4+random()*1.3,.4+random()*1.8);
  }
  ctx.fillStyle='rgba(57,74,44,.23)';ctx.beginPath();ctx.moveTo(0,256);
  for(let x=0;x<=256;x+=4)ctx.lineTo(x,211+6*Math.sin(x*.07)+3*Math.sin(x*.29));
  ctx.lineTo(256,256);ctx.fill();
  for(let crack=0;crack<7;crack++){
    let x=15+random()*226,y=12+random()*125;
    ctx.strokeStyle='rgba(76,66,51,.26)';ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(x,y);
    for(let n=0;n<7;n++){x+=(random()-.5)*11;y+=5+random()*8;ctx.lineTo(x,y);}ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates a School Shelter Signboard matching "SCHOOL (SHELTER)" in the reference image.
 */
export function createSchoolSignTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  // Cream signboard background with green border
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(0, 0, 512, 192);

  ctx.strokeStyle = '#3f6212';
  ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, 496, 176);

  ctx.fillStyle = '#1e293b';
  ctx.font = '800 54px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('শাপলা বিদ্যালয়', 256, 65, 456);

  ctx.font = '700 42px "Outfit", sans-serif';
  ctx.fillText('SCHOOL SHELTER', 256, 131, 456);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates a 3D Billboard Sprite matching the floating icons in the reference image:
 * - 'villagers': Green rounded-square speech bubble with white two-person icon
 * - 'priority': Amber/Orange rounded-square speech bubble with white two-person + alert icon
 * - 'medical_needed': Red-orange speech bubble with white medical cross + person icon
 * - 'shelter': Green circle with white house icon and pointer triangle
 * - 'clinic': Blue-green circle with white Red Cross icon
 */
export function createFloatingMarkerSprite(
  kind: 'villagers' | 'priority' | 'medical_needed' | 'shelter' | 'clinic',
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 256);

  if (kind === 'shelter' || kind === 'clinic') {
    const bgColor = kind === 'shelter' ? '#22c55e' : '#0ea5e9';
    // Outer soft glow
    const glow = ctx.createRadialGradient(128, 110, 40, 128, 110, 108);
    glow.addColorStop(0, bgColor);
    glow.addColorStop(1, 'rgba(34, 197, 94, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(128, 110, 105, 0, Math.PI * 2);
    ctx.fill();

    // Pointer triangle at bottom
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(98, 175);
    ctx.lineTo(158, 175);
    ctx.lineTo(128, 228);
    ctx.closePath();
    ctx.fill();

    // Main Circle
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(128, 108, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    if (kind === 'shelter') {
      // White House Icon inside circle (matches reference School Shelter icon!)
      ctx.beginPath();
      ctx.moveTo(128, 56);
      ctx.lineTo(78, 102);
      ctx.lineTo(94, 102);
      ctx.lineTo(94, 148);
      ctx.lineTo(162, 148);
      ctx.lineTo(162, 102);
      ctx.lineTo(178, 102);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = bgColor;
      ctx.fillRect(116, 116, 24, 32);
    } else {
      // Medical Cross Icon
      ctx.fillRect(114, 68, 28, 80);
      ctx.fillRect(88, 94, 80, 28);
    }
  } else {
    // Rounded-square speech bubble (matches green villager marker in reference!)
    const bgColor = kind === 'medical_needed' ? '#ef4444' : kind === 'priority' ? '#f59e0b' : '#2e9e44';

    // Pointer triangle
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.moveTo(104, 168);
    ctx.lineTo(152, 168);
    ctx.lineTo(128, 206);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Rounded Rectangle Box
    const rx = 44,
      ry = 44,
      rw = 168,
      rh = 128,
      rad = 28;
    ctx.beginPath();
    ctx.moveTo(rx + rad, ry);
    ctx.lineTo(rx + rw - rad, ry);
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
    ctx.lineTo(rx + rw, ry + rh - rad);
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
    ctx.lineTo(rx + rad, ry + rh);
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
    ctx.lineTo(rx, ry + rad);
    ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
    ctx.closePath();
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Two-Person Silhouette Icon in White
    ctx.fillStyle = '#ffffff';
    if (kind === 'medical_needed') {
      // Cross + Person
      ctx.fillRect(114, 68, 28, 80);
      ctx.fillRect(88, 94, 80, 28);
    } else {
      // Left Person
      ctx.beginPath();
      ctx.arc(104, 88, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(104, 142, 28, Math.PI, 0);
      ctx.fill();

      // Right Person
      ctx.beginPath();
      ctx.arc(154, 92, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(154, 142, 24, Math.PI, 0);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.layers.set(1);
  const scale = kind === 'shelter' ? 4.4 : 2.95;
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(6, 22, 30, 0.58)');
  grad.addColorStop(0.6, 'rgba(6, 22, 30, 0.24)');
  grad.addColorStop(1, 'rgba(6, 22, 30, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  return new THREE.CanvasTexture(canvas);
}

/**
 * Rebuilt Orange Rescue Motorboat matching the attached reference image:
 * - Hollow open-top hull with flared orange sidewalls & white waterline stripe
 * - Wooden planked interior floor & cross-benches
 * - Starboard steering console with black steering wheel
 * - Seated driver in orange cap & life jacket with black webbing straps
 * - Grey stern outboard motor + rotating propeller
 * - Visible Medical Supply Crate on Seat #0 when carrying medical cargo
 */
export function createRescueBoatMesh(): {
  root: THREE.Group;
  propeller: THREE.Object3D;
  steeringWheel: THREE.Object3D;
  cargoCrateMesh: THREE.Group;
  seatAnchors: THREE.Vector3[];
} {
  const root = new THREE.Group();
  root.name = 'RescueBoat';

  const orangeHullMat = new THREE.MeshStandardMaterial({
    map: new THREE.TextureLoader().load('/assets/river/rescue-enamel.webp'),
    color: 0xffffff,
    roughness: 0.35,
    metalness: 0.08,
  });
  orangeHullMat.map!.colorSpace = THREE.SRGBColorSpace;
  const orangeRimMat = new THREE.MeshStandardMaterial({
    color: 0xf4802e,
    roughness: 0.32,
    metalness: 0.1,
  });
  const whiteStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.3,
  });
  const woodFloorMat = new THREE.MeshStandardMaterial({
    color: 0xa66b3c,
    roughness: 0.78,
  });
  woodFloorMat.userData.pbrRole = 'wood';
  const woodBenchMat = new THREE.MeshStandardMaterial({
    color: 0xbd7d48,
    roughness: 0.72,
  });
  woodBenchMat.userData.pbrRole = 'wood';
  const consoleGreyMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.48,
    metalness: 0.25,
  });
  const motorDarkGreyMat = new THREE.MeshStandardMaterial({
    color: 0x525b66,
    roughness: 0.42,
    metalness: 0.35,
  });
  const wheelBlackMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.35,
  });

  // 1. Hull Bottom Plate & Waterline Base
  const bottomShape = new THREE.Shape();
  bottomShape.moveTo(-1.12, 2.15);
  bottomShape.lineTo(1.12, 2.15);
  bottomShape.lineTo(1.18, -0.8);
  bottomShape.quadraticCurveTo(0.88, -2.15, 0, -2.75);
  bottomShape.quadraticCurveTo(-0.88, -2.15, -1.18, -0.8);
  bottomShape.closePath();

  // 2. Wooden Interior Floor Deck
  const floorGeo = new THREE.ExtrudeGeometry(bottomShape, {
    depth: 0.05,
    bevelEnabled: false,
  });
  floorGeo.rotateX(Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, woodFloorMat);
  floorMesh.scale.set(0.85, 1, 0.89);
  floorMesh.position.y = 0.28;
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  buildHull(root, orangeHullMat, wheelBlackMat, whiteStripeMat);
  const railMat = new THREE.MeshStandardMaterial({ color: 0xc5ccca, metalness: 0.82, roughness: 0.32 });
  for (const side of [-1, 1]) {
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.12, 0.75, 1.43),
      new THREE.Vector3(side * 1.11, 0.99, 1.34),
      new THREE.Vector3(side * 1.12, 1.0, 0.7),
      new THREE.Vector3(side * 1.16, 0.77, 0.56),
    ]);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(path, 18, 0.025, 7, false), railMat));
  }
  // 5. Interior Wooden Benches (Rear Passenger Bench, Driver Seat, Forward Bench)
  const rearBench = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.09, 0.56), woodBenchMat);
  rearBench.position.set(0, 0.46, 1.05);
  rearBench.castShadow = true;
  rearBench.receiveShadow = true;
  root.add(rearBench);

  const midBench = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.09, 0.52), woodBenchMat);
  midBench.position.set(0, 0.46, -0.15);
  midBench.castShadow = true;
  midBench.receiveShadow = true;
  root.add(midBench);

  const frontBench = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.09, 0.48), woodBenchMat);
  frontBench.position.set(0, 0.46, -1.15);
  frontBench.castShadow = true;
  root.add(frontBench);

  // 6. Starboard Steering Console & Black Steering Wheel (matches reference!)
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(0.38, 0.52, -0.68);

  const consoleBox = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.30, 0.37, 3, 0.07), consoleGreyMat);
  consoleBox.position.y = 0.38;
  consoleBox.castShadow = true;
  consoleGroup.add(consoleBox);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(.07, .10, .47, 12), consoleGreyMat);
  pedestal.position.set(0, .03, -.08);
  consoleGroup.add(pedestal);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.48, 0.26);
  steeringWheel.rotation.x = -0.45;

  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.032, 8, 18), wheelBlackMat);
  const spoke1 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 6), wheelBlackMat);
  const spoke2 = spoke1.clone();
  spoke2.rotation.z = Math.PI / 2;
  steeringWheel.add(wheelRim, spoke1, spoke2);
  consoleGroup.add(steeringWheel);
  root.add(consoleGroup);

  // 7. Seated Boat Driver in Orange Cap & Life Jacket with Black Straps
  const driver = createVillagerCharacterMesh(
    'lungi_shirt',
    0x1d4ed8,
    0x1e3a8a,
    true,
    true, // seated pose!
    true, // orange cap!
  );

  driver.position.set(0.38, 0.48, -0.15);
  driver.rotation.y = Math.PI; // Facing bow (-Z)
  root.add(driver);

  // 8. Stern Outboard Motor (Matches grey motor on stern in reference!)
  const motorGroup = new THREE.Group();
  motorGroup.position.set(0, 0.56, 2.22);

  const motorHead = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.62, 0.58, 4, 0.13), motorDarkGreyMat);
  motorHead.position.set(0, 0.26, 0.08);
  motorHead.castShadow = true;
  motorGroup.add(motorHead);

  const motorColumn = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.28), motorDarkGreyMat);
  motorColumn.position.set(0, -0.28, 0.08);
  motorGroup.add(motorColumn);

  const propeller = new THREE.Group();
  propeller.position.set(0, -0.54, 0.25);
  const bladeGeo = new THREE.BoxGeometry(0.42, 0.08, 0.03);
  const b1 = new THREE.Mesh(bladeGeo, wheelBlackMat);
  const b2 = new THREE.Mesh(bladeGeo, wheelBlackMat);
  b2.rotation.z = Math.PI / 2;
  propeller.add(b1, b2);
  motorGroup.add(propeller);
  for (const side of [-1, 1]) {
    for (let vent = 0; vent < 5; vent++) {
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.018, 0.19), wheelBlackMat);
      grille.position.set(side * 0.27, 0.27 + vent * 0.038, 0.076);
      motorGroup.add(grille);
    }
  }
  const badgeCanvas = document.createElement('canvas');
  badgeCanvas.width = 256;
  badgeCanvas.height = 128;
  const badgeCtx = badgeCanvas.getContext('2d')!;
  badgeCtx.fillStyle = '#243642';
  badgeCtx.fillRect(0, 0, 256, 128);
  badgeCtx.fillStyle = '#e6813a';
  badgeCtx.fillRect(0, 92, 256, 9);
  badgeCtx.fillStyle = '#f6f4ed';
  badgeCtx.textAlign = 'center';
  badgeCtx.font = 'italic bold 76px sans-serif';
  badgeCtx.fillText('30', 128, 82);
  const badgeTex = new THREE.CanvasTexture(badgeCanvas);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  const badge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 0.175),
    new THREE.MeshStandardMaterial({ map: badgeTex, roughness: 0.41 }),
  );
  badge.position.set(0, 0.3, 0.374);
  motorGroup.add(badge);
  root.add(motorGroup);

  // 9. Emergency Medical Supply Crate (visibly occupies Seat #3 when carrying medical supplies)
  const cargoCrateMesh = new THREE.Group();
  cargoCrateMesh.position.set(-0.42, 0.66, -1.15);
  cargoCrateMesh.visible = false;
  const crateBox = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.46), whiteStripeMat);
  crateBox.castShadow = true;
  const redCrossMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.4,
  });
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.48), redCrossMat);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.48), redCrossMat);
  const crossTopV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.26), redCrossMat);
  const crossTopH = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.44, 0.1), redCrossMat);
  cargoCrateMesh.add(crateBox, crossV, crossH, crossTopV, crossTopH);
  root.add(cargoCrateMesh);

  // 10. Bow Mooring Cleat, Coiled Rope, and Rescue Ring Buoy (authentic rescue detail!)
  const ropeMat = new THREE.MeshStandardMaterial({
    color: 0xe2c792,
    roughness: 0.85,
  });
  const cleatMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.4,
    metalness: 0.6,
  });

  const bowCleat = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 8), cleatMat);
  bowCleat.position.set(0, 0.81, -2.35);
  root.add(bowCleat);

  const ropeCoil = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.038, 8, 18), ropeMat);
  ropeCoil.rotation.x = Math.PI / 2;
  ropeCoil.position.set(0, 0.78, -2.08);
  root.add(ropeCoil);

  // Orange & White Life Buoy Ring mounted on Starboard Rear Gunwale
  const buoyRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.055, 10, 20), orangeRimMat);
  buoyRing.position.set(1.26, 0.56, 1.45);
  buoyRing.rotation.y = Math.PI / 2;
  root.add(buoyRing);

  // 11. Four Distinct Seated Passenger Anchors (Rear-Left, Rear-Right, Mid-Left, Front-Left)
  const seatAnchors = [
    new THREE.Vector3(-0.46, 0.48, 1.05), // Seat 0: Rear-Left (matches purple headscarf passenger in reference!)
    new THREE.Vector3(0.46, 0.48, 1.05), // Seat 1: Rear-Right (matches white tupi passenger in reference!)
    new THREE.Vector3(-0.46, 0.48, -0.15), // Seat 2: Mid-Left (beside driver)
    new THREE.Vector3(-0.42, 0.48, -1.15), // Seat 3: Front-Left bench
  ];

  return {
    root,
    propeller,
    steeringWheel,
    cargoCrateMesh,
    seatAnchors,
  };
}

const textiles = new Map<string, THREE.Texture>();
function clothMap(pattern: string) {
  if (typeof Image === 'undefined') return null;
  if (!textiles.has(pattern)) {
    const texture = new THREE.TextureLoader().load('/assets/river/' + pattern + '.webp');
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2, 1.3);
    texture.colorSpace = THREE.SRGBColorSpace;
    textiles.set(pattern, texture);
  }
  return textiles.get(pattern)!;
}

/**
 * Public villager factory. v13: delegates to humanFigure.ts (realistic proportions, face, hands, cloth).
 * The old toy-style builder is kept below as createVillagerCharacterMeshLegacy in case a fallback is ever needed.
 */
export function createVillagerCharacterMesh(
  outfit: 'lungi_shirt' | 'saree' | 'salwar' | 'tupi_kurta',
  primaryColorHex: number,
  secondaryColorHex: number,
  wearingLifeJacket = false,
  isSeated = false,
  hasOrangeCap = false,
  variant: { uniform?: boolean; age?: 'child' | 'adult' | 'elder'; build?: number; seed?: number; skin?: number } = {},
): THREE.Group {
  return createHuman({ outfit, uniform:variant.uniform, primary: primaryColorHex, secondary: secondaryColorHex, lifeJacket: wearingLifeJacket, seated: isSeated, orangeCap: hasOrangeCap, age: variant.age, build: variant.build, seed: variant.seed ?? (primaryColorHex % 997) + 3, skin: variant.skin });
}

function createVillagerCharacterMeshLegacy(
  outfit: 'lungi_shirt' | 'saree' | 'salwar' | 'tupi_kurta',
  primaryColorHex: number,
  secondaryColorHex: number,
  wearingLifeJacket = false,
  isSeated = false,
  hasOrangeCap = false,
): THREE.Group {
  const group = new THREE.Group();
  group.userData.characterConfig = {
    outfit,
    primaryColorHex,
    secondaryColorHex,
    wearingLifeJacket,
    isSeated,
    hasOrangeCap,
  };

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xc68652,
    roughness: 0.58,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    roughness: 0.78,
  });
  const primaryMat = new THREE.MeshStandardMaterial({
    color: hasOrangeCap ? 0x243947 : primaryColorHex,
    map: clothMap(
      hasOrangeCap
        ? 'cotton'
        : outfit === 'lungi_shirt'
          ? 'check'
          : outfit === 'saree'
            ? 'jamdani'
            : 'cotton',
    ),
    roughness: 0.72,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: hasOrangeCap ? 0x314f64 : secondaryColorHex,
    map: clothMap('cotton'),
    roughness: 0.68,
  });
  const lifeJacketMat = new THREE.MeshStandardMaterial({
    color: 0xf3892c,
    map: clothMap('cotton'),
    roughness: 0.65,
  });
  const blackStrapMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.48,
  });
  const whiteCapMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.45,
  });

  // Lower Body Group (standing vs seated leg geometry)
  const lowerBody = new THREE.Group();
  lowerBody.name = 'lowerBody';

  const standingLegs = new THREE.Group();
  standingLegs.name = 'standingLegs';
  standingLegs.visible = !isSeated;

  if (!hasOrangeCap && (outfit === 'lungi_shirt' || outfit === 'saree')) {
    // Sculpted tapered Lungi / Saree lower wrap with pleat fold detail
    const wrapGeo = new THREE.CylinderGeometry(0.185, 0.24, 0.68, 48, 7, true);
    const vertices = wrapGeo.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i),
        y = vertices.getY(i),
        z = vertices.getZ(i);
      const angle = Math.atan2(x, z);
      const drape = 1 + (0.34 - y) * 0.13 * Math.cos(10 * angle + y * 1.5);
      vertices.setXYZ(i, x * drape, y, z * drape);
    }
    wrapGeo.computeVertexNormals();
    const wrapMesh = new THREE.Mesh(wrapGeo, primaryMat);
    wrapMesh.position.y = 0.36;
    wrapMesh.scale.set(1.0, 1.0, 0.86);
    wrapMesh.castShadow = true;
    standingLegs.add(wrapMesh);

    // Decorative Saree lower border or Lungi check band
    const hemGeo = new THREE.CylinderGeometry(0.236, 0.246, 0.11, 16);
    const hemMesh = new THREE.Mesh(hemGeo, secondaryMat);
    hemMesh.position.y = 0.095;
    hemMesh.scale.set(1.0, 1.0, 0.86);
    standingLegs.add(hemMesh);
  } else {
    // Articulated upper thighs + lower calves for Salwar / Kurta pajamas
    const thighGeo = new THREE.CylinderGeometry(0.095, 0.082, 0.36, 12);
    const calfGeo = new THREE.CylinderGeometry(0.08, 0.068, 0.34, 12);
    for (const side of [-1, 1]) {
      const thigh = new THREE.Mesh(thighGeo, primaryMat);
      thigh.position.set(side * 0.105, 0.51, 0);
      thigh.castShadow = true;
      const calf = new THREE.Mesh(calfGeo, primaryMat);
      calf.position.set(side * 0.105, 0.19, 0);
      calf.castShadow = true;
      standingLegs.add(thigh, calf);
    }
  }

  // Sculpted bare feet / sandals on porch
  const footGeo = new THREE.BoxGeometry(0.09, 0.045, 0.19);
  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(footGeo, skinMat);
    foot.position.set(side * 0.102, 0.025, 0.04);
    if (hasOrangeCap) {
      const leg = new THREE.Group();
      leg.name = 'leg' + side;
      leg.position.set(side * 0.105, 0.68, 0);
      const rounded = (
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        d: number,
        mat: THREE.Material,
      ) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), mat);
        m.scale.set(w, h, d);
        m.position.set(x, y, z);
        leg.add(m);
      };
      for (const mesh of [...standingLegs.children]) {
        if (mesh instanceof THREE.Mesh && Math.sign(mesh.position.x) === side) standingLegs.remove(mesh);
      }
      rounded(0, -0.18, 0, 0.102, 0.23, 0.106, primaryMat);
      rounded(0, -0.46, -0.01, 0.078, 0.182, 0.079, primaryMat);
      rounded(0, -0.55, 0, 0.082, 0.095, 0.088, blackStrapMat);
      rounded(0, -0.62, 0.042, 0.087, 0.063, 0.143, blackStrapMat);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.13, 0.12), secondaryMat);
      pocket.position.set(side * 0.09, -0.19, 0);
      leg.add(pocket);
      standingLegs.add(leg);
    } else standingLegs.add(foot);
  }
  lowerBody.add(standingLegs);

  // Seated Legs (sculpted rounded thighs, knees, and calves for boat benches)
  const seatedLegs = new THREE.Group();
  seatedLegs.name = 'seatedLegs';
  seatedLegs.visible = isSeated;

  if (!hasOrangeCap && (outfit === 'lungi_shirt' || outfit === 'saree')) {
    const lapWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.42, 14), primaryMat);
    lapWrap.rotation.x = Math.PI / 2;
    lapWrap.scale.set(1.15, 1.0, 0.52);
    lapWrap.position.set(0, 0.09, 0.17);
    seatedLegs.add(lapWrap);
  }

  const seatedThighGeo = new THREE.CylinderGeometry(0.085, 0.078, 0.38, 12);
  seatedThighGeo.rotateX(Math.PI / 2);
  const kneeGeo = new THREE.SphereGeometry(0.08, 10, 10);
  const seatedCalfGeo = new THREE.CylinderGeometry(0.075, 0.062, 0.34, 12);

  for (const side of [-1, 1]) {
    const st = new THREE.Mesh(seatedThighGeo, primaryMat);
    st.position.set(side * 0.11, 0.08, 0.16);
    const kn = new THREE.Mesh(kneeGeo, primaryMat);
    kn.position.set(side * 0.11, 0.08, 0.34);
    const sc = new THREE.Mesh(seatedCalfGeo, primaryMat);
    sc.position.set(side * 0.11, -0.1, 0.34);
    seatedLegs.add(st, kn, sc);
    if (hasOrangeCap) {
      const boot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), blackStrapMat);
      boot.scale.set(0.083, 0.075, 0.128);
      boot.position.set(side * 0.11, -0.26, 0.38);
      seatedLegs.add(boot);
    }
  }
  lowerBody.add(seatedLegs);
  group.add(lowerBody);

  // Upper Body Group (shifts down when seated on boat bench)
  const upperBody = new THREE.Group();
  upperBody.name = 'upperBody';
  upperBody.position.y = isSeated ? -0.52 : 0;

  // Sculpted anatomical torso (tapered chest + waist + rounded shoulders instead of a raw box)
  const torsoGeo = new THREE.CylinderGeometry(0.195, 0.165, 0.54, 16);
  const torsoMesh = new THREE.Mesh(torsoGeo, secondaryMat);
  torsoMesh.position.y = 0.94;
  torsoMesh.scale.set(1.12, 1.0, 0.72);
  torsoMesh.castShadow = true;
  upperBody.add(torsoMesh);

  // Shirt Collar / Neckline ring
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 16), secondaryMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.set(0, 1.21, 0.01);
  upperBody.add(collarRing);

  // Saree diagonal drape (আঁচল / pallu) across chest and left shoulder
  if (outfit === 'saree') {
    const acholGeo = new THREE.CylinderGeometry(0.202, 0.172, 0.55, 16, 1, false, -0.4, Math.PI * 1.15);
    const acholMesh = new THREE.Mesh(acholGeo, primaryMat);
    acholMesh.position.y = 0.945;
    acholMesh.scale.set(1.13, 1.0, 0.74);
    upperBody.add(acholMesh);
  }

  // Sculpted 3D Orange Life Jacket with Front Zipper Split, Flotation Panels, & Dual Black Webbing Straps
  const vestGroup = new THREE.Group();
  vestGroup.name = 'lifeJacket';
  vestGroup.visible = wearingLifeJacket;

  const vestTorsoGeo = new THREE.CylinderGeometry(0.228, 0.215, 0.46, 16);
  const vestMesh = new THREE.Mesh(vestTorsoGeo, lifeJacketMat);
  vestMesh.position.y = 0.95;
  vestMesh.scale.set(1.14, 1.0, 0.8);
  vestMesh.castShadow = true;
  vestGroup.add(vestMesh);

  // Front zipper channel
  const zipperLine = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.465, 0.02), blackStrapMat);
  zipperLine.position.set(0, 0.95, 0.176);
  vestGroup.add(zipperLine);

  // Flotation Collar Pads behind neck
  const collarGeo = new THREE.TorusGeometry(0.13, 0.042, 8, 14, Math.PI * 1.25);
  const collarMesh = new THREE.Mesh(collarGeo, lifeJacketMat);
  collarMesh.rotation.x = Math.PI / 2;
  collarMesh.rotation.z = Math.PI * 0.875;
  collarMesh.position.set(0, 1.21, -0.01);
  vestGroup.add(collarMesh);

  // Two Black Webbing Straps with front buckles around the life jacket
  for (const sy of [1.03, 0.86]) {
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.233, 0.226, 0.048, 16), blackStrapMat);
    strap.position.y = sy;
    strap.scale.set(1.145, 1.0, 0.815);
    vestGroup.add(strap);
  }
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 256;
  labelCanvas.height = 80;
  const lc = labelCanvas.getContext('2d')!;
  lc.fillStyle = '#b84a18';
  lc.fillRect(0, 0, 256, 80);
  lc.fillStyle = '#fff1d2';
  lc.textAlign = 'center';
  lc.font = 'bold 28px sans-serif';
  lc.fillText('FLOOD RESCUE', 128, 37);
  lc.font = '19px sans-serif';
  lc.fillText('BANGLADESH', 128, 63);
  const labelMap = new THREE.CanvasTexture(labelCanvas);
  labelMap.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.1),
    new THREE.MeshStandardMaterial({ map: labelMap, roughness: 0.9 }),
  );
  label.position.set(0, 1.115, -0.178);
  label.rotation.y = Math.PI;
  vestGroup.add(label);
  if (hasOrangeCap) {
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.115, 0.014), whiteCapMat);
      strip.position.set(side * 0.14, 1.11, 0.15);
      strip.rotation.y = side * 0.45;
      vestGroup.add(strip);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.047, 0.023), blackStrapMat);
      buckle.position.set(side * 0.095, 1.03, 0.175);
      vestGroup.add(buckle);
    }
    const radio = new THREE.Mesh(new THREE.BoxGeometry(0.067, 0.11, 0.045), blackStrapMat);
    radio.position.set(-0.16, 1.09, 0.175);
    vestGroup.add(radio);
    const aerial = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.085, 8), blackStrapMat);
    aerial.position.set(-0.18, 1.18, 0.175);
    vestGroup.add(aerial);
  }
  upperBody.add(vestGroup);

  // Head, Neck & Sculpted Facial Features
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.14, 12), skinMat);
  neckMesh.position.y = 1.24;
  upperBody.add(neckMesh);

  const headGeo = new THREE.LatheGeometry(
    [
      [0.044, -0.184],
      [0.095, -0.16],
      [0.145, -0.093],
      [0.172, -0.014],
      [0.18, 0.074],
      [0.15, 0.142],
      [0.1, 0.178],
      [0.02, 0.191],
    ].map(([radius, y]) => new THREE.Vector2(radius, y)),
    24,
  );
  headGeo.computeVertexNormals();
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.scale.set(0.94, 1.07, 0.96);
  headMesh.position.y = 1.43;
  headMesh.castShadow = true;
  upperBody.add(headMesh);
  const lip = new THREE.Mesh(
    new THREE.SphereGeometry(1, 12, 6),
    new THREE.MeshStandardMaterial({ color: 0x915845, roughness: 0.88 }),
  );
  lip.scale.set(0.043, 0.009, 0.012);
  lip.position.set(0, 1.367, 0.143);
  upperBody.add(lip);
  for (const side of [-1, 1]) {
    const seam = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.15, 3, 8), whiteCapMat);
    seam.position.set(side * 0.13, 1.11, -0.159);
    seam.rotation.z = side * 0.18;
    vestGroup.add(seam);
  }

  // Nose bridge & ears
  const noseMesh = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.062, 8), skinMat);
  noseMesh.rotation.x = Math.PI * 0.45;
  noseMesh.position.set(0, 1.43, 0.182);
  upperBody.add(noseMesh);

  const earGeo = new THREE.SphereGeometry(0.032, 8, 8);
  const leftEar = new THREE.Mesh(earGeo, skinMat);
  leftEar.position.set(-0.175, 1.43, 0);
  const rightEar = new THREE.Mesh(earGeo, skinMat);
  rightEar.position.set(0.175, 1.43, 0);
  upperBody.add(leftEar, rightEar);

  // Eyes & Eyebrows (facing +Z local forward)
  const eyeGeo = new THREE.SphereGeometry(0.021, 8, 8);
  const leftEye = new THREE.Mesh(eyeGeo, hairMat);
  leftEye.position.set(-0.062, 1.455, 0.168);
  const rightEye = new THREE.Mesh(eyeGeo, hairMat);
  rightEye.position.set(0.062, 1.455, 0.168);
  const browGeo = new THREE.BoxGeometry(0.046, 0.013, 0.016);
  const leftBrow = new THREE.Mesh(browGeo, hairMat);
  leftBrow.position.set(-0.062, 1.49, 0.17);
  const rightBrow = new THREE.Mesh(browGeo, hairMat);
  rightBrow.position.set(0.062, 1.49, 0.17);
  upperBody.add(leftEye, rightEye, leftBrow, rightBrow);

  // Headwear / Hair based on Bangladeshi outfit
  if (hasOrangeCap) {
    const capCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.196, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      lifeJacketMat,
    );
    capCrown.position.y = 1.45;
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.025, 14, 1, false, -Math.PI * 0.4, Math.PI * 0.8),
      lifeJacketMat,
    );
    visor.position.set(0, 1.48, 0.11);
    visor.rotation.x = 0.12;
    upperBody.add(capCrown, visor);
  } else if (outfit === 'tupi_kurta') {
    // Traditional Bangladeshi White Prayer Cap (টুপি) matching rear-right passenger in reference!
    const tupi = new THREE.Mesh(new THREE.CylinderGeometry(0.176, 0.188, 0.13, 18), whiteCapMat);
    tupi.position.y = 1.535;
    const tupiDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.176, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.35),
      whiteCapMat,
    );
    tupiDome.position.y = 1.56;
    upperBody.add(tupi, tupiDome);
  } else if (outfit === 'salwar') {
    // Headscarf / Hijab wrap matching rear-left passenger in reference!
    const hijabCrown = new THREE.Mesh(new THREE.SphereGeometry(0.204, 16, 14), primaryMat);
    hijabCrown.position.set(0, 1.44, -0.02);
    const hijabNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.225, 0.24, 16), primaryMat);
    hijabNeck.position.set(0, 1.28, -0.015);
    upperBody.add(hijabCrown, hijabNeck);
  } else {
    // Sculpted dark hair + bun for Saree
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.194, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat,
    );
    hairCap.position.y = 1.45;
    hairCap.rotation.x = -0.18;
    upperBody.add(hairCap);

    if (outfit === 'saree') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), hairMat);
      bun.position.set(0, 1.41, -0.195);
      upperBody.add(bun);
    }
  }

  // Articulated Arms (Shoulder Sleeve + Upper Arm + Elbow + Forearm + Hand)
  const buildArticulatedArm = (isRight: boolean) => {
    const pivot = new THREE.Group();
    if (isRight) pivot.name = 'rightArmPivot';
    else pivot.name = 'leftArmPivot';
    pivot.position.set(isRight ? 0.255 : -0.255, 1.15, 0);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.18, 12), secondaryMat);
    sleeve.position.y = -0.07;
    pivot.add(sleeve);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.22, 10), skinMat);
    upperArm.position.y = -0.18;
    pivot.add(upperArm);

    const forearmGroup = new THREE.Group();
    forearmGroup.position.y = -0.28;
    if (hasOrangeCap) {
      // Driver bends elbows forward toward steering wheel
      forearmGroup.rotation.x = isSeated ? -0.65 : -0.14;
    } else if (isSeated) {
      // Seated passengers rest hands near lap
      forearmGroup.rotation.x = 0.48;
    }

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.039, 0.21, 10), skinMat);
    forearm.position.y = -0.1;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 10), skinMat);
    hand.scale.set(0.85, 1.15, 0.65);
    hand.position.y = -0.22;
    forearmGroup.add(forearm, hand);
    if (hasOrangeCap) {
      hand.material = blackStrapMat;
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.032, 3, 8), blackStrapMat);
      thumb.position.set(isRight ? -0.034 : 0.034, -0.218, 0.016);
      thumb.rotation.z = isRight ? -0.45 : 0.45;
      forearmGroup.add(thumb);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.044, 0.045, 12), blackStrapMat);
      cuff.position.y = -0.186;
      forearmGroup.add(cuff);
    }
    pivot.add(forearmGroup);

    return pivot;
  };

  const leftArmPivot = buildArticulatedArm(false);
  leftArmPivot.rotation.z = 0.1;
  if (hasOrangeCap) leftArmPivot.rotation.x = -0.85;
  else if (isSeated) leftArmPivot.rotation.x = 0.22;
  upperBody.add(leftArmPivot);

  const rightArmPivot = buildArticulatedArm(true);
  rightArmPivot.rotation.z = -0.1;
  if (hasOrangeCap) rightArmPivot.rotation.x = -0.85;
  else if (isSeated) rightArmPivot.rotation.x = 0.22;
  upperBody.add(rightArmPivot);

  if (hasOrangeCap) {
    // Reduce the oversized head while keeping its features aligned at the neck.
    const head = new THREE.Group();
    head.position.y = 1.245;
    upperBody.add(head);
    for (const part of [...upperBody.children]) {
      if (part !== head && part.position.y > 1.26) {
        head.attach(part);
      }
    }
    head.scale.set(0.83, 0.92, 0.84);
  }
  group.add(upperBody);

  return group;
}

/**
 * Switches a villager character mesh between standing and seated boat postures,
 * and toggles their orange life jacket visibility.
 */
export function setVillagerPostureAndVest(mesh: THREE.Group, isSeated: boolean, showVest: boolean): void {
  if (mesh.userData.characterConfig?.realistic) return poseHuman(mesh, isSeated, showVest);
  if (mesh.userData?.characterConfig) {
    mesh.userData.characterConfig.isSeated = isSeated;
    mesh.userData.characterConfig.wearingLifeJacket = showVest;
  }
  const lower = mesh.getObjectByName('lowerBody');
  const upper = mesh.getObjectByName('upperBody');
  if (lower) {
    const standing = lower.getObjectByName('standingLegs');
    const seated = lower.getObjectByName('seatedLegs');
    if (standing) standing.visible = !isSeated;
    if (seated) seated.visible = isSeated;
  }
  if (upper) {
    upper.position.y = isSeated ? -0.52 : 0;
    const vest = upper.getObjectByName('lifeJacket');
    if (vest) vest.visible = showVest;
  }
}

/**
 * Builds a detailed low-poly Bangladeshi Stilted Tin-Roof House (টিনের ঘর)
 * closely matching the left foreground house in the reference image:
 * - Square grey concrete footings & posts in the water
 * - Warm wooden porch floor with vertical-baluster wooden railings & stairs
 * - Woven diamond bamboo front wall + weathered plaster walls with louvered shutters
 * - Hipped 4-slope rusty corrugated tin roof with ridge caps & rafters
 */
export function createTinHouseMesh(
  def: HouseDefinition,
  tinTex: THREE.CanvasTexture,
  bambooTex: THREE.CanvasTexture,
  plasterTex: THREE.CanvasTexture,
  contactShadowTex: THREE.CanvasTexture,
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(def.x, 0, def.z);
  group.rotation.y = def.rotationY;

  const w = def.width;
  const d = def.depth;

  // Soft Contact Shadow on water surface
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(w * 1.45, d * 1.45),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.03;
  group.add(shadowPlane);

  const concretePierMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.85,
  });
  concretePierMat.userData.pbrRole = 'concrete';
  const concreteFootMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.9,
  });
  concreteFootMat.userData.pbrRole = 'concrete';
  const woodPorchMat = new THREE.MeshStandardMaterial({
    color: 0xc29361,
    roughness: 0.78,
  });
  woodPorchMat.userData.pbrRole = 'wood';
  const woodRailMat = new THREE.MeshStandardMaterial({
    color: 0xd4a977,
    roughness: 0.75,
  });
  woodRailMat.userData.pbrRole = 'wood';
  const bambooWallMat = new THREE.MeshStandardMaterial({
    map: bambooTex,
    roughness: 0.8,
  });
  bambooWallMat.userData.pbrRole = 'bamboo';
  const plasterWallMat = new THREE.MeshStandardMaterial({
    map: plasterTex,
    roughness: 0.85,
  });
  plasterWallMat.userData.pbrRole = 'plaster';
  const roofMat = new THREE.MeshStandardMaterial({
    map: tinTex,
    color: def.roofColor,
    roughness: 0.48,
    metalness: 0.3,
  });
  roofMat.userData.pbrRole = 'tin';
  corrugatedShading(roofMat);
  const ridgeCapMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.4,
    metalness: 0.4,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x3b2618,
    roughness: 0.8,
  });

  // 1. Square Concrete Pillars & Wider Footing Blocks in the Water (matches reference!)
  const pierGeo = new THREE.BoxGeometry(.36,1.6,.36,1,10,1);
  const pos=pierGeo.getAttribute('position'),stain=[];
  for(let i=0;i<pos.count;i++){
    const line=.06*Math.sin(pos.getX(i)*7+pos.getZ(i)*5);
    const dry=THREE.MathUtils.smoothstep(pos.getY(i),line-.3,line-.15);
    stain.push(.32+.68*dry,.33+.67*dry,.24+.76*dry);
  }
  pierGeo.setAttribute('color',new THREE.Float32BufferAttribute(stain,3));
  concretePierMat.vertexColors=true;
  const footGeo = new THREE.BoxGeometry(0.56, 0.55, 0.56);
  const xCoords = [-w * 0.45, -w * 0.15, w * 0.15, w * 0.45];
  const zCoords = [-d * 0.44, d * 0.14, d * 0.45];

  for (const sx of xCoords) {
    for (const sz of zCoords) {
      const foot = new THREE.Mesh(footGeo, concreteFootMat);
      foot.position.set(sx, 0.15, sz);
      group.add(foot);

      const pier = new THREE.Mesh(pierGeo, concretePierMat);
      pier.position.set(sx, 0.75, sz);
      pier.castShadow = true;
      group.add(pier);
    }
  }

  // 2. Elevated Wooden Porch & House Platform (y = 1.38)
  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.26, d), woodPorchMat);
  deckMesh.position.set(0, 1.28, 0);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // 3. Main Cabin Walls (Woven Bamboo front facade + Weathered Plaster side walls)
  const cabinDepth = d * 0.64;
  const cabinHeight = 2.85;
  const cabinZ = -d * 0.16;

  const mainWallMat = def.wallStyle === 'bamboo' ? bambooWallMat : plasterWallMat;
  const sideWallMat =
    def.wallStyle === 'tin'
      ? new THREE.MeshStandardMaterial({
          map: tinTex,
          color: 0xcbd5e1,
          roughness: 0.5,
        })
      : plasterWallMat;

  const cabinMesh = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, cabinHeight, cabinDepth), [
    sideWallMat, // +X
    sideWallMat, // -X
    plasterWallMat, // +Y
    plasterWallMat, // -Y
    mainWallMat, // +Z (Front Porch Wall)
    sideWallMat, // -Z
  ]);
  cabinMesh.position.set(0, 1.4 + cabinHeight * 0.5, cabinZ);
  cabinMesh.castShadow = true;
  cabinMesh.receiveShadow = true;
  group.add(cabinMesh);

  // 4. Porch Columns & Detailed Vertical-Baluster Wooden Railings (matches reference!)
  const postGeo = new THREE.BoxGeometry(0.2, cabinHeight, 0.2);
  [-w * 0.45, -w * 0.15, w * 0.15, w * 0.45].forEach((px) => {
    const post = new THREE.Mesh(postGeo, woodRailMat);
    post.position.set(px, 1.4 + cabinHeight * 0.5, d * 0.45);
    post.castShadow = true;
    group.add(post);
  });

  // Front left & right porch railings (leaving center open for dock stairs)
  const buildRailingSegment = (rx: number, rz: number, length: number, rotY: number) => {
    const rg = new THREE.Group();
    rg.position.set(rx, 1.4, rz);
    rg.rotation.y = rotY;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(length, 0.08, 0.09), woodRailMat);
    topBar.position.y = 0.88;
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, 0.08), woodRailMat);
    botBar.position.y = 0.18;
    rg.add(topBar, botBar);

    const balusterCount = Math.max(3, Math.floor(length / 0.32));
    const balGeo = new THREE.BoxGeometry(0.05, 0.7, 0.05);
    for (let i = 0; i < balusterCount; i++) {
      const bx = -length * 0.42 + (i / (balusterCount - 1)) * (length * 0.84);
      const bal = new THREE.Mesh(balGeo, woodRailMat);
      bal.position.set(bx, 0.52, 0);
      rg.add(bal);
    }
    group.add(rg);
  };

  buildRailingSegment(-w * 0.3, d * 0.45, w * 0.28, 0);
  buildRailingSegment(w * 0.3, d * 0.45, w * 0.28, 0);
  buildRailingSegment(-w * 0.45, d * 0.29, d * 0.3, Math.PI / 2);
  buildRailingSegment(w * 0.45, d * 0.29, d * 0.3, Math.PI / 2);

  // 5. Recessed Dark Wooden Doorway & Slatted Louver Windows
  const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 0.14), darkWoodMat);
  doorMesh.position.set(-w * 0.06, 2.46, cabinZ + cabinDepth * 0.5 + 0.02);
  group.add(doorMesh);

  // Slatted Windows on Front & Sides (matches reference house windows)
  const buildSlattedWindow = (wx: number, wy: number, wz: number, rotY = 0) => {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz);
    wg.rotation.y = rotY;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.15, 0.12), darkWoodMat);
    wg.add(frame);
    const glass = new THREE.MeshStandardMaterial({
      color: 0x445352,
      roughness: 0.31,
      emissive: 0x845630,
      emissiveIntensity: 0.2,
    });
    glass.name = 'Shelter glass';
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.91, 0.91), glass);
    pane.position.z = 0.065;
    wg.add(pane);
    for (const y of [-0.21, 0.22]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.05, 0.04), darkWoodMat);
      bar.position.set(0, y, 0.091);
      wg.add(bar);
    }
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.15, 0.15), woodPorchMat);
    wg.add(mullion);
    group.add(wg);
  };

  buildSlattedWindow(w * 0.25, 2.65, cabinZ + cabinDepth * 0.5 + 0.02, 0);
  buildSlattedWindow(-w * 0.46 - 0.02, 2.65, cabinZ, -Math.PI / 2);
  buildSlattedWindow(w * 0.46 + 0.02, 2.65, cabinZ, Math.PI / 2);

  // 6. Hipped Corrugated Tin Roof (চৌচালা টিনের চাল) with Overhang, Ridge Caps & Rafters
  const roofY = 1.4 + cabinHeight;
  const roofW = w * 1.12;
  const roofD = d * 1.12;
  const roofPeakH = 1.20 + .08 * (d - 6) + .17 * (Math.abs(Math.round(def.x)) % 3);

  const buildHippedRoof = (rw: number, rd: number, rh: number, mat: THREE.Material) => {
    const rg = new THREE.Group();
    const hw = rw * 0.5;
    const hd = rd * 0.5;
    const ridgeHalf = Math.max(0.8, (rw - rd) * 0.5);

    const pos = new Float32Array([
      // Front slope (+Z)
      -hw,
      0,
      hd,
      hw,
      0,
      hd,
      ridgeHalf,
      rh,
      0,
      -hw,
      0,
      hd,
      ridgeHalf,
      rh,
      0,
      -ridgeHalf,
      rh,
      0,
      // Back slope (-Z)
      hw,
      0,
      -hd,
      -hw,
      0,
      -hd,
      -ridgeHalf,
      rh,
      0,
      hw,
      0,
      -hd,
      -ridgeHalf,
      rh,
      0,
      ridgeHalf,
      rh,
      0,
      // Left hip (-X)
      -hw,
      0,
      -hd,
      -hw,
      0,
      hd,
      -ridgeHalf,
      rh,
      0,
      // Right hip (+X)
      hw,
      0,
      hd,
      hw,
      0,
      -hd,
      ridgeHalf,
      rh,
      0,
    ]);

    const uvs = new Float32Array([
      0, 0, 2, 0, 1.6, 1, 0, 0, 1.6, 1, 0.4, 1, 0, 0, 2, 0, 1.6, 1, 0, 0, 1.6, 1, 0.4, 1, 0, 0, 1, 0, 0.5, 1,
      0, 0, 1, 0, 0.5, 1,
    ]);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    rg.add(mesh);

    // Top Ridge Cap
    const topRidge = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, ridgeHalf * 2.05, 8), ridgeCapMat);
    topRidge.rotation.z = Math.PI / 2;
    topRidge.position.y = rh;
    rg.add(topRidge);

    return rg;
  };

  const hippedRoof = buildHippedRoof(roofW, roofD, roofPeakH, roofMat);
  hippedRoof.name = "Homestead hipped roof";
  hippedRoof.position.set(0, roofY, 0);
  group.add(hippedRoof);

  // Under-eave wooden rafters along front porch edge
  const rafterGeo = new THREE.BoxGeometry(0.08, 0.08, 0.45);
  for (let rx = -w * 0.48; rx <= w * 0.48; rx += 0.75) {
    const rafter = new THREE.Mesh(rafterGeo, darkWoodMat);
    rafter.position.set(rx, roofY - 0.04, d * 0.52);
    rafter.rotation.x = 0.35;
    group.add(rafter);
  }

  // 7. Porch Docking Steps descending into the water
  if (def.hasPickupZone) {
    const stepGeo = new THREE.BoxGeometry(1.9, 0.16, 0.38);
    for (let i = 0; i < 3; i++) {
      const step = new THREE.Mesh(stepGeo, woodPorchMat);
      step.position.set(0, 1.12 - i * 0.32, d * 0.5 + 0.2 + i * 0.34);
      group.add(step);
    }
  }

  // Everyday flood preparation stays inside the existing veranda/roof
  // silhouette: braced foundations, gutter/downpipe, drying cloth and the
  // terracotta water jar familiar to rural homesteads. No new collision shape.
  const smallBox=(x:number,y:number,z:number,sx:number,sy:number,sz:number,mat:THREE.Material)=>{
    const item=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),mat);item.position.set(x,y,z);item.castShadow=true;item.receiveShadow=true;group.add(item);return item;
  };
  const diagonal=(a:THREE.Vector3,b:THREE.Vector3,mat:THREE.Material,r=.045)=>{
    const piece=new THREE.Mesh(new THREE.CylinderGeometry(r,r,a.distanceTo(b),6),mat);
    piece.position.copy(a).add(b).multiplyScalar(.5);piece.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize());
    piece.castShadow=true;group.add(piece);return piece;
  };
  for(const side of [-1,1]){
    diagonal(new THREE.Vector3(side*w*.45,.25,-d*.43),new THREE.Vector3(side*w*.45,1.12,d*.14),darkWoodMat,.052);
    diagonal(new THREE.Vector3(side*w*.45,1.12,-d*.43),new THREE.Vector3(side*w*.45,.25,d*.14),darkWoodMat,.052);
    const gutter=new THREE.Mesh(new THREE.CylinderGeometry(.066,.066,w*1.1,10,1,true,0,Math.PI),ridgeCapMat);
    gutter.rotation.z=Math.PI/2;gutter.position.set(0,roofY-.045,side*d*.542);group.add(gutter);
  }
  diagonal(new THREE.Vector3(w*.49,roofY-.06,d*.53),new THREE.Vector3(w*.49,1.4,d*.53),ridgeCapMat,.047);
  // Separate porch boards have a restrained dark seam, not a thick cartoon outline.
  for(let z=d*.18;z<d*.49;z+=.28)smallBox(0,1.414,z,w*.97,.007,.012,darkWoodMat);
  const frontZ=cabinZ+cabinDepth*.5+.102;
  smallBox(-w*.06+.36,2.40,frontZ,.032,.16,.037,ridgeCapMat);
  for(const y of [1.73,3.16])smallBox(-w*.06-.50,y,frontZ,.12,.08,.035,ridgeCapMat);
  const clothMat=new THREE.MeshStandardMaterial({color:0x717f91,roughness:.97,side:THREE.DoubleSide});
  clothMat.userData.environmentCloth=true;
  const clothGeo=new THREE.PlaneGeometry(.71,.82,7,9),clothPos=clothGeo.getAttribute('position');
  for(let i=0;i<clothPos.count;i++)clothPos.setZ(i,.032*Math.sin(clothPos.getX(i)*28)+.045*(.41-clothPos.getY(i)));
  clothGeo.computeVertexNormals();
  const cloth=new THREE.Mesh(clothGeo,clothMat);cloth.position.set(-w*.31,2.15,d*.454);cloth.castShadow=true;group.add(cloth);
  const potMat=new THREE.MeshStandardMaterial({color:0x936542,roughness:.82});
  const profile=[[.12,0],[.25,.07],[.32,.24],[.30,.43],[.16,.57],[.14,.64],[.18,.67]].map(([x,y])=>new THREE.Vector2(x,y));
  const jar=new THREE.Mesh(new THREE.LatheGeometry(profile,14),potMat);jar.position.set(w*.30,1.42,d*.31);jar.castShadow=true;group.add(jar);
  // Shutter boards and diagonal battens add readable construction at foot scale.
  for(const side of [-1,1]){
    const x=side*w*.46+side*.085;
    for(let j=0;j<5;j++)smallBox(x,2.65,cabinZ-.45+j*.225,.055,1.04,.19,woodRailMat);
  }

  batchHouse(group);
  return group;
}

/**
 * Builds the Elevated School Shelter ("SCHOOL (SHELTER)") matching the background
 * building in the reference image:
 * - Raised on tall concrete columns above the floodwater
 * - Central concrete staircase with white side walls descending into the water
 * - Cream-white walls with large blue-grey multi-pane windows & wrap-around veranda railings
 * - Pinkish-red hipped corrugated roof
 * - Prominent "SCHOOL (SHELTER)" signboard + floating green House marker above!
 */
export function createSchoolShelterMesh(
  maxAnisotropy: number,
  tinTex: THREE.CanvasTexture,
  contactShadowTex: THREE.CanvasTexture,
): {
  root: THREE.Group;
  dockBeaconRing: THREE.Mesh;
  safeVillagerSlots: THREE.Vector3[];
} {
  const root = new THREE.Group();
  root.position.set(SHELTER_CONFIG.centerX, 0, SHELTER_CONFIG.centerZ);

  const w = SHELTER_CONFIG.width;
  const d = SHELTER_CONFIG.depth;
  const deckY = SHELTER_CONFIG.verandaY;

  // Soft Contact Shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(w * 1.45, d * 1.65),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  const concreteColMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    roughness: 0.78,
  });
  const creamWallMat = new THREE.MeshStandardMaterial({
    color: 0xf5f0e6,
    roughness: 0.74,
  });
  creamWallMat.name = 'Limewashed school';
  creamWallMat.userData.pbrRole = 'plaster';
  const windowGlassMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.35,
    metalness: 0.2,
  });
  const redPinkRoofMat = new THREE.MeshStandardMaterial({
    map: tinTex,
    color: 0xd95f69, // Pinkish-red corrugated school roof matching reference!
    roughness: 0.46,
    metalness: 0.24,
  });
  redPinkRoofMat.userData.pbrRole = 'tin';
  corrugatedShading(redPinkRoofMat);

  // 1. Tall Concrete Stilt Columns in the Water (+Z is South Front facing the player!)
  const stiltGeo = new THREE.BoxGeometry(0.48, deckY + 0.6, 0.48);
  for (let sx = -w * 0.46; sx <= w * 0.46; sx += w * 0.153) {
    for (const sz of [-d * 0.44, 0, d * 0.44]) {
      const col = new THREE.Mesh(stiltGeo, concreteColMat);
      col.position.set(sx, (deckY - 0.2) * 0.5, sz);
      col.castShadow = true;
      root.add(col);
    }
  }

  // 2. Elevated School Floor Slab
  const floorSlab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.34, d), concreteColMat);
  floorSlab.position.set(0, deckY - 0.15, 0);
  floorSlab.castShadow = true;
  floorSlab.receiveShadow = true;
  root.add(floorSlab);

  // 3. Central Wide Concrete Staircase descending into the South Water Dock (+Z)
  const stairGroup = new THREE.Group();
  stairGroup.position.set(0, 0, d * 0.5);
  const stepCount = 7;
  for (let i = 0; i < stepCount; i++) {
    const sy = deckY - 0.22 - i * 0.24;
    const sz = 0.35 + i * 0.44;
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 0.48), concreteColMat);
    step.position.set(0, sy, sz);
    step.castShadow = true;
    step.receiveShadow = true;
    stairGroup.add(step);
  }
  // Staircase Sloped Side Cheek Walls (balustrades matching reference!)
  const cheekGeo = new THREE.BoxGeometry(0.28, 0.85, 3.6);
  [-2.0, 2.0].forEach((cx) => {
    const cheek = new THREE.Mesh(cheekGeo, creamWallMat);
    cheek.position.set(cx, deckY * 0.6, 1.65);
    cheek.rotation.x = 0.46;
    cheek.castShadow = true;
    stairGroup.add(cheek);
  });
  root.add(stairGroup);

  // 4. Main School Building Block & Veranda Columns
  const wallH = 3.8;
  const bldgW = w * 0.86;
  const bldgD = d * 0.64;
  const mainBldg = new THREE.Mesh(new THREE.BoxGeometry(bldgW, wallH, bldgD), creamWallMat);
  mainBldg.position.set(0, deckY + wallH * 0.5, -d * 0.08);
  mainBldg.castShadow = true;
  mainBldg.receiveShadow = true;
  root.add(mainBldg);

  // Veranda Columns & White Balustrade Railings along the South Front (+Z)
  const vColGeo = new THREE.BoxGeometry(0.32, wallH, 0.32);
  const colXList = [-w * 0.45, -w * 0.28, -w * 0.1, w * 0.1, w * 0.28, w * 0.45];
  for (const cx of colXList) {
    const vCol = new THREE.Mesh(vColGeo, creamWallMat);
    vCol.position.set(cx, deckY + wallH * 0.5, d * 0.44);
    vCol.castShadow = true;
    root.add(vCol);
  }

  // Veranda Railings (left and right of central stairs)
  const vRailGeo = new THREE.BoxGeometry(w * 0.34, 0.85, 0.14);
  const leftRail = new THREE.Mesh(vRailGeo, creamWallMat);
  leftRail.position.set(-w * 0.28, deckY + 0.42, d * 0.44);
  const rightRail = new THREE.Mesh(vRailGeo, creamWallMat);
  rightRail.position.set(w * 0.28, deckY + 0.42, d * 0.44);
  root.add(leftRail, rightRail);

  // Large Multi-Pane School Windows on Front Facade (+Z)
  const winGeo = new THREE.BoxGeometry(2.3, 1.65, 0.14);
  for (const wx of [-6.8, -3.4, 3.4, 6.8]) {
    const win = new THREE.Mesh(winGeo, windowGlassMat);
    win.position.set(wx, deckY + 2.1, -d * 0.08 + bldgD * 0.5 + 0.02);
    root.add(win);
    windowGlassMat.name = 'Shelter glass';
    for (const offset of [-0.72, 0, 0.72]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.065, 1.7, 0.12), creamWallMat);
      mullion.position.copy(win.position);
      mullion.position.x += offset;
      mullion.position.z += 0.12;
      root.add(mullion);
    }
  }
  const schoolDoor = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.6, 0.14), windowGlassMat);
  schoolDoor.position.set(0, deckY + 1.3, -d * 0.08 + bldgD * 0.5 + 0.02);
  root.add(schoolDoor);

  // 5. Pinkish-Red Hipped Corrugated School Roof
  const roofY = deckY + wallH;
  const hw = w * 0.54;
  const hd = d * 0.56;
  const rh = 2.25;
  const ridgeHalf = (hw - hd) * 0.85;
  const roofPos = new Float32Array([
    -hw,
    0,
    hd,
    hw,
    0,
    hd,
    ridgeHalf,
    rh,
    0,
    -hw,
    0,
    hd,
    ridgeHalf,
    rh,
    0,
    -ridgeHalf,
    rh,
    0,
    hw,
    0,
    -hd,
    -hw,
    0,
    -hd,
    -ridgeHalf,
    rh,
    0,
    hw,
    0,
    -hd,
    -ridgeHalf,
    rh,
    0,
    ridgeHalf,
    rh,
    0,
    -hw,
    0,
    -hd,
    -hw,
    0,
    hd,
    -ridgeHalf,
    rh,
    0,
    hw,
    0,
    hd,
    hw,
    0,
    -hd,
    ridgeHalf,
    rh,
    0,
  ]);
  const roofUvs = new Float32Array([
    0, 0, 3, 0, 2.4, 1, 0, 0, 2.4, 1, 0.6, 1, 0, 0, 3, 0, 2.4, 1, 0, 0, 2.4, 1, 0.6, 1, 0, 0, 1.5, 0, 0.75, 1,
    0, 0, 1.5, 0, 0.75, 1,
  ]);
  const schoolRoofGeo = new THREE.BufferGeometry();
  schoolRoofGeo.setAttribute('position', new THREE.BufferAttribute(roofPos, 3));
  schoolRoofGeo.setAttribute('uv', new THREE.BufferAttribute(roofUvs, 2));
  schoolRoofGeo.computeVertexNormals();
  const schoolRoofMesh = new THREE.Mesh(schoolRoofGeo, redPinkRoofMat);
  schoolRoofMesh.position.y = roofY;
  schoolRoofMesh.castShadow = true;
  root.add(schoolRoofMesh);

  // 6. Prominent "SCHOOL (SHELTER)" Signboard on Front Eaves (matches reference!)
  const signTex = createSchoolSignTexture(maxAnisotropy);
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 2.45, 0.22),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }),
  );
  signBoard.position.set(0, roofY - 0.15, d * 0.58 + 0.18);
  root.add(signBoard);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 6, 10), concreteColMat);
  pole.position.set(w * 0.44, deckY + 3, d * 0.42);
  root.add(pole);
  const flagCanvas = document.createElement('canvas');
  flagCanvas.width = 180;
  flagCanvas.height = 108;
  const fc = flagCanvas.getContext('2d')!;
  fc.fillStyle = '#006a4e';
  fc.fillRect(0, 0, 180, 108);
  fc.fillStyle = '#f42a41';
  fc.beginPath();
  fc.arc(81, 54, 36, 0, Math.PI * 2);
  fc.fill();
  const flagTex = new THREE.CanvasTexture(flagCanvas);
  flagTex.colorSpace = THREE.SRGBColorSpace;
  const flagGeo = new THREE.PlaneGeometry(2.5, 1.5, 14, 3);
  const fp = flagGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const u = fp.getX(i) + 1.25;
    fp.setZ(i, (0.2 * Math.sin(u * 4.3) * u) / 2.5);
    fp.setY(i, fp.getY(i) - u * 0.09);
  }
  flagGeo.computeVertexNormals();
  const flag = new THREE.Mesh(
    flagGeo,
    new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.92 }),
  );
  flag.position.set(pole.position.x + 1.25, deckY + 5.12, pole.position.z);
  root.add(flag);
  const lampMaterial = new THREE.MeshStandardMaterial({
    color: 0xffe8a1,
    emissive: 0xffbf59,
    emissiveIntensity: 1.8,
  });
  for (const z of [11, 17, 23])
    for (const side of [-1, 1]) {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 1.05, 10), concreteColMat);
      stem.position.set(side * (4.2 + z * 0.035), 0.12, z);
      root.add(stem);
      const lens = new THREE.Mesh(new THREE.CapsuleGeometry(0.135, 0.17, 3, 10), lampMaterial);
      lens.position.copy(stem.position);
      lens.position.y = 0.73;
      root.add(lens);
    }

  // 7. Floating Green House Marker Sprite above the School Roof (matches reference!)
  const shelterSprite = createFloatingMarkerSprite('shelter');
  shelterSprite.position.set(0, roofY + rh + 2.6, d * 0.2);
  root.add(shelterSprite);

  // 8. Glowing Water Docking Ring at the foot of the school stairs
  const ringGeo = new THREE.RingGeometry(3.8, 4.4, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const dockBeaconRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    }),
  );
  dockBeaconRing.position.set(0, 0.08, SHELTER_CONFIG.dockZ - SHELTER_CONFIG.centerZ);
  root.add(dockBeaconRing);

  // 12 World-Space Safe Villager Slots on the School Veranda
  const safeVillagerSlots: THREE.Vector3[] = [];
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const idx = Math.floor(i / 2);
    const vx = SHELTER_CONFIG.centerX + side * (3.2 + idx * 1.15);
    const vz = SHELTER_CONFIG.centerZ + d * 0.34;
    safeVillagerSlots.push(new THREE.Vector3(vx, deckY, vz));
  }

  return { root, dockBeaconRing, safeVillagerSlots };
}

/**
 * Builds the Flooded Bazar Medical Clinic Dock & Supply Depot
 */
export function createMedicalDepotMesh(tinTex: THREE.CanvasTexture): {
  root: THREE.Group;
  dockRing: THREE.Mesh;
  supplyCrateOnDock: THREE.Group;
} {
  const root = new THREE.Group();
  root.position.set(MEDICAL_DEPOT_CONFIG.centerX, 0, MEDICAL_DEPOT_CONFIG.centerZ);

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x8c5a32,
    roughness: 0.8,
  });
  const whiteWallMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.65,
  });
  const tealRoofMat = new THREE.MeshStandardMaterial({
    map: tinTex,
    color: 0x0284c7,
    roughness: 0.45,
  });
  const redCrossMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.4,
  });

  // Stilted Clinic Platform & Pier extending +X to dockX
  const deck = new THREE.Mesh(new THREE.BoxGeometry(11, 0.3, 9.5), woodMat);
  deck.position.set(0, 1.35, 0);
  deck.castShadow = true;
  root.add(deck);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.8, 7.2), whiteWallMat);
  cabin.position.set(-1.2, 2.85, 0);
  cabin.castShadow = true;
  root.add(cabin);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 1.6, 4), tealRoofMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.set(-1.2, 5.05, 0);
  root.add(roof);

  // Red Cross Sign on Clinic Facade
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.2, 0.35), redCrossMat);
  crossV.position.set(2.45, 3.1, 0);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.35, 1.2), redCrossMat);
  crossH.position.set(2.45, 3.1, 0);
  root.add(crossV, crossH);

  // Floating Clinic Marker Sprite
  const clinicSprite = createFloatingMarkerSprite('clinic');
  clinicSprite.position.set(-1.2, 7.5, 0);
  root.add(clinicSprite);

  // Supply Crate waiting on the pier edge
  const supplyCrateOnDock = new THREE.Group();
  supplyCrateOnDock.position.set(3.8, 1.75, 0);
  const cBox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.65, 0.95), whiteWallMat);
  const cTop = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 0.3), redCrossMat);
  cTop.position.y = 0.3;
  supplyCrateOnDock.add(cBox, cTop);
  root.add(supplyCrateOnDock);

  // Cyan/White Docking Ring at (dockX, dockZ)
  const ringGeo = new THREE.RingGeometry(3.2, 3.75, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const dockRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    }),
  );
  dockRing.position.set(MEDICAL_DEPOT_CONFIG.dockX - MEDICAL_DEPOT_CONFIG.centerX, 0.08, 0);
  root.add(dockRing);

  return { root, dockRing, supplyCrateOnDock };
}

/**
 * Builds the Partially Submerged Kaliganj Canal Bridge (North-West Sector)
 * with a dynamic collapsed timber/debris blockade for Mission 4.
 */
export function createCanalBridgeMesh(): {
  root: THREE.Group;
  blockadeGroup: THREE.Group;
} {
  const root = new THREE.Group();
  root.position.set(CANAL_BRIDGE_CONFIG.centerX, 0, CANAL_BRIDGE_CONFIG.centerZ);

  const brickMat = new THREE.MeshStandardMaterial({
    color: 0x8c4a38,
    roughness: 0.88,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.82,
  });
  const logMat = new THREE.MeshStandardMaterial({
    color: 0x5c3d28,
    roughness: 0.9,
  });
  const warningMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.35,
  });

  const gap = CANAL_BRIDGE_CONFIG.passageHalfWidth;

  // West & East Brick Bridge Abutments
  [-gap - 4.2, gap + 4.2].forEach((ax) => {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(8.4, 3.8, 6.2), brickMat);
    pier.position.set(ax, 1.5, 0);
    pier.castShadow = true;
    root.add(pier);
  });

  // High Overhead Bridge Deck Span (boats can pass underneath when unblocked)
  const deckSpan = new THREE.Mesh(new THREE.BoxGeometry(gap * 2 + 16, 0.55, 5.6), concreteMat);
  deckSpan.position.set(0, 3.65, 0);
  deckSpan.castShadow = true;
  root.add(deckSpan);

  // Parapet Rails
  [-2.5, 2.5].forEach((rz) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(gap * 2 + 16, 0.75, 0.28), brickMat);
    rail.position.set(0, 4.3, rz);
    root.add(rail);
  });

  // Dynamic Blockade Group (Collapsed Girders, Floating Logs & Red Hazard Barriers)
  const blockadeGroup = new THREE.Group();
  blockadeGroup.visible = false;

  const logGeo = new THREE.CylinderGeometry(0.42, 0.46, gap * 2.1, 8);
  logGeo.rotateZ(Math.PI / 2);
  const log1 = new THREE.Mesh(logGeo, logMat);
  log1.position.set(0, 0.45, -0.8);
  log1.rotation.y = 0.12;
  const log2 = new THREE.Mesh(logGeo, logMat);
  log2.position.set(0, 0.95, 0.6);
  log2.rotation.y = -0.15;
  const fallenSlab = new THREE.Mesh(new THREE.BoxGeometry(gap * 1.8, 1.4, 1.8), concreteMat);
  fallenSlab.position.set(0, 1.1, 0);
  fallenSlab.rotation.z = -0.18;

  const hazardSign = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.1, 0.25), warningMat);
  hazardSign.position.set(0, 2.4, 1.6);

  blockadeGroup.add(log1, log2, fallenSlab, hazardSign);
  root.add(blockadeGroup);

  return { root, blockadeGroup };
}

/**
 * Builds Raised Earthen Courtyards & Submerged Island Banks to give the world rich geographical structure.
 */
export function createLandIslandsGroup(): THREE.Group {
  const group = new THREE.Group();
  const grassBankMat = new THREE.MeshStandardMaterial({
    color: 0x3f6a34,
    roughness: 0.92,
  });
  const mudEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x6b533b,
    roughness: 0.95,
  });

  for (const island of LAND_ISLANDS) {
    const ig = new THREE.Group();
    ig.position.set(island.x, 0, island.z);

    const mudBase = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.08, island.height, 12), mudEdgeMat);
    mudBase.scale.set(island.width * 0.52, 1, island.depth * 0.52);
    mudBase.position.y = island.height * 0.35;
    mudBase.receiveShadow = true;
    ig.add(mudBase);

    const grassTop = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 1.0, 0.18, 12), grassBankMat);
    grassTop.scale.set(island.width * 0.5, 1, island.depth * 0.5);
    grassTop.position.y = island.height * 0.78;
    grassTop.receiveShadow = true;
    ig.add(grassTop);

    group.add(ig);
  }

  return group;
}

/**
 * Builds lush low-poly Bangladeshi Tropical Vegetation closely matching the reference image:
 * - Multi-blade arching Banana plants (কলা গাছ) in bright vibrant yellow-green
 * - Tall ringed Coconut Palms (নারিকেল গাছ) with 8 drooping segmented fronds & coconuts
 * - Faceted low-poly Mango/Jackfruit canopies & Bamboo clusters
 */
export function createTropicalVegetationGroup(placements: TreePlacement[]): THREE.Group {
  return tropicalGrove(placements);
}

export interface ActiveDebrisVisual {
  def: DebrisDef;
  mesh: THREE.Group;
  baseX: number;
  baseZ: number;
}

export interface ActiveBreakableFragment {
  mesh: THREE.Mesh;
  offsetX: number;
  offsetZ: number;
  vx: number;
  vz: number;
  rotY: number;
  rotVel: number;
}

export interface ActiveBreakablePropVisual {
  def: BreakablePropDef;
  root: THREE.Group;
  intactGroup: THREE.Group;
  brokenGroup: THREE.Group;
  fragments: ActiveBreakableFragment[];
  isBroken: boolean;
}

export interface ActiveHyacinthVisual {
  x: number;
  z: number;
  radius: number;
  group: THREE.Group;
}

/**
 * Builds Raised Bamboo Walkways, Floating Logs with Green Leaf Shoots (matching reference!),
 * Floating Water Hyacinths, Breakable Bamboo Canal Fences / Fish Traps, and Current Zone Indicators.
 */
export function createVillagePropsGroup(
  walkways: BambooWalkwayDef[],
  debrisList: DebrisDef[],
  activeExtraDebrisIds: string[],
  hyacinthPatches: { x: number; z: number; radius: number }[],
  showCurrentStreaks = false,
  breakableProps: BreakablePropDef[] = [],
): {
  propsGroup: THREE.Group;
  debrisVisuals: ActiveDebrisVisual[];
  breakableVisuals: ActiveBreakablePropVisual[];
  hyacinthVisuals: ActiveHyacinthVisual[];
  currentStreakGroup: THREE.Group;
} {
  const propsGroup = new THREE.Group();
  const debrisVisuals: ActiveDebrisVisual[] = [];
  const breakableVisuals: ActiveBreakablePropVisual[] = [];
  const hyacinthVisuals: ActiveHyacinthVisual[] = [];

  const bambooMat = new THREE.MeshStandardMaterial({
    color: 0xb58d52,
    roughness: 0.82,
  });
  bambooMat.userData.pbrRole = 'bamboo';
  const logBarkMat = new THREE.MeshStandardMaterial({
    color: 0x6e472b,
    roughness: 0.88,
  });
  logBarkMat.userData.pbrRole = 'bark';
  const logEndMat = new THREE.MeshStandardMaterial({
    color: 0xa67853,
    roughness: 0.78,
  });
  const shootLeafMat = new THREE.MeshStandardMaterial({
    color: 0x6cb82e,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0x8d6e63,
    roughness: 0.8,
  });
  crateMat.userData.pbrRole = 'wood';
  const hyacinthLeafMat = new THREE.MeshStandardMaterial({
    color: 0x3b8728,
    roughness: 0.68,
  });
  const hyacinthFlowerMat = new THREE.MeshStandardMaterial({
    color: 0xc084fc,
    roughness: 0.5,
  });

  // 1. Bamboo Walkways (সাঁকো)
  for (const w of walkways) {
    const wg = new THREE.Group();
    wg.position.set(w.x, 0, w.z);
    wg.rotation.y = w.rotationY;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(w.length, 0.14, 1.35), bambooMat);
    deck.position.y = 1.25;
    deck.castShadow = true;
    wg.add(deck);

    const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 2.4, 6);
    [-w.length * 0.42, 0, w.length * 0.42].forEach((px) => {
      const p1 = new THREE.Mesh(postGeo, bambooMat);
      p1.position.set(px, 1.0, -0.6);
      const p2 = new THREE.Mesh(postGeo, bambooMat);
      p2.position.set(px, 1.0, 0.6);
      wg.add(p1, p2);
    });

    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, w.length, 6), bambooMat);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 2.1, -0.6);
    wg.add(rail);
    propsGroup.add(wg);
  }

  // 2. Floating Logs with Sprouting twigs/leaves (matches foreground log in reference!)
  const extraSet = new Set(activeExtraDebrisIds);
  for (const d of debrisList) {
    const isBase = !d.id.startsWith('deb_m');
    if (!isBase && !extraSet.has(d.id)) continue;

    const dg = new THREE.Group();
    dg.position.set(d.x, 0.06, d.z);
    dg.rotation.y = d.rotationY;

    if (d.kind === 'log' || d.kind === 'branch_log') {
      const logGeo = new THREE.CylinderGeometry(0.24, 0.27, 3.2, 10);
      logGeo.rotateZ(Math.PI / 2);
      const mainLog = new THREE.Mesh(logGeo, [logBarkMat, logEndMat, logEndMat]);
      mainLog.castShadow = true;
      dg.add(mainLog);

      if (d.kind === 'branch_log') {
        const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.75, 6), logBarkMat);
        twig.position.set(-0.4, 0.35, 0);
        twig.rotation.z = 0.45;
        dg.add(twig);

        const leafGeo = new THREE.SphereGeometry(1, 10, 6);
        leafGeo.scale(0.18, 0.035, 0.08);
        leafGeo.translate(0.14, 0, 0);
        for (const [lx, ly, lz, rz] of [
          [-0.6, 0.65, 0.05, 0.8],
          [-0.45, 0.68, -0.08, -0.4],
          [0.35, 0.35, 0, -0.5],
        ]) {
          const lf = new THREE.Mesh(leafGeo, shootLeafMat);
          lf.position.set(lx, ly, lz);
          lf.rotation.z = rz;
          dg.add(lf);
        }
      }
    } else if (d.kind === 'bamboo_raft') {
      const poleGeo = new THREE.CylinderGeometry(0.1, 0.1, 3.1, 6);
      poleGeo.rotateZ(Math.PI / 2);
      for (let i = -2; i <= 2; i++) {
        const pole = new THREE.Mesh(poleGeo, bambooMat);
        pole.position.set(0, 0.06, i * 0.22);
        dg.add(pole);
      }
    } else {
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.7, 1.05), crateMat);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.8), bambooMat);
      c2.position.set(0.9, -0.05, 0.4);
      c2.rotation.y = 0.4;
      dg.add(c1, c2);
    }

    propsGroup.add(dg);
    debrisVisuals.push({
      def: d,
      mesh: dg,
      baseX: d.x,
      baseZ: d.z,
    });
  }

  // 3. Category C: Floating Water Hyacinth Clusters (কচুরিপানা) — Soft Vegetation
  const padGeo = new THREE.SphereGeometry(1, 12, 6);
  padGeo.scale(0.46, 0.055, 0.32);
  const flowerGeo = new THREE.SphereGeometry(0.1, 8, 5);
  for (const patch of hyacinthPatches) {
    const pg = new THREE.Group();
    pg.position.set(patch.x, 0.04, patch.z);
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2 + (i % 2) * 0.4;
      const dist = (i % 3) * (patch.radius * 0.34);
      const pad = new THREE.Mesh(padGeo, hyacinthLeafMat);
      pad.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      pg.add(pad);

      if (i % 2 === 0) {
        const bloom = new THREE.Mesh(flowerGeo, hyacinthFlowerMat);
        bloom.position.set(pad.position.x, 0.2, pad.position.z);
        pg.add(bloom);
      }
    }
    propsGroup.add(pg);
    hyacinthVisuals.push({
      x: patch.x,
      z: patch.z,
      radius: patch.radius,
      group: pg,
    });
  }

  // 4. Category D: Breakable Lightweight Bamboo Canal Fences & Fish-Trap Barriers
  const stakeGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.45, 7);
  const crossPoleGeo = new THREE.CylinderGeometry(0.045, 0.045, 3.1, 7);
  crossPoleGeo.rotateZ(Math.PI / 2);
  const fragPoleGeo = new THREE.CylinderGeometry(0.05, 0.055, 1.45, 7);
  fragPoleGeo.rotateZ(Math.PI / 2);

  for (const bp of breakableProps) {
    const root = new THREE.Group();
    root.position.set(bp.x, 0, bp.z);
    root.rotation.y = bp.rotationY;

    const intactGroup = new THREE.Group();
    for (let i = -2; i <= 2; i++) {
      const stake = new THREE.Mesh(stakeGeo, bambooMat);
      stake.position.set(i * 0.68, 0.42, (i % 2) * 0.06);
      stake.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.05;
      stake.castShadow = true;
      intactGroup.add(stake);
    }
    const barTop = new THREE.Mesh(crossPoleGeo, bambooMat);
    barTop.position.set(0, 0.82, 0.04);
    barTop.castShadow = true;
    const barMid = new THREE.Mesh(crossPoleGeo, bambooMat);
    barMid.position.set(0, 0.44, -0.04);
    intactGroup.add(barTop, barMid);
    root.add(intactGroup);

    const brokenGroup = new THREE.Group();
    brokenGroup.visible = false;
    const fragments: ActiveBreakableFragment[] = [];
    for (let f = 0; f < 4; f++) {
      const fMesh = new THREE.Mesh(fragPoleGeo, bambooMat);
      const angle = (f / 4) * Math.PI * 2 + 0.35;
      const ox = (f - 1.5) * 0.65;
      const oz = (f % 2 === 0 ? 1 : -1) * 0.25;
      fMesh.position.set(ox, 0.06, oz);
      fMesh.rotation.y = angle * 0.4;
      brokenGroup.add(fMesh);
      fragments.push({
        mesh: fMesh,
        offsetX: ox,
        offsetZ: oz,
        vx: Math.cos(angle) * 2.4,
        vz: Math.sin(angle) * 2.4,
        rotY: fMesh.rotation.y,
        rotVel: (f % 2 === 0 ? 1 : -1) * 1.9,
      });
    }
    root.add(brokenGroup);
    propsGroup.add(root);

    breakableVisuals.push({
      def: bp,
      root,
      intactGroup,
      brokenGroup,
      fragments,
      isBroken: false,
    });
  }

  // 5. Current Zone Surface Flow Indicators (Visible when Mission has active currents)
  const currentStreakGroup = new THREE.Group();
  currentStreakGroup.visible = showCurrentStreaks;
  const streakMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const streakGeo = new THREE.PlaneGeometry(0.65, 5.5);
  streakGeo.rotateX(-Math.PI / 2);

  for (let z = -105; z <= 25; z += 18) {
    for (const x of [66, 84, 100]) {
      const s = new THREE.Mesh(streakGeo, streakMat);
      s.position.set(x + (z % 7), 0.09, z);
      currentStreakGroup.add(s);
    }
  }
  propsGroup.add(currentStreakGroup);

  return {
    propsGroup,
    debrisVisuals,
    breakableVisuals,
    hyacinthVisuals,
    currentStreakGroup,
  };
}

/**
 * Applies downloaded 1K CC0 PBR normal maps, roughness maps, and diffuse textures
 * across all tagged architectural & natural materials (tin roofs, bamboo walls, clay plaster,
 * wood planks, tree bark, and weathered concrete), while preserving the warm Bangladeshi palette.
 */
export function applyLoadedPbrMaterialsToScene(scene: THREE.Scene, assets: LoadedPbrMaterialMaps): void {
  const normalScaleTin = new THREE.Vector2(1.25, 1.25);
  const normalScaleBamboo = new THREE.Vector2(1.1, 1.1);
  const normalScalePlaster = new THREE.Vector2(0.75, 0.75);
  const normalScaleWood = new THREE.Vector2(0.95, 0.95);
  const normalScaleBark = new THREE.Vector2(1.15, 1.15);
  const normalScaleConcrete = new THREE.Vector2(0.85, 0.85);

  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const role = mat.userData?.pbrRole;

      if (role === 'tin') {
        if (assets.corrugatedTin.map) mat.map = assets.corrugatedTin.map;
        if (assets.corrugatedTin.normalMap) {
          mat.normalMap = assets.corrugatedTin.normalMap;
          mat.normalScale.copy(normalScaleTin);
        }
        if (assets.corrugatedTin.roughnessMap) {
          mat.roughnessMap = assets.corrugatedTin.roughnessMap;
          mat.roughness = 0.65;
        }
        mat.needsUpdate = true;
      } else if (role === 'bamboo') {
        if (assets.bambooWall.map) {
          mat.map = assets.bambooWall.map;
          mat.color.setHex(0xdfc298);
        }
        if (assets.bambooWall.normalMap) {
          mat.normalMap = assets.bambooWall.normalMap;
          mat.normalScale.copy(normalScaleBamboo);
        }
        if (assets.bambooWall.roughnessMap) {
          mat.roughnessMap = assets.bambooWall.roughnessMap;
          mat.roughness = 0.88;
        }
        mat.needsUpdate = true;
      } else if (role === 'plaster') {
        if (assets.clayPlaster.map && mat.name !== 'Limewashed school') mat.map = assets.clayPlaster.map;
        if (assets.clayPlaster.normalMap) {
          mat.normalMap = assets.clayPlaster.normalMap;
          mat.normalScale.copy(normalScalePlaster);
        }
        if (assets.clayPlaster.roughnessMap) {
          mat.roughnessMap = assets.clayPlaster.roughnessMap;
          mat.roughness = 0.88;
        }
        mat.needsUpdate = true;
      } else if (role === 'wood') {
        if (assets.woodPlanks.map) {
          mat.map = assets.woodPlanks.map;
        }
        if (assets.woodPlanks.normalMap) {
          mat.normalMap = assets.woodPlanks.normalMap;
          mat.normalScale.copy(normalScaleWood);
        }
        if (assets.woodPlanks.roughnessMap) {
          mat.roughnessMap = assets.woodPlanks.roughnessMap;
          mat.roughness = 0.82;
        }
        mat.needsUpdate = true;
      } else if (role === 'bark') {
        if (assets.treeBark.map) {
          mat.map = assets.treeBark.map;
          mat.color.setHex(0xc8a88a);
        }
        if (assets.treeBark.normalMap) {
          mat.normalMap = assets.treeBark.normalMap;
          mat.normalScale.copy(normalScaleBark);
        }
        if (assets.treeBark.roughnessMap) {
          mat.roughnessMap = assets.treeBark.roughnessMap;
          mat.roughness = 0.9;
        }
        mat.needsUpdate = true;
      } else if (role === 'concrete') {
        if (assets.concrete.map) {
          mat.map = assets.concrete.map;
        }
        if (assets.concrete.normalMap) {
          mat.normalMap = assets.concrete.normalMap;
          mat.normalScale.copy(normalScaleConcrete);
        }
        if (assets.concrete.roughnessMap) {
          mat.roughnessMap = assets.concrete.roughnessMap;
          mat.roughness = 0.88;
        }
        mat.needsUpdate = true;
      }
    }
  });
}

/**
 * Clones the downloaded CC0 Poly Haven glTF 3D botanical fern model (fern_02_1k.gltf)
 * across raised earthen village banks and island courtyards for authentic close-up foliage detail.
 */
export function populateBundledGltfFerns(template: THREE.Group, targetContainer: THREE.Group): void {
  const placements: [number, number, number, number, number][] = [
    [-9.5, 0.42, 20.5, 2.2, 0.4],
    [-10.2, 0.42, 9.2, 2.4, 1.7],
    [17.5, 0.42, 12.8, 2.3, 2.5],
    [4.5, 0.52, -23.5, 2.5, 0.9],
    [12.5, 0.52, -23.5, 2.4, 2.1],
    [-22.0, 0.42, 18.0, 2.3, 1.2],
    [30.0, 0.42, 18.0, 2.3, 0.5],
    [-80.0, 0.5, 18.0, 2.5, 1.9],
    [-104.0, 0.55, -84.0, 2.5, 0.8],
    [42.0, 0.6, -58.0, 2.4, 2.3],
    [128.0, 0.55, -44.0, 2.5, 1.4],
    [6.0, 0.6, -152.0, 2.5, 0.3],
  ];

  for (const [fx, fy, fz, scale, rotY] of placements) {
    const clone = template.clone(true);
    clone.position.set(fx, fy, fz);
    clone.rotation.y = rotY;
    clone.scale.setScalar(scale);
    targetContainer.add(clone);
  }
}

/**
 * Clones the downloaded CC0 Poly Haven glTF 3D botanical shrub model (shrub_02_1k.gltf)
 * across raised earthen island shorelines, house compounds, and shelter banks.
 */
export function populateBundledGltfShrubs(template: THREE.Group, targetContainer: THREE.Group): void {
  const placements: [number, number, number, number, number][] = [
    [-11.0, 0.42, 17.5, 1.85, 0.9],
    [18.8, 0.42, 5.2, 1.9, 1.8],
    [1.8, 0.52, -24.5, 2.0, 0.3],
    [15.2, 0.52, -24.5, 1.95, 2.4],
    [-25.5, 0.42, 10.5, 1.9, 1.5],
    [33.5, 0.42, 11.5, 1.85, 0.7],
    [-84.0, 0.5, 8.0, 2.1, 2.1],
    [-108.0, 0.55, -90.0, 2.1, 1.1],
    [42.0, 0.6, -68.0, 2.0, 0.4],
    [131.0, 0.55, -52.0, 2.05, 1.9],
    [12.0, 0.6, -155.0, 2.1, 2.7],
  ];

  for (const [sx, sy, sz, scale, rotY] of placements) {
    const clone = template.clone(true);
    clone.position.set(sx, sy, sz);
    clone.rotation.y = rotY;
    clone.scale.setScalar(scale);
    targetContainer.add(clone);
  }
}
