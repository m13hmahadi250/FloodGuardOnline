import { loadFromLegacy, sampleGroundSurface, truckResponse, marineResponse, environmentCurrent, stepHeliInEnvironment, stepSling } from '../shared/vehicleDynamics';
import { installRescueBoatDetails, installCraneDetails, updateVehicleRealism, setVehicleDetail, setVehicleVariantDetails } from './graphics/vehicleRealism';
import { updateHumanRealism } from './graphics/humanFigure';
import { GraphicsPanel, formatPerformance } from './graphics/graphicsPanel';
import { PresentationRenderer } from './graphics/presentationRenderer';
import { AdaptiveGraphicsBudget, adaptiveGraphics, qualityPreset, type GraphicsOptions, type GraphicsPreset } from './graphics/quality';
import { assetLoadStatus } from './graphics/assetLoadStatus';
import { EnvironmentRealism } from './graphics/environmentRealism';
import { environmentForMission, sampleEnvironment } from './world/environment';
import {reachContact} from './graphics/boardingPose';
import { plantLandingBank,marketSkiff } from './graphics/landingBank';
import { RadioVoice } from './audio/radioVoice';
import { VesselFoam } from './graphics/vesselFoam';
import {vivaOverlay} from './graphics/vivaOverlay';
import {addCharLife,landingSign} from './graphics/charLife';
import {windEast,windNorth} from './world/monsoon';
import { exposure, surveyCurrent, passengerDraft, steeringGain } from './world/waterZones';
/**
 * relief.ts — THE GAME (Bangladesh Flood Rescue Convoy, FLOODGUARD · বন্যার প্রহরী).
 *
 * This single file runs all six levels: it builds the 3D world, simulates every vehicle, runs the mission state machine,
 * draws the HUD and handles saving. Everything is inside `startRelief(host)`, called from main.tsx when the URL hash is #relief.
 *
 * MISSION STATE MACHINE  (variable `stage`)
 *   0 depots        drive the truck to the depot(s) and load cargo
 *   1 ferry ramp    (roadside checks) drive onto the ferry deck and park on the stripes
 *   2 ferry         walk to the console, start the ferry, steer through the buoy gates, moor at the far ghat
 *   3 dock          walk back to the truck, drive off the ferry, park in the CRANE BAY
 *   4 crane         release the lashings, work the player-operated crane (launch the boat, load cargo)
 *   5 operation     boat rescue (objectives list `objs`); level 5 sails a ship first, level 6 flies the helicopter first
 *   6 finished      summary and stars
 * `ctl` says what the player is controlling right now: 'truck' | 'foot' | 'ferry' | 'boat' | 'heli' | 'ship'.
 *
 * SECTIONS OF THIS FILE (search for the banner text)
 *   ROAD STYLES ............ per-level road width / bends / surface (v13)
 *   road markings .......... edge lines, dashes, median, poles, lamps per road style
 *   far transfer ghat ...... apron, quay, crane bay painted on the ground, bollards
 *   ferry .................. double-ended ferry, bow ramp, deck stripes
 *   portal crane ........... the crane structure (legs, boom, trolley, hook, sling lines, booth)
 *   river features ......... current zone, floating debris, reeds, destination beacon, day/dusk look (setLook)
 *   level 6 / level 5 ...... helipad + flooded school roof + field clinic / cargo ship + channel + anchorage
 *   v5 state ............... S (mission state saved in checkpoints), impact(), briefing and motor pool UI
 *   cargo / boat loads ..... depots, truck slots, seats and crates in the boat
 *   trailer, deck, bay ..... parking checks (deckCheck, bayCheck) and collision at the dock
 *   player-operated crane .. craneTick(), hooking, sway, clearance, craneNeeds()
 *   people, objectives ..... villagers, Obj list per level, advance() stage changes, saving/restore, finishLevel()
 *   chars and islands ...... shoals (v13): sandbars beside houses and islands, grounding + collision
 *   road hazards, resume ... potholes, saved-game loader, keyboard handlers
 *   HUD, minimap, step() ... map(), step() = ALL VEHICLE PHYSICS at a fixed 120 Hz, then frame() = per-frame update + render
 *
 * PHYSICS LIVES IN:  step() (truck friction circle, boat thrust/planing/drag/current, ferry and ship inertia),
 *   heliSim.ts (helicopter), trailerSim.ts (articulated trailer maths), roadSurface.ts (mud grip).
 * DEBUG: opening the page with ?debug exposes window.__flood (used by tests/*.py to jump between stages).
 */
import { riverLand as bankHeight, riverRoute, cargoKilometresLeft, cargoChannel, terminals, itinerary, safeWaterPoint, type Point } from './world/atlasRiver';
import { chartPaper, inkRoute, bounds as atlasBounds, drawBriefing } from './graphics/atlasChart';
import { addAtlasLandscape } from './graphics/atlasLandscape';
import { buildShoals, type Shoal } from './graphics/shoals';
import { chapters, airCalls, riverCalls, depotMessages } from './story';
/**
 * Campaign entry point. Read startRelief in order: build the world, configure the mission, attach inputs, then run frame(). Each frame collects controls, advances fixed physics steps, updates meshes, and sends feedback to the HUD, speakers and controller.
 * Referenced by: main.tsx.
 */
import { dressGhat } from './graphics/ghat';
import { loadSaveData } from './storage/saveSystem';
import { ferryDetails, mooredLaunch } from './graphics/portVessels';
import {deckFloor} from './world/ferryDeck';
import {approachOffset, westBankX, rampCentre, rampWidth, landingSupport} from './world/westLanding';
import {roadSection, craneRate, pierContact} from './world/shoreHandling';
import { Controller } from './controller';
import { addMud, roadRise } from './roadSurface';
import { BOAT_SPECS as BS } from './world/fleet';
import { dispatchGear } from './dispatchGear';
import { expeditionSound } from './expeditionSound';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FloodWaterSurface, WakeParticlePool, sampleWaterHeight } from './graphics/waterAndEffects';
import {
  createRescueBoatMesh,
  createSchoolShelterMesh,
  createVillagerCharacterMesh,
  setVillagerPostureAndVest,
  createTinHouseMesh,
  createCorrugatedTinTexture,
  createBambooWeaveTexture,
  createPlasterWallTexture,
  createContactShadowTexture,
} from './graphics/proceduralAssets';
import { tropicalGrove } from './graphics/riverArt';
import { Atmosphere, LOOKS, type LookName } from './graphics/atmosphere';
import { createTruck, createTrailer } from './graphics/vehicles';
import { createHelicopter } from './graphics/helicopter';
import { createCargoShip } from './graphics/ship';
import { newHeli, stepHeli, hoverOk, HELI, type HeliState } from './heliSim';
import { makeItem, type Item } from './graphics/cargo';
import { LEVELS, levelOf, type Depot } from './levels';
import {
  RIG,
  initTrailer,
  stepTrailer,
  hitchPoint,
  foldAngle,
  trailerHeading,
  trailerCorners,
  truckCorners,
  type TrailerState,
} from './trailerSim';
import {
  obb,
  cornersInsideRect,
  hitObstacle,
  obbOverlapsRect,
  wrapPi,
  type Obstacle,
  type V2,
} from './geometry2d';
import { SHELTER_CONFIG, VILLAGE_HOUSES } from './world/mapData';
import type { MultiplayerClient } from './network/multiplayerClient';
import type { WorldSnapshot } from '../shared/gameTypes';
import { LiveGamepad } from './network/liveGamepad';
import { ExpeditionMultiplayer } from './network/expeditionMultiplayer';
import { PlayerReplication } from './network/playerReplication';
import { seatPosition } from '../shared/vehiclePhysics';
import { MultiplayerHUD } from './network/multiplayerHUD';
import {isGameMenuFocus,RELEASE_GAME_INPUT} from './network/teamUI';

/**
 * ROAD STYLES (v13): every level drives on a different kind of road. `half` is the half-width in metres (the whole game
 * computes parking, clamps, shoulders and the minimap from it), `curves` = [amp1, wavelength1, amp2, wavelength2] of the two
 * sine bends that make the centre line, `tint`/`rough` colour and wetness of the asphalt, `shoulder` colour of the verge.
 */
interface RoadStyle {
  name: string; half: number; curves: [number, number, number, number]; tint: number; rough: number; shoulder: number;
  marks: 'faded' | 'centre' | 'double' | 'lanes' | 'highway'; poles: boolean; lamps: boolean;
}
const ROAD_STYLES: RoadStyle[] = [
  { name: 'Village earth-and-brick lane', half: 9, curves: [30, 150, 9, 64], tint: 0xcdb28a, rough: 0.95, shoulder: 0x8a7556, marks: 'faded', poles: true, lamps: false },
  { name: 'District road', half: 11, curves: [38, 130, 12, 68], tint: 0xe6e6e6, rough: 0.85, shoulder: 0x6c7f45, marks: 'centre', poles: true, lamps: false },
  { name: 'Winding hill road', half: 12, curves: [52, 118, 16, 55], tint: 0xcfcac0, rough: 0.8, shoulder: 0x8b8a82, marks: 'double', poles: false, lamps: false },
  { name: 'Wide haulage road', half: 16, curves: [34, 175, 7, 82], tint: 0xf2f0ea, rough: 0.78, shoulder: 0x7a8a52, marks: 'lanes', poles: false, lamps: false },
  { name: 'Highway with median', half: 18, curves: [24, 210, 5, 95], tint: 0x8e8e90, rough: 0.7, shoulder: 0x6c7f45, marks: 'highway', poles: false, lamps: true },
  { name: 'Storm-wet detour road', half: 13, curves: [56, 108, 18, 50], tint: 0x6a6e74, rough: 0.42, shoulder: 0x56633f, marks: 'centre', poles: true, lamps: true },
];
const STYLE_ID = (() => { const q = Number(new URLSearchParams(location.search).get('campaign')); return Number.isInteger(q) && q >= 1 && q <= 6 ? q : 1; })();
const ROAD_STYLE = ROAD_STYLES[STYLE_ID - 1];
const GHAT_X = westBankX; // West-bank terminal; road, ramp, boarding tests and chart share this origin.
const roadX = (z: number) =>
  GHAT_X + (z < 126 ? approachOffset(z) : ROAD_STYLE.curves[0] * (1 - Math.cos((z - 126) / ROAD_STYLE.curves[1])) + ROAD_STYLE.curves[2] * (1 - Math.cos((z - 126) / ROAD_STYLE.curves[3])));
const query = Number(new URLSearchParams(location.search).get('campaign'));
const mission = Number.isInteger(query) && query >= 1 && query <= 6 ? query : 1;
const level = levelOf(mission);
const dispatch = {
  name: level.name,
  kit: level.depots.map((d) => d.label).join(' + '),
  depot: level.depots[0].z,
};
const gateCount = level.gates;
const startZ = 960 + mission * 18,
  depotZ = dispatch.depot;
// The paved half-width is shared by both road meshes and the driveable corridor.
const ROAD_HALF = ROAD_STYLE.half;
const DRIVE_HALF = ROAD_HALF - 1.5;
const EXT_BED = mission !== 1; // load-carrier bed with room for four crates or pallets
const FERRY_HALF = level.trailer ? 20 : 18; // half deck length (m)
const FERRY_Z0 = 20.45 - FERRY_HALF - 0.15; // ferry centre z at the origin ramp (stern stays at the ramp)
const PARK_REL = level.trailer || EXT_BED ? -FERRY_HALF + 3.7 : 0.6; // truck origin z relative to the ferry centre when parked
const DOCK = {
  ferryX: 73 - FERRY_HALF - 1.2,
  ferryZ: -52,
  heading: -Math.PI / 2,
  apron: { minx: 73, maxx: 185, minz: -100, maxz: 6 },
  bay: { cx: 87, halfW: 4.3, minz: -96, maxz: -69 },
  console: { x: 95.6, z: -68.4 },
  legZ: -66,
  launch: { x: 87, z: -108 },
};
const BYP = { z0: 505, z1: 675, amp: 24, min: 565, max: 620 }; // main road is damaged on [min,max]; the bypass leaves and rejoins it
const bypassX = (z: number) => {
  if (z <= BYP.z0 || z >= BYP.z1) return roadX(z);
  const u = (z - BYP.z0) / (BYP.z1 - BYP.z0);
  return roadX(z) + BYP.amp * Math.sin(Math.PI * u) ** 2;
};
export function startRelief(host: HTMLElement, multiplayer?: MultiplayerClient) {
  let disposed=false;
  host.innerHTML =
    '<section id="op"><div id="viewport"></div><div id="brand"><b>FLOODGUARD</b><small id="mname"></small></div><div id="topbar"><span class="obj"><i class="pin"></i><b id="task"></b></span><span class="cell"><small id="c1l">Rescued</small><b id="rescued">0 / 3</b></span><span class="cell"><small>Time</small><b id="clock">13:00</b></span><span class="cell"><small id="capacityLabel">Payload</small><b id="seats">0 / 4</b></span></div><aside><canvas id="chart" width="208" height="170"></canvas><span id="distance"></span><span id="legend"></span></aside><div id="panel"></div><div id="speedo"><b id="kmh">0</b><small>km/h</small><div id="bar"></div></div><div id="phase"></div><article><div id="status"></div><progress id="hold" max="1" value="0"></progress></article><footer id="keys"></footer><nav><button id="sound">Sound on</button><button id="look">Free look</button><button id="quality">Graphics: High</button><button id="pause">Pause</button><button id="exit">Menu</button></nav><div id="rev" hidden><small>REVERSE CAMERA</small></div><div id="vignette"></div><div id="end" hidden></div></section>';
  const el = (id: string) => document.getElementById(id)!;
  const recovery=document.createElement('button');recovery.textContent='↻ Refloat · R / L3';recovery.hidden=true;
  recovery.onclick=()=>refloat();el('op').querySelector('nav')!.prepend(recovery);
  const preferences = loadSaveData().settings;
  let startLow = preferences.qualityPreset === 'Low' || (preferences.qualityPreset === 'Auto' && matchMedia('(pointer: coarse)').matches);
  const chapter = chapters[mission - 1];
  const radio = document.createElement('section');
  radio.id = 'storyRadio';
  radio.lang = 'bn';
  radio.hidden = true;
  radio.setAttribute('role', 'status');
  radio.innerHTML = '<small></small><p></p>';
  el('op').append(radio);
  let nextCall=0,callUntil=0,callCaption='';
  let lastTransmission = '', riverEntryTime = -1;
  const voice = new RadioVoice(preferences.masterVolume);
  let voiceEnabled=true;
  try{voiceEnabled=localStorage.getItem('floodguard.radio')!=='off';}catch{}
  const toggle=document.createElement('button');
  const updateVoiceToggle=()=>{toggle.textContent=voiceEnabled?'Radio voice: On':'Radio voice: Off';toggle.setAttribute('aria-pressed',String(voiceEnabled));};
  updateVoiceToggle();
  el('op').querySelector('nav')!.append(toggle);
  function replayCaption(){
    if(started && !paused && !muted && voiceEnabled)voice.say(radio.lastElementChild?.textContent||'');
  }
  toggle.onclick=()=>{
    voiceEnabled=!voiceEnabled;
    try{localStorage.setItem('floodguard.radio',voiceEnabled?'on':'off');}catch{}
    updateVoiceToggle();
    if(voiceEnabled)replayCaption();else voice.stop();
  };
  // Reuse the subtitle nodes. Only new transmissions are announced to assistive technology.
  const transcript:string[]=[];
  function transmit(speaker: string, line: string) {
    const key = speaker + line;
    if (lastTransmission === key) return;
    lastTransmission = key;
    transcript.push(speaker+" · "+line);
    if(transcript.length>40)transcript.shift();
    if(started && voiceEnabled && !paused && !muted){voice.say(line);}
    radio.hidden = false;
    radio.firstElementChild!.textContent = '◉  রেডিও  /  ' + speaker;
    radio.lastElementChild!.textContent = line;
  }
  el('mname').textContent = 'Mission ' + mission + ' · ' + dispatch.name;
  const scene = new T.Scene();
  const assetStatus=assetLoadStatus(el('op'));
  const environmentConfig=environmentForMission(mission);
  let environmentSample=sampleEnvironment(environmentConfig,0);
  let rainfall=0;
  scene.fog = new T.FogExp2(0xa5ccda, 0.004);
  new HDRLoader().load('/assets/environment/kloppenheim_06_puresky_1k.hdr', (sky) => {
    if(disposed){sky.dispose();return;}
    sky.mapping = T.EquirectangularReflectionMapping;
    scene.environment = sky;
    atmo?.apply(atmo.look);
  });
  const camera = new T.PerspectiveCamera(54, 1, 0.15, 680);
  let renderer: T.WebGLRenderer;
  let atmo: Atmosphere | undefined;
  try {
    renderer = new T.WebGLRenderer({ antialias: true, powerPreference:'high-performance' });
  } catch {
    el('viewport').innerText = 'WebGL 2 is required. Enable hardware acceleration and reload.';
    el('exit').onclick = leaveExpedition;
    return;
  }
  el('viewport').append(renderer.domElement);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.outputColorSpace=T.SRGBColorSpace;
  const presentation=new PresentationRenderer(renderer,scene,camera);
  if(preferences.qualityPreset==='Auto')startLow=qualityPreset('Auto',presentation.capabilities).detail==='Low';
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const hemi = new T.HemisphereLight(0xe0f2ff, 0x6b6654, 1.8);
  scene.add(hemi);
  const sun = new T.DirectionalLight(0xffe4b7, 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, far: 160 });
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);
  atmo = new Atmosphere(scene, hemi, sun, renderer);
  atmo.apply(mission === 6 ? 'dusk' : 'day');
  const loader = new T.TextureLoader();
  const color = (c: number) => new T.MeshStandardMaterial({ color: c, roughness: 0.74 });
  function surface(prefix: string, repeatX: number, repeatY: number) {
    const tex = (suffix: string) => {
      const t = loader.load('/assets/textures/' + prefix + '_' + suffix + '_1k.jpg');
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.repeat.set(repeatX, repeatY);
      t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      return t;
    };
    const map = tex('diff');
    map.colorSpace = T.SRGBColorSpace;
    return new T.MeshStandardMaterial({
      map,
      normalMap: tex('nor_gl'),
      roughnessMap: tex('rough'),
      roughness: 0.82,
    });
  }
  // road: texture + per-level tint and wetness (see ROAD_STYLES)
  const road = surface('concrete_floor_worn_001', 2, 27),
    wood = surface('wood_planks', 2, 4),
    metal = color(0x354c55),
    green = color(0x216c5c),
    orange = color(0xe38528),
    cream = color(0xe2dcca),
    black = color(0x262b2c);
  road.color.setHex(ROAD_STYLE.tint);
  road.roughness = ROAD_STYLE.rough;
  const normal = loader.load('/assets/textures/waternormals.jpg');
  const water = new FloodWaterSurface(startLow?'Low':'High', normal);
  scene.add(water.mesh, water.reflection);
  const cladding = surface('corrugated_iron_02', 2, 2),
    grain = surface('wood_planks', 1, 1);
  function finish(material: T.MeshStandardMaterial, source: T.MeshStandardMaterial) {
    material.normalMap = source.normalMap;
    material.roughnessMap = source.roughnessMap;
    material.normalScale.setScalar(0.16);
    material.roughness = 0.66;
    material.metalness = 0.26;
  }
  finish(green, cladding);
  finish(orange, cladding);
  finish(metal, cladding);
  const roadMaps = new Map<string,T.Texture>();
  function roadTexture(size: string) {
    const existing = roadMaps.get(size);
    if (existing) return existing;
    const t = loader.load('/assets/road/asphalt_' + size + '.webp');
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(2, 44);
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    roadMaps.set(size,t);
    return t;
  }
  road.map = roadTexture(startLow ? "1k" : "4k");
  road.normalMap = loader.load('/assets/road/asphalt_normal.jpg');
  road.normalMap.wrapS = road.normalMap.wrapT = T.RepeatWrapping;
  road.normalMap.repeat.set(2, 44);
  road.normalScale.setScalar(0.48);
  water.mesh.scale.set(4, 1, 4);
  water.reflection.scale.set(4, 4, 1);
  const wake = new WakeParticlePool(startLow?45:90);
  scene.add(wake.instancedMesh);
  const vesselFoam = new VesselFoam();
  scene.add(vesselFoam.mesh);
  let lastBow = NaN, bowVelocity = 0, nextSlap = 0, slapCount = 0;
  new GLTFLoader().load('/assets/models/dock-lantern.glb', (asset) => {
    const bounds = new T.Box3().setFromObject(asset.scene),
      size = bounds.getSize(new T.Vector3());
    for (const [x, z] of [
        [-155, -349],
      [257, -659],
      [508, -216.8],
    ]) {
      const lamp = asset.scene.clone();
      lamp.scale.setScalar(1.05 / size.y);
      lamp.position.set(x, 1.47 - bounds.min.y * lamp.scale.y, z);
      scene.add(lamp);
    }
  });
  function box(
    parent: T.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    m: T.Material,
    round = 0,
  ) {
    const mesh = new T.Mesh(
      round ? new RoundedBoxGeometry(w, h, d, 2, round) : new T.BoxGeometry(w, h, d),
      m,
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function group(x: number, z: number) {
    const g = new T.Group();
    g.position.set(x, 0, z);
    scene.add(g);
    return g;
  }
  function ribbon(
    width: number,
    height: number,
    material: T.Material,
    cx: (z: number) => number = roadX,
    z0 = 21,
    z1 = (startZ + 42),
  ) {
    const pos: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    for (let z = z0, i = 0; z <= z1; z += 5, i++) {
      for (const side of [-1, 1]) {
        pos.push(cx(z) + (side * width) / 2, height + roadRise(z,mission), z);
        uv.push(((side + 1) / 2) * width / 10, z / 180);
      }
      if (i) {
        const n = i * 2;
        idx.push(n - 2, n, n - 1, n - 1, n, n + 1);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new T.Mesh(g, material);
    m.receiveShadow = true;
    scene.add(m);
  }
  function embank(
    width: number,
    height: number,
    slope: number,
    material: T.Material,
    cxf: (z: number) => number = roadX,
    z0 = 21,
    z1 = (startZ + 42),
  ) {
    const pos: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    for (let z = z0, i = 0; z <= z1; z += 5, i++) {
      const cx = cxf(z);
      for (const [dx, y] of [
        [-width / 2 - slope, -0.6],
        [-width / 2, height],
        [width / 2, height],
        [width / 2 + slope, -0.6],
      ]) {
        pos.push(cx + dx, y + (y>0 ? roadRise(z,mission) : 0), z);
        uv.push(dx / 6, z / 6);
      }
      if (i) {
        const a = (i - 1) * 4,
          b = i * 4;
        for (let k = 0; k < 3; k++) idx.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new T.Mesh(g, material);
    m.receiveShadow = true;
    scene.add(m);
  }
  const bankSoil=surface('landing_mud',1.5,1.5);
  bankSoil.color.setHex(0xb5ba8d);bankSoil.side=T.DoubleSide;
  embank(2 * ROAD_HALF + 6, 1.15, 4.5, bankSoil);
  ribbon(2 * ROAD_HALF, 1.3, road, roadX, 126);
  // Ribbon UVs span ten metres across and 180 metres along the road.
  // Keep stones the same physical size on both axes.
  const gravel = surface('landing_mud',2.5,45);
  gravel.normalScale.setScalar(.72);
  gravel.roughness=.94;
  ribbon(2 * ROAD_HALF, 1.3, gravel, roadX,21,126);
  if (level.bypass) {
    embank(
      2 * ROAD_HALF + 6,
      1.14,
      4.5,
      new T.MeshStandardMaterial({ color: ROAD_STYLE.shoulder, roughness: 1, side: T.DoubleSide }),
      bypassX,
      BYP.z0,
      BYP.z1,
    );
    ribbon(2 * ROAD_HALF, 1.305, road, bypassX, BYP.z0, BYP.z1);
  }
  // ---- road markings, median, poles and lamps — different for each road style ------------------------------------------------
  {
    const white = new T.MeshBasicMaterial({ color: 0xf1efe6 }), yellow = new T.MeshBasicMaterial({ color: 0xe9c43a });
    const line = (off: number, w: number, mat: T.Material, h = 1.318) => ribbon(w, h, mat, (z: number) => roadX(z) + off,126);
    const dashes = (off: number, mat: T.Material, len = 3.5, gap = 12) => {
      const n = Math.floor((startZ - 90) / gap), inst = new T.InstancedMesh(new T.BoxGeometry(0.16, 0.015, len), mat, n), o = new T.Object3D();
      for (let i = 0; i < n; i++) { const z = 127 + i * gap; o.position.set(roadX(z) + off, 1.318+roadRise(z,mission), z); o.rotation.y = Math.atan((roadX(z + 1) - roadX(z - 1)) / 2); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); }
      scene.add(inst);
    };
    const m = ROAD_STYLE.marks, h = ROAD_HALF;
    if (m !== 'faded') { line(-(h - 0.7), 0.2, white); line(h - 0.7, 0.2, white); }       // edge lines
    if (m === 'faded') { dashes(0, cream, 2.4, 16); }                                         // worn centre dashes on the village lane
    if (m === 'centre') dashes(0, cream);
    if (m === 'double') { line(-0.22, 0.14, yellow); line(0.22, 0.14, yellow); }
    if (m === 'lanes') { dashes(-h / 2, white); dashes(h / 2, white); dashes(0, yellow, 3.5, 9); }
    if (m === 'highway') {
      // raised grass median with kerbs and lamp posts, two lanes each way
      ribbon(3.4, 1.62, new T.MeshStandardMaterial({ color: 0x5f7a3a, roughness: 1, side: T.DoubleSide }), roadX, 140, startZ+42);
      for(const side of [-1,1])ribbon(.28,1.64,yellow,z=>roadX(z)+side*1.8,140,startZ+42);
      dashes(-h / 2 + 0.6, white); dashes(h / 2 - 0.6, white);
    }
    // telegraph / electric poles with wires (village and detour roads)
    if (ROAD_STYLE.poles) {
      const poleMat = new T.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.95 });
      for (let z = 60; z < startZ + 20; z += 48) { const x = roadX(z) + h + 1.6; const pole = new T.Mesh(new T.CylinderGeometry(0.1, 0.14, 7.5, 8), poleMat); pole.position.set(x, 4.9, z); pole.castShadow = true; scene.add(pole); box(scene, x, 8.3, z, 0.12, 0.14, 2.4, poleMat as any, 0.02); }
    }
    // street lamps (emissive heads, they glow in the dusk look)
    if (ROAD_STYLE.lamps) {
      const lampMat = new T.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffe2a0, emissiveIntensity: 0.9, name: 'Lamp glow' });
      for (let z = 150; z < startZ + 20; z += 62) for (const side of m === 'highway' ? [0] : [1]) {
        const x = roadX(z) + (m === 'highway' ? 0 : h + 1.4); const pole = new T.Mesh(new T.CylinderGeometry(0.07, 0.1, 8, 8), metal); pole.position.set(x, 5.1, z); scene.add(pole);
        const arm = new T.Mesh(new T.BoxGeometry(m === 'highway' ? 7 : 2.6, 0.1, 0.1), metal); arm.position.set(x - (m === 'highway' ? 0 : 1.3), 9, z); scene.add(arm);
        const head = new T.Mesh(new T.BoxGeometry(0.7, 0.12, 0.35), lampMat); head.position.set(x - (m === 'highway' ? 3.4 : 2.6), 8.9, z); scene.add(head);
        if (m === 'highway') { const h2 = head.clone(); h2.position.x = x + 3.4; scene.add(h2); }
        void side;
      }
    }
  }
  box(scene, GHAT_X, -4, (startZ+240)/2, 4000, 5, startZ-190, color(0x2f4038));
  // ---------------------------------------------------------------- far transfer ghat: apron, quay, bay, bollards
  const dockObstacles: Obstacle[] = [];
  {
    const A = DOCK.apron,
      conc = new T.MeshStandardMaterial({ color: 0x9d9b93, roughness: 0.88 });
    box(
      scene,
      (A.minx + A.maxx) / 2,
      0.545,
      (A.minz + A.maxz) / 2,
      A.maxx - A.minx,
      1.2,
      A.maxz - A.minz,
      conc,
    );
    const pileMat = new T.MeshStandardMaterial({ color: 0x5a4430, roughness: 1 });
    for (let z = A.minz + 2; z < A.maxz; z += 4) {
      const q = new T.Mesh(new T.CylinderGeometry(0.22, 0.26, 4.4, 10), pileMat);
      q.position.set(A.minx - 0.25, -0.6, z);
      q.castShadow = true;
      scene.add(q);
    }
    for (let x = A.minx + 4; x < A.maxx; x += 5) {
      const q = new T.Mesh(new T.CylinderGeometry(0.22, 0.26, 4.4, 10), pileMat);
      q.position.set(x, -0.6, A.minz - 0.25);
      q.castShadow = true;
      scene.add(q);
    }
    for (const [bx, bz] of [
      [75, -58],
      [75, -46],
      [75, -64],
      [75, -40],
    ]) {
      const bo = new T.Mesh(
        new T.CylinderGeometry(0.28, 0.32, 0.62, 12),
        new T.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.6, metalness: 0.5 }),
      );
      bo.position.set(bx, 1.46, bz);
      bo.castShadow = true;
      scene.add(bo);
      dockObstacles.push({
        name: 'bollard',
        minx: bx - 0.35,
        maxx: bx + 0.35,
        minz: bz - 0.35,
        maxz: bz + 0.35,
        miny: 1.1,
        maxy: 1.8,
      });
    }
    // bay markings: two long lines, an end bar and an entry mark; the end is a heavy kerb
    const bay = DOCK.bay,
      lineMat = new T.MeshBasicMaterial({ color: 0xf2c230 });
    for (const sx of [-1, 1]) {
      const l = new T.Mesh(new T.BoxGeometry(0.16, 0.012, bay.maxz - bay.minz), lineMat);
      l.position.set(bay.cx + sx * bay.halfW, 1.151, (bay.minz + bay.maxz) / 2);
      scene.add(l);
    }
    const endBar = new T.Mesh(new T.BoxGeometry(bay.halfW * 2 + 0.16, 0.012, 0.16), lineMat);
    endBar.position.set(bay.cx, 1.151, bay.minz);
    scene.add(endBar);
    for (const sx of [-1, 1]) {
      const k = box(
        scene,
        bay.cx + sx * (bay.halfW + 0.35),
        1.45,
        bay.minz - 0.3,
        0.5,
        0.6,
        0.5,
        orange,
        0.06,
      );
      dockObstacles.push({
        name: 'bay kerb post',
        minx: bay.cx + sx * (bay.halfW + 0.35) - 0.3,
        maxx: bay.cx + sx * (bay.halfW + 0.35) + 0.3,
        minz: bay.minz - 0.6,
        maxz: bay.minz,
        miny: 1.1,
        maxy: 2,
      });
    }
    box(scene, bay.cx, 1.36, bay.minz - 0.9, bay.halfW * 2 + 1.4, 0.45, 0.8, orange, 0.05);
    dockObstacles.push({
      name: 'bay end kerb',
      minx: bay.cx - bay.halfW - 0.7,
      maxx: bay.cx + bay.halfW + 0.7,
      minz: bay.minz - 1.3,
      maxz: bay.minz - 0.5,
      miny: 1.1,
      maxy: 1.7,
    });
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 96;
    const g = cv.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0)';
    g.clearRect(0, 0, 256, 96);
    g.fillStyle = '#f2c230';
    g.font = 'bold 40px sans-serif';
    g.textAlign = 'center';
    g.fillText('CRANE BAY', 128, 60);
    const decalTex = new T.CanvasTexture(cv);
    const decal = new T.Mesh(
      new T.PlaneGeometry(4.6, 1.7),
      new T.MeshBasicMaterial({ map: decalTex, transparent: true }),
    );
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(bay.cx, 1.152, bay.maxz - 2.4);
    scene.add(decal);
    // ferry berth line on the apron
    for (const k of [-1, 0, 1]) {
      const m = new T.Mesh(new T.BoxGeometry(0.12, 0.012, 3.2), new T.MeshBasicMaterial({ color: 0xffffff }));
      m.position.set(A.minx + 1.3, 1.151, DOCK.ferryZ + k * 4.2);
      scene.add(m);
    }
  }
  const landscape=addAtlasLandscape(scene, surface('bark_brown_02', 1, 3),bankSoil);
  water.setDepthChart(landscape.chart);
  const houseArt = [
    createCorrugatedTinTexture(),
    createBambooWeaveTexture(),
    createPlasterWallTexture(),
    createContactShadowTexture(),
  ] as const;
  const obstacles: { x: number; z: number; r: number }[] = [];
  const houseDetails:{x:number;z:number;layers:T.LOD}[]=[];
  const houseWalls: {name:string;minx:number;maxx:number;minz:number;maxz:number}[]=[];
  function house(x: number, z: number, size = 1, floodDepth = 0) {
    const variant=Math.abs(Math.round(13*x+7*z))%5;
    const width=7.7+.43*variant,depth=6.2+.29*((variant+2)%5);
    const h = createTinHouseMesh(
      {
        ...VILLAGE_HOUSES[0], width, depth,
        x,
        z,
        rotationY: z > 0 ? ((x < roadX(z) ? 1 : -1) * Math.PI) / 2 : 0,
        wallStyle: (['tin','bamboo','mud_tin','tin','bamboo'] as const)[variant],
        roofColor: [0x999d91,0x916047,0x777e78,0x788d89,0x80796a][variant],
      },
      ...houseArt,
    );
    h.traverse((node) => {
      const m = (node as T.Mesh).material;
      if (m instanceof T.MeshStandardMaterial) {
        const role = m.userData.pbrRole;
        if (role === 'tin') {
          m.map = cladding.map;
          m.normalMap = cladding.normalMap;
          m.normalScale.setScalar(0.48);
        }
        if (role === 'wood') {
          m.map = grain.map;
          m.normalMap = grain.normalMap;
          m.normalScale.setScalar(0.32);
        }
      }
    });
    h.scale.setScalar(size);
    h.position.y = z > 0 ? 1.45 : Math.max(0,bankHeight(x,z)-.9) - floodDepth;
    // A distant homestead keeps the roof silhouette while omitting windows,
    // porch balusters and individual footing meshes from both lighting passes.
    const layers=new T.LOD();layers.position.copy(h.position);layers.rotation.y=h.rotation.y;
    layers.scale.copy(h.scale);h.position.set(0,0,0);h.rotation.y=0;h.scale.setScalar(1);
    const distant=new T.Group();
    const shell=new T.Mesh(new T.BoxGeometry(width*.92,2.85,depth*.64),new T.MeshLambertMaterial({color:0xaba086}));
    shell.position.set(0,2.82,-depth*.16);distant.add(shell);
    // Reuse the actual hipped roof including its offset; its shape varies per house.
    const roof=h.getObjectByName('Homestead hipped roof');
    if(roof)distant.add(roof.clone());
    // Explicit survey uses the gameplay camera; the reflection camera may be elsewhere.
    layers.addLevel(h,0);layers.addLevel(distant,100,.1);layers.autoUpdate=false;
    scene.add(layers);houseDetails.push({x,z,layers});
    if(z>0){
      // The long side of a roadside house faces the road after its quarter turn.
      const cx=x-Math.sin(layers.rotation.y)*depth*.16*size;
      houseWalls.push({name:'house wall',minx:cx-depth*.32*size,maxx:cx+depth*.32*size,
        minz:z-width*.46*size,maxz:z+width*.46*size});
    }
    obstacles.push({ x, z, r: Math.min(width,depth)*.53*size });
  }
  for (const [n, z] of [startZ-30, depotZ, 705, 255, 100].entries()) {
    if (level.bypass && z >= BYP.z0 - 60 && z <= BYP.z1 + 60 && z !== depotZ) continue;
    const side = n % 2 ? 1 : -1,
      x = roadX(z) + side * 37;
    {
      const mound = new T.Mesh(
        new T.CylinderGeometry(15, 19.5, 2.6, 28),
        new T.MeshStandardMaterial({ color: 0x7b6a48, roughness: 1 }),
      );
      // Stretch the homestead toward the embankment and give it a raised access lane.
      mound.scale.set(1.14,1,1.40);
      const lane = new T.Mesh(new T.BoxGeometry(23,.45,3.8),new T.MeshStandardMaterial({color:0x897653,roughness:1}));
      lane.position.set(x-side*15,1.02,z); lane.receiveShadow=true; scene.add(lane);
      mound.position.set(x, 0.25, z);
      mound.receiveShadow = true;
      scene.add(mound);
    }
    house(x - 7, z - 9, 1.25);
    house(x + 8, z + 8, 1.45);
  }
  // Houses below the old lane sit deeper than the inhabited porches at the rescue stops.
  house(-118, -310, .95, 1.65);
  house(348, -523, 1.05, 1.4);
  house(-153, -358.2);
  house(255, -668.2);
  // The boat approaches from +Z. The jetty meets the last stair, while the
  // veranda stays above flood stage. Reuse those same coordinates for saved NPCs.
  const school = createSchoolShelterMesh(renderer.capabilities.getMaxAnisotropy(), houseArt[0], houseArt[3]);
  school.root.position.set(510, .92, -231);
  scene.add(school.root);
  school.dockBeaconRing.visible = false; // The campaign supplies its own objective marker.
  const schoolSlots = school.safeVillagerSlots.map(slot => slot.clone()
    .sub(new T.Vector3(SHELTER_CONFIG.centerX, 0, SHELTER_CONFIG.centerZ))
    .add(school.root.position));
  box(scene, 510, .43, -232, 27, 1.5, 15, new T.MeshStandardMaterial({color: 0x93806a, roughness: 1}));
  box(scene, 510, 1.10, -217.6, 3.8, .24, 9.8, wood);
  for (const z of [-221, -217, -214])
    for (const side of [-1, 1]) box(scene, 510 + side * 1.7, .18, z, .23, 1.85, .23, wood);
  // Reception courtyard on raised ground, clear of the water-facing stairs.
  for(const [hx,hz] of [[533,-249],[556,-244],[528,-270],[507,-260]]) house(hx,hz,1.12);
  const reception = new T.Group();reception.position.set(521,2.78,-235);scene.add(reception);
  box(reception,0,-.85,0,7,1.7,8,cream);
  box(reception,0,.93,1.5,2.1,.13,.85,wood);
  for(const sx of [-.86,.86])box(reception,sx,.45,1.5,.14,.90,.55,wood);
  // Sandbag courses protect the dry side of the receiving courtyard. One shared mesh.
  const bags=new T.InstancedMesh(new T.SphereGeometry(1,10,7),new T.MeshStandardMaterial({color:0xa59068,roughness:.99}),18);
  const stampBag=new T.Object3D();
  for(let i=0;i<18;i++){
    stampBag.scale.set(.54,.19,.31);
    stampBag.rotation.y=.12*Math.sin(i*1.9);
    stampBag.position.set(516+(i%9)*.91+Math.floor(i/9)*.28,2.53+Math.floor(i/9)*.29,-230.6);
    stampBag.updateMatrix();bags.setMatrixAt(i,stampBag.matrix);
  }
  scene.add(bags);
  const volunteers = [
    createVillagerCharacterMesh('lungi_shirt',0x294d62,0x182d3e,false,false,false,{uniform:true,seed:29}),
    createVillagerCharacterMesh('salwar',0x326b64,0xcfa34d,true),
    createVillagerCharacterMesh('tupi_kurta',0xd3bb91,0x58706c)
  ];
  volunteers.forEach((v,i)=>{v.position.set([-2,0,2][i],0,i===0?2:0);reception.add(v);});
  // Police cap and shoulder badges on the officer's own rig.
  const officer=volunteers[0],head=officer.getObjectByName('head')!;
  box(head,0,.221,0,.20,.055,.21,metal,.018);
  box(head,0,.204,-.105,.16,.017,.08,black);
  for (const side of ['left','right'])box(officer.getObjectByName(side+'ArmPivot')!,0,.027,0,.102,.022,.094,cream);
  const receptionArm=volunteers[1].getObjectByName('rightArmPivot')!;
  obstacles.push({x: 510, z: -231, r: 8});
  let vergeSeed=mission*7919;
  const vergeRandom=()=>{vergeSeed=(Math.imul(1664525,vergeSeed)+1013904223)>>>0;return vergeSeed/4294967296;};
  const vegetation=Array.from({length:340},()=>{
    const z=28+vergeRandom()*(startZ-40),side=vergeRandom()<.5?-1:1;
    const x=roadX(z)+side*(ROAD_HALF+5+vergeRandom()*11);
    const species=vergeRandom();
    return {x,z,kind:species<.35?'banana' as const:species<.7?'coconut' as const:'mango' as const,scale:.68+vergeRandom()*.83,rotationY:vergeRandom()*Math.PI*2};
  }).filter(p=>Math.sin(p.z*.042+p.x*.02)>.0 && (!level.bypass || Math.abs(p.x-bypassX(p.z))>ROAD_HALF+2));
  for (let z = 0; z < startZ + 200; z += 200)
    scene.add(tropicalGrove(vegetation.filter((p) => p.z >= z && p.z < z + 200)));
  // flooded paddies: only the tips of the rice and reeds break the surface
  {
    const tuftGeo = new T.ConeGeometry(0.09, 1.1, 4);
    tuftGeo.translate(0, 0.55, 0);
    const N = 3200;
    const tufts = new T.InstancedMesh(
      tuftGeo,
      new T.MeshStandardMaterial({ color: 0x7c9a45, roughness: 0.95 }),
      N,
    );
    const d = new T.Object3D();
    for (let k = 0; k < N; k++) {
      const zz = 40 + ((k * 977) % (startZ - 40)) + ((k * 31) % 17),
        side = k % 2 ? 1 : -1,
        off = 16 + ((k * 53) % 100);
      d.position.set(roadX(zz) + side * off, -0.12, zz);
      d.rotation.set((((k * 7) % 10) - 5) * 0.02, k, (((k * 11) % 10) - 5) * 0.02);
      d.scale.set(1, 0.7 + ((k * 13) % 10) * 0.06, 1);
      d.updateMatrix();
      tufts.setMatrixAt(k, d.matrix);
    }
    scene.add(tufts);
  }
  for (const [z, label] of [
    [2260, 'FENI  /  Relief corridor'],
    [1885, 'MUDDY SURFACE'],
    [depotZ + 40, 'DEPOT   40 m'],
    [1180, 'BARISHAL  /  Market'],
    [1055, 'SOFT VERGE'],
    [560, 'MUDDY SURFACE'],
    [405, 'BHOLA  /  Ferry approach'],
    [75, 'GHAT   48 m'],
  ] as const) {
    const sign = document.createElement('canvas');
    sign.width = 512;
    sign.height = 112;
    const c = sign.getContext('2d')!;
    c.fillStyle = '#17614f';
    c.fillRect(0, 0, 512, 112);
    c.strokeStyle = '#fff4cf';
    c.strokeRect(5, 5, 502, 102);
    c.fillStyle = '#fff4cf';
    c.textAlign = 'center';
    c.font = 'bold 33px sans-serif';
    c.fillText(label, 256, 69);
    const tex = new T.CanvasTexture(sign);
    tex.colorSpace = T.SRGBColorSpace;
    box(scene, roadX(z) + ROAD_HALF + 2.5, 3, z, 0.14, 3.6, 0.14, metal);
    box(scene, roadX(z) + ROAD_HALF + 2.5, 4.6, z, 5.3, 1.18, 0.12, new T.MeshStandardMaterial({ map: tex }));
  }
  const truck = group(roadX(startZ), startZ);
  truck.position.y = 1.34;
  const rig = createTruck(EXT_BED);
  truck.add(rig.root);
  rig.root.traverse((o) => {
    o.castShadow = true;
  });
  truck.rotation.order = 'YXZ';
  for (const side of [-1, 1]) box(rig.flatbed, side * 1.13, 1.85, 1, 0.12, 0.85, 3.25, green);
  // ---------------------------------------------------------------- ferry (double-ended so it can land bow-first at the far ghat)
  const ferry = group(GHAT_X, FERRY_Z0);
  const sternZ = FERRY_HALF + 0.15,
    bowZ = -(FERRY_HALF + 1.05);
  {
    const fp = new T.Shape();
    fp.moveTo(-2.75, sternZ);
    fp.lineTo(-3.2, sternZ - 1.95);
    fp.lineTo(-3.2, bowZ + 0.9);
    fp.lineTo(-2.85, bowZ);
    fp.lineTo(2.85, bowZ);
    fp.lineTo(3.2, bowZ + 0.9);
    fp.lineTo(3.2, sternZ - 1.95);
    fp.lineTo(2.75, sternZ);
    fp.closePath();
    const shell = new T.ExtrudeGeometry(fp, {
      depth: 0.78,
      bevelEnabled: true,
      bevelSize: 0.18,
      bevelThickness: 0.2,
      bevelSegments: 3,
    });
    shell.rotateX(Math.PI / 2);
    const hullMesh = new T.Mesh(shell, new T.MeshStandardMaterial({color:0x16567a,roughness:.72,metalness:.35}));
    hullMesh.scale.x = 2.22;
    hullMesh.position.y = 0.91;
    hullMesh.castShadow = true;
    ferry.add(hullMesh);
    box(ferry, 0, 1.02, 0, 13.8, 0.25, 2 * FERRY_HALF, metal);
    box(ferry, -1.9, 2.35, bowZ + 3.05, 2, 2.5, 2.6, cream, 0.1);
    box(ferry, -1.9, 2.7, bowZ + 1.73, 1.65, 0.7, 0.06, metal);
    box(ferry, -1.86, 3.7, bowZ + 3.08, 2.45, 0.18, 2.96, green, 0.08);
  }
  ferryDetails(ferry,FERRY_HALF);
  mooredLaunch(scene,GHAT_X-32,9,'এম ভি সন্ধ্যা',0x316a68);
  mooredLaunch(scene,GHAT_X-50,13,'এম ভি কীর্তনখোলা',0x934c45);
  const harbour = dressGhat(scene, ferry, FERRY_HALF, roadX, startZ, mission);
  const boardingObstacles=[...harbour.obstacles];
  const ferryObstacles:typeof boardingObstacles=[];
  // Use the installed fittings' dimensions from portVessels and dressGhat.
  function deckFitting(x:number,z:number,w:number,d:number,name:string){
    ferryObstacles.push({name,minx:DOCK.ferryX-z-d/2,maxx:DOCK.ferryX-z+d/2,minz:DOCK.ferryZ+x-w/2,maxz:DOCK.ferryZ+x+w/2});
    boardingObstacles.push({name,minx:GHAT_X+x-w/2,maxx:GHAT_X+x+w/2,minz:FERRY_Z0+z-d/2,maxz:FERRY_Z0+z+d/2});
  }
  for(const side of [-1,1]){
    deckFitting(side*6.88,0,.13,2*FERRY_HALF-3,'deck rail');
    for(const end of [-1,1])deckFitting(side*3.05,end*(FERRY_HALF-.65),.24,.32,'ramp tower');
    for(const z of [-FERRY_HALF*.66,0,FERRY_HALF*.66])
      deckFitting(-3.65+side*1.24,z,.13,.13,'passenger gallery post');
  }
  deckFitting(-1.9,bowZ+3.05,2,2.6,'wheelhouse');
  deckFitting(4.18,-FERRY_HALF*.28+6.5,1.16,9.1,'stairs');
  // Scanned riprap is confined to the submerged toe of the bank, outside the driving lane.
  new GLTFLoader().load('/assets/models/bank-rocks/rocks.gltf',({scene:stones})=>{
    const placement=new T.Object3D();
    stones.traverse(node=>{
      if(!(node instanceof T.Mesh))return;
      const group=new T.InstancedMesh(node.geometry,node.material,10);
      const variant=Number(node.name.slice(-2))||1;
      for(let i=0;i<10;i++){
        const z=31+i*10+variant*1.45, side=variant%2?1:-1;
        const scale=.36+.18*Math.sin(i+variant);
        placement.position.set(roadX(z)+side*(ROAD_HALF+6.7+.8*Math.sin(i)),.03,z);
        placement.rotation.y=i*2.4+variant;placement.scale.setScalar(scale);placement.updateMatrix();
        group.setMatrixAt(i,placement.matrix);
      }
      group.receiveShadow=true;scene.add(group);
    });
  });
  let traffic: ReturnType<typeof harbour> = [];
  const bowRamp = new T.Group();
  bowRamp.position.set(0, 1.16, bowZ);
  ferry.add(bowRamp);
  bowRamp.rotation.x = 1.05;
  box(bowRamp, 0, 0, -1.25, 4.7, 0.14, 2.5, metal, 0.04);
  for (let k = 0; k < 5; k++) box(bowRamp, 0, 0.09, -0.35 - k * 0.45, 4.4, 0.03, 0.07, black);
  const ramp = box(scene, rampCentre, 1.14, 22.4, rampWidth, 0.16, 5.6, metal, 0.05);
  ramp.rotation.x = -0.035;
  {
    const sl = level.trailer ? 19 : EXT_BED ? 12 : 6.4,
      sc = level.trailer ? PARK_REL + 6.3 : EXT_BED ? PARK_REL + 3.2 : 0.7;
    for (const x of [-1.04, 2.04]) box(ferry, x, 1.16, sc, 0.12, 0.027, sl, orange);
  }
  for (let z = 20.2; z < 25; z += 0.5) box(scene, GHAT_X + 0.4, 1.25 + (z - 22) * 0.035, z, rampWidth-.25, 0.035, 0.075, metal);
  const helm = box(ferry, -2.12, 1.7, bowZ + 5.17, 0.8, 1, 0.54, green, 0.08);
  box(helm, 0, 0.52, 0.05, 0.48, 0.08, 0.26, orange);
  let onDeck = false,
    hull = 100,
    inspection = 0;
  const inspections = level.inspections;
  for (const stop of inspections) {
    const sx = roadX(stop.z) + ROAD_HALF + 1.3;
    box(scene, sx, 2.3, stop.z, 0.13, 2.2, 0.13, metal);
    box(scene, sx, 3.52, stop.z, 0.8, 0.66, 0.2, orange, 0.08);
  }

  const cabDriver=createVillagerCharacterMesh('lungi_shirt',0x3e737d,0xc99844);
  setVillagerPostureAndVest(cabDriver,true,false);
  cabDriver.scale.setScalar(.79);cabDriver.position.set(.52,2.28,-1.39);cabDriver.rotation.y=Math.PI;truck.add(cabDriver);
  const player = createVillagerCharacterMesh('lungi_shirt', 0x127987, 0xf9a43d, true, false, true);
  player.visible = false;
  scene.add(player);
  const legs = [player.getObjectByName('legL'), player.getObjectByName('legR')];
  const arms = [player.getObjectByName('leftArmPivot'), player.getObjectByName('rightArmPivot')];
  const upper = player.getObjectByName('upperBody');
  const torsoY = upper?.position.y ?? 0;
  let stride = 0;
  const boat = createRescueBoatMesh();
  installRescueBoatDetails(boat.root);
  truck.add(boat.root);
  for(const sx of [-1,1]) for(const sz of [-1,1]){
    const cleat=box(boat.root,sx*(sz<0?.80:1.12),.74,sz*1.42,.12,.16,.25,metal,.03);
    cleat.name='Hull lifting eye';
  }
  boat.root.position.set(0, 2.08, 2.32);
  boat.root.traverse((node) => {
    const material = (node as T.Mesh).material;
    if (material instanceof T.MeshStandardMaterial && material.userData.pbrRole === 'wood') {
      material.map = grain.map;
      material.normalMap = grain.normalMap;
      material.roughnessMap = grain.roughnessMap;
      material.normalScale.setScalar(0.26);
    }
  });
  let liftStep = 0,
    liftTime = 0;
  const driver = boat.root.children.find((o) => o.userData.characterConfig);
  if (driver) driver.visible = false;

  function strut(parent: T.Object3D, a: number[], b: number[], r: number, mat: T.Material) {
    const v = new T.Vector3(...a),
      w = new T.Vector3(...b),
      axis = w.clone().sub(v);
    const m = new T.Mesh(new T.CylinderGeometry(r, r, axis.length(), 8), mat);
    m.position.copy(v).lerp(w, 0.5);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), axis.normalize());
    parent.add(m);
    return m;
  }
  const chrome = color(0xaabab8),
    glass = color(0x325667),
    rubber = color(0x252729);
  chrome.metalness = 0.72;
  chrome.roughness = 0.34;
  glass.roughness = 0.19;
  const truckOptions = [new T.Group(), new T.Group(), new T.Group()],
    boatOptions = [new T.Group(), new T.Group(), new T.Group()];
  truck.add(...truckOptions);
  boat.root.add(...boatOptions);
  for (const side of [-1, 1]) {
    box(truckOptions[1], side * 1.12, 3.5, -1.6, 0.09, 0.16, 1.65, chrome);
    strut(boatOptions[1], [side * 0.92, 0.78, 0.35], [side * 0.92, 2.05, 0.3], 0.046, chrome);
    strut(boatOptions[1], [side * 0.92, 0.78, -1.4], [side * 0.92, 2.05, -1.3], 0.046, chrome);
    const pontoon = new T.Mesh(new T.CapsuleGeometry(0.235, 3.55, 5, 16), rubber);
    pontoon.rotation.x = Math.PI / 2;
    pontoon.position.set(side * 1.17, 0.62, -0.08);
    boatOptions[2].add(pontoon);
  }
  box(boatOptions[1], 0, 2.07, -0.52, 2.12, 0.13, 2.14, color(0x197b85), 0.06);
  box(truckOptions[1], 0, 3.62, -1.6, 2.24, 0.26, 1.74, color(0xf0b65d), 0.09);
  if (EXT_BED) RIG.truckBack = 8.65;
  // ---------------------------------------------------------------- ferry dressing, trailer, extended bed
  for (const side of [-1, 1]) {
    for (let z = bowZ + 1.4; z < sternZ - 0.9; z += 1.7) {
      strut(ferry, [side * 6.75, 1.12, z], [side * 6.75, 1.99, z], 0.04, cream);
      const tyre = new T.Mesh(new T.TorusGeometry(0.36, 0.12, 7, 16), rubber);
      tyre.rotation.y = Math.PI / 2;
      tyre.position.set(side * 7.02, 0.86, z);
      ferry.add(tyre);
    }
    strut(ferry, [side * 6.75, 1.99, bowZ + 1.4], [side * 6.75, 1.99, sternZ - 0.9], 0.045, cream);
  }
  const trailerRig = level.trailer ? createTrailer(rig.brakeMat, rig.reverseMat) : undefined;
  if (trailerRig) {
    scene.add(trailerRig.root);
    trailerRig.root.rotation.order = 'YXZ';
    trailerRig.root.traverse((o) => {
      o.castShadow = true;
    });
  }
  rig.flatbed.visible = !level.trailer;
  rig.fifthWheel.visible = level.trailer;
  boat.root.scale.setScalar(level.boatScale);
  if (trailerRig) {
    trailerRig.root.add(boat.root);
    boat.root.position.set(0, 1.57, -0.9);
  }
  if (!trailerRig) {
    for (const z of [1, 3.5])
      for (const side of [-1, 1]) box(truck, side * 0.57, 1.72, z, 0.32, 0.4, 0.64, wood, 0.05);
    if(!EXT_BED)for(const side of [-1,1]){
      for(const z of [-1.97,-1.18]) box(truck,side*.83,3.55,z,.07,.37,.09,metal);
      box(truck,side*.83,3.75,-1.57,.09,.085,.94,metal);
    }
    if (!EXT_BED) box(truck, 0, 3.74, -1.72, 1.72, 0.12, 1.46, metal, 0.04);
  }
  if (EXT_BED) {
    for (const side of [-1, 1]) box(truck, 0.77 * side, 1.04, 5.85, 0.21, 0.34, 5.35, metal, 0.025);
    for (const z of [4.6, 6.1, 7.85]) box(truck, 0, 1.16, z, 2.32, 0.15, 0.18, metal);
    box(truck, 0, 1.42, 6.6, 2.5, 0.2, 3.9, wood);
    for (const sx of [-1, 1]) box(truck, sx * 1.22, 1.78, 6.6, 0.1, 0.55, 3.9, color(0x174a3e));
    box(truck, 0, 1.68, 8.58, 2.5, 0.5, 0.1, color(0x174a3e));
    for (const sx of [-1, 1]) box(truck, sx * 0.98, 1.55, 8.64, 0.28, 0.14, 0.06, rig.brakeMat);
  }
  // lashing straps over the launch (released by the player before the crane can touch it)
  const lashings = trailerRig ? trailerRig.lashings : new T.Group();
  if (!trailerRig) {
    truck.add(lashings);
    const sm = color(0xf2c230);
    for (const z of [0.35, 2.1])
      for (const sx of [-1, 1]) box(lashings, sx * 0.95, 2.35, z, 0.1, 0.04, 0.16, sm);
    for (const z of [0.35, 2.1]) box(lashings, 0, 2.58, z, 2.1, 0.04, 0.13, sm);
  }
  // ---------------------------------------------------------------- cargo items waiting at the depots
  const items: Item[] = [];
  interface DepotRt {
    d: Depot;
    x: number;
    z: number;
    collected: boolean;
    list: Item[];
    sign: T.Object3D;
    opposite:T.Group; center:number;
  }
  const depotRt: DepotRt[] = level.depots.map((d, di) => {
    const center=level.closedRoad && d.z>BYP.min && d.z<BYP.max ? bypassX(d.z):roadX(d.z);
    const x = center + ROAD_HALF - 2.5,
      list: Item[] = [];
    const kinds = [d.cargo, ...(d.extra || [])];
    let n = 0;
    for (const kind of kinds)
      for (let i = 0; i < (kind === d.cargo ? d.qty : 1); i++) {
        const it = makeItem(kind, di * 10 + n);
        it.obj.position.set(
          center + ROAD_HALF + 1.0,
          1.15,
          d.z + (n - (d.qty + (d.extra?.length || 0) - 1) / 2) * 1.9,
        );
        it.obj.rotation.y = Math.PI / 2;
        scene.add(it.obj);
        list.push(it);
        items.push(it);
        n++;
      }
    const sign = new T.Group();
    scene.add(sign);
    box(sign, center + ROAD_HALF + 2.5, 2.6, d.z, 0.12, 2.9, 0.12, metal);
    const cv = document.createElement('canvas');
    cv.width = 384;
    cv.height = 120;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#b3541e';
    g.fillRect(0, 0, 384, 120);
    g.strokeStyle = '#fff4cf';
    g.lineWidth = 5;
    g.strokeRect(6, 6, 372, 108);
    g.fillStyle = '#fff4cf';
    g.font = 'bold 30px sans-serif';
    g.textAlign = 'center';
    d.label
      .toUpperCase()
      .split(' ')
      .reduce((acc: string[], w) => {
        const last = acc[acc.length - 1];
        if (last && (last + ' ' + w).length < 17) acc[acc.length - 1] = last + ' ' + w;
        else acc.push(w);
        return acc;
      }, [])
      .slice(0, 3)
      .forEach((l, i, a) => g.fillText(l, 192, 60 + (i - (a.length - 1) / 2) * 34));
    const tx = new T.CanvasTexture(cv);
    tx.colorSpace = T.SRGBColorSpace;
    box(sign, center + ROAD_HALF + 2.5, 4.3, d.z, 0.1, 1.5, 4.2, new T.MeshStandardMaterial({ map: tx }));
    sign.children[sign.children.length - 1].rotation.y = 0;
    // Both sides serve the same inventory. The nearest lay-by is chosen while driving.
    const opposite=new T.Group();scene.add(opposite);
    for(const side of [-1,1]){
      const mast=center+side*(ROAD_HALF+2);
      box(scene,mast,4.55,d.z,.35,6.5,.35,green);
      box(scene,mast-side*3.2,7.65,d.z,6.7,.30,.4,green);
      box(scene,mast-side*5.7,7.36,d.z,.62,.44,.56,metal,.06);
    }
    const signTwin=sign.clone();signTwin.position.x=-2*(ROAD_HALF+2.5);opposite.add(signTwin);
    for(const it of list){const twin=it.obj.clone();twin.position.x=2*center-it.obj.position.x;opposite.add(twin);}
    return { d, x, z: d.z, collected: false, list, sign, opposite, center };
  });
  // ---------------------------------------------------------------- portal crane over the crane bay
  const crane = group(0, 0);
  const CR = {
    x: DOCK.bay.cx,
    legZ: DOCK.legZ,
    legDX: 5.9,
    boomY: 10.7,
    carriageY: 9.85,
    zMin: mission === 5 ? -124 : -112,
    zMax: -70,
  };
  for (const sx of [-1, 1]) {
    const lx = CR.x + sx * CR.legDX;
    box(crane, lx, 6.4, CR.legZ, 1.2, 10.9, 1.2, orange, 0.05);
    box(crane, lx, 1.45, CR.legZ, 2.4, 0.6, 2.4, metal);
    dockObstacles.push({
      name: 'crane leg',
      minx: lx - 0.65,
      maxx: lx + 0.65,
      minz: CR.legZ - 0.65,
      maxz: CR.legZ + 0.65,
      miny: 1.1,
      maxy: 11.9,
    });
    strut(crane, [lx, 10.2, CR.legZ], [CR.x, 10.7, CR.legZ - 5], 0.1, orange);
  }
  box(crane, CR.x, 11.15, CR.legZ, 2 * CR.legDX + 1.4, 0.9, 1.3, orange, 0.04);
  box(
    crane,
    CR.x,
    10.7,
    (CR.zMin - 6 + CR.legZ) / 2,
    0.9,
    0.9,
    Math.abs(CR.zMin - 6 - CR.legZ),
    orange,
    0.03,
  );
  for (let z = CR.legZ - 3; z > CR.zMin - 5; z -= 3.4) {
    strut(crane, [CR.x - 0.4, 10.2, z], [CR.x, 11.4, z - 1.7], 0.05, orange);
    strut(crane, [CR.x + 0.4, 10.2, z], [CR.x, 11.4, z - 1.7], 0.05, orange);
  }
  const carriage = box(crane, CR.x, CR.carriageY, -83, 1.3, 0.7, 1.5, metal);
  const cable = box(crane, CR.x, 6, -83, 0.07, 1, 0.07, black);
  const hookG = new T.Group();
  crane.add(hookG);
  box(hookG, 0, 0, 0, 0.34, 0.3, 0.3, orange, 0.05);
  {
    const ring = new T.Mesh(new T.TorusGeometry(0.16, 0.035, 6, 14), chrome);
    ring.position.y = 0.24;
    hookG.add(ring);
  }
  const slingLines = [0, 1, 2, 3].map(() => {
    const l = new T.Line(
      new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
      new T.LineBasicMaterial({ color: 0xffd34a }),
    );
    l.frustumCulled = false;
    l.visible = false;
    scene.add(l);
    return l;
  });
  // crane booth and console
  {
    const bx = 98.2,
      bz = DOCK.console.z;
    box(crane, bx, 2.4, bz, 2.8, 2.5, 2.8, cream, 0.08);
    box(crane, bx, 3.78, bz, 3.2, 0.18, 3.2, orange, 0.05);
    box(crane, bx - 1.42, 2.7, bz, 0.05, 1.0, 2.0, glass);
    const desk = box(crane, bx - 1.55, 1.8, bz, 0.7, 0.9, 1.6, metal, 0.04);
    box(desk, 0, 0.55, 0, 0.5, 0.08, 1.2, orange);
    dockObstacles.push({
      name: 'crane booth',
      minx: bx - 1.5,
      maxx: bx + 1.5,
      minz: bz - 1.5,
      maxz: bz + 1.5,
      miny: 1.1,
      maxy: 4,
    });
  }
  installCraneDetails(crane,CR,carriage,hookG);
  for (const [x, z] of [
    [-95, -290],
    [105, -480],
    [319, -517],
    [405, -294],
  ]) {
    house(x, z, 1.3);
    house(x + 15, z - 8, 0.95);
  }
  const VILLAGERS: [string, number][] = [
    ['saree', 0xbb3279],
    ['tupi_kurta', 0x168d93],
    ['lungi_shirt', 0x168d93],
    ['saree', 0x2a6fb0],
    ['lungi_shirt', 0x8a3b2a],
  ];
  const passengers = VILLAGERS.map(([cfg, col], i) => {
    const p = createVillagerCharacterMesh(cfg as any, col, 0xebae64, false, false, false, {
      age: i === 1 || i === 3 ? 'elder' : 'adult', build: [.93, 1.02, .89, .98, 1.15][i],
      skin: [0xb97d52, 0xa66c48, 0xca9068, 0xac724e, 0x956040][i], seed: 103 + i * 619,
    });
    p.position.set(0, -50, 0);
    scene.add(p);
    return p;
  });
  // Landing faces sit three metres behind the objective. A boat can rest
  // against a tyre and collect passengers without crossing the deck collider.
  const jettys=[[-153,-349],[255,-659],[319,-505],[405,-285]];
  const hullStations=[-2.15*level.boatScale,0,1.72*level.boatScale], ferryStation=[0];
  const wetObstacles:number[][]=[[510,-217.6,3.8,9.8],[GHAT_X-32,9,8.2,35],[GHAT_X-50,13,8.2,35]];
  for(const side of [-1,1]) wetObstacles.push([CR.x+side*CR.legDX,CR.legZ,2.4,2.4]);
  const marketBoat=marketSkiff(-160,-350);
  scene.add(marketBoat);wetObstacles.push([-160,-350,5.7,1.1]);
  for(const [x,goalZ] of jettys){
    const z=goalZ-3.7;
    plantLandingBank(scene,x,goalZ);
    // The landward gangway meets the porch behind the waiting passengers.
    box(scene,x,1.30,z-2.8,1.7,.18,2.5,wood);
    // Narrow spaced boards follow the same outer footprint as the collision surface.
    const boards=new T.InstancedMesh(new T.BoxGeometry(5,.19,.245),wood,12);
    const plankPose=new T.Object3D();
    for(let row=0;row<12;row++){
      plankPose.position.set(x,1.32,z-1.47+row*.266);
      plankPose.updateMatrix();boards.setMatrixAt(row,plankPose.matrix);
      boards.setColorAt(row,new T.Color().setScalar(.75+.16*Math.sin(row*2.2)));
    }
    boards.receiveShadow=true;scene.add(boards);
    wetObstacles.push([x,z,5,3.2]);
    for(const side of [-1,1]){
      box(scene,x+side*2.1,.5,z,.23,1.65,.23,wood);
      const tyre=new T.Mesh(new T.TorusGeometry(.34,.105,7,16),black);
      tyre.position.set(x+side*1.65,.76,z+1.61);scene.add(tyre);
    }
    if(x===405)box(scene,x,1.29,z-3.8,1.65,.22,5,wood);
  }
  // Use the hull silhouette at the transfer apron as well as the family jetty.
  const apron=DOCK.apron;
  const launchObstacles=[...wetObstacles,[(apron.minx+apron.maxx)/2,(apron.minz+apron.maxz)/2,
    apron.maxx-apron.minx,apron.maxz-apron.minz]];
  const stretcher = new T.Group();
  boat.root.add(stretcher);
  stretcher.visible = false;
  box(stretcher, 0, 0.03, 0, 0.66, 0.085, 1.82, green, 0.025);
  for (const side of [-1, 1]) box(stretcher, side * 0.34, 0.04, 0, 0.055, 0.065, 2.1, metal);
  stretcher.position.set(-0.51, 0.61, -0.53);
  // The handline runs between the jetty and the moving gunwale. Reuse its vertices.
  const ropeSegments = 16;
  const rescueLine = new T.Line(
    new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(new Float32Array((ropeSegments+1)*3), 3)),
    new T.LineBasicMaterial({color: 0xd6b084}),
  );
  rescueLine.frustumCulled=false; rescueLine.visible=false; scene.add(rescueLine);
  const rail = new T.Vector3(), shore = new T.Vector3(), bench = new T.Vector3();
  // Portable boarding gangway. Its centreline and the boot targets share
  // the same shore and deck endpoints; its handline is offset to one side.
  const gangway=new T.Group();
  const treadCount=12,treadPose=new T.Object3D();
  const treads=new T.InstancedMesh(new T.BoxGeometry(.68,.055,1),wood,treadCount+1);
  treads.frustumCulled=false;gangway.add(treads);gangway.visible=false;scene.add(gangway);
  const across=new T.Vector3();
  const boardingActors = new Set<number>();
  const gripPoint=new T.Vector3(), ankle=new T.Vector3();
  const boardingJoints=passengers.map(person=>[-1,1].map(sign=>{
    const side=sign<0?'left':'right',suffix=sign<0?'L':'R';
    return {sign,arm:person.getObjectByName(side+'ArmPivot')!, elbow:person.getObjectByName(side+'Elbow')!,
      hip:person.getObjectByName('leg'+suffix)!, knee:person.getObjectByName('knee'+suffix)!};
  }));
  let visualHold=0, lastPickup='';
  const buoys = [] as T.Mesh[];
  const dx = DOCK.ferryX - GHAT_X,
    dz = DOCK.ferryZ - FERRY_Z0,
    run = Math.hypot(dx, dz);
  const gates = Array.from({ length: gateCount }, (_, i) => {
    const along = (i + 1) / (gateCount + 1),
      offset = Math.sin(along * 2 * Math.PI) * Math.min(14, level.id * 2.4);
    return { x: GHAT_X + dx * along - (offset * dz) / run, z: FERRY_Z0 + dz * along + (offset * dx) / run };
  });
  for (const gate of gates)
    for (const side of [-1, 1]) {
      const b = new T.Mesh(new T.CapsuleGeometry(0.42, 0.85, 3, 9), side < 0 ? orange : green);
      b.position.set(gate.x - (side * 10 * dz) / run, 0.48, gate.z + (side * 10 * dx) / run);
      scene.add(b);
      buoys.push(b);
    }
  const marker = new T.Mesh(
    new T.TorusGeometry(3, 0.12, 7, 48),
    new T.MeshBasicMaterial({ color: 0xffbf5a }),
  );
  marker.rotation.x = -Math.PI / 2;
  scene.add(marker);
  let channelGate = 0;
  const TS = { max: [27, 29, 26], acc: [6.8, 7.8, 5.4], steer: [0.55, 0.5, 0.45] };
  // ---------------------------------------------------------------- river features
  const currentZone = { x0: 200, x1: 560, z0: -720, z1: -380 };
  const shallow = { x: 385, z: -440, r: 58, depth: 0.4 };
  const inCurrent = (x: number, z: number) =>
    x > currentZone.x0 && x < currentZone.x1 && z > currentZone.z0 && z < currentZone.z1;
  const currentAt = (x: number, z: number, time: number, out: { x: number; z: number },windage=1) =>
    environmentCurrent(sampleEnvironment(mp?.latest?.environment??environmentConfig,time,x,z),x,z,out,windage);
  const chev = document.createElement('canvas');
  chev.width = chev.height = 128;
  {
    const c = chev.getContext('2d')!;
    c.strokeStyle = 'rgba(255,255,255,.7)';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const y of [32, 96]) {
      c.beginPath();
      c.moveTo(38, y - 22);
      c.lineTo(88, y);
      c.lineTo(38, y + 22);
      c.stroke();
    }
  }
  const chevTex = new T.CanvasTexture(chev);
  chevTex.wrapS = chevTex.wrapT = T.RepeatWrapping;
  chevTex.repeat.set(26, 22);
  chevTex.colorSpace = T.SRGBColorSpace;
  const flowPlane = new T.Mesh(
    new T.PlaneGeometry(360, 340),
    new T.MeshBasicMaterial({ map: chevTex, transparent: true, opacity: 0.12, depthWrite: false }),
  );
  flowPlane.rotation.x = -Math.PI / 2;
  flowPlane.position.set(380, 0.09, -550);
  scene.add(flowPlane);
  const bar = new T.Mesh(
    new T.CircleGeometry(shallow.r, 40),
    new T.MeshStandardMaterial({
      color: 0x8a7650,
      transparent: true,
      opacity: 0.5,
      roughness: 1,
      depthWrite: false,
    }),
  );
  bar.rotation.x = -Math.PI / 2;
  bar.position.set(shallow.x, 0.12, shallow.z);
  scene.add(bar);

  // reeds: instanced blades that bend away from a passing hull
  const reedSpots: { x: number; z: number; bend: number; dx: number; dz: number; r: number }[] = [];
  const rnd = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  for (let i = 0; i < 70; i++) {
    const a = rnd(i) * 6.283,
      d = Math.sqrt(rnd(i + 99)) * (shallow.r - 4);
    reedSpots.push({
      x: shallow.x + Math.cos(a) * d,
      z: shallow.z + Math.sin(a) * d,
      bend: 0,
      dx: 0,
      dz: 0,
      r: rnd(i + 7),
    });
  }
  for (const g of [
    [-153, -349],
    [255, -659],
    [510, -216],
  ])
    for (let i = 0; i < 22; i++) {
      const a = rnd(i * 3 + g[0]) * 6.283,
        d = 13 + rnd(i + g[1]) * 10;
      reedSpots.push({
        x: g[0] + Math.cos(a) * d,
        z: g[1] + Math.sin(a) * d,
        bend: 0,
        dx: 0,
        dz: 0,
        r: rnd(i + 3),
      });
    }
  const reedGeo = new T.ConeGeometry(0.07, 2, 4);
  reedGeo.translate(0, 1, 0);
  const reedMesh = new T.InstancedMesh(
    reedGeo,
    new T.MeshStandardMaterial({ color: 0x5d7d3a, roughness: 0.9 }),
    reedSpots.length * 4,
  );
  reedMesh.frustumCulled = false;
  scene.add(reedMesh);
  const rm = new T.Object3D();
  function writeReed(c: (typeof reedSpots)[number], i: number) {
    for (let k = 0; k < 4; k++) {
      const a = k * 1.57 + c.r * 3,
        off = 0.28;
      rm.position.set(c.x + Math.cos(a) * off, -0.05, c.z + Math.sin(a) * off);
      rm.rotation.set(
        Math.sin(a) * 0.12 + c.dz * c.bend * 1.15,
        0,
        -Math.cos(a) * 0.12 - c.dx * c.bend * 1.15,
      );
      rm.scale.set(1, 0.8 + c.r * 0.6, 1);
      rm.updateMatrix();
      reedMesh.setMatrixAt(i * 4 + k, rm.matrix);
    }
  }
  reedSpots.forEach(writeReed);
  reedMesh.instanceMatrix.needsUpdate = true;

  // floating branches that the hull can push aside
  const debris: { m: T.Mesh; vx: number; vz: number }[] = [];
  const branchMat = color(0x6b4a2e);
  for (let i = 0; i < 9; i++) {
    const m = new T.Mesh(new T.CylinderGeometry(0.07, 0.11, 2.4 + rnd(i) * 1.6, 6), branchMat);
    m.rotation.set(0, rnd(i + 4) * 6.28, Math.PI / 2);
    const twig = new T.Mesh(new T.CylinderGeometry(0.03, 0.05, 0.9, 5), branchMat);
    twig.position.set(0.2, 0.15, 0.1);
    twig.rotation.z = 0.8;
    m.add(twig);
    const pos = [
      [10, -30],
      [37, -245],
      [-60, -190],
      [150, -380],
      [300, -560],
      [420, -330],
      [460, -250],
      [210, -700],
      [120, -510],
    ][i];
    m.position.set(pos[0], 0.02, pos[1]);
    m.castShadow = true;
    scene.add(m);
    debris.push({ m, vx: 0, vz: 0 });
  }
  const fl = { x: 0, z: 0 };
  function updateRiver(dt: number, bx: number, bz: number) {
    life.update(clock,bx,bz,low);
    let reedDirty = false;
    reedSpots.forEach((c, i) => {
      const dx = c.x - bx,
        dz = c.z - bz,
        d = Math.hypot(dx, dz);
      if (d < 3 && Math.abs(speed) > 0.4) {
        c.bend = Math.min(1, c.bend + dt * 6);
        c.dx = dx / (d || 1);
        c.dz = dz / (d || 1);
        reedDirty = true;
        writeReed(c, i);
      } else if (c.bend > 0.001) {
        c.bend *= Math.exp(-1.6 * dt);
        reedDirty = true;
        writeReed(c, i);
      }
    });
    if (reedDirty) reedMesh.instanceMatrix.needsUpdate = true;
    for (const d of debris) {
      currentAt(d.m.position.x, d.m.position.z, clock, fl);
      const dx = d.m.position.x - bx,
        dz = d.m.position.z - bz,
        dist = Math.hypot(dx, dz);
      if (dist < 2.6) {
        const nx = dx / (dist || 1),
          nz = dz / (dist || 1);
        d.vx += nx * (0.8 + Math.abs(speed) * 0.45) * dt * 9;
        d.vz += nz * (0.8 + Math.abs(speed) * 0.45) * dt * 9;
        speed *= Math.exp(-(ctl==='boat'?.09:.012) * dt);
      }
      d.vx *= Math.exp(-1.2 * dt);
      d.vz *= Math.exp(-1.2 * dt);
      d.m.position.x += (d.vx + fl.x * 0.6) * dt;
      d.m.position.z += (d.vz + fl.z * 0.6) * dt;
      d.m.position.y = 0.02 + 0.05 * Math.sin(clock * 1.3 + d.m.position.x);
      d.m.rotation.y += d.vx * 0.02 * dt * 20;
    }
  }
  // destination beacon: a tall coloured shaft plus a floating icon, visible from far away
  const beamMat = new T.MeshBasicMaterial({
    color: 0xffc364,
    transparent: true,
    opacity: 0.28,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    fog: false,
  });
  const beam = new T.Mesh(new T.CylinderGeometry(0.5, 0.9, 70, 20, 1, true), beamMat);
  beam.position.y = 35;
  const ic = document.createElement('canvas');
  ic.width = ic.height = 128;
  {
    const c = ic.getContext('2d')!;
    c.fillStyle = '#0d6b35';
    c.strokeStyle = '#7dffa7';
    c.lineWidth = 6;
    c.beginPath();
    c.roundRect(10, 10, 108, 108, 22);
    c.fill();
    c.stroke();
    c.fillStyle = '#8dffb0';
    c.beginPath();
    c.moveTo(64, 24);
    c.lineTo(104, 58);
    c.lineTo(92, 58);
    c.lineTo(92, 98);
    c.lineTo(36, 98);
    c.lineTo(36, 58);
    c.lineTo(24, 58);
    c.closePath();
    c.fill();
    c.fillStyle = '#0d6b35';
    for (const px of [50, 64, 78]) {
      c.beginPath();
      c.arc(px, 64, 6, 0, 7);
      c.fill();
      c.fillRect(px - 7, 72, 14, 18);
    }
  }
  const iconTex = new T.CanvasTexture(ic);
  iconTex.colorSpace = T.SRGBColorSpace;
  const icon = new T.Sprite(new T.SpriteMaterial({ map: iconTex, depthTest: false, fog: false }));
  icon.scale.set(5.5, 5.5, 1);
  icon.position.y = 10;
  const beacon = new T.Group();
  beacon.add(beam, icon);
  scene.add(beacon);
  // lantern glows (additive sprites) so dock lamps read at dusk
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,200,120,1)');
    gr.addColorStop(0.25, 'rgba(255,170,80,.55)');
    gr.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  })();
  const glows: T.Sprite[] = [];
  for (const [gx, gz] of [
    [88, -71],
    [-155, -349],
    [257, -659],
    [508, -216.8],
  ]) {
    const gs = new T.Sprite(
      new T.SpriteMaterial({
        map: glowTex,
        blending: T.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        fog: false,
      }),
    );
    gs.scale.set(3.4, 3.4, 1);
    gs.position.set(gx, 2.6, gz);
    gs.visible = false;
    scene.add(gs);
    glows.push(gs);
  }
  function setLook(name: LookName) {
    atmo!.apply(name);
    const L = LOOKS[name];
    water.reflection.material.uniforms.waterColor.value.setHex(L.water);
    water.reflection.material.uniforms.sunColor.value.setHex(name === 'dusk' ? 0xffb27a : 0xfff0d2);
    water.reflection.material.uniforms.sunDirection.value.copy(atmo!.sunDirection);
    if (name === 'dusk') water.setPalette(0x776f56, 0x998362, 0xe5c3a2);
    else water.setPalette(0x887e5e, 0xaa956b, 0xe0d9bd);
    rig.setHeadlights(name === 'dusk');
    glows.forEach((g) => {
      g.visible = name === 'dusk';
    });
    scene.traverse((n) => {
      const m = (n as T.Mesh).material;
      if (m instanceof T.MeshStandardMaterial && m.name === 'Shelter glass') {
        m.emissive.setHex(0xffa843);
        m.emissiveIntensity = name === 'dusk' ? 2.6 : 0.2;
      }
    });
  }

  // ================================================================= level 6: helipad, flooded school roof, field clinic pad
  const HP = {
    pad: { x: 124, z: -48, r: 7.5, top: 1.145 },
    roof: { x: -60, z: -560, top: 8.6 },
    clinic: { x: 285, z: -640, top: 1.45 },
  };
  const heliRig = level.id === 6 ? createHelicopter() : undefined;
  let heli: HeliState = newHeli(HP.pad.x, HP.pad.top, HP.pad.z, Math.PI / 2);
  let heliPhase = 0,
    heliHealth = 100,
    hoverT = 0,
    winchT = 0,
    heliToldHard = false,
    heliNote = '';
  const heliMode = () => level.id === 6 && stage === 5 && heliPhase < 6;
  if (heliRig) {
    scene.add(heliRig.root, heliRig.cable, heliRig.hook);
    heliRig.root.rotation.order = 'YXZ';
    heliRig.root.position.set(HP.pad.x, HP.pad.top, HP.pad.z);
    heliRig.root.rotation.y = heli.yaw;
    const mark = new T.MeshBasicMaterial({ color: 0xf4f0e2 }),
      yel = new T.MeshBasicMaterial({ color: 0xf2c230 });
    const hMark = (cx: number, cy: number, cz: number, mat: T.Material, sc = 1) => {
      for (const [w, d, ox] of [
        [0.9 * sc, 6 * sc, -1.7 * sc],
        [0.9 * sc, 6 * sc, 1.7 * sc],
        [4.3 * sc, 0.9 * sc, 0],
      ] as [number, number, number][]) {
        const m = new T.Mesh(new T.BoxGeometry(w, 0.014, d), mat);
        m.position.set(cx + ox, cy, cz);
        scene.add(m);
      }
    };
    const ringAt = (x: number, y: number, z: number, r0: number, r1: number, mat: T.Material) => {
      const m = new T.Mesh(new T.RingGeometry(r0, r1, 56), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      scene.add(m);
    };
    ringAt(HP.pad.x, 1.152, HP.pad.z, HP.pad.r - 0.5, HP.pad.r, yel);
    hMark(HP.pad.x, 1.153, HP.pad.z, mark);
    // flooded school: only the first-floor level and the roof are above the water
    const R = HP.roof,
      sg = new T.Group();
    sg.position.set(R.x, 0, R.z);
    scene.add(sg);
    const wallMat = new T.MeshStandardMaterial({ color: 0xd9c98e, roughness: 0.9 }),
      stain = new T.MeshStandardMaterial({ color: 0x7d6444, roughness: 1 }),
      band = new T.MeshStandardMaterial({ color: 0xb5555a, roughness: 0.8 }),
      slab = new T.MeshStandardMaterial({ color: 0x8d8b83, roughness: 0.95 });
    box(sg, 0, 3.6, 0, 26, 9.2, 11, wallMat, 0.05);
    box(sg, 0, 1.2, 0, 26.08, 2.6, 11.08, stain, 0.02);
    box(sg, 0, 7.3, 0, 26.1, 0.45, 11.1, band, 0.02);
    box(sg, 0, 8.4, 0, 26.8, 0.4, 11.8, slab, 0.03);
    for (const sx of [-1, 1]) box(sg, sx * 13.3, 8.9, 0, 0.3, 0.6, 11.6, slab);
    for (const sz of [-1, 1]) box(sg, 0, 8.9, sz * 5.8, 26.8, 0.6, 0.3, slab);
    for (let i = -5; i <= 5; i++) {
      for (const sz of [-1, 1]) {
        box(sg, i * 2.3, 4.6, sz * 5.53, 1.2, 1.5, 0.06, black);
        box(sg, i * 2.3, 4.6, sz * 5.56, 1.3, 0.05, 0.06, metal);
        box(sg, i * 2.3, 4.6, sz * 5.56, 0.05, 1.5, 0.06, metal);
      }
    }
    const tank = new T.Mesh(
      new T.CylinderGeometry(0.95, 0.95, 1.35, 18),
      new T.MeshStandardMaterial({ color: 0x1d2124, roughness: 0.55 }),
    );
    tank.position.set(-8, 9.55, 2.2);
    sg.add(tank);
    box(sg, 8.2, 9.9, -2, 3, 2.4, 3, cream, 0.05);
    box(sg, 9, 9.2, 2.6, 1.7, 0.06, 1.1, color(0x1e2f4a));
    const rm = new T.Mesh(
      new T.CircleGeometry(3.1, 40),
      new T.MeshBasicMaterial({ color: 0xf2c230, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    rm.rotation.x = -Math.PI / 2;
    rm.position.set(R.x, R.top + 0.02, R.z);
    scene.add(rm);
    for (const [w, d] of [
      [5.4, 0.5],
      [0.5, 5.4],
    ] as [number, number][]) {
      const m = new T.Mesh(new T.BoxGeometry(w, 0.02, d), new T.MeshBasicMaterial({ color: 0xd32f2f }));
      m.position.set(R.x, R.top + 0.03, R.z);
      scene.add(m);
    }
    obstacles.push({ x: R.x, z: R.z, r: 15 });
    // field clinic pad on piles beside the clinic ghat
    const C = HP.clinic;
    box(
      scene,
      C.x,
      0.95,
      C.z,
      16,
      1.0,
      16,
      new T.MeshStandardMaterial({ color: 0x9d9b93, roughness: 0.9 }),
      0.05,
    );
    for (const [ox, oz] of [
      [-7, -7],
      [7, -7],
      [-7, 7],
      [7, 7],
      [0, -7],
      [0, 7],
      [-7, 0],
      [7, 0],
    ]) {
      const q = new T.Mesh(
        new T.CylinderGeometry(0.25, 0.3, 3, 10),
        new T.MeshStandardMaterial({ color: 0x5a4430, roughness: 1 }),
      );
      q.position.set(C.x + ox, -0.2, C.z + oz);
      scene.add(q);
    }
    ringAt(C.x, C.top + 0.01, C.z, 6.4, 6.9, yel);
    hMark(C.x, C.top + 0.012, C.z, mark);
    box(scene, C.x + 10.5, 2.6, C.z - 3, 4, 2.4, 3.5, cream, 0.05);
    box(scene, C.x + 10.5, 3.9, C.z - 3, 4.4, 0.2, 4, color(0xb5555a));
    const cvs = document.createElement('canvas');
    cvs.width = cvs.height = 64;
    {
      const g = cvs.getContext('2d')!;
      g.fillStyle = '#f3efe2';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#c0262b';
      g.fillRect(24, 8, 16, 48);
      g.fillRect(8, 24, 48, 16);
    }
    const crossTex = new T.CanvasTexture(cvs);
    const cr2 = new T.Mesh(new T.PlaneGeometry(1.4, 1.4), new T.MeshBasicMaterial({ map: crossTex }));
    cr2.position.set(C.x + 8.45, 2.7, C.z - 1.2);
    cr2.rotation.y = -Math.PI / 2;
    scene.add(cr2);
    obstacles.push({ x: C.x, z: C.z, r: 11 });
  }
  const groundAt = (x: number, z: number) => {
    if (Math.abs(x - HP.roof.x) < 13.4 && Math.abs(z - HP.roof.z) < 5.9) return HP.roof.top;
    if (Math.hypot(x - HP.clinic.x, z - HP.clinic.z) < 8.5) return HP.clinic.top;
    const A = DOCK.apron;
    if (x >= A.minx && x <= A.maxx && z >= A.minz && z <= A.maxz) return 1.145;
    return Math.max(0.6,bankHeight(x,z));
  };
  const landedSafe = (tx: number, tz: number, r: number) =>
    Math.hypot(heli.x - tx, heli.z - tz) < r &&
    heli.y <= groundAt(heli.x, heli.z) + 0.35 &&
    Math.hypot(heli.vx, heli.vz) < 1.6 &&
    Math.abs(heli.vy) < 1.3;
  const heliAGL = () => heli.y - groundAt(heli.x, heli.z);
  // ================================================================= level 5: cargo ship at the quay, deep channel, anchorage
  const SHIP = {
    x: 87,
    z: -121,
    anchor: { x: terminals.anchor[0], z: terminals.anchor[1], r: 16 },
    channel: cargoChannel,
    half: 39,
  };
  const shipRig = level.id === 5 ? createCargoShip() : undefined;
  let shipPhase = 0,
    shipAground = false;
  const shipMode = () => level.id === 5 && stage === 5 && shipPhase < 2;
  const channelDist = (x: number, z: number) => {
    let best = 1e9;
    for (let i = 0; i < SHIP.channel.length - 1; i++) {
      const [ax, az] = SHIP.channel[i],
        [bx, bz] = SHIP.channel[i + 1],
        dx = bx - ax,
        dz = bz - az,
        l2 = dx * dx + dz * dz,
        t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
    }
    return best;
  };
  if (shipRig) {
    scene.add(shipRig.root);
    shipRig.root.position.set(SHIP.x, 0, SHIP.z);
    shipRig.root.rotation.order = 'YXZ';
    const gm = new T.MeshStandardMaterial({ color: 0x1f9d4f, roughness: 0.5 }),
      rm2 = new T.MeshStandardMaterial({ color: 0xc42b2a, roughness: 0.5 });
    for (let i = 0; i < SHIP.channel.length - 1; i++) {
      const [ax, az] = SHIP.channel[i],
        [bx, bz] = SHIP.channel[i + 1],
        len = Math.hypot(bx - ax, bz - az),
        nx = -(bz - az) / len,
        nz = (bx - ax) / len;
      for (let d = 30; d < len; d += 45) {
        const px = ax + ((bx - ax) * d) / len,
          pz = az + ((bz - az) * d) / len;
        for (const sg of [-1, 1]) {
          const m = new T.Mesh(new T.CylinderGeometry(0.22, 0.5, 1.7, 10), sg > 0 ? gm : rm2);
          m.position.set(px + nx * sg * SHIP.half, 0.5, pz + nz * sg * SHIP.half);
          m.castShadow = true;
          scene.add(m);
        }
      }
    }
    const ap = new T.Mesh(
      new T.RingGeometry(SHIP.anchor.r - 0.5, SHIP.anchor.r, 64),
      new T.MeshBasicMaterial({
        color: 0x9ad7ff,
        transparent: true,
        opacity: 0.5,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    ap.rotation.x = -Math.PI / 2;
    ap.position.set(SHIP.anchor.x, 0.15, SHIP.anchor.z);
    scene.add(ap);
  }
  const palletMass: Record<string, number> = { generator: 1.2, fuel: 0.9, sacks: 0.6 };
  const shipTrim = () => {
    let tr = 0;
    for (const it of items) {
      const sl = S.shipSlots[it.id];
      if (sl === undefined) continue;
      tr += (palletMass[it.kind as string] || 0) * (sl - 1) * 4;
    }
    return tr;
  };
  // ================================================================= v5 state
  type Target = { x: number; z: number; label: string; task: string };
  type Ctl = 'truck' | 'foot' | 'ferry' | 'boat' | 'heli' | 'ship';
  /** stage: 0 depots · 1 ferry ramp & deck parking · 2 ferry crossing · 3 dock: drive off & park in the crane bay · 4 crane · 5 operation (boat) · 6 finished */
  let ctl: Ctl = 'truck';
  let stage = 0,
    heading = 0,
    speed = 0,
    lat = 0,
    yawV = 0,
    hold = 0,
    elapsed = 0,
    paused = false,
    done = false,
    low = false,
    failMsg = '';
  let vehicle: T.Object3D = truck;
  let fleetTruck = 0,
    fleetBoat = 0,
    started = false,
    muted = preferences.muted,
    yaw = 0,
    pitch = 0.28,
    shake = 0,
    hitAge = 5;
  let audio: ReturnType<typeof expeditionSound> | undefined;
  let dockPhase = 0; // stage 3: 0 walk to the truck, 1 drive to the bay, 2 parked in the bay
  const ckptKey = 'flood_v5_ckpt_l' + mission;
  const ring = new T.Mesh(
    new T.RingGeometry(0.9, 1.05, 48),
    new T.MeshBasicMaterial({ color: 0xd5f6ff, transparent: true, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);

  // ---- mission state (everything the checkpoint has to restore) ---------------------------------
  const S = {
    aboard: [] as number[],
    sheltered: [] as number[],
    onBoat: {} as Record<string, number>, // crates by kind carried in the launch
    delivered: {} as Record<string, number>,
    stock: {} as Record<string, number>, // crates waiting on the quay
    kitAboard: false,
    stretcherAboard: false,
    traumaAboard: false,
    comfort: 100,
    cargo: 100,
    released: false,
    boatAfloat: false,
    lightsSet: false,
    seat: [null, null, null, null] as (string | null)[],
    stats: { hits: 0, potholes: 0 },
    boatOnShip: false,
    anchored: false,
    shipSlots: {} as Record<string, number>,
  };
  const itemLoc = new Map<string, 'depot' | 'truck' | 'apron' | 'boat' | 'hook' | 'gone'>();
  const stock = (k: string) => S.stock[k] || 0,
    aboardCrates = () => Object.values(S.onBoat).reduce((a, b) => a + b, 0);
  const slotsUsed = () => S.seat.filter(Boolean).length;
  const slotsFree = () => 4 - slotsUsed();

  // ---- impact -------------------------------------------------------------------------------------
  function impact(nx: number, nz: number, wet: boolean) {
    const fx = -Math.sin(heading),
      fz = -Math.cos(heading),
      rx = Math.cos(heading),
      rz = -Math.sin(heading);
    const vx = fx * speed + rx * lat,
      vz = fz * speed + rz * lat,
      vn = vx * nx + vz * nz;
    if (vn >= -0.05) return;
    const strength = -vn,
      e = wet ? 0.1 : 0.18;
    const nvx = (vx - vn * nx) * 0.97 - vn * e * nx,
      nvz = (vz - vn * nz) * 0.97 - vn * e * nz;
    speed = nvx * fx + nvz * fz;
    lat = nvx * rx + nvz * rz;
    if (strength > 0.7 && hitAge > 0.35) {
      bump(Math.min(1,strength/7));
      hitAge = 0;
      shake = Math.min(0.45, 0.04 + strength * 0.028);
      if (!muted) audio?.hit(Math.min(1, strength / 9));
      ring.visible = wet;
      ring.position.set(vehicle.position.x - nx, 0.16, vehicle.position.z - nz);
      S.stats.hits++;
      if (ctl === 'boat' && strength > 2.2) {
        hull = Math.max(0, hull - Math.round((strength - 1.6) * 3.4));
      }
      if (ctl === 'boat' || ctl === 'truck') {
        S.comfort = Math.max(0, S.comfort - strength * 1.6);
      }
      if (ctl === 'truck' && strength > 2.6) S.cargo = Math.max(0, S.cargo - Math.round(strength * 1.4));
    }
  }

  // ---- briefing and motor pool ----------------------------------------------------------------------
  const garage = el('end');
  let practice:''|'ferry'|'dock'='';
  function passDrill(){
    done=true;audio?.active(false);pad.feedback.stop();document.exitPointerLock?.();
    garage.hidden=false;garage.innerHTML='<h2>অনুশীলন সম্পন্ন</h2><p>Practice complete · campaign checkpoint kept.</p><button>Back to briefing</button>';
    garage.querySelector('button')!.onclick=()=>location.reload();
  }
  function showBriefing() {
    const b = level.briefing;
    garage.hidden = false;
    const goals = [
      'কদমতলী ঘাট থেকে পরিবারটিকে স্কুল আশ্রয়কেন্দ্রে পৌঁছে দিন।',
      'দুই ডিপো থেকে ত্রাণ নিন। লাইফজ্যাকেট পৌঁছে বোটে পরিবারের জন্য আসন খালি করুন।',
      'স্ট্রেচার ও চিকিৎসার সরঞ্জাম নিয়ে রোগীকে ক্লিনিক ঘাটে পৌঁছান।',
      'লঞ্চসহ পুরো ট্রাক ফেরিতে তুলুন। ওপারে ক্রেনের বে-তে পার্ক করে দুই পরিবারকে উদ্ধার করুন।',
      'লঞ্চ ও মাল জাহাজে তুলুন। গভীর চ্যানেল ধরে নোঙর করে ছোট বোটে চরে পৌঁছান।',
      'বাইপাস ধরে মেডিকেল কিট হেলিপ্যাডে দিন। হেলিকপ্টারে ছাদের রোগীকে ক্লিনিকে নিন, তারপর বোটে পরিবারগুলোকে উদ্ধার করুন।',
    ];
    garage.innerHTML =
      '<div class="brief-head"><small>MISSION ' +
      level.id +
      ' / 6</small><h2>' +
      level.bn +
      '</h2><span>' +
      level.name +
      '</span></div><p class="brief-goal" lang="bn">' +
      '<b>' + chapter.title + '</b><br>' + chapter.speaker + ' — “' + chapter.call + '”<br>' + goals[level.id - 1] +
      '</p><p>' +
      b.win +
      '</p><ol class="brief-steps"><li><b>ডিপো ও ফেরি · Convoy</b><span>ডিপোতে থেমে সরঞ্জাম নিন। র‍্যাম্পে উঠে ট্রাক পার্ক করে কনসোলে যান। Drive aboard, park and start the ferry.</span></li><li><b>নদী পারাপার · Crossing</b><span>বয়া দুটির মাঝ দিয়ে যান। ফেরি ছুঁলেই পরের গেট সক্রিয় হবে। Cross each gate in order, then moor bow-first.</span></li><li><b>ক্রেন · Two lifts</b><span>দাগের মধ্যে পার্ক করে বাঁধন খুলুন। প্রথমে বোট, তারপর এক প্যালেটে সব সরঞ্জাম। Raise the load above the rails, travel, lower and release.</span></li></ol><p>W/S · A/D চালান / steer &nbsp; · &nbsp; E অথবা controller A চেপে ধরুন / interact</p><button id="toGarage">গাড়ি বাছাই · Motor pool →</button>';
    const mapPage = document.createElement('figure');
    mapPage.className = 'atlas-plate';
    mapPage.innerHTML = '<canvas aria-label="Chart of this mission’s river route"></canvas><figcaption>River passage · অভিযানপথ</figcaption>';
    garage.prepend(mapPage);
    drawBriefing(mapPage.querySelector('canvas')!,level.id);
    el('toGarage').onclick = showGarage;
  }
  function showGarage() {
    garage.hidden = false;
    garage.innerHTML =
      '<b>Level ' +
      level.id +
      ' · Motor pool</b><p>' +
      dispatch.name +
      ' · ' +
      dispatch.kit +
      ' · ' +
      gateCount +
      ' channel gates' +
      (inspections.length ? ' · ' + inspections.length + ' roadside checks' : '') +
      '</p><label>Truck <select id="truckPick"><option>Riverline flatbed</option><option>Rapid-response carrier</option><option>Six-wheel heavy haul</option></select></label><label>Boat <select id="boatPick"><option>Open rescue launch</option><option>Canopy ambulance</option><option>Inflatable patrol RIB</option></select></label><div id="stats"></div><p id="resumeRow"></p><p><button id="deploy">Deploy convoy · fullscreen</button></p>';
    el('truckPick').onchange = el('boatPick').onchange = selectFleet;
    selectFleet();
    el('deploy').onclick = () => {
      try {
        localStorage.removeItem(ckptKey);
      } catch {}
      deploy();
    };
    setupResume();
    if(mission===1){
      for(const drill of ['ferry','dock'] as const){
        const btn=document.createElement('button');btn.textContent=drill==='ferry'?'Practice · board ferry':'Practice · dock at school';
        garage.append(btn);btn.onclick=()=>{
          practice=drill;deploy();
          if(drill==='ferry'){advance(true);inspection=inspections.length;placeTruck(GHAT_X,39,0);}
          else{
            while(stage<5)advance(true);
            boardPerson(0);boardPerson(1);vehicle.position.set(494,0,-202);heading=-1.94;
            setLook('dusk');
          }
          snapCam=true;
        };
      }
    }

  }
  function applyFleetVisuals() {
    truckOptions.forEach((g, i) => (g.visible = i === fleetTruck));
    rig.thirdAxle.visible = EXT_BED || fleetTruck === 2;
    boatOptions.forEach((g, i) => (g.visible = i === fleetBoat));
    setVehicleVariantDetails(rig.root, fleetTruck);
    setVehicleVariantDetails(boat.root, fleetBoat);
  }
  // Show the chosen vehicle geometry and read its handling values for the motor-pool preview.
  function selectFleet() {
    fleetTruck = (el('truckPick') as HTMLSelectElement).selectedIndex;
    fleetBoat = (el('boatPick') as HTMLSelectElement).selectedIndex;
    applyFleetVisuals();
    el('stats').innerHTML =
      '<b>Truck</b> top ' +
      Math.round(TS.max[fleetTruck] * 3.6) +
      ' km/h · acceleration ' +
      TS.acc[fleetTruck] +
      ' m/s² · steering ' +
      (TS.steer[fleetTruck] > 0.5 ? 'quick' : 'steady') +
      '<br><b>Boat</b> top ' +
      Math.round(BS.max[fleetBoat] * 3.6) +
      ' km/h · acceleration ' +
      BS.acc[fleetBoat] +
      ' · turning ' +
      BS.turn[fleetBoat] +
      ' · draft ' +
      BS.draft[fleetBoat] +
      ' m ' +
      (BS.draft[fleetBoat] > shallow.depth
        ? '(too deep for the shallow bar)'
        : '(can cross the shallow bar)') +
      (fleetBoat === 1 ? ' · stretcher bay (no seats lost)' : '');
  }
  let craneYaw=1.1, cranePitch=.42, craneDistance=14;
  const lock = () => {
    if (touchMode) return;
    try {
      renderer.domElement.requestPointerLock()?.catch(() => {});
    } catch {}
  };
  function deploy() {
    started = true;
    paused = false;
    garage.hidden = true;
    snapCam = true;
    try {
      localStorage.setItem('rescue_boat_model', String(fleetBoat));
    } catch {}
    audio ??= expeditionSound(preferences.masterVolume);
    applyMix();
    audio.active(!muted);
    audio.resume();
    replayCaption();
    enterFullscreen(false);
    lock();
  }
  renderer.domElement.onclick = () => {
    if (started && !paused && !done) lock();
  };
  el('look').onclick = lock;
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === renderer.domElement) {
      if(cr.mode){craneYaw-=e.movementX*.005;cranePitch=T.MathUtils.clamp(cranePitch+e.movementY*.004,.08,1.37);return;}
      if (ctl === 'foot') heading -= e.movementX * 0.003;
      else yaw -= e.movementX * 0.003;
      pitch = T.MathUtils.clamp(pitch + e.movementY * 0.003, -0.28, 1.2);
    }
  });
  renderer.domElement.addEventListener('wheel',(event)=>{
    if(!paused && cr.mode){event.preventDefault();craneDistance=T.MathUtils.clamp(craneDistance+Math.sign(event.deltaY)*1.5,6,27);}
  },{passive:false});
  el('sound').textContent = muted ? 'Sound off' : 'Sound on';
  el('sound').onclick = () => {
    muted = !muted;
    if(muted)voice.stop();else replayCaption();
    if (!muted) audio?.resume();
    audio?.active(!muted && !paused);
    el('sound').textContent = muted ? 'Sound off' : 'Sound on';
  };

  // ---- cargo: depots, truck slots ------------------------------------------------------------------
  const clock0 = { v: 0 };
  const kitItem = () => items.find((i) => i.kind === 'kit');
  // Choose a carrier-local cargo anchor so items follow the parked or moving rig.
  function stowSlot(
    it: Item,
    n: number,
  ): { parent: T.Object3D; x: number; y: number; z: number; ry: number } {
    // items sit in a single column along the bed so the crane (which only travels along the boom) can pick them one by one
    const carrier = trailerRig ? trailerRig.root : truck,
      baseY = trailerRig ? trailerRig.deckTop : 1.52;
    if (trailerRig) {
      const zs = [3.55, 2.7, -4.55];
      return { parent: carrier, x: 0, y: baseY, z: zs[n % 3], ry: 0 };
    }
    if (EXT_BED) {
      if (it.kind === 'generator' || it.kind === 'fuel' || it.kind === 'sacks') {
        return { parent: carrier, x: 0, y: baseY, z: [5.4, 6.7, 8.0][n % 3], ry: Math.PI / 2 };
      }
      return { parent: carrier, x: 0, y: baseY, z: [5.2, 6.15, 7.1, 8.05][n % 4], ry: 0 };
    }
    return { parent: carrier, x: 0, y: 3.81, z: -1.72, ry: 0 };
  }
  let stowN = 0;
  function stowOnTruck(it: Item) {
    const sl = stowSlot(it, stowN++);
    sl.parent.add(it.obj);
    it.obj.position.set(sl.x, sl.y, sl.z);
    it.obj.rotation.set(0, sl.ry, 0);
    it.obj.scale.setScalar(1);
    itemLoc.set(it.id, 'truck');
    rememberHome(it);
  }
  const loadMass = () =>
    items.filter((i) => itemLoc.get(i.id) === 'truck').reduce((a, i) => a + i.mass, 0) +
    (depotRt.filter((d) => d.collected).length ? 0 : 0);
  const legacyVehicleLoad=(kind:'truck'|'boat'|'ferry'|'ship'|'heli')=>{
    const cargo=kind==='truck'?loadMass()+(trailerRig?1.2:0):kind==='boat'?items.filter(it=>itemLoc.get(it.id)==='boat').reduce((n,it)=>n+it.mass,0):kind==='ship'?items.filter(it=>S.shipSlots[it.id]!==undefined).reduce((n,it)=>n+it.mass,0):0;
    const people=kind==='boat'?1+S.aboard.filter(id=>!(mission===6&&heliPhase<6&&id===2)).length:kind==='heli'?1+(heliPhase===5&&S.aboard.includes(2)?1:0):1;
    const transported=kind==='ferry'&&truck.parent===ferry?loadFromLegacy('truck',loadMass()+(trailerRig?1.2:0),0).massKg:0;
    return loadFromLegacy(kind,cargo,people,transported);
  };
  const hoistWire=new T.LineBasicMaterial({color:0x363a32});
  const transfers: {item:Item;from:T.Vector3;to:T.Vector3;t:number;line:T.Line}[]=[];
  function animateLoading(dt:number){
    for(let i=transfers.length-1;i>=0;i--){
      const f=transfers[i]; f.t+=dt; const t=T.MathUtils.clamp(f.t/1.05,0,1);
      // Lift vertically above the bed, traverse, then settle at the saved carrier anchor.
      const travel=T.MathUtils.smoothstep(t,.22,.77);
      f.item.obj.position.lerpVectors(f.from,f.to,travel);
      const high=Math.max(f.from.y,f.to.y)+.85;
      f.item.obj.position.y=T.MathUtils.lerp(T.MathUtils.lerp(f.from.y,high,T.MathUtils.smoothstep(t,0,.30)),f.to.y,T.MathUtils.smoothstep(t,.72,1));
      const top=f.item.obj.getWorldPosition(tmpV);top.y+=f.item.height;
      const line=f.line.geometry.getAttribute('position') as T.BufferAttribute;
      line.setXYZ(0,top.x,Math.max(7.3,top.y+.2),top.z);line.setXYZ(1,top.x,top.y,top.z);
      line.needsUpdate=true;f.line.visible=f.t>=0;
      if(t===1){f.line.removeFromParent();f.line.geometry.dispose();transfers.splice(i,1);}

    }
  }
  function collectDepot(d: (typeof depotRt)[number], silent = false) {
    if (d.collected) return;
    d.collected = true;
    for (const it of d.list) {
      const from=it.obj.getWorldPosition(new T.Vector3());
      if(d.x<d.center)from.x=2*d.center-from.x;
      stowOnTruck(it);
      if(!silent){
        it.obj.parent!.worldToLocal(from);
        const to=it.obj.position.clone();it.obj.position.copy(from);
        const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),hoistWire);
        line.frustumCulled=false;line.visible=false;scene.add(line);
        transfers.push({item:it,from,to,line,t:-.14*d.list.indexOf(it)});
      }
    }
    d.opposite.visible=false;
    d.sign.visible = false;
    if(practice==='ferry' && stage===2 && !silent){passDrill();return;}
    if (!silent) audio?.success();
  }
  // the launch is itself a liftable item
  const boatItem: Item = {
    id: 'boat',
    kind: 'boat',
    obj: boat.root as unknown as T.Group,
    halfX: 1.45 * level.boatScale,
    halfZ: 2.55 * level.boatScale,
    height: 2.3 * level.boatScale,
    sling: 3.0 * level.boatScale,
    mass: 1.4,
    label: 'Rescue launch',
  };
  items.push(boatItem);
  itemLoc.set('boat', 'truck');
  for (const it of items) if (it.id !== 'boat') itemLoc.set(it.id, 'depot');

  // ---- boat loads -------------------------------------------------------------------------------------
  const cargoScale = 0.5;
  function freeSeat(): number {
    return S.seat.findIndex((s) => !s);
  }
  function seatPos(k: number) {
    const a = boat.seatAnchors[k];
    return a.clone();
  }
  function placeOnBoat(it: Item): boolean {
    const kind = it.kind as string;
    if (kind === 'kit') {
      boat.root.add(it.obj);
      it.obj.position.set(0.4, 0.53, -1.12);
      it.obj.rotation.set(0, 0, 0);
      it.obj.scale.setScalar(0.42);
      S.kitAboard = true;
      itemLoc.set(it.id, 'boat');
      return true;
    }
    if (kind === 'stretcher') {
      boat.root.add(it.obj);
      it.obj.visible = false;
      stretcher.visible = true;
      S.stretcherAboard = true;
      itemLoc.set(it.id, 'boat');
      if (fleetBoat !== 1) {
        const free = S.seat.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0);
        if (free.length < 2) {
          S.stretcherAboard = false;
          stretcher.visible = false;
          it.obj.visible = true;
          return false;
        }
        S.seat[free[free.length - 1]] = 'stretcher';
        S.seat[free[free.length - 2]] = 'stretcher';
      }
      return true;
    }
    if (kind === 'trauma' || kind === 'medkit') {
      boat.root.add(it.obj);
      it.obj.position.set(-0.1, 0.6, -1.5);
      it.obj.scale.setScalar(0.5);
      it.obj.rotation.set(0, 0, 0);
      S.traumaAboard = true;
      itemLoc.set(it.id, 'boat');
      return true;
    }
    const k = freeSeat();
    if (k < 0) return false;
    S.seat[k] = 'item:' + it.id;
    boat.root.add(it.obj);
    const sp = seatPos(k);
    it.obj.position.set(sp.x, sp.y - 0.18, sp.z);
    it.obj.rotation.set(0, 0, 0);
    it.obj.scale.setScalar(cargoScale);
    S.onBoat[kind] = (S.onBoat[kind] || 0) + 1;
    itemLoc.set(it.id, 'boat');
    return true;
  }
  function boardPerson(i: number, k?: number) {
    if(S.aboard.includes(i)||S.sheltered.includes(i))return false;
    const seat = k ?? freeSeat();
    if (seat < 0) return false;
    S.seat[seat] = 'p' + i;
    S.aboard.push(i);
    const pp = passengers[i];
    boat.root.add(pp);
    pp.position.copy(seatPos(seat));
    pp.rotation.set(0, Math.PI, 0);
    pp.scale.setScalar(1);
    setVillagerPostureAndVest(pp, true, true);
    return true;
  }
  function boardPatient(i: number) {
    if(S.aboard.includes(i)||S.sheltered.includes(i))return;
    const pp = passengers[i];
    stretcher.visible = true;
    stretcher.add(pp);
    pp.position.set(0, 0.17, 0.72);
    pp.rotation.set(-Math.PI / 2, 0, 0);
    setVillagerPostureAndVest(pp, false, true);
    S.aboard.push(i);
  }
  const cargoCount = (kind: string) =>
    items.filter((it) => it.kind === kind && itemLoc.get(it.id) === 'boat').length;
  // ================================================================= trailer, deck and bay checks
  let tr: TrailerState | undefined = trailerRig ? initTrailer(0, 0, 0) : undefined;
  let immersion=0, lastSafeZ=startZ, lastSafeX=roadX(startZ),lastSafeHeading=0;
  const fall={vx:0,vz:0,vy:0,y:0,tilt:0,wet:false};
  function enterWater(x:number,z:number,h:number){
    immersion=h;
    fall.vx=(x-truck.position.x)/h;
    fall.vz=(z-truck.position.z)/h;
    fall.vy=0;
    fall.y=truck.position.y;
    fall.tilt=Math.sign(fall.vx*Math.cos(heading)-fall.vz*Math.sin(heading))*.19;
    fall.wet=false;
    truck.position.x=x;truck.position.z=z;
  }
  function nearestRoad(x:number,z:number){
    const main=roadX(z),alt=bypassX(z);
    return level.bypass && z>BYP.z0 && z<BYP.z1 && Math.abs(x-alt)<Math.abs(x-main) ? alt:main;
  }
  const truckGroundY = (x: number, z: number) =>
    z > 25.2 ? 1.34+roadRise(z,mission) : z < 19.6 ? 1.17 : 1.17 + 0.17 * T.MathUtils.smoothstep(z, 19.6, 25.2);
  function placeTruck(x: number, z: number, h: number) {
    lat=yawRate=curSteer=0;
    truck.position.set(x, truckGroundY(x, z), z);
    heading = h;
    truck.rotation.set(0, h, 0);
    if (tr) {
      const s = initTrailer(x, z, h);
      tr.ax = s.ax;
      tr.az = s.az;
      tr.ux = s.ux;
      tr.uz = s.uz;
      syncTrailer();
    }
  }
  function syncTrailer() {
    if (!trailerRig || !tr || trailerRig.root.parent !== scene) return;
    const g = trailerRig.root;
    g.position.set(tr.ax, truck.parent === scene ? truck.position.y : 1.17, tr.az);
    g.rotation.y = trailerHeading(tr);
  }
  const deckRectWorld = () => ({
    minx: GHAT_X - 4.95,
    maxx: GHAT_X + 4.95,
    minz: FERRY_Z0 - FERRY_HALF + 0.1,
    maxz: FERRY_Z0 + FERRY_HALF - 0.1,
  });
  function deckCheck(): string | null {
    const p = truck.position,
      tz = FERRY_Z0 + PARK_REL;
    if (Math.abs(speed) > 0.3) return 'Stop completely';
    if (p.z > tz + 1.1) return 'Drive further onto the ferry, to the stripes';
    if (p.z < tz - 1.1) return 'Back up a little';
    if (p.x < GHAT_X - .1 || p.x > GHAT_X + 1.1) return 'Centre the truck between the deck stripes';
    if (Math.cos(heading) < 0.985) return 'Straighten the truck along the stripes';
    const r = deckRectWorld();
    if (tr) {
      if (Math.abs(foldAngle(heading, tr)) > 0.1) return 'Straighten the trailer behind the truck';
      if (!cornersInsideRect(trailerCorners(tr), r)) return 'The rear of the trailer is still on the ramp';
    }
    if (!cornersInsideRect(truckCorners(p.x, p.z, heading, EXT_BED ? 8.7 : RIG.truckBack), r))
      return 'The truck is not fully on the deck';
    return null;
  }
  const bayRect = () => ({
    minx: DOCK.bay.cx - DOCK.bay.halfW,
    maxx: DOCK.bay.cx + DOCK.bay.halfW,
    minz: DOCK.bay.minz,
    maxz: DOCK.bay.maxz,
  });
  function bayCheck(): string | null {
    const p = truck.position;
    if (Math.abs(speed) > 0.3) return 'Stop completely';
    const body = tr ? trailerCorners(tr) : truckCorners(p.x, p.z, heading, EXT_BED ? 8.7 : RIG.truckBack);
    if (!cornersInsideRect(body, bayRect(), 0.12))
      return tr
        ? 'The trailer is not fully inside the bay lines'
        : 'The truck is not fully inside the bay lines';
    const ax = tr ? tr.ux : -Math.sin(heading);
    if (Math.abs(ax) > 0.34) return 'Straighten up: stay parallel to the bay lines';
    if (tr && Math.abs(foldAngle(heading, tr)) > 0.48) return 'Straighten the tractor and trailer a little';
    return null;
  }
  function eastSupport(x:number,z:number){
    const a=DOCK.apron;
    if(x>=a.minx && x<=a.maxx && z>=a.minz && z<=a.maxz)return true;
    const along=x-DOCK.ferryX,side=z-DOCK.ferryZ;
    return (Math.abs(along)<=FERRY_HALF && Math.abs(side)<=6.9) ||
      (along>=FERRY_HALF-.1 && along<=FERRY_HALF+3.55 && Math.abs(side)<=2.35);
  }
  const rectOf = (o: Obstacle) => ({ minx: o.minx, maxx: o.maxx, minz: o.minz, maxz: o.maxz });
  /** First thing the rig (truck and trailer) is touching at the dock, or null. */
  function dockBlock(h: number): { name: string; nx: number; nz: number } | null {
    const p = truck.position,
      cs = [truckCorners(p.x, p.z, h, EXT_BED ? 8.7 : RIG.truckBack)];
    if (tr) cs.push(trailerCorners(tr));
    for (const c of cs) {
      for (const o of ferryObstacles) {
        if (obbOverlapsRect(c,o)) return {name:o.name,nx:Math.sin(h),nz:Math.cos(h)};
      }
      for (const o of dockObstacles) {
        if (obbOverlapsRect(c, rectOf(o))) {
          const cx = (o.minx + o.maxx) / 2,
            cz = (o.minz + o.maxz) / 2,
            dx = p.x - cx,
            dz = p.z - cz,
            d = Math.hypot(dx, dz) || 1;
          return { name: o.name, nx: dx / d, nz: dz / d };
        }
      }
    }
    return null;
  }

  // ================================================================= player-operated crane
  let hookHeld = false;
  const cr = {
    tz: -83,
    hy: 8,
    vz: 0,
    vy: 0,
    swayZ: 0,
    vsz: 0,
    lift: null as Item | null,
    mode: false,
    block: '',
    blockT: 0,
    attachT: 0,
    unhookT: 0,
    tension: 0,
    note: '',
    done: 0,
  };
  const tmpV = new T.Vector3();
  const yawOf = (o: T.Object3D) => {
    const q = new T.Quaternion();
    o.getWorldQuaternion(q);
    return new T.Euler().setFromQuaternion(q, 'YXZ').y;
  };
  const itemPos = (it: Item) => {
    it.obj.getWorldPosition(tmpV);
    return tmpV.clone();
  };
  const baseOffset = (it: Item) => (it.id === 'boat' ? 0.14 * level.boatScale : 0);
  /** Highest surface an item may rest on under (x,z), or null when there is nothing (open water). */
  // Compare the surfaces beneath the hook and choose the highest reachable support. Heights are world-space metres.
  function supportFor(
    it: Item,
    x: number,
    z: number,
  ): { y: number; kind: 'truck' | 'trailer' | 'boat' | 'apron' | 'water' | 'ship' } | null {
    const best: { y: number; kind: 'truck' | 'trailer' | 'boat' | 'apron' | 'water' | 'ship' }[] = [];
    const inside = (c: V2[], px: number, pz: number) =>
      obbOverlapsRect(c, { minx: px - 0.05, maxx: px + 0.05, minz: pz - 0.05, maxz: pz + 0.05 });
    if (truck.parent === scene) {
      const p = truck.position,
        truckYaw = yawOf(truck),
        bed = obb(
          p.x + Math.sin(truckYaw) * (EXT_BED ? 4.1 : 2.1),
          p.z + Math.cos(truckYaw) * (EXT_BED ? 4.1 : 2.1),
          -Math.sin(truckYaw),
          -Math.cos(truckYaw),
          EXT_BED ? 4.55 : 2.6,
          EXT_BED ? 4.55 : 2.6,
          1.2,
        );
      if (!trailerRig && inside(bed, x, z)) best.push({ y: p.y + 1.52, kind: 'truck' });
    }
    if (trailerRig && trailerRig.root.parent === scene && tr) {
      if (inside(trailerCorners(tr), x, z))
        best.push({ y: trailerRig.root.position.y + trailerRig.deckTop, kind: 'trailer' });
    }
    if (S.boatAfloat && it.id !== 'boat' && boat.root.parent === scene) {
      const b = boat.root.position,
        yw = boat.root.rotation.y;
      if (
        inside(
          obb(
            b.x,
            b.z,
            -Math.sin(yw),
            -Math.cos(yw),
            2.85 * level.boatScale,
            2.55 * level.boatScale,
            1.35 * level.boatScale,
          ),
          x,
          z,
        )
      )
        best.push({ y: b.y + 0.55 * level.boatScale, kind: 'boat' });
    }
    if (shipRig && shipPhase === 0 && shipRig.root.parent === scene) {
      const sp = shipRig.root.position;
      if (Math.abs(x - sp.x) < 3.9 && Math.abs(z - sp.z) < 16.5)
        best.push({ y: shipRig.deckY + 0.1, kind: 'ship' });
    }
    const A = DOCK.apron;
    if (x >= A.minx && x <= A.maxx && z >= A.minz && z <= A.maxz) best.push({ y: 1.145, kind: 'apron' });
    else if (it.id === 'boat') best.push({ y: 0, kind: 'water' });
    if (!best.length) return null;
    return best.reduce((a, b) => (b.y > a.y ? b : a));
  }
  const eyeOf = (it: Item) => {
    const p = itemPos(it);
    return p.y + it.height;
  };
  let bundle: Item | null = null;
  let manifest: Item[] = [];
  // Collect the outstanding manifest onto a single pallet after the boat frees the carrier bed.
  function rigCargo() {
    manifest = items.filter((it) => it.id !== 'boat' && itemLoc.get(it.id) === 'truck');
    if (!manifest.length) return;
    const pallet = new T.Group(),
      carrier = trailerRig?.root || truck;
    carrier.add(pallet);
    pallet.position.set(0, trailerRig?.deckTop ?? 1.52, trailerRig ? -0.9 : 2.32);
    for(const sx of [-1,1]) for(const sz of [-1,1]){
      const eye=new T.Mesh(new T.TorusGeometry(.071,.024,6,12),chrome);
      eye.position.set(sx*.78,.19,sz*1.22);pallet.add(eye);
    }
    box(pallet, 0, 0.065, 0, 1.72, 0.13, 2.7, wood, 0.03);
    manifest.forEach((it, n) => {
      pallet.add(it.obj);
      it.obj.scale.setScalar(manifest.length === 1 ? 0.85 : 0.65);
      it.obj.position.set(
        manifest.length === 1 ? 0 : ((n % 2) - 0.5) * 0.85,
        0.14,
        manifest.length > 2 ? (Math.floor(n / 2) - 0.5) * 1.32 : 0,
      );
      it.obj.rotation.set(0, 0, 0);
    });
    bundle = {
      ...manifest[0],
      id: 'cargo-bundle',
      obj: pallet,
      label: 'Supply pallet',
      halfX: 0.88,
      halfZ: 1.36,
      height: 1.22,
      sling: 2.3,
      mass: manifest.reduce((total, it) => total + it.mass, 0),
    };
  }
  function stowShip(it: Item) {
    if (!shipRig) return;
    const slot = it.kind === 'generator' ? 1 : it.kind === 'fuel' ? 2 : 0;
    shipRig.root.add(it.obj);
    it.obj.scale.setScalar(1);
    it.obj.rotation.set(0, 0, 0);
    it.obj.position.set(0, shipRig.deckY + 0.1, shipRig.slotZ[slot]);
    S.shipSlots[it.id] = slot;
    itemLoc.set(it.id, 'apron');
  }
  function nearestHookable() {
    const it = S.boatOnShip || S.boatAfloat ? bundle : boatItem;
    if (!it || cr.lift) return null;
    const p = itemPos(it);
    return { it, dx: CR.x - p.x, dz: cr.tz - p.z, dy: cr.hy - eyeOf(it) };
  }
  function craneBlocked(msg: string) {
    if (cr.block !== msg || cr.blockT <= 0) {
      bump(0.38);
      audio?.hit(0.25);
    }
    cr.block = msg;
    cr.blockT = 1.8;
    cr.vz = 0;
    cr.vy = 0;
  }
  // Integrate trolley speed, hoist travel and sling sway. Both keyboard and controller feed this same simulation.
  function craneTick(dt: number) {
    cr.blockT = Math.max(0, cr.blockT - dt);
    if (!cr.blockT) cr.block = '';
    const it = cr.lift,
      heavy = craneRate(it?.mass);
    const tIn = pad.active ? -pad.steer : (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
      hIn = pad.active ? pad.forward : (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const prevVz = cr.vz;
    cr.vz += (-tIn * 2.3 * heavy - cr.vz) * (1 - Math.exp(-2.6 * dt));
    cr.vy += (hIn * 1.6 * heavy - cr.vy) * (1 - Math.exp(-3 * dt));
    if (keys.has('Space') || (pad.active && pad.held(1))) {
      const drag = Math.exp(-20 * dt);
      cr.vz *= drag;
      cr.vy *= drag;
    }
    const old = { tz: cr.tz, hy: cr.hy };
    let ntz = T.MathUtils.clamp(cr.tz + cr.vz * dt, CR.zMin, CR.zMax),
      nhy = T.MathUtils.clamp(cr.hy + cr.vy * dt, 1.8, 9.3);
    const accel = (cr.vz - prevVz) / Math.max(dt, 1e-3);
    let sway = cr.swayZ,
      vsw = cr.vsz;
    if (it) {
      const L = Math.max(1.8, CR.carriageY - (nhy - it.sling));
      const response=stepSling({offset:sway,velocity:vsw},dt,L,cr.vy,accel,sampleEnvironment(environmentConfig,elapsed,CR.x,cr.tz).windZ,it.mass*1000);
      sway=response.offset;vsw=response.velocity;
    } else {
      sway = 0;
      vsw = 0;
    }
    if (it) {
      const x = CR.x,
        z = ntz + sway,
        sup = supportFor(it, x, z),
        off = baseOffset(it);
      let base = nhy - it.sling;
      const carrierRest =
        it.id === 'boat' ? (sup?.kind === 'truck' ? 0.56 : sup?.kind === 'trailer' ? 0.52 : off) : off;
      const supY = sup ? sup.y + carrierRest : -99;
      if (sup && base < supY) {
        base = supY;
        // Allow sling slack at rest without winding the hook through a supported load.
        nhy=Math.max(nhy,supY+it.sling*.55);
        if(nhy<=supY+it.sling*.55)cr.vy=Math.max(0,cr.vy);
      }
      const hanging = !sup || base > supY + 0.03;
      // Keep the sling above open water while allowing horizontal travel in both directions.
      if (!sup && base < 1.0) {
        base = 1;
        nhy = base + it.sling;
        cr.vy = Math.max(0, cr.vy);
      }
      {
        const yw = yawOf(it.obj),
          c = obb(x, z, -Math.sin(yw), -Math.cos(yw), it.halfZ, it.halfZ, it.halfX);
        // Truck is aligned on the marked crane rail before lifting begins.
        const cab = truck.localToWorld(new T.Vector3(0, 0, -1.76));
        const cabTop = truck.position.y + (EXT_BED || trailerRig ? 3.54 : 3.81);
        const cabinContact =
          base < cabTop &&
          obbOverlapsRect(c, {
            minx: cab.x - 1.18,
            maxx: cab.x + 1.18,
            minz: cab.z - 0.95,
            maxz: cab.z + 0.95,
          });
        const hit = cabinContact
          ? { name: 'truck cab · hoist before travelling' }
          : hitObstacle(c, base, base + it.height, dockObstacles, 0.12);
        // a load that sits low must be raised straight up out of its carrier before the trolley may move
        const carrierTop =
          trailerRig && tr ? trailerRig.root.position.y + trailerRig.deckTop : truck.position.y + 1.52;
        const clear = it.id === 'boat' ? (trailerRig ? 0.9 : 1.15) : 0.65,
          carrier = trailerRig ? 'trailer bunks' : 'truck rails';
        const moved = Math.abs(ntz - old.tz) > 1e-4;
        const lowOverCarrier =
          base < carrierTop + clear && sup && (sup.kind === 'truck' || sup.kind === 'trailer') && moved;
        if (hit) {
          craneBlocked(it.label + ' touches the ' + hit.name);
          // Resolve lateral contact independently so a load touching the carrier can always hoist clear.
          cr.vsz=0;
          if(nhy>old.hy){
            cr.hy=nhy;
            it.obj.position.y=Math.max(it.obj.position.y,nhy-it.sling);
          }
        } else if (lowOverCarrier) {
          cr.vz = 0;
          cr.swayZ = cr.vsz = 0;
          cr.hy = nhy;
          it.obj.position.y = Math.max(it.obj.position.y, nhy - it.sling);
          cr.note = 'Hoist clear of the ' + carrier + ' before travelling';
        } else {
          cr.tz = ntz;
          cr.hy = nhy;
          cr.swayZ = hanging ? sway : sway * Math.exp(-9.75 * dt);
          cr.vsz = vsw;
          it.obj.position.set(x, base, hanging ? z : ntz);
          cr.tension = hanging ? 1 : T.MathUtils.clamp(1 - (supY + it.sling - nhy) / (it.sling * 0.6), 0, 1);
          if (it.id === 'boat') {
            it.obj.rotation.z = hanging ? -sway * 0.06 : 0;
            it.obj.rotation.x = 0;
          }
        }
      }
    } else {
      // an empty hook may not be pushed through anything solid
      const x = CR.x;
      let floor = 2.0;
      for (const q of items) {
        const loc = itemLoc.get(q.id);
        if (loc !== 'truck' && loc !== 'apron') continue;
        const p = itemPos(q);
        if (Math.abs(p.x - x) < q.halfX + 0.25 && Math.abs(p.z - ntz) < q.halfZ + 0.25)
          floor = Math.max(floor, p.y + q.height * 0.55);
      }
      nhy = Math.max(nhy, floor);
      cr.tz = ntz;
      cr.hy = nhy;
    }
    // hook / unhook (hold E)
    const pressingHook = keys.has('KeyE') || (pad.active && padInteract);
    if (!pressingHook) hookHeld = false;
    if (pressingHook && !hookHeld) {
      if (!it) {
        const c = nearestHookable();
        if (!c) {
          cr.note = 'Nothing to hook';
          cr.attachT = 0;
        } else if (Math.hypot(c.dx, c.dz) > 1.0) {
          cr.note =
            'Bring the trolley over the ' +
            c.it.label.toLowerCase() +
            ' (' +
            (c.dz > 0 ? 'north' : 'south') +
            ' ' +
            Math.abs(c.dz).toFixed(1) +
            ' m)';
          cr.attachT = 0;
        } else if (c.dy > 1.1 || c.dy < -0.4) {
          cr.note = c.dy > 0 ? 'Lower the hook to the lifting eye' : 'Raise the hook a little';
          cr.attachT = 0;
        } else if (c.it.id === 'boat' && !S.released) {
          cr.note = 'Release the lashings first (leave the crane with Q, hold E at the launch)';
          cr.attachT = 0;
        } else {
          cr.attachT += dt / 0.9;
          cr.note = 'Hooking on…';
          if (cr.attachT >= 1) {
            hookHeld = true;
            bump(0.36);
            cr.attachT = 0;
            cr.lift = c.it;
            itemLoc.set(c.it.id, 'hook');
            scene.attach(c.it.obj);
            if (c.it.id === 'boat') S.boatOnShip = false;
            delete S.shipSlots[c.it.id];
            audio?.success();
          }
        }
      } else {
        const sup = supportFor(it, it.obj.position.x, it.obj.position.z),
          off =
            it.id === 'boat' && sup?.kind === 'truck'
              ? 0.56
              : it.id === 'boat' && sup?.kind === 'trailer'
                ? 0.52
                : baseOffset(it),
          resting = !!sup && it.obj.position.y <= sup.y + off + 0.03;
        if (!resting) {
          cr.note = 'Cannot release: the load is hanging in the air';
          cr.unhookT = 0;
        } else if (
          it.id === 'boat' &&
          sup!.kind !== 'water' &&
          sup!.kind !== 'truck' &&
          sup!.kind !== 'trailer' &&
          sup!.kind !== 'ship'
        ) {
          cr.note = 'Put the launch on the water or back on its carrier';
          cr.unhookT = 0;
        } else if (it.id !== 'boat' && sup!.kind === 'water') {
          cr.note = 'Not here';
          cr.unhookT = 0;
        } else {
          cr.unhookT += dt / 0.9;
          cr.note = 'Releasing the sling…';
          if (cr.unhookT >= 1) {
            cr.unhookT = 0;
            releaseItem(it, sup!.kind);
            if (!cr.lift) {
              hookHeld = true;
              bump(0.28);
            }
          }
        }
      }
    } else {
      cr.attachT = 0;
      cr.unhookT = 0;
      cr.note = '';
    }
    renderCrane();
  }
  // Visuals are reusable by the server-driven expedition without advancing the crane simulation.
  function renderCrane() {
    carriage.position.z = cr.tz;
    cable.position.set(CR.x, (CR.carriageY - 0.35 + cr.hy) / 2, cr.tz);
    cable.scale.y = Math.max(0.05, CR.carriageY - 0.35 - cr.hy);
    hookG.position.set(CR.x, cr.hy, cr.tz);
    slingLines.forEach((l, i) => {
      l.visible = !!cr.lift;
      if (!cr.lift) return;
      const q = cr.lift,
        sx = i % 2 ? -1 : 1,
        sz = i < 2 ? -1 : 1;
      // Use local hardware coordinates. localToWorld already includes the model scale.
      if(q.id==='cargo-bundle') tmpV.set(sx*.78,.19,sz*1.22);
      else tmpV.set(sx*(sz<0?.80:1.12),.80,sz*1.42);
      q.obj.localToWorld(tmpV);
      const a = l.geometry.attributes.position as T.BufferAttribute;
      a.setXYZ(0, CR.x, cr.hy - 0.1, cr.tz);
      a.setXYZ(1, tmpV.x, tmpV.y, tmpV.z);
      a.needsUpdate = true;
      (l.material as T.LineBasicMaterial).color.setHex(cr.tension > 0.6 ? 0xffe27a : 0x9a8a52);
    });
  }
  // Commit a landing only on a valid destination, then transfer cargo ownership and record its location.
  function releaseItem(it: Item, kind: string) {
    const p = itemPos(it);
    if (it === bundle) {
      if (kind !== (shipRig ? 'ship' : 'boat')) {
        craneBlocked(shipRig ? 'Lower the pallet onto the cargo deck' : 'Lower the pallet into the launch');
        return;
      }
      for (const member of manifest) {
        if (shipRig) stowShip(member);
        else placeOnBoat(member);
      }
      it.obj.removeFromParent();
      itemLoc.delete(it.id);
      bundle = null;
      cr.lift = null;
      audio?.success();
      return;
    }
    if (kind === 'ship' && shipRig) {
      const cradle = SHIP.z + shipRig.cradleZ;
      if (Math.abs(p.z - cradle) > 2) {
        craneBlocked('Set the launch on the two aft cradle bunks');
        return;
      }
      it.obj.position.set(SHIP.x, shipRig.deckY + 0.38 + 0.14 * level.boatScale, cradle);
      it.obj.rotation.set(0, 0, 0);
      S.boatOnShip = true;
      itemLoc.set('boat', 'apron');
    } else if (kind === 'water') {
      S.boatAfloat = true;
      boat.root.position.y = 0;
      boat.root.rotation.set(0, boat.root.rotation.y, 0);
      itemLoc.set('boat', 'gone');
    } else {
      const home=homeOf.get(it.id);
      if(home){home.parent.add(it.obj);it.obj.position.copy(home.pos);it.obj.rotation.copy(home.rot);it.obj.scale.copy(home.scale);}
      itemLoc.set('boat', 'truck');
      cr.lift = null;
      return;
    }
    cr.lift = null;
    rigCargo();
    audio?.success();
    saveCkpt();
  }
  /** What is still missing before the crane work is finished (null when it is complete). */
  function craneNeeds(): string | null {
    if (!S.boatOnShip && !S.boatAfloat)
      return shipRig
        ? 'Lift 1/2 · Set the launch on the ship cradle'
        : 'Lift 1/2 · Lower the launch onto the water';
    if (bundle)
      return (
        'Lift 2/2 · Take the single supply pallet from the carrier to the ' +
        (shipRig ? 'cargo deck' : 'launch')
      );
    return null;
  }
  // ================================================================= people, objectives, stage changes
  const LAUNCH = { x: DOCK.launch.x, z: -103 };
  const PLACES = {
    A: { x: -153, z: -349 },
    B: { x: 319, z: -505 },
    CLINIC: { x: 255, z: -659 },
    SCHOOL: { x: 510, z: -210 },
    CHAR: { x: 405, z: -285 },
  };
  // The old school landing sits under the flood line. The raised eastern jetty remains reachable.
  if(mission===1){
    for(let i=0;i<6;i++)box(scene,499+i*.46,-.19,-218, .42,.12,3.8,wood);
    for(const x of [498.8,501.9]){box(scene,x,.25,-215.9,.18,1.3,.18,wood);box(scene,x,.54,-215.9,.2,.09,.2,cream);}
    landingSign(scene,497,-219,'পুরোনো ঘাট বন্ধ');
  }
  const life=addCharLife(scene);
  const areaLabels:[number,number,string][]=[[-153,-353,'ভোলার চর'],[87,-101,'বরিশালের নদীঘাট'],[510,-217,'শাপলা আশ্রয়ঘাট'],[319,-511,'সাঁকোপাড়া'],[255,-665,'বাজার চিকিৎসাকেন্দ্র'],[405,-293,'চরবাড়ি']];
  for(const [x,z,label] of areaLabels)landingSign(scene,x+(x===-153?5:0),z,label);
  // ---- v13: chars (sandbars) beside the village houses and islands in the river — visual AND a navigation decision ------------------
  const shoalAvoid: { x: number; z: number; r: number }[] = [
    ...Object.values(PLACES).map((p) => ({ x: p.x, z: p.z, r: 34 })),
    { x: DOCK.launch.x, z: DOCK.launch.z, r: 30 }, { x: 87, z: -140, r: 30 }, { x: 360, z: -345, r: 40 }, { x: -60, z: -560, r: 34 }, { x: 285, z: -640, r: 28 }, { x: shallow.x, z: shallow.z, r: shallow.r + 8 },
  ];
  for (let t = 0; t <= 1; t += 0.1) shoalAvoid.push({ x: GHAT_X + dx * t, z: FERRY_Z0 + (DOCK.ferryZ - FERRY_Z0) * t, r: 24 });
  for (const [cx0, cz0] of [[87, -230], [150, -330], [300, -345]]) shoalAvoid.push({ x: cx0, z: cz0, r: 46 });   // ship channel of level 5
  for (let z = -140; z > -330; z -= 25) shoalAvoid.push({ x: 87 + (z + 140) * -0.33, z, r: 44 });
  for(let i=1;i<SHIP.channel.length;i++){
    const [a,b]=SHIP.channel.slice(i-1,i+1);
    const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/20);
    for(let j=0;j<=n;j++)shoalAvoid.push({x:a[0]+(b[0]-a[0])*j/n,z:a[1]+(b[1]-a[1])*j/n,r:28});
  }
  for (let id=1;id<=6;id++){
    const path=itinerary(id);
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/12);
      for(let j=0;j<n;j++)shoalAvoid.push({x:a[0]+(b[0]-a[0])*j/n,z:a[1]+(b[1]-a[1])*j/n,r:8});
    }
  }
  const shoals: Shoal[] = buildShoals(scene, [[-95, -290], [105, -480], [319, -517], [405, -294]], shoalAvoid);

  const waitingPlaces=new Map<number,T.Vector3>();
  function setupVillagers() {
    passengers.forEach((p) => {
      p.visible = false;
      p.position.set(0, -50, 0);
      scene.add(p);
    });
    const put = (i: number, x: number, z: number) => {
      const p = passengers[i];
      p.visible = true;
      p.position.set(x, 1.42, i===2 && level.id===6 ? z : z-3.7);
      waitingPlaces.set(i,p.position.clone());
      p.rotation.set(0, 0, 0);
    };
    if(level.id===1)put(3,PLACES.B.x,PLACES.B.z);
    if (level.id === 6) {
      put(2, HP.roof.x + 1.5, HP.roof.z);
      passengers[2].position.y = HP.roof.top + 0.05;
      put(0, PLACES.A.x - 1, PLACES.A.z);
      put(1, PLACES.A.x + 0.5, PLACES.A.z);
      put(3, PLACES.B.x - 1, PLACES.B.z);
      put(4, PLACES.CHAR.x+.5, PLACES.CHAR.z);
    } else if (level.id === 5) {
      put(3, PLACES.B.x - 1, PLACES.B.z);
      put(4, PLACES.B.x+.5, PLACES.B.z);
    } else if (level.id === 3) {
      put(2, PLACES.A.x - 1, PLACES.A.z);
    } else {
      put(0, PLACES.A.x - 1, PLACES.A.z);
      put(1, PLACES.A.x + 0.5, PLACES.A.z);
      if (level.id >= 4 || level.id === 6) {
        put(3, PLACES.B.x - 1, PLACES.B.z);
        put(4, PLACES.CHAR.x+.5, PLACES.CHAR.z);
      }
    }
  }
  interface Obj {
    id: string;
    x: number;
    z: number;
    label: string;
    task: string;
    hold: number;
    people?: number[];
    avail: () => boolean;
    block: () => string | null;
    act: () => void;
    done: () => boolean;
  }
  const arrivals=new Map<number,{start:number;from:T.Vector3}>();
  let duskStarted=-1;
  const sheltered = (ids: number[]) => ids.every((i) => S.sheltered.includes(i));
  const pickup = (
    id: string,
    pos: { x: number; z: number },
    label: string,
    ids: number[],
    stretcher = false,
  ): Obj => ({
    id,
    x: pos.x,
    z: pos.z,
    label,
    hold: stretcher ? 4 : 3,
    people: ids,
    task: stretcher
      ? 'Steady the boat. Hold E to lift the patient on the stretcher.'
      : 'Hold E at the porch to secure the rope and board the family.',
    avail: () => !ids.every((i) => S.aboard.includes(i) || S.sheltered.includes(i)),
    block: () =>
      stretcher
        ? !S.stretcherAboard
          ? 'No stretcher aboard: the crane work was skipped'
          : null
        : slotsFree() < ids.length
          ? 'আরও আসন দরকার (' + ids.length + ')। আগে মাল বা যাত্রী সঠিক ঘাটে নামান।'
          : null,
    act: () => {
      if (stretcher) boardPatient(ids[0]);
      else for (const i of ids) boardPerson(i);
    },
    done: () => ids.every((i) => S.aboard.includes(i) || S.sheltered.includes(i)),
  });
  const shelter = (id: string, pos: { x: number; z: number }, label: string, ids: number[]): Obj => ({
    id,
    x: pos.x,
    z: pos.z,
    label,
    hold: 1.4,
    people: ids,
    task: 'Deliver everyone aboard to the school landing.',
    avail: () => (ids.some((i) => S.aboard.includes(i)) && !sheltered(ids)) || (!sheltered(ids) && false),
    block: () => null,
    act: () => {
      for (const i of ids) {
        if (!S.aboard.includes(i)) continue;
        const pp = passengers[i];
        scene.attach(pp);
        arrivals.set(i,{start:clock,from:pp.position.clone()});
        pp.rotation.set(0, 0, 0);
        setVillagerPostureAndVest(pp, false, false);
        S.aboard = S.aboard.filter((q) => q !== i);
        S.sheltered.push(i);
        const k = S.seat.indexOf('p' + i);
        if (k >= 0) S.seat[k] = null;
      }
    },
    done: () => sheltered(ids),
  });
  const handover = (id: string, pos: { x: number; z: number }, label: string, pid: number): Obj => ({
    id,
    x: pos.x,
    z: pos.z,
    label,
    hold: 3,
    people: [pid],
    task: 'Hold the boat still against the ghat. Hold E to hand the patient and the supplies to the clinic crew.',
    avail: () => S.aboard.includes(pid),
    block: () => (S.comfort <= 0 ? 'Patient condition critical' : null),
    act: () => {
      if(!S.aboard.includes(pid)||S.sheltered.includes(pid))return;
      const pp = passengers[pid];
      scene.add(pp);
      pp.position.set(pos.x + 1.2, 1.42, pos.z-3.7);
      pp.rotation.set(0, 0, 0);
      setVillagerPostureAndVest(pp, false, false);
      S.aboard = S.aboard.filter((q) => q !== pid);
      S.sheltered.push(pid);
      stretcher.visible = false;
      S.stretcherAboard = false;
      S.seat = S.seat.map((q) => (q === 'stretcher' ? null : q));
    },
    done: () => S.sheltered.includes(pid),
  });
  const collect = (id: string, pos: { x: number; z: number }, label: string, total: () => number): Obj => ({
    id,
    x: pos.x,
    z: pos.z,
    label,
    hold: 2,
    task: 'Hold E to load the crates waiting on the quay.',
    avail: () => stock('lifejackets') + stock('food') > 0 && total() > 0,
    block: () => (slotsFree() <= 0 ? 'No free place in the launch' : null),
    act: () => {
      for (const it of items) {
        if (itemLoc.get(it.id) !== 'apron' || (it.kind !== 'lifejackets' && it.kind !== 'food')) continue;
        if (!freeSeatOk()) break;
        placeOnBoat(it);
        S.stock[it.kind] = Math.max(0, stock(it.kind) - 1);
      }
    },
    done: () => false,
  });
  const freeSeatOk = () => slotsFree() > 0;
  const deliverKinds = (
    id: string,
    pos: { x: number; z: number },
    label: string,
    kinds: string[],
    total: number,
  ): Obj => {
    const cnt = () => kinds.reduce((a, k) => a + (S.delivered[k] || 0), 0);
    return {
      id,
      x: pos.x,
      z: pos.z,
      label,
      hold: 2.4,
      task: 'Hold E to unload the cargo onto the landing.',
      avail: () => cnt() < total,
      block: () => (kinds.every((k) => (S.onBoat[k] || 0) <= 0) ? 'No such cargo aboard' : null),
      act: () => {
        let n = 0;
        for (const it of items) {
          if (!kinds.includes(it.kind as string) || itemLoc.get(it.id) !== 'boat') continue;
          scene.add(it.obj);
          it.obj.scale.setScalar(0.8);
          it.obj.position.set(pos.x - 1.5 + n * 1.35, 1.42, pos.z - 4.25);
          it.obj.rotation.set(0, 0, 0);
          itemLoc.set(it.id, 'gone');
          const k = S.seat.indexOf('item:' + it.id);
          if (k >= 0) S.seat[k] = null;
          S.delivered[it.kind as string] = (S.delivered[it.kind as string] || 0) + 1;
          S.onBoat[it.kind as string] = Math.max(0, (S.onBoat[it.kind as string] || 1) - 1);
          n++;
        }
        if(id==='food' && cnt()>=total && foodArrival===null)foodArrival=Math.floor(elapsed);
      },
      done: () => cnt() >= total,
    };
  };
  // Mission 2 keeps its two independent deliveries. A timely food landing is an optional commendation.
  let foodArrival:number|null=null;
  const objs: Obj[] = (() => {
    switch (level.id) {
      case 2:
        return [
          deliverKinds('lj', PLACES.A, 'Kadamtali ghat · lifejackets', ['lifejackets'], 2),
          pickup('famA', PLACES.A, 'Kadamtali ghat · family', [0, 1]),
          deliverKinds('food', PLACES.CLINIC, 'Bazar ghat · dry food (optional: within 10 min)', ['food'], 2),
          collect(
            'quay',
            LAUNCH,
            'Quay · waiting crates',
            () => 2 - (S.delivered.lifejackets || 0) + 2 - (S.delivered.food || 0) - aboardCrates(),
          ),
          shelter('school', PLACES.SCHOOL, 'School shelter', [0, 1]),
        ];
      case 3:
        return [
          pickup('patient', PLACES.A, 'Paschim Para porch · patient', [2], true),
          handover('clinic', PLACES.CLINIC, 'Clinic ghat · handover', 2),
        ];
      case 5:
        return [
          deliverKinds('pallets', PLACES.CHAR, 'Char landing · relief sacks', ['sacks'], 1),
          pickup('famB', PLACES.B, 'Bridgehead porch · family', [3, 4]),
          shelter('school', PLACES.SCHOOL, 'School shelter', [3, 4]),
        ];
      case 4:
      case 6:
        return [
          pickup('famA', PLACES.A, 'Kadamtali ghat · family', [0, 1]),
          pickup('famPorch', PLACES.B, 'Bridgehead house · resident', [3]),
          pickup('famChar', PLACES.CHAR, 'Char homestead · resident', [4]),
          shelter('school', PLACES.SCHOOL, 'School shelter', [0, 1, 3, 4]),
        ];
      default: {
        const priority=pickup('famPriority',PLACES.B,'সাঁকোপাড়া · optional elder',[3]);
        const eligible=priority.avail;
        priority.avail=()=>S.aboard.includes(0) && eligible() && slotsFree()>0;
        const dock=shelter('school',PLACES.SCHOOL,'শাপলা আশ্রয়ঘাট · raised school jetty',[0,1,3]);
        dock.done=()=>sheltered([0,1]) && !S.aboard.includes(3);
        return [pickup('famA',PLACES.A,'ভোলার চর · stranded family',[0,1]),priority,dock];
      }
    }
  })();
  const objDone = () => objs.every((o) => o.id === 'quay' || o.id==='famPriority' || o.done());
  const activeObjs = () => objs.filter((o) => !o.done() && o.avail());
  function nearestObj(x: number, z: number): Obj | undefined {
    let b: Obj | undefined, best = Infinity;
    for(const o of activeObjs()) {
      // Prefer a stop where the player has the supplies and free seats to act.
      const score=Math.hypot(x-o.x,z-o.z)+(o.block()?10000:0);
      if(o.id==='famPriority' && score>60)continue;
      if(score<best){best=score;b=o;}
    }
    return b;
  }

  // ---- stage transitions -------------------------------------------------------------------------------
  const ferryLocal = (x: number, y: number, z: number) => ferry.localToWorld(new T.Vector3(x, y, z));
  function snapshot() {
    return {
      v: 5,
      level: mission,
      stage,
      foodArrival,
      launchPose: stage === 4 && (S.boatAfloat || S.boatOnShip) ? boat.root.position.toArray() : null,
      elapsed: Math.floor(elapsed),
      hull,
      inspection,
      truck: fleetTruck,
      boat: fleetBoat,
      S: JSON.parse(JSON.stringify(S)),
      pose: { x: vehicle.position.x, z: vehicle.position.z, heading },
      dockPhase,
      released: S.released,
      heliPhase,
      heliHealth,
      heli: { x: heli.x, y: heli.y, z: heli.z, yaw: heli.yaw },
      shipPhase,
      ship: {
        x: shipRig ? shipRig.root.position.x : 0,
        z: shipRig ? shipRig.root.position.z : 0,
        yaw: shipRig ? shipRig.root.rotation.y : 0,
      },
    };
  }
  // Serialize mission facts at a completed action boundary so a reload can resume without repeating deliveries.
  function saveCkpt() {
    if (multiplayer) return; // Online progress belongs to the room, never the single-player save.
    if (practice || stage < 1 || stage > 5) return;
    try {
      localStorage.setItem(ckptKey, JSON.stringify(snapshot()));
    } catch {}
  }
  /** Moves the mission to the next stage and sets up the objects for it (who is controlled, where things are parked). */
  function advance(silent = false) {
    if (stage === 0) {
      stage = 1;
      ctl = 'truck';
      vehicle = truck;
      if (silent) {
        depotRt.forEach((d) => collectDepot(d, true));
        placeTruck(roadX(depotZ - 10), depotZ - 10, 0);
      }
    } else if (stage === 1) {
      // stand up from the parked truck and walk to the ferry console
      if (silent) {
        placeTruck(GHAT_X + .45, FERRY_Z0 + PARK_REL, 0);
        speed = 0;
      }
      ferry.attach(truck);
      if (trailerRig) ferry.attach(trailerRig.root);
      onDeck = true;
      ctl = 'foot';
      vehicle = player;
      player.visible = true;
      player.position.set(GHAT_X - 2.3, 1.16, truck.getWorldPosition(new T.Vector3()).z + 1.2);
      heading = 0;
      stage = 2;
    } else if (stage === 2) {
      cruising=false;engineLever=0;onDeck = false;
      ferry.position.set(DOCK.ferryX, 0, DOCK.ferryZ);
      ferry.rotation.y = DOCK.heading;
      bowRamp.rotation.x = -0.02;
      const w = ferryLocal(-2.12, 1.16, bowZ + 6.0);
      vehicle = player;
      ctl = 'foot';
      player.visible = true;
      player.position.set(w.x, 1.16, w.z);
      heading = -DOCK.heading;
      stage = 3;
      dockPhase = 0;
      S.stats.hits += 0;
    } else if (stage === 3) {
      // Once the player parks inside the lines, settle the rig on the crane centre line.
      placeTruck(DOCK.bay.cx, tr ? -70 : -83, tr ? Math.PI : 0);
      // parked in the bay: step out of the truck
      ctl = 'foot';
      vehicle = player;
      player.visible = true;
      speed = 0;
      const rx = Math.cos(heading),
        rz = -Math.sin(heading);
      player.position.set(truck.position.x - rx * 2.1, 1.16, truck.position.z - rz * 2.1);
      stage = 4;
      cr.mode = false;
    } else if (stage === 4) {
      // the launch is afloat: take the helm
      stage = 5;
      ctl = 'boat';
      vehicle = boat.root;
      boat.root.rotation.order = 'YXZ';
      if (driver) driver.visible = true;
      player.visible = false;
      if (silent) {
        scene.add(boat.root);
        boat.root.position.set(DOCK.launch.x, 0, DOCK.launch.z);
        boat.root.rotation.set(0, 0, 0);
        S.boatAfloat = true;
      }
      heading = boat.root.rotation.y;
      speed = 0;
      lat = 0;
      yawV = 0;
      cr.mode = false;
      if (level.id === 5 && shipRig) {
        if (silent) {
          boat.root.position.set(
            SHIP.x,
            shipRig.deckY + 0.38 + 0.14 * level.boatScale,
            SHIP.z + shipRig.cradleZ,
          );
        }
        for (const it of items) {
          if (S.shipSlots[it.id] !== undefined || it.id === 'boat') shipRig.root.attach(it.obj);
        }
        ctl = 'ship';
        vehicle = shipRig.root;
        heading = 0;
        speed = 0;
        shipPhase = 0;
        player.visible = false;
        if (driver) driver.visible = false;
        S.boatAfloat = false;
      }
      if (level.id === 6) {
        heliPhase = 0;
        ctl = 'foot';
        vehicle = player;
        player.visible = true;
        player.position.set(HP.pad.x - 10, 1.16, HP.pad.z + 6);
        heading = -Math.PI / 2;
      }
    }
    if(practice==='ferry' && stage===2 && !silent){passDrill();return;}
    if (!silent) audio?.success();
    yaw = 0;
    hold = 0;
    if (!silent) saveCkpt();
  }
  /** Restore a checkpoint by replaying the stage transitions silently, then re-applying the saved facts. */
  function restoreFrom(sv: any) {
    fleetTruck = sv.truck;
    fleetBoat = sv.boat;
    (el('truckPick') as HTMLSelectElement).selectedIndex = fleetTruck;
    (el('boatPick') as HTMLSelectElement).selectedIndex = fleetBoat;
    selectFleet();
    stage = 0;
    for (let k = 0; k < sv.stage; k++) {
      if (k === 3) {
        if (tr) placeTruck(DOCK.bay.cx, -70, Math.PI);
        else placeTruck(DOCK.bay.cx, -83, 0);
      }
      if (k === 3 && level.id === 6) unloadMedkit(true);
      if (k === 4) {
        // everything the crane had to do is already done in a stage-5 checkpoint
        const kit = kitItem();
        if (shipRig) {
          for (const it of items) if (palletMass[it.kind as string]) stowShip(it);
          S.boatOnShip = true;
        }
        if (sv.S?.stretcherAboard) {
          const st = items.find((i) => i.kind === 'stretcher');
          if (st) placeOnBoat(st);
        }
        if (sv.S?.traumaAboard) {
          const tr = items.find((i) => i.kind === 'trauma');
          if (tr) placeOnBoat(tr);
        }
        const needed = sv.S?.kitAboard && kit;
        if (needed) placeOnBoat(kit!);
      }
      advance(true);
      if (k === 2) {
        ferry.updateMatrixWorld(true);
        scene.attach(truck);
        if (trailerRig) scene.attach(trailerRig.root);
        heading = DOCK.heading;
      }
    }
    elapsed = sv.elapsed || 0;
    foodArrival=Number.isFinite(sv.foodArrival)?sv.foodArrival:null;
    hull = T.MathUtils.clamp(sv.hull ?? 100, 1, 100);
    if (
      sv.stage === 4 &&
      Array.isArray(sv.launchPose) &&
      sv.launchPose.length === 3 &&
      sv.launchPose.every(Number.isFinite)
    ) {
      scene.attach(boat.root);
      boat.root.position.fromArray(sv.launchPose);
      boat.root.rotation.set(0, 0, 0);
      S.boatOnShip = !!shipRig;
      S.boatAfloat = !shipRig;
      itemLoc.set('boat', shipRig ? 'apron' : 'gone');
      rigCargo();
    }
    if (sv.stage === 5) {
      Object.assign(S, { comfort: sv.S?.comfort ?? 100, cargo: sv.S?.cargo ?? 100 });
      for (const i of sv.S?.sheltered || []) {
        S.sheltered.push(i);
        const pp = passengers[i];
        pp.visible = true;
        if (i === 2 && level.id === 6) pp.position.set(HP.clinic.x + 2.5, HP.clinic.top + .1, HP.clinic.z + 1.5);
        else if (i === 2 && level.id === 3) pp.position.set(PLACES.CLINIC.x + 1.2, 1.42, PLACES.CLINIC.z-3.7);
        else pp.position.copy(schoolSlots[i]);
        pp.rotation.set(0, 0, 0);
        setVillagerPostureAndVest(pp, false, false);
        scene.add(pp);
      }
      for (const i of sv.S?.aboard || []) {
        if (i === 2 && level.id === 6) continue;
        if (i === 2) boardPatient(i);
        else boardPerson(i);
      }
      for (const [kind, n] of Object.entries(sv.S?.onBoat || {})) {
        let c = n as number;
        for (const it of items) {
          if (c <= 0) break;
          if (it.kind === kind && itemLoc.get(it.id) !== 'boat') {
            placeOnBoat(it);
            c--;
          }
        }
      }
      for (const [kind, n] of Object.entries(sv.S?.delivered || {})) {
        // Old relief saves could record zero after successful unloading. At
        // this stage all crates of a delivered kind are on board, ashore or waiting.
        const total = level.id===2 ? level.depots.filter(d=>d.cargo===kind).reduce((sum,d)=>sum+d.qty,0):0;
        S.delivered[kind]=Math.max(n as number,total-(sv.S?.onBoat?.[kind]||0)-(sv.S?.stock?.[kind]||0));
        let c=S.delivered[kind];
        for (const it of items) {
          if (c <= 0) break;
          if (it.kind === kind && itemLoc.get(it.id) !== 'boat' && itemLoc.get(it.id) !== 'gone') {
            scene.add(it.obj);
            const landing=kind==='food'?PLACES.CLINIC:kind==='sacks'?PLACES.CHAR:PLACES.A;
            it.obj.position.set(landing.x-1.5+(c-1)*1.35,1.42,landing.z-4.25);
            itemLoc.set(it.id, 'gone');
            c--;
          }
        }
      }
      for (const [kind, n] of Object.entries(sv.S?.stock || {})) {
        let c = n as number;
        for (const it of items) {
          if (c <= 0) break;
          if (it.kind === kind && itemLoc.get(it.id) === 'truck') {
            scene.add(it.obj);
            it.obj.position.set(LAUNCH.x - 6 + c * 1.1, 1.145, -96);
            itemLoc.set(it.id, 'apron');
            c--;
          }
        }
        S.stock[kind] = n as number;
      }
      if (level.id === 6 && Number.isInteger(sv.heliPhase) && sv.heliPhase < 6) {
        heliPhase = sv.heliPhase;
        heliHealth = sv.heliHealth ?? 100;
        if (heliPhase >= 5) {
          const hp = sv.heli || {};
          heli = newHeli(hp.x ?? HP.roof.x, hp.y ?? HP.roof.top + 14, hp.z ?? HP.roof.z, hp.yaw ?? 0);
          heli.engine = true;
          heli.rpm = 1;
          heli.onGround = false;
          passengers[2].visible = false;
          boat.root.remove(passengers[2]);
          stretcher.visible = false;
          S.aboard = S.aboard.filter((q) => q !== 2);
          S.aboard.push(2);
          ctl = 'heli';
          vehicle = heliRig!.root;
          player.visible = false;
        } else if (heliPhase >= 1) {
          ctl = 'heli';
          vehicle = heliRig!.root;
          player.visible = false;
          heliPhase = 1;
          heli = newHeli(HP.pad.x, HP.pad.top, HP.pad.z, Math.PI / 2);
        } else {
          heliPhase = 0;
        }
      } else {
        if (level.id === 6 && sv.heliPhase === 6) {
          heliPhase = 6;
          ctl = 'boat';
          vehicle = boat.root;
          player.visible = false;
          if (driver) driver.visible = true;
          const patient = passengers[2];
          patient.position.set(HP.clinic.x + 2.5, HP.clinic.top + 0.1, HP.clinic.z + 1.5);
        }
        const pose = sv.pose;
        if (pose && Number.isFinite(pose.x)) {
          vehicle.position.set(pose.x, 0, pose.z);
          heading = pose.heading;
        }
      }
      if (shipRig && sv.shipPhase === 1) {
        shipPhase = 1;
        S.anchored = true;
      }
      if (level.id === 5 && shipRig && sv.shipPhase === 2) {
        const sh = sv.ship || { x: SHIP.anchor.x, z: SHIP.anchor.z, yaw: 0 };
        shipRig.root.position.set(sh.x, 0, sh.z);
        shipRig.root.rotation.y = sh.yaw;
        scene.attach(boat.root);
        boat.root.rotation.set(0, heading, 0);
        S.boatAfloat = true;
        shipPhase = 2;
        ctl = 'boat';
        vehicle = boat.root;
        if (sv.pose) {
          boat.root.position.set(sv.pose.x, 0, sv.pose.z);
          boat.root.rotation.y = heading;
        }
        if (driver) driver.visible = true;
        for (let i = -2; i <= 2; i++)
          obstacles.push({ x: sh.x - Math.sin(sh.yaw) * i * 8, z: sh.z - Math.cos(sh.yaw) * i * 8, r: 5.5 });
      }
    }
    // A pre-v17 ship save on the retired eastern reach rejoins at the common junction.
    if(sv.stage===5 && ctl==='ship' && shipPhase===0 && channelDist(vehicle.position.x,vehicle.position.z)>SHIP.half)
      vehicle.position.set(SHIP.x,0,SHIP.z);
    if(sv.stage===5 && (ctl==='boat' || ctl==='ship')) {
      const [wx,wz]=safeWaterPoint(vehicle.position.x,vehicle.position.z);
      vehicle.position.x=wx; vehicle.position.z=wz;
    }
    if (sv.stage === 4 || sv.stage === 5) S.released = sv.stage === 5 || !!sv.released;
    if (S.released) lashings.visible = false;
  }
  function launchFromShip() {
    if (!shipRig) return;
    const sp = shipRig.root.position,
      rot = shipRig.root.rotation.y;
    const w = shipRig.root.localToWorld(new T.Vector3(-8.6, 0, 3));
    scene.attach(boat.root);
    boat.root.position.set(w.x, 0, w.z);
    boat.root.rotation.set(0, rot, 0);
    boat.root.rotation.order = 'YXZ';
    S.boatOnShip = false;
    S.boatAfloat = true;
    for (const it of items) {
      if (it.kind === 'sacks' && S.shipSlots[it.id] !== undefined) {
        scene.attach(it.obj);
        placeOnBoat(it);
        delete S.shipSlots[it.id];
      }
    }
    for (const it of items) {
      const k = it.kind as string;
      if ((k === 'generator' || k === 'fuel') && S.shipSlots[it.id] !== undefined) {
        S.delivered[k] = 1;
      }
    }
    for (let i = -2; i <= 2; i++)
      obstacles.push({ x: sp.x - Math.sin(rot) * i * 8, z: sp.z - Math.cos(rot) * i * 8, r: 5.5 });
    ctl = 'boat';
    vehicle = boat.root;
    heading = rot;
    speed = 0;
    lat = 0;
    yawV = 0;
    if (driver) driver.visible = true;
    shipPhase = 2;
    audio?.success();
    saveCkpt();
  }
  function boardHeli() {
    if (!heliRig) return;
    ctl = 'heli';
    vehicle = heliRig.root;
    player.visible = false;
    heliPhase = 1;
    heli.engine = false;
    heading = heli.yaw;
    speed = 0;
    saveCkpt();
  }
  function leaveHeliToBoat() {
    ctl = 'boat';
    vehicle = boat.root;
    boat.root.rotation.order = 'YXZ';
    heading = boat.root.rotation.y;
    speed = 0;
    lat = 0;
    yawV = 0;
    if (driver) driver.visible = true;
    heliPhase = 6;
    saveCkpt();
  }
  function unloadMedkit(silent = false) {
    const mk = items.find((i) => i.kind === 'medkit');
    if (mk) {
      scene.attach(mk.obj);
      mk.obj.position.set(HP.pad.x + 3.4, 1.145, HP.pad.z + 3.4);
      mk.obj.rotation.set(0, 0, 0);
      mk.obj.scale.setScalar(1.2);
      itemLoc.set(mk.id, 'gone');
    }
    dockPhase = 2;
    if (!silent) {
      audio?.success();
      saveCkpt();
    }
  }
  function boardTruck() {
    scene.attach(truck);
    if (trailerRig) scene.attach(trailerRig.root);
    heading = yawOf(truck);
    truck.rotation.set(0, heading, 0);
    if (tr) {
      const s = initTrailer(truck.position.x, truck.position.z, heading);
      Object.assign(tr, s);
      syncTrailer();
    }
    ctl = 'truck';
    vehicle = truck;
    player.visible = false;
    speed = 0;
    lastSafeX=truck.position.x;lastSafeZ=truck.position.z;lastSafeHeading=heading;
    dockPhase = 1;
    saveCkpt();
  }
  function finishLevel() {
    if(practice){passDrill();return;}
    stage = 6;
    if(voiceEnabled && !muted)voice.say(chapter.close);
    done = true;
    ctl = 'foot';
    const mins = Math.floor(elapsed / 60),
      secs = Math.floor(elapsed % 60);
    const people = S.sheltered.length,
      hullOk = hull,
      comfort = Math.round(S.comfort),
      cargo = Math.round(S.cargo);
    let stars = 1;
    if (elapsed <= level.stars.time) stars++;
    if (hull >= level.stars.hull && cargo >= 70) stars++;
    try {
      localStorage.removeItem(ckptKey);
      const raw = localStorage.getItem('bfr_save_v1');
      const sv = raw ? JSON.parse(raw) : null;
      if (sv && typeof sv === 'object') {
        sv.unlockedMissionId = Math.max(sv.unlockedMissionId || 0, Math.min(5, mission));
        localStorage.setItem('bfr_save_v1', JSON.stringify(sv));
      }
      const pr = JSON.parse(localStorage.getItem('flood_v5_progress') || '{}');
      pr[mission] = {
        stars: Math.max(pr[mission]?.stars || 0, stars),
        best: Math.min(pr[mission]?.best || 1e9, Math.floor(elapsed)),
      };
      localStorage.setItem('flood_v5_progress', JSON.stringify(pr));
      if (mission === 1) localStorage.setItem('meghna_complete', '1');
    } catch {}
    const crates = (S.delivered.lifejackets || 0) + (S.delivered.food || 0);
    document.exitPointerLock?.();
    audio?.active(false);
    const end = el('end');
    end.hidden = false;
    end.innerHTML =
      '<b>Level ' +
      mission +
      ' complete</b><p class="story-ending" lang="bn">' + chapter.close + '</p><div style="font-size:26px;color:#ffb23a;margin:2px 0">' +
      '★'.repeat(stars) +
      '☆'.repeat(3 - stars) +
      '</div><div style="text-align:left;font-size:13px;line-height:1.7"><div>People safe: <b>' +
      people +
      '</b>' +
      (mission===1 ? ' · Priority pickup: '+(S.sheltered.includes(3)?'delivered':'not collected') : '') +
      (level.id === 3 ? ' · patient comfort <b>' + comfort + '%</b>' : '') +
      '</div>' +
      (level.id === 2 && foodArrival!==null ? '<div>Food delivery · '+(foodArrival<=600?'within 10 min':'standard delivery')+'</div>':'') +
      (level.id === 2 ? '<div>Crates delivered: <b>' + crates + ' / 4</b></div>' : '') +
      '<div>Cargo condition: <b>' +
      cargo +
      '%</b></div><div>Hull: <b>' +
      hullOk +
      '%</b></div><div>Time: <b>' +
      mins +
      ':' +
      String(secs).padStart(2, '0') +
      '</b> (target ' +
      Math.floor(level.stars.time / 60) +
      ':' +
      String(level.stars.time % 60).padStart(2, '0') +
      ')</div><div style="color:#9fc2da;font-size:11.5px">Speed alone is not the only reward: careful driving, a calm handover and a sound hull count too.</div></div><p>' +
      (mission < 6 ? '<button id="again">Continue to Level ' + (mission + 1) + '</button> ' : '') +
      '<button id="back">Main menu</button></p>';
    if (mission < 6)
      el('again').onclick = () =>
        location.assign(location.pathname + '?campaign=' + (mission + 1) + '#relief');
    el('back').onclick = () => location.assign(location.pathname);
  }
  function failLevel(why: string) {
    done = true;
    document.exitPointerLock?.();
    audio?.active(false);
    const end = el('end');
    end.hidden = false;
    end.innerHTML =
      '<b>Operation failed</b><p>' +
      why +
      '</p><p><button id="retry">Retry from the last checkpoint</button> <button id="back">Main menu</button></p>';
    el('retry').onclick = () => location.reload();
    el('back').onclick = () => location.assign(location.pathname);
  }
  // ================================================================= road hazards, resume, keys
  const muddy = addMud(scene, roadX, mission, ROAD_HALF);
  const potholes: { x: number; z: number; hit: boolean }[] = [];
  {
    const signAt = (z: number, label: string, off = 16.5, bg = '#17614f') => {
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 112;
      const c = cv.getContext('2d')!;
      c.fillStyle = bg;
      c.fillRect(0, 0, 512, 112);
      c.strokeStyle = '#fff4cf';
      c.strokeRect(5, 5, 502, 102);
      c.fillStyle = '#fff4cf';
      c.textAlign = 'center';
      c.font = 'bold 33px sans-serif';
      c.fillText(label, 256, 69);
      const t = new T.CanvasTexture(cv);
      t.colorSpace = T.SRGBColorSpace;
      box(scene, roadX(z) + off, 3, z, 0.14, 3.6, 0.14, metal);
      box(scene, roadX(z) + off, 4.6, z, 5.3, 1.18, 0.12, new T.MeshStandardMaterial({ map: t }));
    };
    signAt(2165, 'MUD  /  LEFT LANE CLEAR', 16.5, '#825221');
    if (mission >= 2) signAt(1434, 'MUD  /  RIGHT LANE CLEAR', 16.5, '#825221');
    if (mission >= 3) signAt(508, 'MUD  /  LEFT LANE CLEAR', 16.5, '#825221');
    // Broken asphalt with a recessed dark lip and fine branching cracks on the outer lane.
    const lip = new T.MeshStandardMaterial({ color: 0x544e43, roughness: 0.91 });
    const fill = new T.MeshStandardMaterial({ color: 0x302f2a, roughness: 0.72 });
    const crack = new T.LineBasicMaterial({ color: 0x38362e });
    for (let i = 0; i < Math.min(7, mission + 1); i++) {
      const z = 295 - i * 9.6,
        x = roadX(z) + 2.4 + Math.sin(i * 3) * 0.55;
      potholes.push({ x, z, hit: false });
      for (const [layer, mat] of [lip, fill].entries()) {
        const m = new T.Mesh(new T.CircleGeometry(1, 11), mat);
        m.scale.set(1.12 - layer * 0.12, 0.6 - layer * 0.09, 1);
        m.rotation.x = -Math.PI / 2;
        m.rotation.z = i * 0.39;
        m.position.set(x, 1.319 + layer * 0.006, z);
        m.receiveShadow = true;
        scene.add(m);
      }
      const pts = [
        new T.Vector3(x, 1.328, z),
        new T.Vector3(x - 0.8, 1.328, z - 0.55),
        new T.Vector3(x - 1.38, 1.328, z - 0.4),
        new T.Vector3(x - 1.85, 1.328, z - 1),
      ];
      scene.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), crack));
    }
    signAt(315, 'BROKEN EDGE  /  KEEP LEFT', 16.5, '#825221');
    if (level.bypass) {
      const pit = new T.MeshStandardMaterial({ color: 0x1a1a18, roughness: 1 });
      {
        for (let i = 0; i < 18; i++) {
          const z = BYP.min + 12 + (i * (BYP.max - BYP.min - 24)) / 17,
            x = roadX(z) + (((i * 37) % 7) - 3) * 0.95;
          potholes.push({ x, z, hit: false });
          const m = new T.Mesh(new T.CircleGeometry(0.85 + (i % 3) * 0.12, 14), pit);
          m.rotation.x = -Math.PI / 2;
          m.position.set(x, 1.312, z);
          scene.add(m);
        }
        signAt(BYP.max + 70, 'ROUGH ROAD AHEAD', 16.5, '#a5601a');
        signAt(BYP.z1 + 40, 'BYPASS  →  smooth road', -16.5, '#17614f');
      }
    }
  }
  const progress = (() => {
    try {
      return JSON.parse(localStorage.getItem('flood_v5_progress') || '{}');
    } catch {
      return {};
    }
  })();
  void progress;
  /** Load a v5 checkpoint, or migrate a v4 one (anything at or after the boat phase becomes "start of the crane stage"). */
  function loadSaved(): any {
    const fleetOk = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) <= 2;
    try {
      const sv = JSON.parse(localStorage.getItem(ckptKey) || 'null');
      if (
        sv &&
        sv.v === 5 &&
        sv.level === mission &&
        Number.isInteger(sv.stage) &&
        sv.stage >= 1 &&
        sv.stage <= 5 &&
        (!sv.pose || [sv.pose.x,sv.pose.z,sv.pose.heading].every(Number.isFinite)) &&
        [sv.S?.aboard,sv.S?.sheltered].every(list=>list===undefined || (Array.isArray(list) && list.every((id:unknown)=>Number.isInteger(id) && Number(id)>=0 && Number(id)<passengers.length) && new Set(list).size===list.length)) &&
        !(sv.S?.aboard || []).some((id:number)=>sv.S?.sheltered?.includes(id)) &&
        fleetOk(sv.truck) &&
        fleetOk(sv.boat) &&
        Number.isFinite(sv.elapsed) &&
        sv.elapsed >= 0 &&
        sv.elapsed < level.seconds
      )
        return sv;
    } catch {}
    try {
      const old = JSON.parse(localStorage.getItem('flood_ckpt_m' + mission) || 'null');
      if (
        old &&
        Number.isInteger(old.stage) &&
        old.stage >= 1 &&
        old.stage <= 6 &&
        fleetOk(old.truck) &&
        fleetOk(old.boat) &&
        Number.isFinite(old.elapsed) &&
        old.elapsed >= 0 &&
        old.elapsed < level.seconds
      ) {
        return {
          v: 5,
          level: mission,
          stage: old.stage <= 3 ? Math.min(old.stage, 3) : 4,
          elapsed: old.elapsed,
          hull: old.hull,
          truck: old.truck,
          boat: old.boat,
          S: {},
          migrated: true,
        };
      }
    } catch {}
    return null;
  }
  function setupResume() {
    const sv = loadSaved();
    if (!sv) return;
    el('resumeRow').innerHTML =
      '<button id="resume">Resume from checkpoint · ' +
      ['', 'ferry ramp', 'ferry crossing', 'dock and crane bay', 'crane work', 'boat operation'][sv.stage] +
      (sv.migrated ? ' (from a v4 save)' : '') +
      '</button>';
    el('resume').onclick = () => {
      try {
        restoreFrom(sv);
        if(mission===1 && S.aboard.includes(0))setLook('dusk');
      } catch (e) {
        console.error('checkpoint restore failed', e);
      }
      deploy();
    };
  }
  const pad = new Controller();
  // The simulation reports contact once. Audio and haptics consume the same impact independently.
  function bump(force: number) {
    if (started && !paused && !done && pad.active && !gentle.checked) pad.feedback.hit(force);
  }
  window.addEventListener('pagehide', () => pad.feedback.stop());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pad.feedback.stop();
  });
  const pauseCard = document.createElement('section');
  pauseCard.id = 'pauseCard';
  pauseCard.hidden = true;
  pauseCard.setAttribute('role','dialog');
  pauseCard.setAttribute('aria-modal','true');
  pauseCard.setAttribute('aria-label','Expedition pause menu');
  pauseCard.dataset.gameMenu='true';
  pauseCard.innerHTML =
    '<small>RIVER ATLAS OF BANGLADESH</small><h2>Pause</h2><p></p><button>▶　Resume</button><button id="pauseControls">Controls</button><button id="pauseGraphics">Graphics &amp; performance</button><button id="retryCheckpoint">Restart checkpoint</button><button id="atlasMenu">Main menu</button>';
  el('op').append(pauseCard);
  const keys = new Set<string>();
  let touchMode = matchMedia('(pointer: coarse)').matches;
  let sendingTouch = false;
  const touchPanel = document.createElement('div');
  touchPanel.className = 'expedition-touch';
  el('op').append(touchPanel);
  // Browser fullscreen needs a user gesture. Installed iPhone web apps already use the standalone viewport.
  const op = el('op');
  const nav = op.querySelector('nav')!;
  // Mission options live inside the pause card to keep the chase view clear.
  const log=document.createElement('details'), title=document.createElement('summary'), logText=document.createElement('div');
  title.textContent='Radio transcript · বেতার বার্তা';log.append(title,logText);
  log.ontoggle=()=>{if(log.open)logText.textContent=transcript.join('\n\n');};
  logText.style.cssText='white-space:pre-line;max-height:24vh;overflow:auto;text-align:left;font-size:.85rem';
  pauseCard.append(log);
  const comfortToggle=document.createElement('label'), gentle=document.createElement('input');
  gentle.type='checkbox';
  try{gentle.checked=localStorage.getItem('fg_gentle')==='1';}catch{}
  gentle.onchange=()=>{pad.feedback.stop();try{localStorage.setItem('fg_gentle',gentle.checked?'1':'0');}catch{}};
  comfortToggle.append(gentle,' Gentle camera · disable vibration');pauseCard.append(comfortToggle);
  const updateDemo=new URLSearchParams(location.search).has('debug')?vivaOverlay(scene,nav):()=>{};
  const toolsButton = document.createElement('button');
  toolsButton.id = 'mobileTools';
  toolsButton.textContent = '☰';
  toolsButton.setAttribute('aria-label','Mission options');
  toolsButton.setAttribute('aria-expanded','false');
  nav.prepend(toolsButton);
  const closeTools = () => { nav.classList.remove('expanded'); toolsButton.setAttribute('aria-expanded','false'); };
  toolsButton.onclick = () => toolsButton.setAttribute('aria-expanded',String(nav.classList.toggle('expanded')));
  const screenButton = document.createElement('button');
  screenButton.textContent = 'Full screen';
  nav.append(screenButton);
  const hint = document.createElement('div');
  hint.id = 'screenHint';
  hint.setAttribute('role','status');
  op.append(hint);
  let hintTimer = 0;
  async function enterFullscreen(explain: boolean) {
    if (document.fullscreenElement || matchMedia('(display-mode: standalone)').matches) return;
    try {
      if (!host.requestFullscreen) throw new Error();
      await host.requestFullscreen();
    } catch {
      if (!explain) return;
      hint.textContent = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
        ? 'Safari → Share → Add to Home Screen → Open as Web App'
        : 'Use your browser menu to install or open the game in full screen.';
      clearTimeout(hintTimer);
      hintTimer=window.setTimeout(()=>hint.textContent='',8000);
    }
  }
  screenButton.onclick = () => { closeTools(); void enterFullscreen(true); };
  nav.addEventListener('click', e => { if(e.target!==toolsButton) closeTools(); });
  // A tap also resumes Web Audio after interruptions on mobile browsers.
  op.addEventListener('pointerdown', () => { if(started && !muted && !paused) audio?.resume(); },{passive:true});
  // Use the campaign's existing key bindings for held actions and simultaneous steering.
  const pressed = new Map<number,string>();
  function touchKey(type: string, code: string) {
    sendingTouch = true;
    try { window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true})); }
    finally { sendingTouch = false; }
  }
  function release(id: number) {
    const code = pressed.get(id);
    pressed.delete(id);
    if(code && !Array.from(pressed.values()).includes(code)) touchKey('keyup',code);
  }
  function clearTouch() { for(const id of Array.from(pressed.keys())) release(id); }
  for(const group of [[['KeyA','◀'],['KeyD','▶'],['KeyZ','Slide L'],['KeyC','View']], [['KeyW','Forward'],['KeyS','Reverse'],['Space','Brake'],['KeyE','Interact'],['ShiftLeft','Descend'],['KeyQ','Leave']]]) {
    const cluster = document.createElement('div'); touchPanel.append(cluster);
    for(const [code,label] of group) {
      const b = document.createElement('button'); b.dataset.code=code; b.textContent=label; cluster.append(b);
      b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); pressed.set(e.pointerId,code); touchKey('keydown',code); };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = e => release(e.pointerId);
    }
  }
  window.addEventListener('keydown', e => { if(!sendingTouch && !e.repeat) { clearTouch(); touchMode=false; } });
  window.addEventListener('pointerdown', e => { if(e.pointerType==='touch') touchMode=true; else if(e.pointerType==='mouse' && !touchPanel.contains(e.target as Node)) touchMode=false; },true);
  window.addEventListener('blur',clearTouch);
  let finger: {id:number,x:number,y:number}|undefined;
  const touchCanvas = renderer.domElement;
  touchCanvas.style.touchAction='none';
  touchCanvas.tabIndex=0;
  touchCanvas.setAttribute('aria-label','Flood Guard game view');
  touchCanvas.addEventListener('pointerdown', e => {
    if(e.pointerType==='touch' && started && !paused && !done) { touchCanvas.setPointerCapture(e.pointerId); finger={id:e.pointerId,x:e.clientX,y:e.clientY}; }
  });
  touchCanvas.addEventListener('pointermove', e => {
    if(!finger || finger.id!==e.pointerId || paused) return;
    const dx=e.clientX-finger.x, dy=e.clientY-finger.y;
    finger.x=e.clientX; finger.y=e.clientY;
    if(cr.mode){ craneYaw-=dx*.005; cranePitch=T.MathUtils.clamp(cranePitch+dy*.004,.08,1.37); }
    else { if(ctl==='foot') heading-=dx*.005; else yaw-=dx*.005; pitch=T.MathUtils.clamp(pitch+dy*.004,-.28,1.2); }
  });
  touchCanvas.addEventListener('lostpointercapture',()=>{finger=undefined;});
  const tow=document.createElement('button');
  tow.textContent='Tow to nearest landing · +45 s';
  pauseCard.append(tow);
  tow.onclick=()=>{
    if(multiplayer || ctl!=='boat'||!paused||done||practice)return;
    const pos=vehicle.position;
    const options=[PLACES.SCHOOL,PLACES.A,PLACES.B,PLACES.CLINIC,PLACES.CHAR,DOCK.launch];
    options.sort((a,b)=>Math.hypot(pos.x-a.x,pos.z-a.z)-Math.hypot(pos.x-b.x,pos.z-b.z));
    for(const dock of options){
      const [x,z]=safeWaterPoint(dock.x,dock.z+5);
      if(wetObstacles.some(([cx,cz,w,d])=>pierContact(x,z,1.6,cx,cz,w,d)))continue;
      pos.set(x,0,z);speed=lat=yawV=throttleWater=hop=0;grounded=sliding=false;
      elapsed+=45;lastBow=NaN;snapCam=true;saveCkpt();pause();return;
    }
  };
  // Some browsers consume Escape to release pointer lock before dispatching
  // the key event. Do not interpret that same gesture as an immediate resume.
  let pointerUnlockPauseAt = -Infinity;
  const pause = () => {
    if (done || !started) return;
    paused = !paused;
    if(paused)tow.hidden=!!multiplayer || ctl!=='boat' || !!practice;
    if (paused) {
      clearTouch(); throttleWater=0; padInteract=false; pad.feedback.stop(); voice.stop();
      if(coopHUD)coopHUD.interacting=false;
    }else replayCaption();
    audio?.active(!muted && !paused);
    if (paused) document.exitPointerLock?.();
    keys.clear();
    hold = 0;
    pauseCard.hidden = !paused;
    op.classList.toggle('local-paused',paused);
    if(coopHUD)coopHUD.root.inert=paused;
    if(paused) {
      (el('retryCheckpoint') as HTMLButtonElement).disabled = !!multiplayer || !loadSaved();
      pauseCard.querySelector('button')!.focus();
    } else renderer.domElement.focus({preventScroll:true});
    pauseCard.querySelector('p')!.textContent = level.name + (multiplayer ? ' · Your controls are paused; the shared expedition continues.' : '');
    el('pause').innerText = paused ? 'Resume' : 'Pause';
  };
  pauseCard.querySelector('button')!.onclick = pause;
  // Keep keyboard navigation inside the visible menu without swallowing
  // Escape/P. The gameplay handler below owns those shortcuts even on buttons.
  pauseCard.addEventListener('keydown',event=>{
    if(event.key!=='Tab')return;
    const controls=Array.from(pauseCard.querySelectorAll<HTMLElement>('button:not(:disabled),input,summary'))
      .filter(node=>node.getClientRects().length&&!node.closest('[hidden]'));
    const first=controls[0],last=controls[controls.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  });
  el('pauseControls').onclick = () => {
    guideBtn.click();
  };
  el('pauseGraphics').onclick = () => displayPanel.toggle(true);
  function reloadMission(resume:boolean){
    if(multiplayer){ location.href=location.pathname+'#multiplayer';location.reload();return; }
    const url=new URL(location.pathname+'?campaign='+mission+(resume?'&continue=1':'')+'#relief',location.href);
    if(url.href===location.href)location.reload();else location.assign(url.href);
  }
  el('retryCheckpoint').onclick = () => reloadMission(true);
  function leaveExpedition(){ if(multiplayer)void multiplayer.leave().finally(()=>{location.href=location.pathname+'#multiplayer';location.reload();}); else location.assign(location.pathname); }
  el('atlasMenu').onclick = leaveExpedition;
  el('pause').onclick = pause;
  document.addEventListener('visibilitychange',()=>{if(document.hidden && started && !paused && !done)pause();});
  renderer.domElement.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    if(started && !done && !paused)pause();
    if(op.querySelector('.context-recovery'))return;
    const message=document.createElement('section');message.className='context-recovery';
    message.setAttribute('role','alertdialog');
    const text=document.createElement('p');text.textContent='Graphics interrupted · সর্বশেষ সংরক্ষিত চেকপয়েন্ট থেকে ফিরুন।';
    const reload=document.createElement('button');reload.textContent=loadSaved()?'Restore checkpoint':'Reload mission';
    reload.onclick=()=>reloadMission(!!loadSaved());
    message.append(text,reload);op.append(message);reload.focus();
  });
  renderer.domElement.addEventListener('webglcontextrestored',()=>{
    op.querySelector('.context-recovery')?.remove();
    last=lastInput=performance.now();adaptiveBudget.resetTiming();
    resize();scheduleFrame();
  });
  el('exit').onclick = leaveExpedition;
  const homeOf = new Map<string, { parent: T.Object3D; pos: T.Vector3; rot: T.Euler; scale: T.Vector3 }>();
  const rememberHome = (it: Item) =>
    homeOf.set(it.id, {
      parent: it.obj.parent || scene,
      pos: it.obj.position.clone(),
      rot: it.obj.rotation.clone(),
      scale: it.obj.scale.clone(),
    });
  function craneReset() {
    if (S.boatAfloat || S.boatOnShip) return;
    if (cr.lift) {
      const h = homeOf.get(cr.lift.id);
      if (h) {
        h.parent.add(cr.lift.obj);
        cr.lift.obj.position.copy(h.pos);
        cr.lift.obj.rotation.copy(h.rot);
        cr.lift.obj.scale.copy(h.scale);
        itemLoc.set(cr.lift.id, 'truck');
      }
      cr.lift = null;
    }
    cr.tz = -83;
    cr.hy = 8;
    cr.vz = cr.vy = cr.swayZ = cr.vsz = 0;
    cr.block = '';
  }
  window.onkeydown = (e) => {
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if(e.defaultPrevented||coopHUD?.blocksGameplayInput)return;
      if(!settings.hidden){
        if(e.code==='Escape'){e.preventDefault();displayPanel.toggle(false);el('quality').focus();}
        return;
      }
      // P is text while typing; Escape always remains a way out of gameplay.
      if(e.code==='KeyP' && e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
      e.preventDefault();
      if(e.code==='Escape'&&paused&&performance.now()-pointerUnlockPauseAt<200)return;
      pause();
      if (e.code==='KeyP' && !paused && started && !done) lock();
      return;
    }
    if(isGameMenuFocus(e.target)||coopHUD?.blocksGameplayInput||!settings.hidden)return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (paused) return;
    if (e.code === 'KeyL' && !e.repeat && atmo) setLook(atmo.look === 'day' ? 'dusk' : 'day');
    if (e.code === 'KeyM' && !e.repeat) el('sound').click();
    if (multiplayer && !e.repeat && ['KeyF','KeyV','KeyG','KeyQ'].includes(e.code)) {
      multiplayer.sendAction({type:e.code==='KeyV'?'enter':e.code==='KeyG'?'passenger':'exit'}); return;
    }
    if(e.code==='KeyF' && !e.repeat && ctl==='ferry' && stage===2)leaveHelm();
    if(e.code==='KeyR'&&!e.repeat)refloat();
    if (!multiplayer && e.code === 'KeyR' && !e.repeat && stage === 4) craneReset();
    if (e.code === 'KeyQ' && !e.repeat && stage === 4 && cr.mode && !cr.lift) cr.mode = false;
    if (e.code === 'KeyC' && !e.repeat) craneView = (craneView + 1) % 2;
    if (!paused && !e.repeat) keys.add(e.code);
  };
  let craneView = 0,
    guideOpen = readDisplay('guide')==='open',
    padInteract = false;
  const guideBtn = document.createElement('button');
  guideBtn.textContent = 'Controls';
  guideBtn.onclick = () => {
    guideOpen = !guideOpen; writeDisplay('guide',guideOpen?'open':'closed');
    el('keys').hidden = !guideOpen;
  };
  el('keys').hidden = !guideOpen;
  el('op').querySelector('nav')!.prepend(guideBtn);
  window.addEventListener('keydown', (e) => {
    if(isGameMenuFocus(e.target)||coopHUD?.blocksGameplayInput)return;
    if (e.code === 'KeyH' && !e.repeat) guideBtn.click();
  });
  let guideState = '';
  // Build context-sensitive control hints from the active device and the current vehicle or crane.
  function updateGuide() {
    const g = pad.active,
      crane = stage === 4 && cr.mode,
      up = ctl === 'heli',
      walk = ctl === 'foot';
    const state = [touchMode, g, crane, ctl, started, done, paused].join('/');
    if (state === guideState) return;
    guideState = state;
    const touch = touchMode && !g;
    touchPanel.hidden = !touch || !started || done || paused;
    el('op').classList.toggle('touch-playing', !touchPanel.hidden);
    if(touchPanel.hidden) closeTools();
    if(touchPanel.hidden) clearTouch();
    for(const b of touchPanel.querySelectorAll('button')) {
      const code=b.dataset.code;
      b.hidden=(code==='KeyZ'||code==='ShiftLeft') ? !up : code==='KeyC' ? !(crane||up) : code==='KeyQ' ? !crane : code==='Space' ? crane : false;
      const icons: Record<string,[string,string]> = {
        KeyA:['◀','Left'],KeyD:['▶','Right'],KeyW:['▲',crane?'Hoist':'Forward'],
        KeyS:['▼',crane?'Lower':'Reverse'],Space:[walk?'↟':up?'↑':'Ⅱ',walk?'Jump':up?'Climb':'Brake'],
        KeyE:['✋',crane?'Hook or release':'Hold to interact'],KeyQ:['↩','Leave crane'],
        ShiftLeft:['↓','Descend'],KeyC:[up?'⇥':'◎',up?'Slide right':'Camera'],KeyZ:['⇤','Slide left']
      };
      const [icon,label]=icons[code!];
      b.textContent=icon; b.title=label; b.setAttribute('aria-label',label);
    }
    const rows =
      !started || done
        ? g
          ? [
              ['D-pad', 'Choose'],
              ['A', 'Select'],
            ]
          : [['Mouse', 'Choose / select']]
        : paused
          ? [[g ? 'Start / B' : 'P', 'Resume']]
          : [
              [
                g ? (crane || up || walk ? 'LS' : 'RT / LT') : 'W / S',
                crane ? 'Hoist / lower' : up || walk ? 'Forward / back' : 'Throttle / reverse',
              ],
              [g ? (up ? 'LB / RB' : 'LS ↔') : 'A / D', crane ? 'Move trolley' : up ? 'Turn aircraft' : 'Steer / turn'],
              [g ? 'A' : 'E', crane ? 'Hold to hook' : 'Hold to interact'],
              ...(!walk && !crane ? [[g ? (up ? 'RT' : 'B') : 'Space', up ? 'Climb' : 'Brake']] : []),
              ...(walk && !crane ? [[g ? 'B' : 'Space', 'Jump']] : []),
              [g ? 'RS' : 'Mouse', 'Look around'],
              ...(up
                ? [
                    [g ? 'LT' : 'Shift', 'Descend'],
                    [g ? 'LS ↔' : 'Z / C', 'Hover sideways'],
                  ]
                : []),
              ...(multiplayer ? [[g?'X':'V / F','Take controls / exit'],[g?'D-pad ↑':'G','Ride as passenger']] : [[g ? 'X' : crane ? 'Q' : 'L', crane ? 'Leave crane' : 'Day / dusk']]),
              [g ? 'Y' : crane ? 'C' : 'H', crane ? 'Change crane angle' : 'Toggle guide'],
              [g ? 'Start' : 'Esc / P', 'Pause / resume'],
            ];
    html(
      'keys',
      '<strong>' +
        (g ? 'CONTROLLER' : touch ? 'TOUCH' : 'KEYBOARD') +
        '</strong>' +
        (touch ? [['Arrows','Steer or move trolley'],['Hold','Drive, hoist or interact'],['Swipe','Look around']] : rows).map(([k, v]) => '<span><kbd>' + k + '</kbd>' + v + '</span>').join(''),
    );
  }
  function pollPad(dt: number) {
    pad.poll();
    if(coopHUD?.blocksGameplayInput){padInteract=false;pad.feedback.stop();if(pad.active&&coopHUD.activePanel)pad.menu(coopHUD.activePanel);return;}
    if (pad.lost && started && !done && !paused) pause();
    if (!pad.active) {
      padInteract = false;
      return;
    }
    if (!started || done) {
      pad.menu(garage);
      return;
    }
    if (pad.edge(9) || (paused && pad.edge(1))) {
      pause();
      padInteract = false;
      return;
    }
    if (paused) { pad.menu(pauseCard); return; }
    if(pad.edge(10))refloat();
    if (pad.edge(0)) padInteract = true;
    if (!pad.held(0)) padInteract = false;
    if(multiplayer&&pad.edge(12))multiplayer.sendAction({type:'passenger'});
    if (pad.edge(2)) {
      if(multiplayer){
        const me=multiplayer.world?.players[multiplayer.sessionId];
        multiplayer.sendAction({type:me?.vehicleId?'exit':'enter'});
      } else if (cr.mode) {
        if (!cr.lift) cr.mode = false;
      } else setLook(atmo?.look === 'day' ? 'dusk' : 'day');
    }
    if (pad.edge(3)) {
      if (cr.mode) craneView = 1 - craneView;
      else guideBtn.click();
    }
    if (pad.edge(8)) guideBtn.click();
    if(cr.mode){craneYaw-=pad.lookX*dt*2.5;cranePitch=T.MathUtils.clamp(cranePitch+pad.lookY*dt*1.65,.08,1.37);return;}
    if (ctl === 'foot') heading -= pad.lookX * dt * 2.3;
    else yaw -= pad.lookX * dt * 2.3;
    pitch = T.MathUtils.clamp(pitch + pad.lookY * dt * 1.65, -0.28, 1.2);
  }
  document.onpointerlockchange = () => {
    if (!document.pointerLockElement && started && !paused && !done&&!coopHUD?.blocksGameplayInput&&settings.hidden) {
      pointerUnlockPauseAt=performance.now();pause();
    }
  };
  window.onkeyup = (e) => keys.delete(e.code);
  window.onblur = () => {
    if (!paused && !done) pause();
  };
  function readDisplay(k:string){try{return localStorage.getItem('floodguard.display.'+k);}catch{return null;}}
  function writeDisplay(k:string,v:string){try{localStorage.setItem('floodguard.display.'+k,v);}catch{}}
  let graphics:GraphicsOptions=qualityPreset(preferences.qualityPreset as GraphicsPreset,presentation.capabilities);
  const adaptiveBudget=new AdaptiveGraphicsBudget();
  let effectiveGraphics={...graphics},budgetChangePending=false;
  const environmentVisual=new EnvironmentRealism(scene,{missionId:mission,quality:graphics.detail,roadX,roadHalf:ROAD_STYLE.half,startZ,roadMaterial:road,bypassX:level.bypass?bypassX:undefined});
  const channels=['vehicle','environment','effects','music','interface'] as const;
  function applyMix(){for(const channel of channels)audio?.mix(channel as 'vehicle'|'environment'|'effects'|'music'|'interface',Number(readDisplay('mix-'+channel)??1));}
  const displayPanel=new GraphicsPanel(op,preferences.qualityPreset as GraphicsPreset,presentation.capabilities,options=>{graphics=options;applyDisplay();},(channel,value)=>audio?.mix(channel as 'vehicle'|'environment'|'effects'|'music'|'interface',value),preferences.reducedMotion);
  graphics=displayPanel.options;
  const settings=displayPanel.element;
  const performancePanel=document.createElement('output');performancePanel.className='performance-instruments';performancePanel.hidden=true;op.append(performancePanel);
  const weatherPanel=document.createElement('section');weatherPanel.className='field-weather';weatherPanel.setAttribute('aria-label','Current field conditions');
  weatherPanel.innerHTML='<small>FIELD CONDITIONS</small><strong></strong><span></span><span></span>';op.append(weatherPanel);
  let nextInstruments=0;
  let renderWidth=0,renderHeight=0,renderRatio=0;
  function resize(){
    if(disposed)return;
    const bounds=op.getBoundingClientRect(),width=Math.max(1,Math.round(bounds.width)),height=Math.max(1,Math.round(bounds.height));
    const ratio=Math.min(devicePixelRatio||1,effectiveGraphics.pixelRatio,presentation.capabilities.maxTextureSize/width,presentation.capabilities.maxTextureSize/height);
    if(ratio!==renderRatio){renderer.setPixelRatio(ratio);renderRatio=ratio;}
    if(width!==renderWidth||height!==renderHeight){
      renderer.setSize(width,height);renderWidth=width;renderHeight=height;
      camera.aspect=width/height;camera.updateProjectionMatrix();
    }
    presentation.resize(width,height,ratio);
    displayPanel.setRuntimeQuality(adaptiveBudget.tier,ratio);
  }
  function applyRenderBudget(){
    effectiveGraphics=adaptiveGraphics(graphics,adaptiveBudget.tier,devicePixelRatio||1);
    low=effectiveGraphics.detail==='Low';
    landscape.setDetail(low||effectiveGraphics.vegetation<.4);
    environmentVisual.setQuality(effectiveGraphics.detail);
    for(const root of [rig.root,boat.root,ferry,crane,shipRig?.root,heliRig?.root])if(root)setVehicleDetail(root,effectiveGraphics.detail);
    environmentVisual.setEffects({weather:effectiveGraphics.weather,particles:effectiveGraphics.particles,vegetation:effectiveGraphics.vegetation});
    renderer.shadowMap.enabled=effectiveGraphics.shadows;
    if(sun.shadow.mapSize.x!==effectiveGraphics.shadowSize){sun.shadow.mapSize.setScalar(effectiveGraphics.shadowSize);sun.shadow.map?.dispose();sun.shadow.map=null;}
    road.map=roadTexture(effectiveGraphics.textureQuality);water.setDetail(effectiveGraphics.water);water.setQuality(effectiveGraphics.reflections?'High':'Low');
    camera.fov=effectiveGraphics.fov;camera.far=effectiveGraphics.viewDistance;camera.updateProjectionMatrix();
    presentation.configure(effectiveGraphics);performancePanel.hidden=!graphics.performance;
    resize();budgetChangePending=false;
  }
  function applyDisplay(){
    adaptiveBudget.reset();applyRenderBudget();presentation.resetTiming();
    el('quality').textContent='Graphics: '+graphics.preset;
  }
  el('quality').onclick=()=>{audio?.uiCue('tap');displayPanel.toggle();};
  settings.querySelector('button')!.onclick=()=>{displayPanel.toggle(false);(paused?el('pauseGraphics'):el('quality')).focus();};
  window.onresize=resize;window.visualViewport?.addEventListener('resize',resize);applyDisplay();
  window.addEventListener('pagehide',disposePresentation,{once:true});
  // BFCache restores a document whose GPU/audio/network resources were released on pagehide.
  window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
  if(new URLSearchParams(location.search).has('debug'))(window as any).__floodGraphics={
    get:()=>({...presentation.measure(),quality:{...graphics},effectiveQuality:{...effectiveGraphics},adaptiveTier:adaptiveBudget.tier,reflection:water.reflectionStats,weather:{...environmentSample},assetFailures:[...assetStatus.failed],capabilities:{...presentation.capabilities}}),
    resetMeasurements:()=>{presentation.resetMeasurements();water.resetReflectionStats();},
  };
  setupVillagers();
  if (!multiplayer) showBriefing();
  if (!multiplayer && new URLSearchParams(location.search).has('continue') && loadSaved()) requestAnimationFrame(() => {
    showGarage(); el('resume')?.click();
  });
  for (const it of items) if (it.id !== 'boat') rememberHome(it);
  rememberHome(boatItem);
  if (level.trailer && tr) {
    placeTruck(roadX(startZ), startZ, 0);
  }
  {
    const t = levelOf(mission);
    void t;
  }
  const keysDefault =
    'W/S throttle · A/D steer · Space brake · hold E interact · crane: W/S hoist, A/D trolley, E hook, Q leave, R restart · L day/dusk · Esc / P pause';
  el('keys').textContent = keysDefault;

  // ================================================================= HUD, minimap, simulation
  const chart = (el('chart') as HTMLCanvasElement).getContext('2d')!;
  el('legend').innerHTML =
    '<i style="background:#d9d2bb"></i>Road <i style="background:#6fb3d6"></i>Water <i style="background:#ffc364"></i>Target <i style="background:#7fe3a0"></i>Shelter <i style="background:#c9a65a"></i>Shallow';
  const cache = new Map<string, string>();
  const txt = (id: string, v: string) => {
    if (cache.get(id) !== v) {
      cache.set(id, v);
      el(id).textContent = v;
    }
  };
  const html = (id: string, v: string) => {
    if (cache.get(id + '#') !== v) {
      cache.set(id + '#', v);
      el(id).innerHTML = v;
    }
  };
  let pin:Point|null=null;
  let chartView={cx:0,cz:0,k:1};
  chart.canvas.title='Tap to mark a waypoint. Tap the pin to remove it.';
  chart.canvas.style.pointerEvents='auto';
  chart.canvas.onclick=event=>{
    const r=chart.canvas.getBoundingClientRect();
    const px=208*(event.clientX-r.left)/r.width-104,py=170*(event.clientY-r.top)/r.height-85;
    const x=chartView.cx+px/chartView.k,z=chartView.cz+py/chartView.k;
    pin=pin && Math.hypot(pin[0]-x,pin[1]-z)*chartView.k<10 ? null : [x,z];
  };
  let routeKey = '', chartRoute:Point[]=[];
  function map(x: number, z: number, t: Target, pulse: number) {
    const W = 208,
      Hh = 170,
      driving = stage < 2 || (stage === 3 && false),
      sc = driving ? 0.22 : stage === 5 ? .59 : 0.165,
      cx = driving || stage === 5 ? x : stage >= 3 && stage <= 4 ? 100 : (GHAT_X+DOCK.ferryX)/2,
      cz = driving ? z - 40 : stage === 5 ? z : stage >= 3 && stage <= 4 ? -70 : -30;
    const k = stage >= 3 && stage <= 4 ? 0.9 : sc;
    const X = (a: number) => W / 2 + (a - cx) * (driving ? sc : k),
      Y = (b: number) => Hh / 2 + (b - cz) * (driving ? sc : k);
    chart.fillStyle = driving ? '#243e40' : '#648f90';
    chart.fillRect(0, 0, W, Hh);
    if (driving) {
      // World-anchored 100 m grid and floodplain shoulders keep scale legible while moving.
      chart.strokeStyle='#456063'; chart.lineWidth=.55; chart.beginPath();
      const grid=100*sc;
      for(let a=X(0)%grid;a<W;a+=grid){chart.moveTo(a,0);chart.lineTo(a,Hh);}
      for(let b=Y(0)%grid;b<Hh;b+=grid){chart.moveTo(0,b);chart.lineTo(W,b);}
      chart.stroke();
    }
    if(!driving){
      chart.drawImage(chartPaper(), X(atlasBounds.left), Y(atlasBounds.top), atlasBounds.width*k, atlasBounds.height*k);
      if(stage===5 && ctl==='boat' && mission===1){
        inkRoute(chart,[[150,-330],[87,-230],[37,-245],[-8,-227],[-53,-237],[-74,-275],[-113,-293],[-149,-309],[-153,-349]],X,Y,1);
        inkRoute(chart,[[150,-330],[111,-376],[66,-359],[26,-367],[-27,-393],[-81,-385],[-101,-350],[-126,-335],[-153,-349]],X,Y,1);
      }
      if(stage===5 && ctl==='ship'){
        inkRoute(chart,SHIP.channel,X,Y,2);
      } else if(stage===5 && ctl==='boat') {
        const id=[Math.round(x/5),Math.round(z/5),t.x,t.z].join(',');
        if(id!==routeKey){ routeKey=id; chartRoute=riverRoute([x,z],[t.x,t.z]); }
        inkRoute(chart,chartRoute,X,Y,2);
      }
    }
    if(stage===5){chart.save();chart.font='bold 10px sans-serif';chart.fillStyle='#203f32';
      for(const [px,pz,label] of areaLabels){const xx=X(px),yy=Y(pz);if(xx>2&&yy>12&&xx<W-12&&yy<Hh-4)chart.fillText(label,xx,yy);}
      chart.restore();}
    const A = DOCK.apron;
    chart.fillStyle = '#8f8c80';
    chart.fillRect(
      X(A.minx),
      Y(A.minz),
      (A.maxx - A.minx) * (driving ? sc : k),
      (A.maxz - A.minz) * (driving ? sc : k),
    );
    if (driving) {
      const road = (cxf: (z: number) => number, w: number, col: string) => {
        chart.strokeStyle = col;
        chart.lineWidth = w;
        chart.beginPath();
        let first = true;
        for (let n = -260; n <= 260; n += 8) {
          const v = Math.max(21, Math.min((startZ + 42), z + n));
          if (first) {
            chart.moveTo(X(cxf(v)), Y(v));
            first = false;
          } else chart.lineTo(X(cxf(v)), Y(v));
        }
        chart.stroke();
      };
      road(roadX, 13, '#345457');
      road(roadX, 7, '#718481');
      road(roadX, ROAD_HALF * 2 * sc, level.closedRoad ? '#9a4a3a' : '#dddbc3');
      if (level.bypass) {
        road(bypassX, 7, '#6b6b58');
        road(bypassX, ROAD_HALF * 2 * sc, '#dddbc3');
      }
      for (const d of depotRt) {
        if (Math.abs(d.z - z) < 400) {
          chart.fillStyle = d.collected ? '#7a8a6a' : '#ffc364';
          chart.fillRect(X(d.x) - 3, Y(d.z) - 3, 6, 6);
        }
      }
    } else {
      const m = stage >= 3 && stage <= 4 ? k : sc;
      chart.fillStyle = 'rgba(150,215,255,.20)';
      chart.fillRect(
        X(currentZone.x0),
        Y(currentZone.z0),
        (currentZone.x1 - currentZone.x0) * m,
        (currentZone.z1 - currentZone.z0) * m,
      );
      chart.fillStyle = 'rgba(201,166,90,.55)';
      chart.beginPath();
      chart.arc(X(shallow.x), Y(shallow.z), shallow.r * m, 0, 7);
      chart.fill();
      for (const sh of shoals) { chart.fillStyle = sh.solid ? 'rgba(122,150,70,.85)' : 'rgba(201,166,90,.7)'; chart.beginPath(); chart.arc(X(sh.x), Y(sh.z), Math.max(2, sh.r * m), 0, 7); chart.fill(); }
      chart.fillStyle = '#8b6c46';
      for (const o of obstacles) {
        chart.fillRect(X(o.x) - 2.5, Y(o.z) - 2.5, 5, 5);
      }
      const b = bayRect();
      chart.strokeStyle = '#f2c230';
      chart.lineWidth = 1.5;
      chart.strokeRect(X(b.minx), Y(b.minz), (b.maxx - b.minx) * m, (b.maxz - b.minz) * m);
      chart.strokeStyle = '#e9f2ff';
      chart.lineWidth = 1.5;
      chart.beginPath();
      chart.arc(X(CR.x), Y(CR.legZ), 3, 0, 7);
      chart.stroke();
      if (stage <= 2) {
        chart.strokeStyle = 'rgba(255,255,255,.35)';
        chart.setLineDash([4, 4]);
        chart.beginPath();
        chart.moveTo(X(GHAT_X), Y(FERRY_Z0));
        for(const g of gates) chart.lineTo(X(g.x),Y(g.z));
        chart.lineTo(X(DOCK.ferryX), Y(DOCK.ferryZ));
        chart.stroke();
        chart.setLineDash([]);
      }
    }
    const calls: { x: number; z: number; c: string; a: boolean }[] = [];
    if (stage === 5)
      for (const o of activeObjs())
        calls.push({
          x: o.x,
          z: o.z,
          c: o.id === 'school' ? '#7fe3a0' : '#ffc364',
          a: o.x === t.x && o.z === t.z,
        });
    else calls.push({ x: t.x, z: t.z, c: '#ffc364', a: true });
    for (const c of calls) {
      const px = X(c.x),
        py = Y(c.z),
        cxp = Math.max(8, Math.min(W - 8, px)),
        cyp = Math.max(8, Math.min(Hh - 8, py));
      chart.fillStyle = c.c;
      chart.beginPath();
      chart.arc(cxp, cyp, c.a ? 4.5 + 1.6 * Math.sin(pulse * 5) : 3, 0, 7);
      chart.fill();
      if (c.a) {
        chart.strokeStyle = c.c;
        chart.lineWidth = 1;
        chart.beginPath();
        chart.arc(cxp, cyp, 8 + 3 * Math.sin(pulse * 5), 0, 7);
        chart.stroke();
      }
    }
    if (stage === 5 || driving)
      for (const o of stage === 5 ? [] : []) {
        void o;
      }
    mp?.drawMap(chart,X,Y);
    chartView={cx,cz,k};
    if(pin){chart.fillStyle='#ae4938';chart.strokeStyle='#fff1be';chart.lineWidth=2;chart.beginPath();chart.arc(X(pin[0]),Y(pin[1]),5,0,Math.PI*2);chart.fill();chart.stroke();}
    chart.save();
    chart.translate(X(x), Y(z));
    chart.rotate(-heading);
    chart.fillStyle = '#5de4db';
    chart.strokeStyle = '#10272e';
    chart.lineWidth=1.6;
    chart.beginPath();
    chart.moveTo(0, -6);
    chart.lineTo(-4, 5);
    chart.lineTo(0, 3);
    chart.lineTo(4, 5);
    chart.closePath();
    chart.fill();
    chart.stroke();
    chart.restore();
    chart.fillStyle = '#fff';
    chart.font = 'bold 10px sans-serif';
    chart.fillStyle='#142b31';chart.fillRect(5,Hh-19,50,15);
    chart.fillStyle='#eaf6f5';chart.font='10px system-ui';
    const scaleMetres=k>.5?50:100;
    chart.fillText(scaleMetres+' m',9,Hh-9);
    chart.fillRect(9,Hh-7,scaleMetres*k,1);
    chart.fillStyle='#10292f';chart.fillRect(W-22,3,19,25);
    chart.fillStyle='#fff';chart.fillText('N', W - 15, 14);
    chart.beginPath();
    chart.moveTo(W - 11, 17);
    chart.lineTo(W - 14, 25);
    chart.lineTo(W - 8, 25);
    chart.fill();
  }

  // ---- fixed-step simulation ---------------------------------------------------------------------------
  const inp = { throttle: 0, turn: 0, space: false, operating: false };
  let engineK = 1,
    curSteer = 0,
    brakeLatch = 0,
    yawRate = 0,
    aground = false,
    accel = 0,
    pitchT = 0,
    rollT = 0,
    clock = 0,
    channelGateN = 0;
  /**
   * Planing curve for the small boats (v13): a displacement hull pushes a lot of water at 35–55 % of top speed (the "hump", bow up,
   * slower to accelerate), then rises onto the plane and accelerates freely. Reverse thrust is weaker than forward.
   */
  function boatPlaning(frac: number, th: number): number {
    const hump = 1 - 0.38 * Math.exp(-(((frac - 0.42) / 0.16) ** 2));
    const planed = 1 + 0.16 * T.MathUtils.smoothstep(frac, 0.55, 0.85);
    return (th < 0 ? 0.6 : 1) * hump * planed;
  }
  // Track shoreline contact separately from mission progress. A recovery only moves the hull.
  let drivetrainThrottle=0,throttleWater=0, lastWaterControl='', grounded=false, sliding=false, hop=0;
  function sandHeight(x:number,z:number){
    let height=bankHeight(x,z);
    for(const sh of shoals){
      const t=1-T.MathUtils.smoothstep(Math.hypot(x-sh.x,z-sh.z)/sh.r,.7,1.3);
      height=Math.max(height,-2+t*(sh.solid?3.08:2.15));
    }
    return height;
  }
  function refloat(){
    if(multiplayer){multiplayer.sendAction({type:'refloat'});return;}
    if(!started||paused||done||!grounded||!['boat','ferry','ship'].includes(ctl))return;
    const p=vehicle.position, margin=ctl==='boat'?3:ctl==='ship'?18:FERRY_HALF+2;
    for(let radius=4;radius<=160;radius+=4)for(let i=0;i<32;i++){
      const angle=i*Math.PI/16, x=p.x+radius*Math.cos(angle),z=p.z+radius*Math.sin(angle);
      if(x<(ctl==='ferry'?GHAT_X-85:-265)+margin||x>620-margin||z< -790+margin||z>206-margin)continue;
      if(x>DOCK.apron.minx-margin&&x<DOCK.apron.maxx+margin&&z>DOCK.apron.minz-margin&&z<DOCK.apron.maxz+margin)continue;
      if(z>19-margin&&Math.abs(x-roadX(z))<ROAD_HALF+margin)continue;
      if(ctl==='ship'&&channelDist(x,z)>SHIP.half*.65)continue;
      if(obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<margin+o.r)||wetObstacles.some(([cx,cz,w,d])=>pierContact(x,z,margin,cx,cz,w,d)))continue;
      if([0,1,2,3,4,5,6,7,8].some(k=>sandHeight(x+(k===8?0:margin*Math.cos(k*Math.PI/4)),z+(k===8?0:margin*Math.sin(k*Math.PI/4)))> -1.2))continue;
      p.set(x,0,z); speed=lat=yawV=hop=throttleWater=0; grounded=sliding=false;snapCam=true;return;
    }
  }
  const FIX = 1 / 120,
    flow = { x: 0, z: 0 };
  let accum = 0;
  const deckProbe=new T.Vector3();
  function deckPoint(x:number,z:number){
    return ferry.worldToLocal(deckProbe.set(x,ferry.position.y,z));
  }
  let engineLever=0, cruiseSpeed=0, cruising=false;
  function leaveHelm(){
    cruiseSpeed=speed;ferry.rotation.y=heading;cruising=true;onDeck=true;
    player.position.copy(ferryLocal(-2.12,1.16,bowZ+5.9));
    ctl='foot';vehicle=player;player.visible=true;speed=lat=yawV=0;
  }
  const footOk = (x: number, z: number) => {
    const r = { minx: x - 0.35, maxx: x + 0.35, minz: z - 0.35, maxz: z + 0.35 };
    if(stage===2 || stage===3){
      const local=deckPoint(x,z);
      if(Math.abs(local.x)<6.9 && Math.abs(local.z)<FERRY_HALF){
        return deckFloor(local.x,local.z,FERRY_HALF,player.position.y-footLift)!==null;
      }
      if(stage===2)return false;
    }
    const A = DOCK.apron,
      fx = DOCK.ferryX - FERRY_HALF - 1,
      fz = DOCK.ferryZ;
    const inA = x >= A.minx && x <= A.maxx && z >= A.minz && z <= A.maxz,
      inD = ferry.rotation.y === DOCK.heading && x >= fx && x <= 73 && Math.abs(z - fz) <= 4.9;
    if (!(inA || inD)) return false;
    if (heliRig && ctl === 'foot' && Math.hypot(x - heli.x, z - heli.z) < 3.4) return false;
    if (
      obbOverlapsRect(
        truckCorners(truck.position.x, truck.position.z, yawOf(truck), EXT_BED ? 8.7 : RIG.truckBack),
        r,
      )
    )
      return false;
    if (tr && trailerRig && trailerRig.root.parent === scene && obbOverlapsRect(trailerCorners(tr), r))
      return false;
    if (trailerRig && trailerRig.root.parent === ferry) {
      tmpV.set(0, 0, 0);
    }
    for (const o of dockObstacles)
      if (r.maxx > o.minx && r.minx < o.maxx && r.maxz > o.minz && r.minz < o.maxz) return false;
    return true;
  };
  const heliInp = { fwd: 0, yaw: 0, climb: 0, strafe: 0 };
  function heliStep(h: number) {
    const R = HP.roof;
    // the walls of the school are solid below the roof line
    const inX = Math.abs(heli.x - R.x) < 13.4 + 3,
      inZ = Math.abs(heli.z - R.z) < 5.9 + 3,
      onTop = Math.abs(heli.x - R.x) < 13.4 && Math.abs(heli.z - R.z) < 5.9;
    stepHeliInEnvironment(heli,heliInp,h,groundAt(heli.x,heli.z),elapsed,sampleEnvironment(environmentConfig,elapsed,heli.x,heli.z),legacyVehicleLoad('heli').payloadKg);
    if (inX && inZ && !onTop && heli.y < R.top - 0.2) {
      const dx = heli.x - R.x,
        dz = heli.z - R.z;
      if (Math.abs(dx) / (13.4 + 3) > Math.abs(dz) / (5.9 + 3)) heli.x = R.x + Math.sign(dx) * (13.4 + 3.05);
      else heli.z = R.z + Math.sign(dz) * (5.9 + 3.05);
      const sp = Math.hypot(heli.vx, heli.vz);
      heli.vx = heli.vz = 0;
      if (sp > 2) {
        heliHealth = Math.max(0, heliHealth - Math.round(sp * 1.5));
        shake = 0.4;
        hitAge = 0;
        if (!muted) audio?.hit(0.8);
      }
    }
    if (heli.lastTouch > 0) {
      heli.lastTouch = 0;
      const v = -heli.touchVy;
      if (v > 4.2) {
        heliHealth = Math.max(0, heliHealth - Math.round((v - 3.5) * 14));
        shake = 0.5;
        if (!muted) audio?.hit(1);
        heliToldHard = true;
      } else if (v > 2.4) {
        heliHealth = Math.max(0, heliHealth - 6);
        shake = 0.2;
      }
    }
    speed = Math.hypot(heli.vx, heli.vz);
    heading = heli.yaw;
  }
  // Advance one 1/120-second campaign physics step. Integrate controls, then resolve collisions before publishing position.
  // পায়ে চলার সময় ক্যামেরার দিক ও চরিত্রের মুখ আলাদা রাখা হয়।
  let footLift=0, footVy=0, jumpHeld=false, footFacing=0;
  function step(h:number){
    if(cruising && ctl==='foot' && stage===2){
      const oldX=ferry.position.x,oldZ=ferry.position.z;
      const cameraHeading=heading, input={...inp},lift=footLift,vertical=footVy,held=jumpHeld;
      ctl='ferry';vehicle=ferry;heading=ferry.rotation.y;speed=cruiseSpeed;lat=yawV=0;
      Object.assign(inp,{turn:0,throttle:0,space:false});
      simulate(h);
      cruiseSpeed=speed;ferry.rotation.y=heading;
      player.position.x+=ferry.position.x-oldX;player.position.z+=ferry.position.z-oldZ;
      ctl='foot';vehicle=player;heading=cameraHeading;speed=lat=0;
      footLift=lift;footVy=vertical;jumpHeld=held;Object.assign(inp,input);
    }
    simulate(h);
  }
  function simulate(h: number) {
    if (ctl === 'heli') {
      heliStep(h);
      return;
    }
    const walk = ctl === 'foot',
      land = ctl === 'truck',
      ferryMode = ctl === 'ferry' || ctl === 'ship',
      boatMode = ctl === 'boat';
    if(!walk){footLift=footVy=0;jumpHeld=false;}
    if(lastWaterControl!==ctl){lastWaterControl=ctl;drivetrainThrottle=throttleWater=hop=0;grounded=sliding=false;}
    if(ctl==="ferry"){engineLever=T.MathUtils.clamp(engineLever+inp.throttle*h*.55,-.4,1);if(inp.space)engineLever=0;throttleWater=engineLever;}
    else if(boatMode||ferryMode)throttleWater=T.MathUtils.damp(throttleWater,inp.throttle,boatMode?2.8:ctl==='ship'?.48:.68,h);
    if(land && transfers.length){speed=lat=yawV=0;return;}
    if(land && immersion>0){
      immersion+=h;
      const drag=Math.exp(-(fall.wet?1.9:.08)*h);
      fall.vx*=drag;fall.vz*=drag;
      fall.vy+= (fall.wet?(-.8-fall.y)*6-fall.vy*3.8:-9.81)*h;
      fall.y+=fall.vy*h;
      const p=truck.position,oldX=p.x,oldZ=p.z;
      p.x+=fall.vx*h;p.z+=fall.vz*h;p.y=fall.y;
      if(tr){
        const hitch=hitchPoint(p.x,p.z,heading);
        stepTrailer(tr,p.x-oldX,p.z-oldZ,...hitch);
        syncTrailer();
      }
      if(!fall.wet && fall.y<=sampleWaterHeight(p.x,p.z,water.time)+.12){
        fall.wet=true;
        vesselFoam.splash(p.x,p.z,heading,water.time,Math.min(2,.65+Math.hypot(fall.vx,fall.vz)/14),!low);
        hitAge=0;bump(.55);if(!muted)audio?.hit(.55);
      }
      if(immersion>=3.2){
        placeTruck(lastSafeX,lastSafeZ,lastSafeHeading);
        speed=lat=yawV=yawRate=curSteer=0;snapCam=true;immersion=0;
        failMsg='Recovered to the road · cargo secured';hitAge=0;
      }
      return;
    }
    if(land)drivetrainThrottle=T.MathUtils.damp(drivetrainThrottle,inp.throttle,6.5,h);
    const physicalWeather=sampleEnvironment(environmentConfig,elapsed,vehicle.position.x,vehicle.position.z);
    const surface=sampleGroundSurface(mission,stage,vehicle.position.x,vehicle.position.z,heading,physicalWeather);
    const soft=land&&surface.soft,grip=land?surface.grip:1;
    const mass=loadMass()+(trailerRig?1.2:0),load=legacyVehicleLoad(land?'truck':ctl==='ferry'?'ferry':ctl==='ship'?'ship':'boat');
    const response=truckResponse(load.payloadKg,surface,speed,drivetrainThrottle,yawRate);
    const marine=marineResponse(ctl==='ferry'?'ferry':ctl==='ship'?'ship':'boat',load,level.boatScale,BS.draft[fleetBoat]);
    const accK=response.accelerationScale,brakeK=response.brakeScale;
    if(soft)speed*=Math.exp(-.19*h);
    const max = walk
        ? 4
        : land
          ? TS.max[fleetTruck] * (1 - Math.min(0.15, load.payloadKg/1000 * 0.03))
          : ctl === 'ship'
            ? 12.5*marine.speedScale
            : ferryMode
              ? 10.8*marine.speedScale
              : BS.max[fleetBoat] * engineK*marine.speedScale,
      th = boatMode && sliding && sandHeight(vehicle.position.x,vehicle.position.z)>.05 ? 0 : (boatMode||ferryMode)?(Math.abs(throttleWater)<.025?0:throttleWater):land?drivetrainThrottle:inp.throttle,
      v0 = Math.abs(speed);
    if (walk) {
      speed = T.MathUtils.damp(speed, inp.operating ? 0 : th * max, 8, h);
    } else if (!th || inp.space) {
      const resist = inp.space
        ? land
          ? 13 * brakeK
          : 6*marine.accelerationScale
        : land
          ? 0.66 + 0.0016 * v0 * v0
          : ferryMode
            ? 0.24 + 0.011 * v0 * v0
            : 0.34 + 0.021 * v0 * v0;
      speed = Math.sign(speed) * Math.max(0, v0 - resist * (land?1:marine.dragScale)* h);
      brakeLatch = 0;
    } else {
      // An opposite trigger brakes before engaging reverse. Scaling by trigger pressure permits gentle stopping.
      const opposing = speed * th < 0;
      if (opposing && v0 > 0.45) {
        speed = Math.sign(speed) * Math.max(0, v0 - (land ? 13 * brakeK : 7*marine.accelerationScale) * Math.abs(th) * h);
        brakeLatch = 0.3;
      } else if (brakeLatch > 0 && th < 0 && speed >= 0 && speed < 0.6) {
        speed = Math.max(0, speed - 3 * h);
        brakeLatch -= h;
      } else {
        const a = land
          ? TS.acc[fleetTruck] * accK * grip
          : ferryMode
            ? ctl === 'ship'
              ? .94*marine.accelerationScale
              : 1.4*marine.accelerationScale
            : BS.acc[fleetBoat] * boatPlaning(v0 / Math.max(max, 1), th)*marine.accelerationScale;
        // Analog pedals settle at a proportional cruising speed. Bleed excess speed smoothly.
        if(land && th>0 && speed>max*th) speed=T.MathUtils.damp(speed,max*th,1.15,h);
        else speed = T.MathUtils.clamp(speed + th * a * h * ((boatMode||ferryMode)&&!opposing ? Math.max(.06,1-(v0/max)**2):1), -max * (land && trailerRig ? 0.22 : 0.36), max);
      }
    }
    if(land){
      if(!inp.space&&(Math.abs(speed)>.05||Math.abs(th)>.05))speed-=9.81*surface.gradeAlong*h;
      speed=Math.sign(speed)*Math.max(0,Math.abs(speed)-response.resistance*h);
    }
    const p = vehicle.position,
      prev = { x: p.x, z: p.z, h: heading, sp: speed, tr: tr ? { ...tr } : undefined };
    if (walk) {
      // একই সঙ্গে দুই কী চাপলেও তির্যক পথে গতি যেন না বাড়ে।
      const scale=(keys.has("ShiftLeft")||keys.has("ShiftRight")?5.4:3.1)/Math.max(1,Math.hypot(inp.turn,inp.throttle));
      speed=inp.operating?0:inp.throttle*scale;
      lat=inp.operating?0:-inp.turn*scale;
      // একবার চাপলে একবার লাফ। মাটির উচ্চতা ধরে রেখে মাধ্যাকর্ষণে নামি।
      if(inp.space && !jumpHeld && footLift===0 && !inp.operating)footVy=4.8;
      jumpHeld=inp.space;
      const nextLift=Math.max(0,footLift+(footVy-9.81*h*.5)*h);
      vehicle.position.y+=nextLift-footLift;
      footVy=nextLift>0?footVy-9.81*h:0;footLift=nextLift;
      yawRate = 0;
    } else if (land) {
      const v = Math.abs(speed),
        sa = (1.48 * grip * inp.turn * TS.steer[fleetTruck]) / (1 + (v / 7.4) ** 2);
      curSteer += (sa - curSteer) * (1 - Math.exp(-9 * h));
      yawRate = (speed / 4.4) * Math.tan(curSteer);
      // v13 friction circle: lateral acceleration (v * yawRate) cannot exceed what the tyres can hold (less on mud and wet road).
      // Past the limit the truck understeers: it keeps going straighter than the wheels point, and scrubs off speed.
      const gripLimit = (0.95 * grip * 9.81*response.stabilityScale) / Math.max(v, 3);
      if (Math.abs(yawRate) > gripLimit) {
        speed *= Math.exp(-0.35 * (Math.abs(yawRate) / gripLimit - 1) * h * 6);
        yawRate = Math.sign(yawRate) * gripLimit;
      }
      speed *= Math.exp(-0.012 * Math.abs(yawRate) * v * h);
      heading += yawRate * h;
      // Tyres dissipate side slip over time. Mud reduces grip, and a sharp turn at speed builds slip.
      const slip = T.MathUtils.clamp(-yawRate * speed * (soft ? 0.19 : 0.055), -3.2, 3.2);
      lat = T.MathUtils.damp(lat, slip, soft ? 3.1 : 7.8, h);
    } else {
      const rate = (ferryMode ? (ctl === 'ship' ? 0.42 : 0.79) : 1.45 * BS.turn[fleetBoat] * steeringGain(load.people))*marine.turnScale,
        target =
          ((inp.turn * rate * Math.max(Math.min(1, Math.abs(speed) / 2.5), inp.throttle !== 0 && !ferryMode ? 0.45 : 0)) / (1 + (speed / 18) * (speed / 18))) *
          (speed < 0 ? -1 : 1);
      yawV += (target - yawV) * (1 - Math.exp(-(ferryMode ? 1.3 : 3.4)*marine.turnScale * h));
      heading += yawV * h;
      yawRate = yawV;
      lat += yawV * speed * (ferryMode ? 0.18 : 0.2) * h;
      lat *= Math.exp(-(ferryMode ? 2.4 : 1.35)*marine.dragScale * h);
    }
    flow.x = 0;
    flow.z = 0;
    if (boatMode || ferryMode) {
      currentAt(p.x, p.z, elapsed, flow,marine.windage);
      if(boatMode && Math.abs(p.z-life.raft.position.z)<3.6 && Math.abs(p.x-life.raft.position.x)<2.3){
        speed*=Math.exp(-1.8*h);flow.x+=(p.x<life.raft.position.x?-1:1)*1.8;
      }
      if(boatMode && sliding && sandHeight(p.x,p.z)>.05)flow.x=flow.z=0;
      if (ferryMode) {
        flow.x *= 0.35;
        flow.z *= 0.35;
      }
    }
    let x = p.x + (-Math.sin(heading) * speed + Math.cos(heading) * lat + flow.x) * h,
      z = p.z + (-Math.cos(heading) * speed - Math.sin(heading) * lat + flow.z) * h;
    if(walk){
      const angle=heading+((document.pointerLockElement || pad.active)?yaw:0);
      x=p.x+(-Math.sin(angle)*speed+Math.cos(angle)*lat)*h;
      z=p.z+(-Math.cos(angle)*speed-Math.sin(angle)*lat)*h;
      if(Math.hypot(speed,lat)>.01)footFacing=Math.atan2(x-p.x,z-p.z);
    }
    if (land) {
      if (stage <= 1) {
        z = Math.min(z, startZ + 10);
        if (z < 21 && !landingSupport(x,z,FERRY_HALF,FERRY_Z0)) {
          enterWater(x,z,h);
          return;
        }
        for (const other of traffic) {
          const dx=x-other.g.position.x,dz=z-other.z;
          if(!other.g.visible || Math.abs(dx)>15 || Math.abs(dz)>18)continue;
          const cosine=Math.cos(other.g.rotation.y),sine=Math.sin(other.g.rotation.y);
          const corners=truckCorners(x,z,heading,EXT_BED?8.7:RIG.truckBack).map(([wx,wz]):V2=>{
            const u=wx-other.g.position.x,v=wz-other.z;
            return [cosine*u-sine*v,sine*u+cosine*v];
          });
          if(obbOverlapsRect(corners,{minx:-other.width/2,maxx:other.width/2,minz:-other.length/2,maxz:other.length/2}) &&
              dx*(x-p.x)+dz*(z-p.z)<0){
            if (hitAge > 0.4 && Math.abs(speed) > 1) {
              bump(1);
              hitAge = 0;
            }
            x=p.x;z=p.z;
            speed *= Math.exp(-9 * h);
            failMsg = 'Traffic ahead';
          }
        }
        if (z >= 21) {
          const cs = [roadX(z)];
          if (level.bypass && z > BYP.z0 && z < BYP.z1) cs.push(bypassX(z));
          let center = cs[0];
          for (const c of cs) if (Math.abs(c - x) < Math.abs(center - x)) center = c;
          // Storm washout is soft terrain. The signed bypass retains grip.
          // The signed detour is optional. Visible potholes provide feedback on the main lane.
          const section=roadSection(Math.abs(x-center),ROAD_HALF);
          if(Math.abs(x-center)<DRIVE_HALF && z>38 && !section.mud){
            lastSafeX=center;lastSafeZ=z;
            lastSafeHeading=Math.atan2(nearestRoad(x,z+1)-nearestRoad(x,z-1),2);
          }
          const side=Math.sign(x-center);
          const outward=side*((x-p.x)-(nearestRoad(x,z)-nearestRoad(p.x,p.z)))/h;
          const leftLip=outward>5 && Math.abs(x-center)>ROAD_HALF+3;
          if((section.water || leftLip) && !harbour.onQuay(x,z) && !pads.some(q=>Math.hypot(x-q.x,z-q.z)<17)){
            enterWater(x,z,h);
            return;
          }
        }
      }
    } else if (walk) {
      if (!footOk(x, z)) {
        if (footOk(x, p.z)) z = p.z;
        else if (footOk(p.x, z)) x = p.x;
        else {
          x = p.x;
          z = p.z;
        }
      }
      if(stage===2 || stage===3){
        const q=deckPoint(x,z),height=deckFloor(q.x,q.z,FERRY_HALF,p.y-footLift);
        if(height!==null)p.y=height+footLift;
      }
    } else {
      const r = ferryMode ? (ctl === 'ship' ? 9 : 3.3) : 1.4 * level.boatScale,
        A = DOCK.apron;
      if (ferryMode) {
        const fx = -Math.sin(heading),
          fz = -Math.cos(heading);
        if (
          obbOverlapsRect(
            ctl === 'ship'
              ? obb(x, z, fx, fz, 18, 17.5, 4.3)
              : obb(x, z, fx, fz, FERRY_HALF + 1, FERRY_HALF + 0.15, 6.95),
            { minx: A.minx, maxx: A.maxx, minz: A.minz, maxz: A.maxz },
          )
        ) {
          x = p.x;
          z = p.z;
          impact(-1, 0, true);
        }
      }
      for (const o of obstacles) {
        const dx = x - o.x,
          dz = z - o.z,
          d = Math.hypot(dx, dz);
        if (d < o.r + r) {
          const nx = dx / (d || 1),
            nz = dz / (d || 1);
          x = o.x + nx * (o.r + r + 0.02);
          z = o.z + nz * (o.r + r + 0.02);
          impact(nx, nz, true);
        }
      }
      // Resolve the bow against the same shoal drawn above water. Remove inward velocity
      // and retain tangential motion so a glancing hit slides along the mud bank.
      if(boatMode || ctl==='ferry'){
        for(const [cx,cz,w,d] of (boatMode?launchObstacles:wetObstacles)){
          // A single centre circle allowed the bow to enter a pier before impact.
          for(const along of boatMode ? hullStations : ferryStation){
          const hit=pierContact(x+along*Math.sin(heading),z+along*Math.cos(heading),
            boatMode ? (along===0?1.2:.61)*level.boatScale : 6.95,cx,cz,w,d);
          if(!hit)continue;
          x+=hit.nx*hit.depth;z+=hit.nz*hit.depth;
          impact(hit.nx,hit.nz,true);
          }
        }
      }
      const bedHeight = boatMode?sandHeight(x,z):bankHeight(x,z);
      grounded=bedHeight>-.8 || (ctl==='ship' && channelDist(x,z)>SHIP.half);
      if(boatMode && bedHeight>-.35 && Math.abs(speed)>6 && !sliding){sliding=true;hop=.48;bump(.34);}
      if(sliding && bedHeight<-.85)sliding=false;
      if(sliding){
        speed*=Math.exp(-1.45*h);lat*=Math.exp(-1.6*h);hop=Math.max(0,hop-h);
        if(Math.abs(speed)<.8){speed=0;lat=0;}
      }
      if(boatMode && bedHeight<-.12 && bedHeight>-.85){
        const drag=T.MathUtils.smoothstep(bedHeight,-.85,-.12);
        speed*=Math.exp(-1.45*drag*h);lat*=Math.exp(-2.1*drag*h);
        aground=true;
      }
      if (!sliding && bedHeight > -.12 && bedHeight >= bankHeight(p.x,p.z)) {
        const nx=bankHeight(x-.5,z)-bankHeight(x+.5,z);
        const nz=bankHeight(x,z-.5)-bankHeight(x,z+.5);
        const n=Math.hypot(nx,nz);
        if(n>.001) impact(nx/n,nz/n,true);
        // Try the free axis first to let a hull slide along an irregular shoreline.
        if (bankHeight(x,p.z)<=-.12) z=p.z;
        else if (bankHeight(p.x,z)<=-.12) x=p.x;
        else { x=p.x; z=p.z; }
      }
      x = T.MathUtils.clamp(x, ctl === 'ferry' ? GHAT_X - 85 : -265, 620);
      z = T.MathUtils.clamp(z, -790, 206);
      shipAground = false;
      if (ctl === 'ship' && shipPhase === 0 && channelDist(x, z) > SHIP.half) {
        const k = Math.exp(-(.15+1.45*T.MathUtils.smoothstep(channelDist(x,z)-SHIP.half,0,12))*h);
        speed *= k;
        lat *= k;
        shipAground = true;grounded=true;
      }
      // chars and islands: a hull deeper than the sand drags; islands are solid
      if (boatMode || ctl === 'ship') {
        const draftNow = marine.draft;
        for (const sh of shoals) {
          const dx = x - sh.x, dz = z - sh.z, d = Math.hypot(dx, dz);
          if (!sliding && sh.solid && d < sh.r * 0.78 + r) { const nx = dx / (d || 1), nz = dz / (d || 1); x = sh.x + nx * (sh.r * 0.78 + r + 0.02); z = sh.z + nz * (sh.r * 0.78 + r + 0.02); impact(nx, nz, true); }
          else if (!sliding && d < sh.r * 1.5 && draftNow > sh.depth) { grounded=true; const k = Math.exp(-2.0*(1-T.MathUtils.smoothstep(d/sh.r,.7,1.5))*h); speed *= k; lat *= k; aground = true; }
        }
      }
      if (
        boatMode &&
        Math.hypot(x - shallow.x, z - shallow.z) < shallow.r &&
        BS.draft[fleetBoat] * level.boatScale > shallow.depth
      ) {
        grounded=true;
        const k = Math.exp(-1.8*(1-T.MathUtils.smoothstep(Math.hypot(x-shallow.x,z-shallow.z)/shallow.r,.55,1))*h);
        speed *= k;
        lat *= k;
        aground = true;
      }
    }
    if(land && stage===3 && dockPhase>=1 && !eastSupport(x,z)){
      enterWater(x,z,h);return;
    }
    p.x = x;
    p.z = z;
    // articulated trailer: follow the hitch, then test the whole rig
    if (land && tr) {
      const H0 = hitchPoint(prev.x, prev.z, prev.h),
        H1 = hitchPoint(p.x, p.z, heading);
      stepTrailer(tr, H1[0] - H0[0], H1[1] - H0[1], H1[0], H1[1]);
      if (Math.abs(foldAngle(heading, tr)) > RIG.maxFold) {
        p.x = prev.x;
        p.z = prev.z;
        heading = prev.h;
        Object.assign(tr, prev.tr);
        speed *= 0.3;
        failMsg = 'Jack-knifed: pull forward to straighten the rig';
      }
    }
    if(land && stage<=1){
      const cab=truckCorners(p.x,p.z,heading,EXT_BED?8.7:RIG.truckBack);
      const trailer=tr?trailerCorners(tr):null;
      const nearbyWalls=houseWalls.filter(o=>Math.abs(p.z-o.minz)<26 && Math.abs(p.x-o.minx)<24);
      const candidates=p.z<143 ? nearbyWalls.concat(boardingObstacles) : nearbyWalls;
      const obstacle=candidates.find(o=>obbOverlapsRect(cab,o)||(trailer && obbOverlapsRect(trailer,o)));
      if(obstacle){
        p.x=prev.x;p.z=prev.z;heading=prev.h;
        if(tr && prev.tr)Object.assign(tr,prev.tr);
        if(hitAge>.45 && Math.abs(speed)>1){hitAge=0;bump(.5);}
        speed=lat=yawRate=0;failMsg='Contact with '+obstacle.name;
      }
    }
    if (land && stage === 3 && dockPhase >= 1) {
      const b = dockBlock(heading);
      if (b) {
        const sp = Math.abs(prev.sp);
        p.x = prev.x;
        p.z = prev.z;
        heading = prev.h;
        if (prev.tr && tr) Object.assign(tr, prev.tr);
        if (sp > 1) {
          bump(1);
          hitAge = 0;
          shake = Math.min(0.4, 0.05 + sp * 0.03);
          if (!muted) audio?.hit(Math.min(1, sp / 8));
          S.cargo = Math.max(0, S.cargo - Math.round(sp * 0.8));
          S.stats.hits++;
        }
        speed *= -0.15;
        failMsg = 'Contact with ' + b.name;
      }
    }
    // potholes on the damaged road
    if (land && stage <= 1) {
      for (const q of potholes) {
        if (!q.hit && Math.hypot(p.x - q.x, p.z - q.z) < 1.5 && Math.abs(speed) > 3.5) {
          q.hit = true;
          const v = Math.abs(speed);
          bump(Math.min(.72, .12 + (v - 3.5) / 37));
          S.cargo = Math.max(0, S.cargo - Math.round(v * .22));
          S.comfort = Math.max(0, S.comfort - v * 0.6);
          S.stats.potholes++;
          shake = Math.min(0.35, 0.06 + v * 0.015);
          hitAge = 0;
          if (!muted) audio?.hit(Math.min(1, v / 14));
        }
      }
    }
  }

  // ---- camera helpers --------------------------------------------------------------------------------
  const pads = [startZ-30, depotZ, 705, 255, 100]
    .filter((z) => !(level.bypass && z >= BYP.z0 - 60 && z <= BYP.z1 + 60 && z !== depotZ))
    .map((zz, n) => ({ x: roadX(zz) + (n % 2 ? 1 : -1) * 37, z: zz }));
  /** Lowest allowed camera height at (x,z): road, deck, apron or the moving water surface, so the camera never sinks under the ground. */
  function floorAt(x: number, z: number, time: number) {
    const A = DOCK.apron;
    if (x >= A.minx - 1 && x <= A.maxx + 1 && z >= A.minz - 1 && z <= A.maxz + 1) return 2.5;
    if (
      Math.abs(x - ferry.position.x) < (ferry.rotation.y === 0 ? 4.6 : FERRY_HALF + 1.5) &&
      Math.abs(z - ferry.position.z) < (ferry.rotation.y === 0 ? FERRY_HALF + 1.5 : 4.6)
    )
      return 2.8;
    if (z >= 21 && z <= (startZ + 42)) {
      if (Math.abs(x - roadX(z)) < 14) return 2.3;
      if (level.bypass && Math.abs(x - bypassX(z)) < 14) return 2.3;
      for (const q of pads) if (Math.hypot(x - q.x, z - q.z) < 20) return 2.7;
    }
    if (Math.abs(x-GHAT_X) < 24 && z > 21 && z < 211) return 1.9;
    return Math.max(bankHeight(x,z),sampleWaterHeight(x,z,time)) + .85;
  }
  /** Shortens the camera distance when a house or obstacle would be between the camera and the boat. */
  function clipCam(ox: number, oz: number, cx: number, cz: number) {
    let best = 1;
    const dx = cx - ox,
      dz = cz - oz,
      a = dx * dx + dz * dz || 1;
    for (const o of obstacles) {
      const rx = ox - o.x,
        rz = oz - o.z,
        rr = (o.r + 0.9) * (o.r + 0.9),
        c = rx * rx + rz * rz - rr;
      if (c < 0) continue;
      const b = 2 * (rx * dx + rz * dz),
        disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const tt = (-b - Math.sqrt(disc)) / (2 * a);
      if (tt > 0 && tt < best) best = Math.max(0.45, tt - 0.04);
    }
    return best;
  }
  const aimBeacon = (t: Target) => {
    const col =
      stage === 5 && t.label.toLowerCase().includes('school')
        ? 0x58ff8c
        : stage >= 3
          ? 0x9ad7ff
          : stage < 2
            ? 0x9ad7ff
            : 0xffc364;
    beamMat.color.setHex(col);
    beacon.position.set(t.x, stage <= 1 ? 1.4 : stage >= 3 && stage <= 4 ? 1.2 : 0.2, t.z);
  };
  // debug-only free camera used by the screenshot tests (never set during normal play)
  let dbgCam: { p: [number, number, number]; l: [number, number, number] } | null = null;
  const revCam = new T.PerspectiveCamera(72, 16 / 9, 0.2, 260);
  revCam.userData.skipPlanarReflection=true;
  let snapCam = true;
  let last = performance.now(),lastInput=last,frameHandle=0;
  camera.position.set(roadX(startZ), 8, startZ + 12);
  // The online adapter owns no mission decisions. It projects server facts into the existing models.
  const liveGamepad=new LiveGamepad();
  const onlineInput=()=>{
    const controlsPaused=paused||!settings.hidden||!!coopHUD?.blocksGameplayInput||isGameMenuFocus();
    const controller=pad.active?liveGamepad.sample():undefined;
    const selected=multiplayer?.world?.players[multiplayer.sessionId]?.vehicleId||'';
    const crane=selected==='crane',flying=selected==='heli',walking=!selected||crane;
    const keyThrottle=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'));
    const keyTurn=Number(keys.has('KeyA')||keys.has('ArrowLeft'))-Number(keys.has('KeyD')||keys.has('ArrowRight'));
    const turn=controller?controller.steer:keyTurn;
    return {
      throttle:controlsPaused?0:controller?(walking||flying?controller.forward:controller.drive):keyThrottle,
      turn:controlsPaused?0:crane?-turn:flying&&controller?Number(controller.held(4))-Number(controller.held(5)):turn,
      brake:controlsPaused||(controller?controller.held(1):keys.has('Space')),
      jump:!controlsPaused&&walking&&!crane&&(controller?controller.held(1):keys.has('Space')),
      interact:!controlsPaused&&(keys.has('KeyE')||!!controller?.held(0)||!!coopHUD?.interacting),
      run:!controlsPaused&&(keys.has('ShiftLeft')||keys.has('ShiftRight')),
      climb:controlsPaused?0:controller?controller.drive:Number(keys.has('Space'))-Number(keys.has('ShiftLeft')||keys.has('ShiftRight')),
      strafe:controlsPaused?0:.45*(controller?-controller.steer:Number(keys.has('KeyC'))-Number(keys.has('KeyZ'))),
      heading:heading+((document.pointerLockElement||pad.active)?yaw:0),
    };
  };
  const mp = multiplayer ? new ExpeditionMultiplayer(multiplayer,onlineInput) : undefined;
  const releaseTeamControls=()=>{keys.clear();clearTouch();padInteract=false;pad.feedback.stop();if(coopHUD)coopHUD.interacting=false;};
  window.addEventListener(RELEASE_GAME_INPUT,releaseTeamControls);
  const replicatedPlayers = multiplayer ? new PlayerReplication(scene,multiplayer) : undefined;
  const coopHUD = multiplayer ? new MultiplayerHUD(el('op'),multiplayer) : undefined;
  const networkRoots:Record<string,T.Object3D|undefined>={ferry,ship:shipRig?.root,truck,trailer:trailerRig?.root,boat:boat.root,heli:heliRig?.root};
  const remoteFoam=new Map<string,VesselFoam>();
  let appliedRound=-1, appliedFleet='', networkCtl='', networkPallet:T.Group|undefined;
  function applyNetworkState(world:WorldSnapshot){
    const me=world.players[multiplayer!.sessionId];
    if(!me)return;
    const fleetKey=world.fleet.truck+':'+world.fleet.boat;
    if(appliedFleet!==fleetKey){
      appliedFleet=fleetKey;fleetTruck=world.fleet.truck;fleetBoat=world.fleet.boat;
      applyFleetVisuals();
    }
    if(appliedRound!==world.round){
      appliedRound=world.round;networkCtl='';arrivals.clear();boardingActors.clear();
      S.aboard=[];S.sheltered=[];S.seat=[null,null,null,null];
      passengers.forEach(p=>{setVillagerPostureAndVest(p,false,false);p.rotation.set(0,0,0);p.scale.setScalar(1);});
      setupVillagers();paused=false;done=false;garage.hidden=true;pauseCard.hidden=true;snapCam=true;
      op.classList.remove('local-paused');if(coopHUD)coopHUD.root.inert=false;
      if(pauseCard.contains(document.activeElement))renderer.domElement.focus({preventScroll:true});
      transfers.forEach(f=>{f.line.removeFromParent();f.line.geometry.dispose();});transfers.length=0;
      networkPallet?.removeFromParent();bundle=null;stowN=0;hold=0;
      depotRt.forEach(d=>{d.collected=false;d.sign.visible=d.opposite.visible=true;});
      buoys.forEach((b,i)=>b.material=i%2?green:orange);
      vesselFoam.reset();for(const foam of remoteFoam.values())foam.reset();
    }
    const previousAboard=[...S.aboard], previousSheltered=[...S.sheltered];
    stage=world.stage;elapsed=world.elapsed;clock=mp?.presentationTime??world.elapsed;
    inspection=world.inspection;channelGate=world.channelGate;dockPhase=world.dockPhase;
    hull=world.hull;heliPhase=world.heliPhase;heliHealth=world.heliHealth;
    hoverT=world.hoverT;winchT=world.winchT;shipPhase=world.shipPhase;foodArrival=world.foodArrival;
    done=world.done;started=true;
    // Parents remain normal Three.js scene graph attachments, so a predicted carrier carries its load smoothly.
    const authoritative=mp!.latest||world;
    const setPose=(obj:T.Object3D,state:{x:number;y:number;z:number;heading:number;parentId?:string},source=state)=>{
      const parent=state.parentId&&networkRoots[state.parentId];
      const parentState=state.parentId&&(authoritative.vehicles[state.parentId]||authoritative.items[state.parentId]);
      if(parent && parentState && parent!==obj){
        if(obj.parent!==parent)parent.add(obj);
        const dx=source.x-parentState.x,dz=source.z-parentState.z,c=Math.cos(parentState.heading),sn=Math.sin(parentState.heading);
        obj.position.set(c*dx-sn*dz,source.y-parentState.y,sn*dx+c*dz);
        obj.rotation.set(0,source.heading-parentState.heading,0);
      }else{
        if(obj.parent!==scene)scene.add(obj);
        obj.position.set(state.x,state.y,state.z);obj.rotation.set(0,state.heading,0);
      }
    };
    for(const [id,obj] of Object.entries(networkRoots)){
      const v=world.vehicles[id];if(!obj||!v)continue;
      setPose(obj,v,v.parentId?authoritative.vehicles[id]||v:v);
      obj.visible=true; // Availability for controls is separate from visibility (the launch starts on the truck).
    }
    ferry.updateMatrixWorld(true);truck.updateMatrixWorld(true);boat.root.updateMatrixWorld(true);
    world.traffic?.forEach((v,i)=>{const a=traffic[i];if(a){a.z=v.z;a.pace=v.pace;a.g.position.set(v.x,v.y,v.z);a.g.rotation.y=v.heading;}});
    bowRamp.rotation.x=stage>=3?-.02:1.05;
    lashings.visible=!world.S.released;
    depotRt.forEach((d,i)=>{d.collected=!!world.depots[i];d.sign.visible=d.opposite.visible=!d.collected;});
    buoys.forEach((b,i)=>{if(i<world.channelGate*2)b.material=cream;});
    const cargoBundle=world.items['cargo-bundle'];
    if(cargoBundle){
      if(!networkPallet){
        networkPallet=new T.Group();networkPallet.name='Shared supply pallet';
        box(networkPallet,0,.065,0,1.72,.13,2.7,wood,.03);
        for(const sx of [-1,1])for(const sz of [-1,1]){
          const eye=new T.Mesh(new T.TorusGeometry(.071,.024,6,12),chrome);eye.position.set(sx*.78,.19,sz*1.22);networkPallet.add(eye);
        }
      }
      networkRoots['cargo-bundle']=networkPallet;
      setPose(networkPallet,cargoBundle);networkPallet.visible=true;
      bundle={...items.find(it=>it.id!=='boat')!,id:'cargo-bundle',label:'Supply pallet',obj:networkPallet,halfX:.88,halfZ:1.36,height:1.22,sling:2.3,mass:cargoBundle.mass};
    }else{networkPallet?.removeFromParent();bundle=null;}
    for(const it of items){
      if(it.id==='boat'){itemLoc.set('boat',world.S.boatAfloat?'gone':world.crane.liftId==='boat'?'hook':world.S.boatOnShip?'apron':'truck');continue;}
      const state=world.items[it.id];if(!state){it.obj.visible=false;continue;}
      setPose(it.obj,state,authoritative.items[it.id]||state);it.obj.scale.setScalar(state.scale||1);it.obj.visible=it.kind!=='stretcher'||!world.S.stretcherAboard;
      itemLoc.set(it.id,(state.loc==='ship'?'apron':state.loc==='bundle'?'truck':state.loc) as any);
    }
    Object.assign(cr,world.crane,{mode:world.crane.owner===multiplayer!.sessionId,lift:world.crane.liftId==='cargo-bundle'?bundle:items.find(it=>it.id===world.crane.liftId)||null});
    renderCrane();
    if(world.vehicles.heli?.heli){
      const v=world.vehicles.heli;
      Object.assign(heli,v.heli,{x:v.x,y:v.y,z:v.z,yaw:v.heading});
    }
    if(world.vehicles.trailer?.trailer&&tr)Object.assign(tr,world.vehicles.trailer.trailer);
    // Preserve the original boarding, seated and disembarking rigs; each NPC id is applied once per transition.
    for(const i of world.S.aboard){
      if(previousAboard.includes(i))continue;
      if(i===2&&mission===6){passengers[i].visible=false;continue;}
      if(i===2)boardPatient(i);else boardPerson(i,world.S.seat.indexOf('p'+i));
    }
    for(const i of world.S.sheltered){
      if(previousSheltered.includes(i))continue;
      const pp=passengers[i];pp.visible=true;scene.attach(pp);setVillagerPostureAndVest(pp,false,false);pp.rotation.set(0,0,0);
      if(i===2){const target=mission===6?HP.clinic:PLACES.CLINIC;pp.position.set(target.x+1.2,mission===6?HP.clinic.top+.1:1.42,target.z-3.7);}
      else arrivals.set(i,{start:performance.now()/1000,from:pp.position.clone()});
    }
    Object.assign(S,structuredClone(world.S));
    stretcher.visible=world.S.stretcherAboard;
    const selected=world.vehicles[me.vehicleId];
    const nextCtl=(me.vehicleId&&me.vehicleId!=='crane'&&me.vehicleId!=='trailer'?me.vehicleId:'foot') as Ctl;
    if(networkCtl!==me.vehicleId+':'+me.seat){
      networkCtl=me.vehicleId+':'+me.seat;yaw=0;heading=selected?.heading??me.heading;snapCam=true;
    }
    ctl=nextCtl;vehicle=networkRoots[me.vehicleId]||player;
    if(ctl==='foot'){
      vehicle=player;player.position.set(me.x,me.y,me.z);footFacing=me.heading;
      speed=me.animation==='run'?5.4:me.animation==='walk'?3.1:0;lat=0;
    }else{
      heading=selected?.heading??heading;speed=selected?.speed||0;lat=selected?.lat||0;yawV=selected?.yawV||0;
      yawRate=selected?.yawRate||0;curSteer=selected?.curSteer||0;accel=selected?.acceleration||0;
      throttleWater=selected?.throttleWater||0;engineLever=selected?.engineLever||0;
      grounded=!!selected?.grounded;sliding=!!selected?.sliding;hop=selected?.hop||0;
    }
    onDeck=stage===2&&ctl==='foot';
    player.visible=false;cabDriver.visible=false;if(driver)driver.visible=false;
  }
  function renderRemoteVehicles(world:WorldSnapshot,dt:number){
    for(const id of ['boat','ferry','ship']){
      const v=world.vehicles[id],obj=networkRoots[id];if(!v||!obj||!v.active||v.parentId||vehicle===obj)continue;
      const length=id==='boat'?2.55: id==='ferry'?FERRY_HALF:17,halfBeam=id==='boat'?1.05:4;
      const sn=Math.sin(v.heading),cs=Math.cos(v.heading),heavy=id==='boat'?1:id==='ferry'?.35:.12;
      const bow=sampleWaterHeight(v.x-sn*length,v.z-cs*length,water.time),stern=sampleWaterHeight(v.x+sn*length,v.z+cs*length,water.time);
      const port=sampleWaterHeight(v.x-cs*halfBeam,v.z+sn*halfBeam,water.time),starboard=sampleWaterHeight(v.x+cs*halfBeam,v.z-sn*halfBeam,water.time);
      obj.position.y=(bow+stern+port+starboard)*.25*heavy;
      obj.rotation.order='YXZ';obj.rotation.x=Math.atan2(bow-stern,2*length)*heavy;obj.rotation.z=Math.atan2(starboard-port,2*halfBeam)*heavy;
      if(Math.abs(v.speed)>.3){
        let foam=remoteFoam.get(id);if(!foam){foam=new VesselFoam();scene.add(foam.mesh);remoteFoam.set(id,foam);}
        foam.trail(v.x,v.z,v.heading,v.speed,water.time,length,id==='boat'?1.42:id==='ferry'?7:4.25);
      }
      if(id==='boat')boat.propeller.rotation.x+=(Math.abs(v.speed)*3+Math.abs(v.throttle)*20)*dt;
    }
    const tv=world.vehicles.truck;
    if(tv&&vehicle!==truck){rig.spinners.forEach(w=>w.rotation.x-=tv.speed*dt/.57);rig.frontPivots.forEach(p=>p.rotation.y=tv.curSteer*1.1);rig.setBrake(tv.brake);rig.setReverse(tv.speed<-.3);}
    for(const foam of remoteFoam.values())foam.update(water.time);
  }
  if(multiplayer){
    started=true;garage.hidden=true;tow.hidden=true;
    // The first authoritative snapshot selects one original body per vehicle.
    applyFleetVisuals();
    const restartTeam=document.createElement('button');restartTeam.textContent='Restart team expedition';
    restartTeam.onclick=()=>{multiplayer.send('restart',{});};pauseCard.append(restartTeam);
    multiplayer.subscribe(()=>{restartTeam.hidden=multiplayer.snapshot?.hostId!==multiplayer.sessionId;});
    restartTeam.hidden=multiplayer.snapshot?.hostId!==multiplayer.sessionId;
    audio??=expeditionSound(preferences.masterVolume);applyMix();audio.active(!muted);
    const previousPageHide=()=>{mp?.dispose();replicatedPlayers?.dispose();coopHUD?.dispose();for(const foam of remoteFoam.values())foam.dispose();};
    window.addEventListener('pagehide',previousPageHide,{once:true});
    if(new URLSearchParams(location.search).has('debug'))(window as any).__floodCoop={
      get:()=>structuredClone(mp?.latest),
      network:()=>({...mp!.diagnostics,pingMs:multiplayer.latency,connection:multiplayer.connectionStatus}),
      controls:()=>({paused,inputs:onlineInput(),pointerLocked:!!document.pointerLockElement}),
      rendered:()=>Object.fromEntries(Object.entries(networkRoots).filter(([,o])=>o).map(([id,o])=>{const p=o!.getWorldPosition(new T.Vector3());return[id,{x:p.x,y:p.y,z:p.z}];})),
      fleet:()=>({truck:fleetTruck,boat:fleetBoat,truckBodies:truckOptions.map(g=>g.visible),boatBodies:boatOptions.map(g=>g.visible),thirdAxle:rig.thirdAxle.visible}),
      avatars:()=>scene.children.filter(o=>o.name.startsWith('CoopPlayer:')).map(o=>({id:o.name.slice(11),visible:o.visible,x:o.position.x,y:o.position.y,z:o.position.z})),
      npcs:()=>passengers.map((p,id)=>({id,visible:p.visible,parent:p.parent===boat.root?'boat':p.parent===scene?'world':'other'})),
    };
  }
  const nightLabel = () => (atmo?.look === 'dusk' ? 'Blue hour' : 'Daylight');
  const needPeople =
    level.id === 3 ? 1 : level.id === 2 ? 2 : level.id === 5 ? 2 : level.id === 6 ? 5 : level.id >= 4 ? 4 : 2;
  // Schedule the next browser frame, poll input and accumulate elapsed seconds. Rendering can run at a different rate from physics.
  const foliageGroups:Array<(x:number,z:number,low:boolean)=>void>=[];
  scene.traverse(node=>{if(node.userData.selectFoliage)foliageGroups.push(node.userData.selectFoliage);});
  function updatePresentationArt(dt:number){
    const world=mp?.view,night=environmentSample.daylight<.55||atmo?.look==='dusk';
    const base={time:clock,dt,rain:environmentSample.rain,night,emergency:started};
    const truckState=world?.vehicles.truck;
    updateVehicleRealism(rig.root,{...base,speed:truckState?.speed??(ctl==='truck'?speed:0),steering:truckState?.curSteer??curSteer,rpm:truckState?.dynamics.rpm});
    updateVehicleRealism(boat.root,{...base,speed:world?.vehicles.boat?.speed??(ctl==='boat'?speed:0),rpm:world?.vehicles.boat?.dynamics.rpm});
    updateVehicleRealism(ferry,{...base,speed:world?.vehicles.ferry?.speed??(ctl==='ferry'?speed:0)});
    if(shipRig)updateVehicleRealism(shipRig.root,{...base,speed:world?.vehicles.ship?.speed??(ctl==='ship'?speed:0)});
    if(heliRig)updateVehicleRealism(heliRig.root,{...base,rpm:world?.vehicles.heli?.heli?.rpm??heli.rpm});
    updateVehicleRealism(crane,base);
    if(!multiplayer){
      player.visible=ctl==='foot'&&graphics.cameraMode!=='Operator';
      cabDriver.visible=(!started||ctl==='truck')&&graphics.cameraMode!=='Operator';
      if(driver)driver.visible=ctl==='boat'&&graphics.cameraMode!=='Operator';
      updateHumanRealism(player,{time:clock,dt,speed:ctl==='foot'?Math.hypot(speed,lat):0,interacting:hold>0,rain:environmentSample.rain,preservePose:ctl!=='foot'});
      updateHumanRealism(cabDriver,{time:clock,dt,seated:true,operator:true,rain:environmentSample.rain});
      if(driver)updateHumanRealism(driver as T.Group,{time:clock,dt,seated:true,operator:true,rain:environmentSample.rain});
    }
    for(let id=0;id<passengers.length;id++)updateHumanRealism(passengers[id],{time:clock,dt,seated:S.aboard.includes(id),rain:environmentSample.rain,preservePose:true});
  }
  function applySharedTrim(world:WorldSnapshot){
    for(const id of ['truck','boat','ferry','ship']){
      const v=world.vehicles[id],obj=networkRoots[id];if(!v||!obj||!v.active||v.parentId)continue;
      obj.rotation.order='YXZ';obj.rotation.x=v.dynamics.pitch;obj.rotation.z=v.dynamics.roll;
      if(id!=='truck')obj.position.y=v.y+v.dynamics.heave-(id==='boat'?Math.max(0,v.dynamics.draft-BS.draft[world.fleet.boat]*level.boatScale):0);
    }
  }
  let nextFoliageSurvey=-1,nextMapUpdate=0,wasActive=false;
  function scheduleFrame(){if(!disposed&&!document.hidden&&!frameHandle)frameHandle=requestAnimationFrame(frame);}
  function handlePresentationVisibility(){
    if(disposed)return;
    cancelAnimationFrame(frameHandle);frameHandle=0;
    last=lastInput=performance.now();presentation.resetTiming();adaptiveBudget.resetTiming();
    if(document.hidden){
      keys.clear();clearTouch();pad.feedback.stop();
      // Flush a neutral input once before rendering stops. The room's server and
      // inbound connection keep running independently of this document's RAF.
      mp?.update(0,last,onlineInput());
    }else scheduleFrame();
  }
  document.addEventListener('visibilitychange',handlePresentationVisibility);
  function disposePresentation(){
    if(disposed)return;disposed=true;
    cancelAnimationFrame(frameHandle);frameHandle=0;
    document.removeEventListener('visibilitychange',handlePresentationVisibility);
    window.visualViewport?.removeEventListener('resize',resize);
    window.removeEventListener(RELEASE_GAME_INPUT,releaseTeamControls);
    if(window.onresize===resize)window.onresize=null;
    clearTouch();pad.dispose();voice.stop();
    presentation.dispose();environmentVisual.dispose();water.dispose();wake.dispose();vesselFoam.dispose();atmo?.dispose();landscape.dispose();
    assetStatus.dispose();displayPanel.dispose();audio?.dispose();
    const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>();
    const collectTexture=(value:unknown)=>{if(value instanceof T.Texture)textures.add(value);};
    scene.traverse(node=>{
      const drawable=node as T.Mesh;
      if(drawable.geometry)geometries.add(drawable.geometry);
      if(drawable.material)for(const material of Array.isArray(drawable.material)?drawable.material:[drawable.material])materials.add(material);
      if(node instanceof T.InstancedMesh)node.dispose();
    });
    for(const material of materials){
      for(const value of Object.values(material))collectTexture(value);
      if(material instanceof T.ShaderMaterial)for(const uniform of Object.values(material.uniforms))collectTexture(uniform.value);
    }
    collectTexture(scene.environment);collectTexture(scene.background);collectTexture(normal);
    for(const texture of roadMaps.values())textures.add(texture);
    for(const geometry of geometries)geometry.dispose();
    for(const material of materials)material.dispose();
    for(const texture of textures)texture.dispose();
    sun.shadow.dispose();scene.clear();renderer.dispose();
  }
  function frame(now: number) {
    frameHandle=0;if(disposed||document.hidden)return;
    scheduleFrame();
    const inputDt=Math.min(.1,Math.max(0,(now-lastInput)/1000));lastInput=now;
    // Input/menu edges stay responsive on high-refresh displays; heavy scene,
    // physics catch-up and HUD work run only for the selected presentation rate.
    pollPad(inputDt);
    const active=started&&!done&&!paused;
    if(active!==wasActive){wasActive=active;last=now;adaptiveBudget.resetTiming();presentation.resetTiming();}
    const frameLimit=!multiplayer&&(paused||done)?10:!started||paused||done?Math.min(30,graphics.frameLimit||30):graphics.frameLimit;
    if(!presentation.shouldRender(now,frameLimit))return;
    const frameStart=performance.now();
    if(budgetChangePending)applyRenderBudget();
    const frameSeconds=Math.max(0,(now-last)/1000),dt=Math.min(frameSeconds,.1);last=now;
    if(mp){
      // Project one coherent predicted/interpolated view. Applying raw authority
      // first reset every vehicle and cargo parent twice in the same frame.
      const onlineWorld=mp.update(dt,now,onlineInput());
      if(onlineWorld)applyNetworkState(onlineWorld);
    }
    updateGuide();
    if((paused||done)&&!multiplayer){
      radio.hidden=true;pad.feedback.stop();renderer.setScissorTest(false);
      renderer.setViewport(0,0,renderWidth,renderHeight);
      presentation.render(0,now,true);return;
    }
    if(now>nextFoliageSurvey){
      nextFoliageSurvey=now+450;
      for(const house of houseDetails){
        const distance=Math.hypot(camera.position.x-house.x,camera.position.z-house.z);
        const near=distance<(low?60:effectiveGraphics.detail==='Medium'?85:effectiveGraphics.detail==='Cinematic'?150:112);
        house.layers.levels[0].object.visible=near;house.layers.levels[1].object.visible=!near;
      }
      for(const select of foliageGroups)select(camera.position.x,camera.position.z,low);
    }
    environmentSample=sampleEnvironment(mp?.latest?.environment??environmentConfig,elapsed,vehicle.position.x,vehicle.position.z);
    rainfall=environmentSample.rain;
    atmo?.setWeather(environmentSample);
    environmentVisual.update(dt,elapsed,camera,environmentSample);
    landscape.setWeather(environmentSample);
    water.setWeather(graphics.weather?environmentSample:{...environmentSample,rain:0});
    atmo?.update(camera, clock);
    landscape.wind(clock,rainfall);
    water.follow(camera.position.x, camera.position.z);
    if (!started) {
      clock += dt;
      water.update(dt, false);
    if(multiplayer)water.setTime(clock);
      const tp = truck.position;
      camera.position.set(tp.x + 6.5, 4.6, tp.z + 8);
      camera.lookAt(tp.x, 2.1, tp.z);
      updatePresentationArt(dt);
      presentation.render(dt,now,true);
      return;
    }
    if(!multiplayer) elapsed += dt;
    clock = multiplayer ? mp?.presentationTime??elapsed : clock + dt;
    hitAge += dt;
    animateLoading(dt);
    if(!low && immersion>0 && fall.wet)wake.spawnAtBoat(truck.position.x,truck.position.z,heading,6,dt,'High');
    receptionArm.rotation.z=1.08+.18*Math.sin(clock*2.2);
    traffic = harbour(dt, clock, vehicle.position, ctl === 'truck' && stage <= 1, level.closedRoad, bypassX);
    shake *= Math.exp(-6 * dt);
    if (ring.visible) {
      ring.scale.setScalar(1 + hitAge * 5);
      ring.material.opacity = Math.max(0, 0.77 - hitAge * 0.65);
      ring.visible = hitAge < 1.18;
    }
    water.update(dt, false);
    if(multiplayer)water.setTime(clock);
    marketBoat.position.y=sampleWaterHeight(-160,-350,water.time)-.14;
    marketBoat.rotation.z=.04*Math.sin(water.time*.91);
    chevTex.offset.x -= dt * 0.35;
    const walk = ctl === 'foot',
      land = ctl === 'truck',
      boatMode = ctl === 'boat';
    inp.throttle =
      Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    inp.turn =
      Number(keys.has('KeyA') || keys.has('ArrowLeft')) - Number(keys.has('KeyD') || keys.has('ArrowRight'));
    inp.space = keys.has('Space');
    inp.operating = stage === 4 && cr.mode;
    heliInp.fwd = inp.throttle;
    heliInp.yaw = inp.turn;
    heliInp.climb = Number(keys.has('Space')) - Number(keys.has('ShiftLeft') || keys.has('ShiftRight'));
    if (pad.active) {
      inp.throttle = ctl === 'foot' || ctl === 'heli' ? pad.forward : pad.drive;
      inp.turn = pad.steer;
      inp.space = pad.held(1);
      heliInp.fwd = pad.forward;
      // Standard pad: positive yaw turns left; positive strafe moves aircraft-right.
      heliInp.yaw = Number(pad.held(4)) - Number(pad.held(5));
      heliInp.climb = pad.drive;
    }
    heliInp.strafe =
      0.45 *
      (pad.active
        ? -pad.steer
        : Number(keys.has('KeyC')) - Number(keys.has('KeyZ')));
    if (inp.operating && !multiplayer) {
      inp.throttle = 0;
      inp.turn = 0;
    }
    engineK = hull < 25 ? 0.45 : hull < 50 ? 0.75 : 1;
    const prevSpeed = speed;
    aground = false;
    failMsg = failMsg && hitAge < 2.5 ? failMsg : '';
    if(!multiplayer) accum += dt;
    let steps = 0;
    while (accum >= FIX && steps < 16) {
      if (inp.operating) craneTick(FIX);
      step(FIX);
      accum -= FIX;
      steps++;
    }
    if (steps >= 16) accum = 0;
    accel = T.MathUtils.lerp(accel, (speed - prevSpeed) / Math.max(dt, 0.001), 1 - Math.exp(-8 * dt));
    if (heliRig) {
      if (!multiplayer && ctl !== 'heli' && heli.rpm > 0.01)
        stepHeli(heli, { fwd: 0, yaw: 0, climb: 0 }, dt, groundAt(heli.x, heli.z));
      heliRig.root.position.set(heli.x, heli.y, heli.z);
      heliRig.root.rotation.y = heli.yaw;
      heliRig.body.rotation.x = heli.pitch;
      heliRig.body.rotation.z = heli.roll;
      heliRig.setRpm(heli.rpm, clock);
      const rotorDistance = Math.hypot(heli.x - vehicle.position.x, heli.z - vehicle.position.z);
      if (!muted) audio?.rotor(heli.rpm, Math.min(1, Math.abs(heli.vy)/5 + Math.hypot(heli.vx, heli.vz)/36), 1/(1+rotorDistance/65));
      // rotor wash: ripples on the water when the helicopter is low over it
      if (ctl === 'heli' && heli.rpm > 0.5 && groundAt(heli.x, heli.z) < 1 && heliAGL() < 22)
        wake.spawnAtBoat(heli.x, heli.z, heli.yaw, 9, dt, low ? 'Low' : 'High');
      // winch cable, hook and the patient riding it
      const show = heliPhase === 4 && winchT > 0 && winchT < 1 && (!!multiplayer || ctl === 'heli');
      heliRig.cable.visible = heliRig.hook.visible = show;
      if (show) {
        const R = HP.roof,
          w = heliRig.body.localToWorld(heliRig.winch.clone()),
          hf = winchT < 0.3 ? winchT / 0.3 : winchT < 0.45 ? 1 : 1 - (winchT - 0.45) / 0.55;
        const px = R.x + 1.5,
          pz = R.z,
          hx = w.x + (px - w.x) * hf,
          hz = w.z + (pz - w.z) * hf,
          hy = w.y - (w.y - (R.top + 1.5)) * hf;
        const a = heliRig.cable.geometry.attributes.position as T.BufferAttribute;
        a.setXYZ(0, w.x, w.y, w.z);
        a.setXYZ(1, hx, hy + 0.15, hz);
        a.needsUpdate = true;
        heliRig.hook.position.set(hx, hy, hz);
        if (winchT >= 0.3) {
          const pp = passengers[2];
          pp.position.set(hx, hy - 1.35, hz);
          pp.rotation.set(0, 0, 0);
        }
      }
    }
    const p = vehicle.position,
      x = p.x,
      z = p.z;
    // ---- visuals -----------------------------------------------------------------------------------------
    if (ctl === 'ferry') {
      ferry.rotation.y = heading;
    } else if (ctl === 'ship' && shipRig) {
      shipRig.root.rotation.y = heading;
    } else if (walk) vehicle.rotation.y += wrapPi(footFacing-vehicle.rotation.y)*(1-Math.exp(-14*dt));
    else if (land) truck.rotation.y = heading;
    else if (boatMode) boat.root.rotation.y = heading;
    if (walk) {
      stride += Math.hypot(speed,lat) * dt * 2.4;
      const sw = Math.sin(stride) * Math.min(1, Math.hypot(speed,lat)) * (footLift>.05?.22:1);
      legs.forEach((leg, i) => {
        if (leg) leg.rotation.x = (i ? 1 : -1) * sw * .58 + footLift*.28;
      });
      if (arms[0]) arms[0].rotation.x = sw * 0.8;
      if (arms[1]) arms[1].rotation.x = -sw * 0.8;
      if (upper)
        upper.position.y = torsoY + Math.abs(Math.sin(stride)) * 0.035 * Math.min(1, Math.hypot(speed,lat));
    }
    if (land) {
      const spinStep = (speed * dt) / 0.56;
      rig.spinners.forEach((w) => {
        const hub=w.parent!;
        const wx=x+hub.position.x*Math.cos(heading)+hub.position.z*Math.sin(heading);
        const wz=z-hub.position.x*Math.sin(heading)+hub.position.z*Math.cos(heading);
        const travel=stage<=1 && muddy(wx,wz) ? .056*Math.sin(wz*1.8)+.03*Math.sin(wx*2.4+wz*.83) : 0;
        hub.position.y=T.MathUtils.damp(hub.position.y,.57+travel,15,dt);
        w.rotation.x -= spinStep;
      });
      rig.frontPivots.forEach((g) => {
        g.rotation.y = curSteer * 1.1;
      });
      if (trailerRig && tr) {
        trailerRig.spinners.forEach((w) => {
          w.rotation.x -= (speed * dt) / 0.5;
        });
        syncTrailer();
        trailerRig.legs.visible = false;
      }
      pitchT = T.MathUtils.lerp(
        pitchT,
        T.MathUtils.clamp(accel * 0.0038, -0.05, 0.05),
        1 - Math.exp(-6 * dt),
      );
      rollT = T.MathUtils.lerp(
        rollT,
        T.MathUtils.clamp(-yawRate * speed * 0.0016, -0.06, 0.06),
        1 - Math.exp(-6 * dt),
      );
      truck.rotation.x = pitchT - (stage<=1 ? Math.atan((roadRise(z+1,mission)-roadRise(z-1,mission))/2)*Math.cos(heading) : 0);
      truck.rotation.z = rollT;
      truck.position.y =
        truckGroundY(x, z) + Math.sin(clock * 38) * 0.0035 * Math.min(1, Math.abs(speed) / 12);
      if(stage<=1 && z>25){
        const surface=roadSection(Math.abs(x-nearestRoad(x,z)),ROAD_HALF);
        if(surface.mud && !harbour.onQuay(x,z))truck.position.y=surface.height;
        if(muddy(x,z)){
          truck.position.y += .045*Math.sin(z*1.8)+.026*Math.sin(x*2.4+z*.83);
          truck.rotation.z += .018*Math.sin(z*.91+x);
        }
      }
      if(immersion>0){
        truck.position.y=fall.y;
        truck.rotation.x=.17*Math.min(1,immersion*2);
        truck.rotation.z=fall.tilt*Math.min(1,immersion*2);
      }
      const truckState=mp?.view?.vehicles.truck;
      const braking = truckState ? truckState.brake || (truckState.throttle<0 && truckState.speed>.5) : inp.space || (inp.throttle < 0 && speed > 0.5);
      rig.setBrake(braking);
      rig.setReverse(speed < -0.3);
    } else if (boatMode || ctl === 'ferry' || ctl === 'ship') {
      // Probe the surface at the bow, stern, port and starboard. The gradient sets hull attitude.
      const reach = boatMode ? 2.2 : ctl === 'ferry' ? FERRY_HALF : 15,
        beam = boatMode ? 1.05 : 4.0;
      const sn = Math.sin(heading),
        cs = Math.cos(heading);
      const bow = sampleWaterHeight(x - sn * reach, z - cs * reach, water.time),
        stern = sampleWaterHeight(x + sn * reach, z + cs * reach, water.time);
      const port = sampleWaterHeight(x - cs * beam, z + sn * beam, water.time),
        starboard = sampleWaterHeight(x + cs * beam, z - sn * beam, water.time);
      pitchT = T.MathUtils.lerp(pitchT, T.MathUtils.clamp(accel * 0.012, -0.06, 0.08), 1 - Math.exp(-4 * dt));
      rollT = T.MathUtils.lerp(
        rollT,
        T.MathUtils.clamp(-yawV * speed * 0.01, -0.14, 0.14),
        1 - Math.exp(-4 * dt),
      );
      const heavy = ctl === 'ship' ? 0.12 : ctl === 'ferry' ? 0.35 : 1,
        load = boatMode ? passengerDraft(S.aboard.length) + aboardCrates() * 0.02 : 0;
      p.y =
        (bow + stern + port + starboard) * 0.25 * heavy - BS.draft[fleetBoat] * (boatMode ? 0.12 : 0) - load;
      if(boatMode&&sliding)p.y=Math.max(p.y,sandHeight(x,z)+.12)+.36*Math.sin(Math.PI*hop/.48);
      vehicle.rotation.order = 'YXZ';
      vehicle.rotation.x =
        pitchT * heavy +
        Math.atan2(bow - stern, 2 * reach) * heavy +
        (ctl === 'ship' ? -shipTrim() * 0.02 : 0);
      vehicle.rotation.z = rollT * heavy + Math.atan2(starboard - port, 2 * beam) * heavy;
      if (boatMode && dt>.001) {
        // Compare the rising surface at the moving bow with its lagged vertical velocity.
        const surfaceV = Number.isFinite(lastBow) ? (bow-lastBow)/dt : 0;
        const closing = surfaceV-bowVelocity;
        if (!sliding && speed>2.8 && bowVelocity<-.08 && closing>.23 && water.time>=nextSlap) {
          const power = Math.min(1,closing);
          vesselFoam.splash(x-sn*reach,z-cs*reach,heading,water.time,power,!low);
          audio?.slap(power); bump(power*.38); shake=Math.max(shake,.025*power);
          slapCount++; nextSlap=water.time+.72;
        }
        bowVelocity += (surfaceV-bowVelocity)*(1-Math.exp(-3*dt));
        lastBow=bow;
      }
      if (boatMode) boat.propeller.rotation.x += Math.abs(speed) * dt * 3 + (mp?.view?.vehicles.boat?.throttle??inp.throttle) * dt * 20;
    }
    if (boatMode || ctl === 'ferry' || ctl === 'ship') {
      const length = boatMode ? 2.55*level.boatScale : ctl==='ship' ? 17 : FERRY_HALF;
      const beam = boatMode ? 1.42*level.boatScale : ctl==='ship' ? 4.25 : 7.0;
      vesselFoam.trail(x,z,heading,speed,water.time,length,beam);
    }
    if (!boatMode) lastBow=NaN;
    vesselFoam.update(water.time);
    if(boatMode)updateDemo(vehicle,x,z,heading,clock,S.aboard.length,1.4*level.boatScale);
    wake.update(dt,water.time);
    if (boatMode || ctl === 'ferry' || ctl === 'ship') updateRiver(dt, x, z);
    // ---- objective of this moment --------------------------------------------------------------------------
    let t: Target = { x, z, label: '', task: '' },
      ready = false,
      block: string | null = null,
      duration = 1.2,
      onComplete: () => void = () => {},
      holdObj: Obj | undefined;
    const d2 = (tx: number, tz: number) => Math.hypot(x - tx, z - tz);
    const calm = Math.abs(speed) < 1.4 && Math.abs(lat) < 1.1;
    if (mp?.view) {
      const me=mp.view.players[multiplayer!.sessionId];
      const target=me?.target||mp.view.objective;
      t=target;ready=!!target.ready;block=target.block||null;duration=target.hold||1.2;
      hold=me?.hold||0;
      // Reuse original boarding choreography for every observer of the active rescue.
      const actor=Object.values(mp.view.players).find(p=>p.hold>0 && (p.interaction.startsWith('fam')||p.interaction==='patient'));
      if(actor){holdObj=objs.find(o=>o.id===actor.interaction);hold=actor.hold;}
    } else if (stage === 0) {
      for(const depot of depotRt)if(!depot.collected)depot.x=depot.center+(x<depot.center?-1:1)*(ROAD_HALF-2.5);
      const d = depotRt.filter((q) => !q.collected).sort((a, b) => d2(a.x, a.z) - d2(b.x, b.z))[0];
      if (d) {
        t = {
          x: d.x,
          z: d.z,
          label: d.d.label,
          task:
            'Drive to the ' +
            d.d.label +
            ', stop beside the stack and hold E to load it.' +
            (depotRt.length > 1
              ? ' (' + depotRt.filter((q) => q.collected).length + '/' + depotRt.length + ' depots)'
              : ''),
        };
        ready = d2(d.x, d.z) < 5.8 && Math.abs(speed) < 1.8;
        onComplete = () => {
          collectDepot(d);
          if (depotRt.every((q) => q.collected)) advance();
        };
      }
    } else if (stage === 1) {
      if (inspection < inspections.length) {
        const s = inspections[inspection];
        t = { x: roadX(s.z) + ROAD_HALF - 2.5, z: s.z, label: s.label, task: s.task };
        ready = d2(t.x, t.z) < 5.5 && Math.abs(speed) < 1.5;
        onComplete = () => {
          inspection++;
          saveCkpt();
        };
      } else {
        t = {
          x: GHAT_X + .45,
          z: FERRY_Z0 + PARK_REL,
          label: 'Deck parking bay',
          task:
            'Drive across the ramp onto the deck. ' +
            (tr ? 'The whole trailer must be on the deck. ' : '') +
            'Align with the stripes, stop and hold E.',
        };
        block = deckCheck();
        ready = block === null;
        onComplete = () => advance();
      }
    } else if (stage === 2) {
      if (onDeck) {
        t = {
          x: ferryLocal(-2.12,1.16,bowZ+5.9).x,
          z: ferryLocal(-2.12,1.16,bowZ+5.9).z,
          label: 'Ferry console',
          task: 'Walk to the ferry console at the bow and hold E to start the engine.',
        };
        ready = d2(t.x, t.z) < 1.6 && player.position.y<2;
        onComplete = () => {
          onDeck = false;
          ctl = 'ferry';
          vehicle = ferry;
          heading=ferry.rotation.y;speed=cruising?cruiseSpeed:0;cruising=false;
          player.visible = false;
          audio?.success();
        };
      } else if (channelGate < gateCount) {
        const gate = gates[channelGate];
        t = {
          ...gate,
          label: 'Channel gate ' + (channelGate + 1),
          task: 'W/S throttle · F leave helm · gate ' + (channelGate + 1) + '/' + gateCount,
        };
        const halfWidth = 10.45;
        // Project the buoy line and the ferry hull on all four separating axes.
        const gx = -dz / run,
          gz = dx / run,
          fx = -Math.sin(heading),
          fz = -Math.cos(heading);
        const contact = [
          [gx, gz],
          [gz, -gx],
          [fx, fz],
          [fz, -fx],
        ].every(
          ([ax, az]) =>
            Math.abs((x - gate.x) * ax + (z - gate.z) * az) <=
            halfWidth * Math.abs(gx * ax + gz * az) +
              (FERRY_HALF + 1) * Math.abs(fx * ax + fz * az) +
              6.95 * Math.abs(fz * ax - fx * az),
        );
        if (contact) {
          buoys.slice(channelGate * 2, channelGate * 2 + 2).forEach((b) => (b.material = cream));
          channelGate++;
          audio?.success();
        }
      } else {
        t = {
          x: DOCK.ferryX,
          z: DOCK.ferryZ,
          label: 'Transfer ghat',
          task: 'Bring the ferry bow-first against the apron, bow pointing east, then hold E to moor.',
        };
        const al = Math.abs(wrapPi(heading - DOCK.heading));
        ready = d2(t.x, t.z) < 4.5 && al < 0.22 && Math.abs(speed) < 0.5 && Math.abs(lat) < 0.5;
        if (!ready && d2(t.x, t.z) < 12)
          block =
            al >= 0.22
              ? 'Turn the ferry to face east, bow to the apron'
              : 'Come in slowly and stop at the berth';
        onComplete = () => advance();
      }
    } else if (stage === 3) {
      if (dockPhase === 0) {
        const tp = truck.getWorldPosition(new T.Vector3());
        t = { x: tp.x, z: tp.z, label: 'Your truck', task: 'Walk back to the truck and hold E to climb in.' };
        ready = d2(tp.x, tp.z) < 4.2;
        onComplete = boardTruck;
      } else if (level.id === 6 && dockPhase === 1) {
        t = {
          x: HP.pad.x,
          z: HP.pad.z,
          label: 'Helipad',
          task: 'Drive to the helipad at the east end of the apron, stop beside the H and hold E to unload the medical kit.',
        };
        ready = d2(t.x, t.z) < 9 && Math.abs(speed) < 1;
        duration = 1.4;
        onComplete = unloadMedkit;
      } else {
        const b = bayRect();
        t = {
          x: DOCK.bay.cx,
          z: (b.minz + b.maxz) / 2,
          label: 'Crane bay',
          task: tr
            ? 'Drive past the bay, then REVERSE the trailer straight into it. Use the reverse camera. Stop, hold E.'
            : 'Drive into the marked crane bay, stop inside the lines and hold E.',
        };
        block = bayCheck();
        ready = block === null;
        onComplete = () => advance();
      }
    } else if (stage === 4) {
      if (!S.released) {
        const bp = itemPos(boatItem);
        t = {
          x: bp.x,
          z: bp.z,
          label: 'Launch lashings',
          task: 'Walk to the launch and hold E to release the lashing straps.',
        };
        ready = d2(bp.x, bp.z) < 5.5;
        duration = 1.5;
        onComplete = () => {
          S.released = true;
          lashings.visible = false;
          audio?.success();
          saveCkpt();
        };
      } else if (!cr.mode) {
        t = {
          x: DOCK.console.x,
          z: DOCK.console.z,
          label: 'Crane console',
          task: 'Walk to the crane booth and hold E to take the controls.',
        };
        ready = d2(t.x, t.z) < 2.4;
        duration = 0.8;
        onComplete = () => {
          cr.mode = true;
        };
      } else {
        const need = craneNeeds();
        const targetZ = cr.lift
          ? shipRig
            ? cr.lift.id === 'boat'
              ? SHIP.z + shipRig.cradleZ
              : SHIP.z + shipRig.slotZ[1]
            : cr.lift.id === 'boat'
              ? DOCK.launch.z
              : boat.root.position.z
          : (nearestHookable()?.it.obj.getWorldPosition(tmpV).z ?? cr.tz);
        t = {
          x: CR.x,
          z: targetZ,
          label: cr.lift ? 'Landing point' : 'Lifting eye',
          task: need || 'Crane work complete',
        };
        if (!need) {
          cr.done += dt;
          if (cr.done > 1.2) {
            cr.done = 0;
            cr.mode = false;
            advance();
            return;
          }
        } else cr.done = 0;
      }
    } else if (stage === 5 && shipMode()) {
      const A = SHIP.anchor;
      if (shipPhase === 0) {
        t = {
          x: A.x,
          z: A.z,
          label: 'Anchorage',
          task: 'Follow the outer river buoys. Stop in the anchorage and hold E to anchor.',
        };
        const inside = d2(A.x, A.z) < A.r - 4 && Math.abs(speed) < 0.6;
        ready = inside;
        duration = 2.2;
        onComplete = () => {
          S.anchored = true;
          shipPhase = 1;
          speed = 0;
          saveCkpt();
        };
        if (!ready && d2(A.x, A.z) < A.r + 25)
          block =
            d2(A.x, A.z) < A.r - 4 ? 'Bring the ship to a full stop inside the ring' : 'Steer into the ring';
      } else if (shipPhase === 1) {
        t = {
          x: x,
          z: z,
          label: 'Launch the boat',
          task: 'The shoals begin here. Hold E to lower the launch and the relief sacks from the ship into the water.',
        };
        ready = true;
        duration = 4;
        onComplete = launchFromShip;
      }
    } else if (stage === 5 && heliMode()) {
      const R = HP.roof,
        C = HP.clinic;
      if (heliPhase === 0) {
        t = {
          x: HP.pad.x,
          z: HP.pad.z,
          label: 'Rescue helicopter',
          task: 'The medical kit is on the pad. Walk to the helicopter and hold E to climb in.',
        };
        ready = d2(t.x, t.z) < 8;
        onComplete = boardHeli;
      } else if (heliPhase === 1) {
        t = {
          x: heli.x,
          z: heli.z,
          label: 'Engine start',
          task: 'Hold E to start the engine. The rotor needs about 8 seconds to reach flight speed.',
        };
        ready = true;
        duration = 1.6;
        onComplete = () => {
          heli.engine = true;
          if (!muted) audio?.startMotor();
          heliPhase = 2;
        };
      } else if (heliPhase === 2) {
        t = {
          x: heli.x,
          z: heli.z,
          label: 'Rotor spin-up',
          task: 'Rotor ' + Math.round(heli.rpm * 100) + '%. Wait for flight speed, then climb with Space.',
        };
        heliNote = 'Rotor ' + Math.round(heli.rpm * 100) + '%';
        if (heli.rpm >= HELI.rpmReady) heliPhase = 3;
      } else if (heliPhase === 3) {
        t = {
          x: R.x,
          z: R.z,
          label: 'Take off',
          task: 'Hold Space to climb above 12 m, then fly towards the flooded school (follow the beam). Shift descends.',
        };
        heliNote = pad.active ? 'Climb with RT' : 'Climb with Space';
        if (heliAGL() > 12) heliPhase = 4;
      } else if (heliPhase === 4) {
        t = {
          x: R.x,
          z: R.z,
          label: 'School roof',
          task: 'Fly to the marked spot on the roof, hover 10 to 25 m above it and hold still. The crew will winch the patient up.',
        };
        const hv = hoverOk(heli, R.x, R.z, R.top, winchT > 0 ? 5.5 : 3.5);
        if (hv.ok) {
          hoverT = Math.min(2, hoverT + dt);
          if (hoverT >= 2) winchT = Math.min(1, winchT + dt / 9);
        } else hoverT = 0;
        heliNote = hv.ok
          ? winchT > 0
            ? 'Winching… ' + Math.round(winchT * 100) + '%'
            : 'Hover steady ' + hoverT.toFixed(1) + ' / 2 s'
          : (winchT > 0 && winchT < 1 ? 'Winch paused: ' : '') + hv.why;
        if (winchT >= 1) {
          S.aboard.push(2);
          passengers[2].visible = false;
          heliPhase = 5;
          saveCkpt();
        }
      } else if (heliPhase === 5) {
        t = {
          x: C.x,
          z: C.z,
          label: 'Field clinic helipad',
          task: 'Fly to the field clinic pad, land gently on the H, then hold E to hand the patient over.',
        };
        ready = landedSafe(C.x, C.z, 6.5);
        heliNote = ready ? (pad.active ? 'Landed: hold A' : 'Landed: hold E') : 'Descend gently onto the H';
        duration = 2;
        onComplete = () => {
          const pp = passengers[2];
          pp.visible = true;
          scene.add(pp);
          pp.position.set(C.x + 2.5, C.top + 0.1, C.z + 1.5);
          setVillagerPostureAndVest(pp, false, false);
          pp.rotation.set(0, 0, 0);
          S.aboard = S.aboard.filter((q) => q !== 2);
          S.sheltered.push(2);
          heli.engine = false;
          audio?.success();
          leaveHeliToBoat();
        };
      }
    } else if (stage === 5) {
      const near = activeObjs().filter((o) => d2(o.x, o.z) < 5.8 && calm);
      holdObj = near.find((o) => !o.block());
      const nearest = nearestObj(x, z);
      if (holdObj) {
        ready = true;
        t = holdObj;
        duration = holdObj.hold;
        const ho = holdObj;
        onComplete = () => {
          ho.act();
          if(mission===1 && ho.id==='famA')duskStarted=clock;
          audio?.success();
          saveCkpt();
          if (objDone() && !arrivals.size) finishLevel();
        };
      } else {
        if (nearest) t = nearest;
        if (near.length) block = near[0].block();
        else if(nearest && d2(nearest.x,nearest.z)<12 && !calm)block='ঘাটে ভিড়তে ৫ কিমি/ঘণ্টার নিচে আসুন। পাশের স্রোত সামলে আবার চেষ্টা করুন।';
      }
      if (!nearest && !done && !arrivals.size && objDone()) finishLevel();
    }

    // Dispatch reads the same stage, cargo and rescue target that enable the interaction.
    // A resumed checkpoint goes directly to its current call instead of replaying old dialogue.
    if (!done) {
      let speaker = 'ঘাট কন্ট্রোল', line: string;
      if (stage === 0) {
        speaker = chapter.speaker;
        line = level.closedRoad && z>BYP.min && z<BYP.z1+45 ? 'সাবধান, সামনে রাস্তা ভেঙেছে! গতি কমান। পাশের পথটা ধরলে ওষুধের বাক্সে ধাক্কা কম লাগবে।' : depotMessages[t.label] || chapter.call;
      } else if (stage === 1) {
        line = inspection < inspections.length
          ? 'ঘাট ছাড়ার আগে ' + ({'Clinic seal check':'ক্লিনিকের সিল পরীক্ষা কেন্দ্র','Launch strap check':'লঞ্চের বাঁধন পরীক্ষা কেন্দ্র','Pallet strap check':'প্যালেটের বাঁধন পরীক্ষা কেন্দ্র','Radio clearance':'রেডিও চৌকি'}[inspections[inspection].label] || inspections[inspection].label) + ' থেকে ছাড়পত্র নিন। বোঝাই ট্রাক ওপারে পৌঁছানো দরকার।'
          : 'পাকা রাস্তা এখানেই শেষ। নৌকা আর মাল ট্রাকেই থাক। ট্রাকটা ফেরিতে তুলুন, ওপারে ক্রেন আছে।';
      } else if (stage === 2) {
        line = onDeck ? 'ট্রাক ঠিক জায়গায় আছে। নেমে সামনে আসুন। এবার ফেরির হাল ধরুন, ট্রাকটা ওপারে নিতে হবে।'
          : channelGate < gateCount ? 'সামনে জোড়া বয়া দেখছেন? ওগুলোর মাঝ দিয়ে যান। বোঝাই ফেরি যেন চরে না ঠেকে।'
          : 'ওপারের ঘাট খালি আছে। ফেরির মাথাটা পাটাতনের সঙ্গে মেলান। তারপর ট্রাক নামাবেন।';
      } else if (stage === 3) {
        line = dockPhase === 0 ? 'ফেরি বেঁধেছি। ট্রাকে ফিরে যান। নৌকাটা এখনও ট্রাকের সঙ্গেই বাঁধা।'
          : mission === 6 && dockPhase === 1 ? 'আমি ফ্লাইট নার্স বলছি। ছাদে একজন রোগী আছেন। আগে এইচ লেখা জায়গায় চিকিৎসার বাক্সটা দিন। তারপর লঞ্চ নিয়ে ক্রেনের কাছে যাবেন।'
          : 'হলুদ দাগের ভেতরে ট্রাকটা রাখুন। ওইখান থেকে ক্রেন নৌকা আর মাল দুটোই তুলতে পারবে।';
      } else if (stage === 4) {
        speaker = 'ক্রেন অপারেটর';
        line = !S.released ? 'নেমে আগে নৌকার বাঁধনটা খুলুন। বাঁধা থাকলে হুক টান দিলেই ট্রাকেও টান পড়বে।'
          : !S.boatAfloat && !S.boatOnShip ? (shipRig ? 'ছোট লঞ্চটা জাহাজের খাপে বসান। চরের খালে পানি কম, ওখানে এই লঞ্চটাই লাগবে।' : 'আগে নৌকাটা পানিতে নামান। তারপর একবারেই সব মাল নামাব।')
          : 'এবার মালসহ প্যালেটটা নামান। ব্যস, এটুকুই।';
      } else if (shipMode()) {
        speaker = 'জাহাজের সারেং';
        line = shipPhase === 0 ? 'এত ভার ছোট লঞ্চে উঠবে না। জাহাজটা গভীর পানি ধরে নোঙর ফেলার জায়গায় নিন।' : 'সামনে চর জেগেছে। জাহাজ এখানেই থাকবে। ত্রাণ নিয়ে ছোট লঞ্চে খালে ঢুকুন।';
      } else if (heliMode()) {
        speaker = 'ফ্লাইট নার্স · মেডিকেল চ্যানেল';
        line = airCalls[heliPhase] || chapter.call;
      } else {
        if (riverEntryTime < 0) riverEntryTime = S.aboard.length || S.sheltered.length > (mission === 6 ? 1 : 0) || Object.values(S.delivered).some(n => n > 0) ? elapsed - 12 : elapsed;
        const id = (t as Partial<Obj>).id;
        line = elapsed - riverEntryTime < 12 || !id ? chapter.afloat : riverCalls[id] || chapter.afloat;
      }
      if(mission===1 && boatMode){
        if(practice==='dock')line='স্কুলঘাট এসে গেছে। গতি ঘণ্টায় পাঁচ কিলোমিটারের নিচে আনুন। নৌকাটা স্থির হলে যাত্রী নামাবেন।';
        else if(S.sheltered.includes(0))line='শাপলা স্কুল থেকে বলছি। ওঁরা দুজনেই নিরাপদে পৌঁছেছেন। আমাদের লোকজন সঙ্গে আছেন, ভেতরে নিয়ে যাচ্ছেন।';
        else if(S.aboard.includes(0))line='পুরোনো ঘাটটা ডুবে গেছে। স্কুলের দিকে আলো দেখছেন? ওই উঁচু ঘাটে যান। জায়গা থাকলে সাঁকোপাড়ার চাচাকেও তুলে নেবেন।';
        else if(Math.hypot(x-PLACES.A.x,z-PLACES.A.z)<65){
          const dx=PLACES.A.x-x,dz=PLACES.A.z-z;
          line=(dx*Math.cos(heading)-dz*Math.sin(heading)>0?'ডান দিকে দেখেন।':'বাঁ দিকে দেখেন।')+' ওই বাঁশের বারান্দায় আমরা দুজন। একটু আস্তে ভেড়াবেন?';
        }else line='ভোলার চরে দুজন আটকা পড়েছেন। দক্ষিণের সরু খাল দিয়ে গেলে পথ কম। উত্তরের খাল চওড়া, তবে বাঁকে স্রোত আছে। ভেলাটা দেখে যাবেন।';
      }
      if(rainfall>.55)line+=' · সামনে ভারী বৃষ্টি! বয়া দেখে আস্তে চলুন।';
      if(mission===1 && boatMode){
        const source=S.aboard.includes(0)?(Math.hypot(x-510,z+210)<38?'volunteer':!S.aboard.includes(3)?'elder':''):S.sheltered.includes(0)?'':'porch';
        const place=source==='porch'?PLACES.A:source==='elder'?PLACES.B:PLACES.SCHOOL;
        const dx=place.x-x,dz=place.z-z,d=Math.hypot(dx,dz);
        if(source && d<48 && clock>=nextCall && voice.player.paused){
          const pan=(dx*Math.cos(heading)-dz*Math.sin(heading))/Math.max(1,d);
          const words=source==='porch'?'ও মাঝি ভাই! এদিকে দেখেন! আমরা দুজন বারান্দায়!':source==='elder'?'বাবা, একটু আস্তে ভেড়াও। আমি এই ঘাটেই আছি।':'দড়ি ধরছি! একজন একজন করে উঠুন।';
          callCaption=(pan>.15?'আপনার ডান দিকে!':pan<-.15?'আপনার বাঁ দিকে!':'এই যে সামনে!')+' '+words;
          // The full directional caption now plays on the shared radio channel.
          nextCall=clock+12+d*.1;callUntil=clock+3.4;
        }
        if(clock<callUntil || (lastTransmission==='ঘাটের ডাক'+callCaption && !voice.player.paused)){speaker='ঘাটের ডাক';line=callCaption;}
      }
      transmit(speaker,line);
      radio.hidden = false;
    }
    if(!multiplayer)hold = ready && (keys.has('KeyE') || (pad.active && padInteract)) && !inp.operating ? hold + dt : 0;
    // Releasing the interaction returns a waiting survivor to the same landing.
    for(const [i,home] of waitingPlaces){
      if(i===2 && level.id===6)continue;
      if(!S.aboard.includes(i) && !S.sheltered.includes(i) && passengers[i].parent===scene)passengers[i].position.copy(home);
    }
    // Sample the launch in world space so the handline and landing follow its roll and heave.
    for (const id of boardingActors) {
      const person = passengers[id];
      if (person.parent === scene) {
        setVillagerPostureAndVest(person,false,false);
        person.rotation.set(0,0,0);
      }
    }
    boardingActors.clear();
    rescueLine.visible=gangway.visible=false;
    // Ease a cancelled transfer back along the handline while the launch stays alongside.
    if (holdObj?.id!==lastPickup) visualHold=0;
    lastPickup=holdObj?.id??'';
    visualHold=hold>0 ? Math.max(hold,visualHold-dt) : Math.max(0,visualHold-dt*1.6);
    if (holdObj?.people && visualHold>0 && (holdObj.id.startsWith('fam') || holdObj.id==='patient')) {
      const ids=holdObj.people, fraction=Math.min(1,visualHold/holdObj.hold);
      shore.copy(waitingPlaces.get(ids[0])!);
      const side=Math.sign(boat.root.worldToLocal(tmpV.copy(shore)).x)||1;
      boat.root.localToWorld(rail.set(side*.66,.43,0));
      across.set(rail.z-shore.z,0,shore.x-rail.x).normalize();
      const span=rail.distanceTo(shore);
      for(let j=0;j<=treadCount;j++){
        treadPose.position.lerpVectors(shore,rail,j/treadCount);
        treadPose.rotation.y=Math.atan2(rail.x-shore.x,rail.z-shore.z);
        treadPose.scale.z=Math.max(.035,span/treadCount*.94);
        treadPose.updateMatrix();treads.setMatrixAt(j,treadPose.matrix);
      }
      treads.instanceMatrix.needsUpdate=true;
      gangway.visible=holdObj.id!=='patient';
      const rope=rescueLine.geometry.attributes.position;
      for(let j=0;j<=ropeSegments;j++){
        const u=j/ropeSegments;
        tmpV.lerpVectors(shore,rail,u).addScaledVector(across,.18);
        rope.setXYZ(j,tmpV.x,tmpV.y+1.03-.21*Math.sin(Math.PI*u),tmpV.z);
      }
      rope.needsUpdate=true;rescueLine.visible=true;
      const seats=S.seat.flatMap((value,index)=>value?[]:[index]);
      ids.forEach((id,order)=>{
        const person=passengers[id], home=waitingPlaces.get(id);
        if(!home || person.parent!==scene)return;
        const phase=T.MathUtils.clamp((fraction-order*.24)/(1-(ids.length-1)*.24),0,1);
        if(phase<=0)return;
        boardingActors.add(id);
        if(holdObj!.id==='patient'){
          stretcher.localToWorld(bench.set(0,.17,.72));
          const u=T.MathUtils.smoothstep(phase,0,1);
          person.position.lerpVectors(home,bench,u);person.rotation.x=-Math.PI*.5*u;
          return;
        }
        if(seats[order]===undefined)return;
        boat.root.localToWorld(bench.copy(boat.seatAnchors[seats[order]]));
        const cross=T.MathUtils.smoothstep(phase,.09,.65), settle=T.MathUtils.smoothstep(phase,.79,1);
        const stride=Math.sin(cross*Math.PI*6), reach=Math.sin(Math.PI*T.MathUtils.smoothstep(phase,0,.91));
        person.position.lerpVectors(home,shore,T.MathUtils.smoothstep(phase,0,.12))
          .lerp(rail,cross).lerp(bench,settle);
        person.position.y+=Math.abs(stride)*.065-.86*person.getObjectByName('humanRig')!.scale.y*settle;
        const toward=Math.atan2(rail.x-home.x,rail.z-home.z), seatedYaw=boat.root.rotation.y+Math.PI;
        person.rotation.y=toward+Math.atan2(Math.sin(seatedYaw-toward),Math.cos(seatedYaw-toward))*settle;
        // Lower the centre of mass before releasing the rail. Both feet plant
        // on the moving launch during the brief double-support phase.
        const plant=T.MathUtils.smoothstep(phase,.57,.68)*(1-settle);
        person.position.y-=.11*plant;
        const faceX=Math.sin(toward),faceZ=Math.cos(toward);
        for(const {sign,arm,elbow,hip,knee} of boardingJoints[id]){
          arm.rotation.set(.12+reach*.8,0,sign*.10);
          elbow.rotation.set(.24+.76*reach,0,0);
          hip.rotation.set(.36*stride*sign+1.4*settle,0,0);
          knee.rotation.set(-.52*Math.max(0,stride*sign)-1.4*settle,0,0);
          // Alternate fixed grips along the curved line; the unloaded hand advances.
          const gripU=T.MathUtils.clamp((Math.floor((cross*8+sign*.25))+ .48)/8,0,1);
          gripPoint.lerpVectors(shore,rail,gripU).addScaledVector(across,.18);
          gripPoint.y+=1.03-.21*Math.sin(Math.PI*gripU);
          reachContact(arm,elbow,gripPoint,.30,.32,sign*.7,1,reach);
          // Each sole rests on a tread for half a stride and then clears the next one.
          const cycle=cross*treadCount, offset=sign<0?0:1;
          const index=Math.floor((cycle+offset)*.5)*2-offset;
          const swing=T.MathUtils.smoothstep(cycle-index,.85,1.9);
          const footU=T.MathUtils.clamp((index+2*swing)/treadCount,0,1);
          ankle.lerpVectors(shore,rail,footU);
          ankle.y+=.095*Math.sin(Math.PI*swing);
          ankle.x+=sign*.12*faceZ;ankle.z-=sign*.12*faceX;ankle.y+=.055;
          reachContact(hip,knee,ankle,.45,.44,sign*.1,-1,Math.max(plant,reach)*(1-settle));
        }
      });
    }
    for(const [i,arrival] of arrivals){
      const u=T.MathUtils.smoothstep(((multiplayer?performance.now()/1000:clock)-arrival.start)/2.8,0,1),slot=schoolSlots[i];
      const pp=passengers[i];pp.position.lerpVectors(arrival.from,slot,u);
      pp.position.y+=.08*Math.abs(Math.sin(u*Math.PI*6));
      pp.rotation.y=Math.atan2(slot.x-arrival.from.x,slot.z-arrival.from.z);
      if(u===1)arrivals.delete(i);
    }
    if(duskStarted>=0){
      const u=Math.min(1,(clock-duskStarted)/24);
      atmo?.twilight(u);
      if(u===1){setLook('dusk');duskStarted=-1;}
    }
    // waiting villagers signal for help
    for (const [i, pp] of passengers.entries()) {
      if (pp.parent !== scene || !pp.visible || boardingActors.has(i)) continue;
      const arm = pp.getObjectByName('rightArmPivot');
      if (pp.position.y > 0 && arm && !S.aboard.includes(i) && !S.sheltered.includes(i))
        arm.rotation.z = 2.25 + Math.sin(clock * 5 + i) * 0.35;
    }
    // comfort of a stretcher patient: speed over rough water and hard stops cost comfort
    if (!multiplayer && boatMode && S.aboard.includes(2) && !S.sheltered.includes(2)) {
      S.comfort = Math.max(
        0,
        S.comfort - (Math.max(0, Math.abs(speed) - 11) * 0.35 + Math.max(0, Math.abs(accel) - 4) * 0.25) * dt,
      );
      if (S.comfort <= 0) {
        failLevel(
          'The patient\u2019s condition became critical. Smooth, steady boat handling matters on this run.',
        );
        return;
      }
    }
    if (!multiplayer && boatMode && hull <= 0) {
      failLevel('The launch is too badly damaged to continue.');
      return;
    }
    if (!multiplayer && elapsed > level.seconds) {
      failLevel('The evacuation window has ended.');
      return;
    }
    marker.position.set(t.x, stage <= 1 ? 1.4 : stage === 3 || stage === 4 ? 1.3 : 0.22, t.z);
    marker.visible = !!t.label && !(stage === 4 && cr.mode);
    if(stage===3 || stage===4 || (stage===0 && transfers.length)) marker.visible=false;
    beam.visible = stage === 2 || stage === 5;
    aimBeacon(t);
    beamMat.opacity = (.22+.08*Math.sin(clock*3))*T.MathUtils.smoothstep(d2(t.x,t.z),7,30);
    {
      const dd = Math.hypot(camera.position.x - t.x, camera.position.z - t.z);
      icon.visible = stage === 5 && t.label.toLowerCase().includes('school');
      const k = T.MathUtils.clamp(dd * 0.05, 2.2, 8);
      icon.scale.set(k, k, 1);
      icon.position.y = 6 + k * 0.8;
    }
    // Final shared vessel trim must be in place before deriving a seated eye from the rendered model.
    if(mp?.view){renderRemoteVehicles(mp.view,dt);applySharedTrim(mp.view);}
    // ---- camera ---------------------------------------------------------------------------------------------
    const heavyRig = !!tr;
    const follow = walk
        ? 5.3
        : ctl === 'ship'
          ? 36
          : ctl === 'heli'
            ? 24
            : ctl === 'ferry'
              ? FERRY_HALF * 2.2
              : land
                ? heavyRig
                  ? 19
                  : 13
                : 6.8 * (boatMode ? level.boatScale : 1),
      height = walk
        ? 3.1
        : ctl === 'ship'
          ? 14
          : ctl === 'heli'
            ? 7
            : ctl === 'ferry'
              ? 9 + FERRY_HALF * 0.35
              : land
                ? heavyRig
                  ? 7.6
                  : 6.0
                : 2.7 * (boatMode ? level.boatScale : 1);
    const hx = Math.sin(heading),
      hz = Math.cos(heading),
      camHead = walk && stage >= 3 ? heading : heading;
    let cx = x + hx * follow,
      cz = z + hz * follow;
    if (boatMode) {
      const sc = clipCam(x, z, cx, cz);
      cx = x + (cx - x) * sc;
      cz = z + (cz - z) * sc;
    }
    const clipK = boatMode ? Math.hypot(cx - x, cz - z) / Math.max(0.1, follow) : 1;
    const camTarget = new T.Vector3(cx, p.y + height + (1 - Math.min(1, clipK)) * 3.6, cz);
    if (snapCam) {
      camera.position.copy(camTarget);
      snapCam = false;
    } else camera.position.lerp(camTarget, 1 - Math.exp(-6 * dt));
    const ahead = land
      ? 8
      : ctl === 'ferry'
        ? 3
        : ctl === 'ship'
          ? 12
          : ctl === 'heli'
            ? 14
            : boatMode
              ? 14
              : 0;
    camera.lookAt(
      x - hx * ahead,
      p.y + (land ? 1.9 : ctl === 'ferry' ? 2.7 : boatMode ? 1.9 : ctl === 'heli' ? 2.6 : 1.3),
      z - hz * ahead,
    );
    void camHead;
    if (stage === 4 && cr.mode) {
      const fy=cr.lift ? Math.max(1,(cr.lift.obj.getWorldPosition(tmpV).y+cr.hy)*.5) : Math.max(1,cr.hy-.6);
      const radius=craneView===0?craneDistance:craneDistance*.76;
      const angle=craneYaw+(craneView===0?0:Math.PI/2);
      camera.position.set(CR.x+Math.sin(angle)*Math.cos(cranePitch)*radius,fy+Math.sin(cranePitch)*radius,cr.tz+Math.cos(angle)*Math.cos(cranePitch)*radius);
      camera.lookAt(CR.x,fy,cr.tz);
    }
    if (!inp.operating && (document.pointerLockElement || pad.active)) {
      const a = heading + yaw;
      if (walk) {
        camera.position.set(x + Math.sin(a) * 4.3, p.y + 2.3 + Math.sin(pitch) * 1.8, z + Math.cos(a) * 4.3);
        camera.lookAt(x, p.y + 1.15, z);
      } else {
        let fx = x + Math.sin(a) * follow * Math.cos(pitch),
          fz = z + Math.cos(a) * follow * Math.cos(pitch);
        if (boatMode) {
          const sc = clipCam(x, z, fx, fz);
          fx = x + (fx - x) * sc;
          fz = z + (fz - z) * sc;
        }
        camera.position.set(fx, p.y + 1.8 + follow * Math.sin(pitch), fz);
        camera.lookAt(x, p.y + 1.2, z);
      }
    }
    if(graphics.cameraMode==='Overview'&&!cr.mode){
      camera.position.set(x+hx*follow*1.55,p.y+height*1.75,z+hz*follow*1.55);camera.lookAt(x,p.y+1.2,z);
    }
    if(graphics.cameraMode==='Operator'&&!cr.mode){
      const own=mp?.view?.players[multiplayer?.sessionId||''];
      if(own){
        const selected=mp?.view?.vehicles[own.vehicleId],root=own.vehicleId==='heli'?heliRig?.body:networkRoots[own.vehicleId];
        if(selected&&root){
          const anchor=seatPosition(selected,own.seat),dx=anchor.x-selected.x,dz=anchor.z-selected.z;
          const c=Math.cos(selected.heading),sn=Math.sin(selected.heading);
          const eye=new T.Vector3(c*dx-sn*dz,anchor.y-selected.y+(selected.kind==='ferry'?1.62:.85),sn*dx+c*dz);
          root.updateWorldMatrix(true,false);camera.position.copy(root.localToWorld(eye));
        }else camera.position.set(own.x,own.y+1.6,own.z);
      }
      else{
        const eye:T.Vector3=ctl==='truck'?new T.Vector3(.52,3.08,-1.66):ctl==='boat'?new T.Vector3(.38,1.40,-.38):ctl==='ferry'?new T.Vector3(-2.12,2.78,-13.45):ctl==='ship'?new T.Vector3(0,7.25,-11.5):ctl==='heli'?new T.Vector3(.62,3.12,-1.4):new T.Vector3(0,1.62,0);
        const root=ctl==='heli'&&heliRig?heliRig.body:vehicle;
        root.updateWorldMatrix(true,false);camera.position.copy(root.localToWorld(eye));
      }
      const lookHeading=heading+yaw;
      camera.position.x-=Math.sin(lookHeading)*.14;camera.position.z-=Math.cos(lookHeading)*.14;
      camera.lookAt(camera.position.x-Math.sin(lookHeading)*20,camera.position.y-Math.sin(pitch)*12,camera.position.z-Math.cos(lookHeading)*20);
    }
    camera.position.x += (gentle.checked?0:shake*graphics.cameraShake) * Math.sin(clock * 67);
    camera.position.y += (gentle.checked?0:shake*graphics.cameraShake) * 0.5 * Math.cos(clock * 54);
    if(graphics.cameraMode!=='Operator')camera.position.y = Math.max(camera.position.y, floorAt(camera.position.x, camera.position.z, clock));
    atmo?.update(camera, clock);
    landscape.wind(clock,rainfall);
    water.follow(camera.position.x, camera.position.z);
    // Use actual trolley/hoist velocity and sling tension for both bearing sound and motor feedback.
    const hoist = inp.operating ? cr.vy : 0,
      trolley = inp.operating ? cr.vz : 0;
    const tension = inp.operating && cr.lift ? cr.tension : 0;
    audio?.winch(hoist, trolley, tension);
    if (pad.active && !gentle.checked) {
      const moving = Math.min(1, Math.abs(speed) / (land ? 23 : 14));
      let bass = 0,
        texture = 0;
      if (inp.operating) {
        bass = Math.min(1, Math.abs(hoist)) * (0.14 + 0.2 * tension);
        texture = (Math.abs(trolley) * 0.1 + Math.abs(hoist) * 0.08) * (0.8 + 0.2 * Math.sin(clock * 23));
      } else if (land) {
        // Rolling texture starts above 15 km/h. Pressing the accelerator at rest produces no buzz.
        const rolling = T.MathUtils.smoothstep(Math.abs(speed), 15 / 3.6, 22);
        bass = rolling * 0.025;
        const ruts = stage<=1 && muddy(x,z);
        texture = ruts ? T.MathUtils.smoothstep(Math.abs(speed),.6,13)*(.32+.26*Math.sin(z*.87)**2) : rolling*.035;
      } else if (boatMode || ctl === 'ferry' || ctl === 'ship') {
        const wave = Math.abs(sampleWaterHeight(x, z, clock) - sampleWaterHeight(x, z, clock - 0.1)) * 12;
        bass = moving * (0.08 + 0.33 * wave);
        texture = 0.09 * Math.abs(inp.throttle) + moving * wave * 0.17;
      }
      pad.feedback.update(bass, texture, now);
    }
    // Mix the closest road vehicle by distance rather than playing traffic everywhere.
    let pass = 0, trafficSpeed = 0, trafficPan = 0;
    for (const other of traffic) {
      const proximity = Math.max(0, 1 - Math.hypot(x-other.g.position.x,z-other.z)/65);
      if (proximity > pass) {
        pass = proximity;
        trafficSpeed = other.v;
        const right = camera.matrixWorld.elements;
        trafficPan = T.MathUtils.clamp(((other.g.position.x - x) * right[0] + (other.z - z) * right[2]) / 12, -1, 1);
      }
    }
    audio?.update(
      land ? 0 : ctl === 'ferry' || ctl === 'ship' ? 2 : walk || ctl === 'heli' ? 3 : 4,
      speed,
      inp.throttle,
      Math.max(0, 1 - Math.min(Math.hypot(x + 19, z - 54), Math.hypot(x - 146, z + 7),Math.hypot(x+153,z+349)+(S.sheltered.includes(0)?95:0),Math.hypot(x-510,z+210)) / 125),
      pass*pass, trafficSpeed, trafficPan, .108*x+.078*z-1.08*clock+.4, exposure(x,z),rainfall,!voice.player.paused,
    );
    const sd = atmo ? atmo.sunDirection : new T.Vector3(0.5, 0.7, 0.4);
    sun.position.set(x + sd.x * 70, Math.max(24, sd.y * 70), z + sd.z * 70);
    sun.target.position.set(x, 0, z);
    // ---- HUD -------------------------------------------------------------------------------------------------
    const left = Math.max(0, Math.ceil(level.seconds - elapsed));
    txt('clock', Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'));
    txt(
      'seats',
      stage === 5 ? slotsUsed() + ' / 4' : (loadMass() + (trailerRig ? 1.2 : 0)).toFixed(1) + ' t',
    );
    txt('c1l', 'Rescued');
    txt('capacityLabel', stage === 5 ? 'Seats' : 'Payload');
    txt('rescued', S.sheltered.length + ' / ' + needPeople);
    txt('kmh', String(Math.round(Math.abs(speed) * 3.6)));
    el('bar').style.setProperty(
      '--p',
      String(
        Math.min(
          100,
          (Math.abs(speed) /
            (walk ? 4 : land ? TS.max[fleetTruck] : ctl === 'ferry' ? 10.8 : BS.max[fleetBoat])) *
            100,
        ),
      ),
    );
    txt(
      'phase',
      'LEVEL ' +
        level.id +
        ' · step ' +
        (stage + 1) +
        '/6 · ' +
        (walk
          ? 'ON FOOT'
          : land
            ? tr
              ? 'TRACTOR + TRAILER'
              : 'RELIEF TRUCK'
            : ctl === 'ferry'
              ? 'SUPPLY FERRY'
              : ctl==='ship' ? 'CARGO SHIP' : ctl==='heli' ? 'HELICOPTER' : 'RESCUE BOAT') +
        ' · ' +
        nightLabel(),
    );
    recovery.hidden=!grounded||paused||done;
    let msg = grounded ? t.task+' · Refloat nearby: R / press left stick' : t.task;
    if (stage <= 1 && muddy(x,z)) msg = 'Wet ruts · ease off the throttle. ' + msg;
    if (level.bypass && stage <= 1 && z > BYP.min - 120 && z < BYP.max + 250 && !level.closedRoad)
      msg = 'Damaged road ahead (potholes). The bypass is smoother but longer. ' + msg;
    if (level.closedRoad && stage <= 1 && z > BYP.min - 60 && z < BYP.z1 + 120)
      msg = 'Broken pavement ahead. Use the smoother detour or cross slowly. ' + msg;
    txt(
      'task',
      pad.active
        ? msg
            .replace(/\bE\b/g, 'A')
            .replace(/\bSpace\b/gi, ctl === 'heli' ? 'RT' : 'B')
            .replace(/\bShift\b/gi, 'LT')
        : msg,
    );
    let status = ready ? 'Hold E · ' + t.label : block ? block : failMsg || 'Destination · ' + t.label;
    if(immersion>0)status='Truck in floodwater · returning to the last safe road';
    else if(land && transfers.length)status='Loading supplies · securing the truck bed';
    else if (aground)
      status = 'Hull dragging on the shallow bar: your boat sits too deep here. Back out or go around.';
    else if (boatMode && inCurrent(x, z) && !ready)
      status = 'Strong current: you will be pushed downstream even at idle.';
    if (stage === 4 && cr.mode)
      status =
        cr.block ||
        cr.note ||
        (cr.lift ? (cr.tension > 0.6 ? 'Load hanging · sling taut' : 'Sling slack') : 'Hook free · fast travel');
    if (ctl === 'heli' && !ready) status = heliNote || status;
    if (shipAground && ctl === 'ship')
      status = 'Aground: the ship draws too much for the shallows. Back into the marked channel.';
    txt(
      'status',
      pad.active
        ? status
            .replace(/\bE\b/g, 'A')
            .replace(/\bSpace\b/gi, ctl === 'heli' ? 'RT' : 'B')
            .replace(/\bShift\b/gi, 'LT')
        : status,
    );
    el('status').dataset.state=immersion>0 || aground || block ? 'warning' : ready ? 'ready' : transfers.length ? 'loading':'route';
    if(cr.mode && !cr.block) el('status').title='Orbit with mouse or right stick. Scroll to zoom. C / Y changes view.';
    else el('status').removeAttribute('title');
    (el('hold') as HTMLProgressElement).value = inp.operating ? cr.attachT || cr.unhookT : hold / duration;
    const panel: string[] = [];
    if (ctl === 'heli' || heliMode()) {
      const agl = heliAGL();
      panel.push(
        '<b>HELICOPTER</b> ALT <b>' +
          agl.toFixed(0) +
          ' m</b> · SPD <b>' +
          Math.round(speed * 3.6) +
          ' km/h</b> · VSI <b>' +
          (heli.vy >= 0 ? '+' : '') +
          heli.vy.toFixed(1) +
          '</b> · ROTOR <b>' +
          Math.round(heli.rpm * 100) +
          '%</b>',
      );
      panel.push(
        'Aircraft ' +
          heliHealth +
          '%' +
          (heliAGL() > 1 &&
          heliPhase >= 4 &&
          hoverOk(heli, HP.roof.x, HP.roof.z, HP.roof.top, 5.5).ok &&
          heliPhase === 4
            ? ' · <span style="color:#8dffb0">ON THE SPOT</span>'
            : ''),
      );
      if (heliNote) panel.push(heliNote);
    }
    if (ctl === 'ship' || shipMode()) {
      const tr = shipTrim();
      panel.push(
        '<b>CARGO SHIP</b> trim ' +
          tr.toFixed(1) +
          ' · ' +
          (Math.abs(tr) <= 1.5 ? 'level' : 'list!') +
          ' · channel ' +
          (shipAground
            ? '<span style="color:#ff8a6a">AGROUND, back into the buoys</span>'
            : Math.round(channelDist(x, z)) + ' m off axis'),
      );
    }
    if (land && stage <= 1 && muddy(x, z)) panel.push('<b>MUD</b> · Reduced grip');
    if (stage <= 1) {
      panel.push(
        '<b>Load</b> ' +
          (loadMass() + (trailerRig ? 1.2 : 0)).toFixed(1) +
          ' t' +
          (loadMass() > 0 ? ' · slower to accelerate, longer to stop' : ''),
      );
      if (level.bypass || potholes.length) panel.push('Cargo condition <b>' + Math.round(S.cargo) + '%</b>');
    }
    if (tr && (stage === 1 || stage === 3)) {
      const f = foldAngle(heading, tr);
      panel.push(
        'Trailer angle <b>' +
          (Math.abs(f) * 57.3).toFixed(0) +
          '°</b> ' +
          (Math.abs(f) > 1.05 ? '<span style="color:#ff8a6a">JACK-KNIFE RISK</span>' : ''),
      );
    }
    if (stage === 4 && cr.mode) {
      const c = nearestHookable(),
        it = cr.lift;
      panel.push(
        pad.active
          ? '<b>CRANE</b> LS move · A hook · X leave · Y view'
          : '<b>CRANE</b> W/S hoist · A/D trolley · E hook · Q leave · C view',
      );
      panel.push(
        'Trolley <b>' +
          (-cr.tz).toFixed(1) +
          ' m</b> north · Hook <b>' +
          cr.hy.toFixed(1) +
          ' m</b>' +
          (it ? ' · ' + it.label + ' · tension ' + Math.round(cr.tension * 100) + '%' : ''),
      );
      if (!it && c)
        panel.push(
          'Nearest: ' +
            c.it.label +
            ' · offset ' +
            Math.hypot(c.dx, c.dz).toFixed(1) +
            ' m · hook ' +
            c.dy.toFixed(1) +
            ' m above the eye',
        );
      if (it) {
        const offset = t.z - cr.tz;
        panel.push(
          Math.abs(offset) > 1.1
            ? 'Landing point · ' + Math.abs(offset).toFixed(1) + ' m ' + (offset < 0 ? 'north' : 'south')
            : 'Aligned · lower onto the deck, then release',
        );
      }
    }
    if (stage === 5) {
      const bits: string[] = ['Places <b>' + slotsUsed() + ' / 4</b>'];
      if (aboardCrates())
        bits.push(
          'crates ' +
            Object.entries(S.onBoat)
              .filter((e) => e[1])
              .map((e) => e[1] + ' ' + e[0])
              .join(', '),
        );
      panel.push(bits.join(' · '));
      if (S.aboard.includes(2)) panel.push('Patient comfort <b>' + Math.round(S.comfort) + '%</b>');
      panel.push(
        'Hull <b>' +
          hull +
          '%</b>' +
          (hull < 25 ? ' · <span style="color:#ff8a6a">engine failing</span>' : ''),
      );
      if (level.id === 2)
        panel.push(
          'Delivered: lifejackets ' +
            (S.delivered.lifejackets || 0) +
            '/2 · food ' +
            (S.delivered.food || 0) +
            '/2' +
            (stock('lifejackets') + stock('food')
              ? ' · on quay ' + (stock('lifejackets') + stock('food'))
              : ''),
        );
    }
    html('panel', panel.join('<br>'));
    const dd =
      stage === 5 && activeObjs().length > 1
        ? activeObjs()
            .map((o) => o.label.split(' · ')[0] + ' ' + Math.round(d2(o.x, o.z)) + ' m')
            .join(' · ')
        : t.label + ' · ' + Math.round(d2(t.x, t.z)) + ' m';
    if(now>=nextMapUpdate){map(x,z,t,clock);nextMapUpdate=now+100;}
    if(stage===5 && ctl==='ship'){
      txt('distance','Outer anchorage · '+cargoKilometresLeft(x,z).toFixed(2)+' km');
    } else if(stage===5 && ctl==='boat' && chartRoute.length){
      const remaining=chartRoute.reduce((sum,p,i)=> i ? sum+Math.hypot(p[0]-chartRoute[i-1][0],p[1]-chartRoute[i-1][1]) : sum,0);
      txt('distance',t.label.split(' · ')[0]+' · '+Math.round(remaining)+' m');
    } else txt('distance', dd);
    if (mp?.view) {
      replicatedPlayers?.setLocalFirstPerson(graphics.cameraMode==='Operator'&&!cr.mode);
      replicatedPlayers?.update(mp.view,camera,dt,clock);coopHUD?.update(mp.view,now);
    }
    updatePresentationArt(dt);
    if(audio&&!muted){
      audio.weather(environmentSample.rain,Math.hypot(environmentSample.windX,environmentSample.windZ),environmentSample.lightning);
      audio.footsteps(ctl==='foot'&&!paused?Math.hypot(speed,lat):0,stage===2?'deck':environmentSample.wetness>.45?'mud':'road');
      if(mp?.view){
        const direction=camera.getWorldDirection(tmpV);
        audio.spatial({x:camera.position.x,y:camera.position.y,z:camera.position.z,heading:Math.atan2(-direction.x,-direction.z)},Object.values(mp.view.vehicles).map(v=>({id:v.id,kind:v.kind,x:v.x,y:v.y,z:v.z,speed:v.speed,throttle:v.throttle,rpm:v.dynamics.rpm,active:v.active&&!v.parentId&&!!v.owner})),ctl==='foot'?undefined:ctl);
      }
    }
    if(now>=nextInstruments){
      nextInstruments=now+500;
      weatherPanel.hidden=!started||!!garage&&!garage.hidden;
      const condition=environmentSample.rain>.58?'Monsoon rain':environmentSample.rain>.22?'Rain showers':environmentSample.cloud>.6?'Overcast':environmentSample.cloud>.3?'Cloudy':'River daylight';
      weatherPanel.querySelector('strong')!.textContent=condition;
      const lines=weatherPanel.querySelectorAll('span');
      lines[0].textContent=`Wind ${(Math.hypot(environmentSample.windX,environmentSample.windZ)*3.6).toFixed(0)} km/h · road ${environmentSample.wetness>.4?'wet':environmentSample.wetness>.15?'damp':'dry'}`;
      const dynamics=mp?.latest?.vehicles[ctl]?.dynamics;
      lines[1].textContent=dynamics?`${(dynamics.massKg/1000).toFixed(1)} t · ${Math.round(dynamics.traction*100)}% grip`: `Water ${Math.round(environmentSample.waveHeight*100)} cm · ${environmentSample.hour.toFixed(1)} h`;
      if(graphics.performance){
        const network=mp?.diagnostics;
        performancePanel.textContent=formatPerformance(presentation.measure())+(network&&multiplayer
          ? `\nNetwork ${multiplayer.latency} ms RTT · jitter ${network.jitterMs.toFixed(0)} ms\nBuffer ${network.delayMs.toFixed(0)} ms · update age ${network.snapshotAgeMs.toFixed(0)} ms\nCorrection ${network.reconciliationErrorM.toFixed(2)} m${network.stale?' · waiting for server':''}`
          : '');
      }
    }
    if (dbgCam) { camera.position.set(...dbgCam.p); camera.lookAt(...dbgCam.l); }
    const drew= presentation.render(dt,now,true);
    // reverse camera inset while reversing a trailer or lining up the bay
    const showRev =
      !!tr &&
      land &&
      trailerRig!.root.parent === scene &&
      (speed < -0.05 || (stage === 3 && dockPhase >= (level.id === 6 ? 2 : 1) && d2(DOCK.bay.cx, -83) < 45));
    el('rev').hidden = !showRev;
    if (drew && showRev && tr) {
      const r = el('rev').getBoundingClientRect(),
        yy = trailerRig!.root.position.y;
      revCam.position.set(tr.ax - tr.ux * 4.7, yy + 2.7, tr.az - tr.uz * 4.7);
      revCam.lookAt(tr.ax - tr.ux * 24, yy + 0.9, tr.az - tr.uz * 24);
      renderer.setScissorTest(true);
      renderer.setViewport(r.left, op.clientHeight - r.bottom, r.width, r.height);
      renderer.setScissor(r.left, op.clientHeight - r.bottom, r.width, r.height);
      renderer.clearDepth();
      renderer.render(scene, revCam);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, op.clientWidth, op.clientHeight);
      presentation.recordDraws();
    }
    if (!walk && stage <= 1 && hold >= duration) {
    }
    if (!multiplayer && hold >= duration) {
      keys.delete('KeyE');
      padInteract = false;
      hold = 0;
      onComplete();
    }
    if(drew&&active&&adaptiveBudget.sample(graphics,frameSeconds*1000,performance.now()-frameStart,presentation.latestGpuMs))budgetChangePending=true;
  }
  setLook((mission===1 && S.aboard.length>0) || mission === 6 || level.look === 'dusk' ? 'dusk' : 'day');
  if (!multiplayer && new URLSearchParams(location.search).has('debug'))
    (window as any).__flood = {
      get: () => ({
        immersion, splashContact:fall.wet, slapCount,
        stage,
        ctl,
        heading,
        speed,
        lat,
        x: vehicle.position.x,
        z: vehicle.position.z,
        y: vehicle.position.y,
        elapsed,
        hull,
        gate: channelGate,
        dockPhase,
        released: S.released,
        afloat: S.boatAfloat,
        S: JSON.parse(JSON.stringify(S)),
        cr: {
          tz: cr.tz,
          hy: cr.hy,
          lift: cr.lift?.id || null,
          mode: cr.mode,
          tension: cr.tension,
          block: cr.block,
          note: cr.note,
        },
        tr: tr ? { ax: tr.ax, az: tr.az, fold: foldAngle(heading, tr) } : null,
        truck: { x: truck.position.x, z: truck.position.z },
        items: items.map((i) => ({ id: i.id, loc: itemLoc.get(i.id) })),
        objs: objs.map((o) => ({ id: o.id, done: o.done(), avail: o.avail() })),
        done,
        cam: [camera.position.x, camera.position.y, camera.position.z],
        level: mission,
      }),
      deploy: () => (el('deploy') as HTMLElement).click(),
      toGarage: () => (document.getElementById('toGarage') as HTMLElement)?.click(),
      tp: (x: number, z: number) => {
        vehicle.position.x = x;
        vehicle.position.z = z;
      },
      goto: (n: number) => {
        stage = 0;
        for (let k = 0; k < n; k++) {
          if (k === 3) {
            if (tr) placeTruck(DOCK.bay.cx, -70, Math.PI);
            else placeTruck(DOCK.bay.cx, -83, 0);
          }
          advance(true);
          if (k === 2) {
            ferry.updateMatrixWorld(true);
            scene.attach(truck);
            if (trailerRig) scene.attach(trailerRig.root);
            heading = DOCK.heading;
          }
        }
      },
      placeTruck: (x: number, z: number, h: number) => placeTruck(x, z, h),
      boardTruck: () => boardTruck(),
      press: (c: string) => keys.add(c),
      release: (c: string) => keys.delete(c),
      look: (n: LookName) => setLook(n),
      freeze: (b: boolean) => {
        paused = b;
      },
      sim: (sec: number, k: { throttle?: number; turn?: number; space?: boolean }, fps = 60) => {
        Object.assign(inp, { throttle: 0, turn: 0, space: false, operating: false }, k);
        let a = 0,
          tt = 0;
        const dt = 1 / fps;
        while (tt < sec) {
          tt += dt;
          a += dt;
          clock += dt;
          while (a >= FIX) {
            step(FIX);
            a -= FIX;
          }
        }
        const q = vehicle.position;
        return { x: q.x, z: q.z, speed, lat, heading, fold: tr ? foldAngle(heading, tr) : 0 };
      },
      setHeading: (h: number) => {
        heading = h;
      },
      setSpeed: (v: number) => {
        speed = v;
      },
      craneTick: (sec: number, k: string[]) => {
        keys.clear();
        k.forEach((c) => keys.add(c));
        const n = Math.round(sec * 30);
        for (let i = 0; i < n; i++) {
          craneTick(1 / 30);
        }
        keys.clear();
      },
      craneSet: (tz: number, hy: number) => {
        cr.tz = tz;
        cr.hy = hy;
        cr.vz = cr.vy = 0;
      },
      enterCrane: () => {
        cr.mode = true;
      },
      itemPos: (id: string) => {
        const it = items.find((i) => i.id === id);
        if (!it) return null;
        const q = itemPos(it);
        return [q.x, q.y, q.z];
      },
      heliGet: () => ({
        phase: heliPhase,
        x: heli.x,
        y: heli.y,
        z: heli.z,
        rpm: heli.rpm,
        agl: heliAGL(),
        health: heliHealth,
        winch: winchT,
        hover: hoverT,
        note: heliNote,
        vy: heli.vy,
        sp: Math.hypot(heli.vx, heli.vz),
        onGround: heli.onGround,
      }),
      heliSim: (sec: number, k: { fwd?: number; yaw?: number; climb?: number }) => {
        Object.assign(heliInp, { fwd: 0, yaw: 0, climb: 0 }, k);
        for (let i = 0; i < Math.round(sec / FIX); i++) heliStep(FIX);
        return { x: heli.x, y: heli.y, z: heli.z };
      },
      heliSet: (x: number, y: number, z: number, yawv = 0) => {
        heli.x = x;
        heli.y = y;
        heli.z = z;
        heli.yaw = yawv;
        heli.vx = heli.vy = heli.vz = 0;
      },
      heliEngine: () => {
        heli.engine = true;
        heli.rpm = 1;
      },
      shipGet: () => ({
        phase: shipPhase,
        trim: shipTrim(),
        slots: S.shipSlots,
        onShip: S.boatOnShip,
        x: shipRig?.root.position.x,
        z: shipRig?.root.position.z,
        ch: channelDist(vehicle.position.x, vehicle.position.z),
        aground: shipAground,
      }),
      shipTp: (x: number, z: number) => {
        vehicle.position.x = x;
        vehicle.position.z = z;
      },
      camTo: (p: [number, number, number], l: [number, number, number]) => { dbgCam = { p, l }; },
      camOff: () => { dbgCam = null; },
      snapCam: () => {
        snapCam = true;
      },
      save: () => saveCkpt(),
      objs: () => objs.map((o) => ({ id: o.id, x: o.x, z: o.z })),
      act: (id: string) => {
        const o = objs.find((q) => q.id === id);
        if (o) {
          o.act();
          if (objDone()) finishLevel();
        }
      },
      crane: cr,
      S,
    };
  scheduleFrame();
}
