/**
 * Controls the village scene behind the React interface. It connects input, boat physics, survivors, camera, rendering and state snapshots.
 * Referenced by: App.tsx.
 */
import { Controller } from '../controller';
import { selectedBoatIndex } from '../world/fleet';
import { dispatchGear } from '../dispatchGear';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { soundEngine } from '../audio/soundEngine';
import { BoatController, BoatInputState } from '../simulation/boatController';
import { CameraController } from '../simulation/cameraController';
import { NpcRescueManager } from '../simulation/npcSystem';
import {
  CameraMode,
  CheckpointData,
  GraphicsLabMetrics,
  HudSnapshot,
  MissionDefinition,
  MissionScoreBreakdown,
  QualityPreset,
  ScreenMode,
} from '../types/game';
import {
  BAMBOO_WALKWAYS,
  BOAT_CAPACITY,
  BOAT_RADIUS,
  BREAKABLE_PROPS,
  CANAL_BRIDGE_CONFIG,
  DEBRIS_ITEMS,
  MEDICAL_DEPOT_CONFIG,
  SHELTER_CONFIG,
  SpatialHashGrid,
  VEGETATION_PLACEMENTS,
  VILLAGE_HOUSES,
  WATER_HYACINTH_PATCHES,
  WORLD_HALF_EXTENT,
  buildWorldColliders,
} from '../world/mapData';
import { MISSIONS } from '../world/missions';
import {
  ActiveBreakablePropVisual,
  ActiveDebrisVisual,
  ActiveHyacinthVisual,
  applyLoadedPbrMaterialsToScene,
  createBambooWeaveTexture,
  createCanalBridgeMesh,
  createContactShadowTexture,
  createCorrugatedTinTexture,
  createLandIslandsGroup,
  createMedicalDepotMesh,
  createPlasterWallTexture,
  createRescueBoatMesh,
  createSchoolShelterMesh,
  createTinHouseMesh,
  createTropicalVegetationGroup,
  createVillagePropsGroup,
  populateBundledGltfFerns,
  populateBundledGltfShrubs,
} from './proceduralAssets';
import { AssetLoadingProgress, LoadedPbrMaterialMaps, loadBundledGameAssets, disposeBundledGameAssets } from './assetPipeline';
import { FloodWaterSurface, WakeParticlePool, sampleWaterHeight } from './waterAndEffects';

export interface SceneCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onLabUpdate: (metrics: GraphicsLabMetrics) => void;
  onMissionEnd: (breakdown: MissionScoreBreakdown) => void;
  onCheckpointSaved: (checkpoint: CheckpointData) => void;
  onTutorialComplete: () => void;
  onAssetProgress?: (progress: AssetLoadingProgress) => void;
}

export class FloodRescueSceneManager {
  private container: HTMLElement;
  private gamepad = new Controller();
  private usingPad = false;
  private orbitYaw = 0;
  private orbitPitch = 0.3;
  private impactRoll = 0;
  private lockMouse = () => {
    if (this.screenMode === 'playing') this.renderer.domElement.requestPointerLock?.()?.catch(() => {});
  };
  private mouseLook = (e: MouseEvent) => {
    if (document.pointerLockElement === this.renderer.domElement) {
      this.orbitYaw -= e.movementX * 0.003;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + e.movementY * 0.003, -0.1, 1.25);
    }
  };
  private callbacks: SceneCallbacks;

  public renderer!: THREE.WebGLRenderer;
  public scene!: THREE.Scene;
  public cameraController!: CameraController;
  public boatController = new BoatController(selectedBoatIndex(localStorage.getItem('rescue_boat_model')));
  public npcManager!: NpcRescueManager;

  private waterSurface!: FloodWaterSurface;
  private wakePool!: WakeParticlePool;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;

  private boatGroup!: THREE.Group;
  private boatPropeller!: THREE.Object3D;
  private boatSteeringWheel!: THREE.Object3D;
  private boatCargoCrate!: THREE.Group;
  private boatSeatAnchors: THREE.Vector3[] = [];
  private shelterSafeSlots: THREE.Vector3[] = [];
  private shelterDockRing!: THREE.Mesh;

  private medicalDepotGroup!: THREE.Group;
  private medicalCrateOnDock!: THREE.Group;
  private medicalDockRing!: THREE.Mesh;
  private bridgeBlockadeGroup!: THREE.Group;

  private propsContainer = new THREE.Group();
  private fallingSaplings = new Map<string, { angle: number; direction: number }>();
  private vegetationGroup!: THREE.Group;
  private gltfFloraGroup = new THREE.Group();
  private debrisVisuals: ActiveDebrisVisual[] = [];
  private breakableVisuals: ActiveBreakablePropVisual[] = [];
  private hyacinthVisuals: ActiveHyacinthVisual[] = [];
  private currentStreakGroup: THREE.Group | null = null;
  private loadedAssets: LoadedPbrMaterialMaps | null = null;
  private fallbackEnvironment:THREE.WebGLRenderTarget|null=null;

  // Graphics Lab Educational Helpers
  private colliderDebugGroup = new THREE.Group();
  private worldAxesHelper!: THREE.AxesHelper;
  private boatAxesHelper!: THREE.AxesHelper;
  private boatColliderRing!: THREE.Mesh;

  public showColliders = false;
  public showWireframe = false;
  public showAxes = false;
  public freezeWater = false;

  // Quality & Performance
  public qualityPreset: QualityPreset = 'Auto';
  public effectiveQuality: 'Low' | 'Medium' | 'High' = 'Medium';
  public reducedMotion = false;
  public isSoftwareGl = false;
  private autoQualitySampleTimer = 0;
  private autoQualityFrameAccum = 0;
  private autoQualityFrames = 0;

  // Simulation Loop State
  private frameId = 0;
  private isDisposed = false;
  private lastTimestamp = 0;
  private physicsAccumulator = 0;
  private elapsedTime = 0;
  private hudEmitTimer = 0;
  private labEmitTimer = 0;

  // Gameplay State
  public screenMode: ScreenMode = 'menu';
  public currentMission: MissionDefinition = MISSIONS[0];
  public timeRemainingSec = 250;
  public recoveriesUsed = 0;
  public tutorialStep = 0;
  public bridgeBlocked = false;
  private bridgeAlertTimer = 0;
  private statusAlertMessage = '';
  private statusAlertTimer = 0;

  // Input State
  public input: BoatInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    analogSteer: 0,
    analogThrottle: 0,
  };
  private colliderGrid: SpatialHashGrid = buildWorldColliders([], false);

  // FPS Tracking
  private fpsFrameCount = 0;
  private fpsAccumTime = 0;
  private currentFps = 60;
  private currentFrameMs = 16.6;

  constructor(
    container: HTMLElement,
    callbacks: SceneCallbacks,
    initialQuality: QualityPreset,
    reducedMotion: boolean,
    tutorialCompleted: boolean,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.qualityPreset = initialQuality;
    this.reducedMotion = reducedMotion;
    this.tutorialStep = tutorialCompleted ? 5 : 0;

    this.initRendererAndScene();
    this.buildStaticVillageWorld();
    this.loadMission(MISSIONS[0], 'menu');
    this.attachEvents();
    this.startLoop();
    this.initBundledAssetsAsync();
  }

  private initBundledAssetsAsync(): void {
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);
    loadBundledGameAssets(this.renderer, maxAniso, (progress) => {
      this.callbacks.onAssetProgress?.(progress);
    },()=>this.isDisposed)
      .then((assets) => {
        if (this.isDisposed){disposeBundledGameAssets(assets);return;}
        this.loadedAssets = assets;

        // 1. Apply 1K Sky HDRI Environment Map for realistic water & metal reflections
        if (assets.skyEnvMap) {
          this.scene.environment = assets.skyEnvMap;
          this.fallbackEnvironment?.dispose();this.fallbackEnvironment=null;
          this.applyLightingPreset(this.blueHour ? 'golden_hour' : this.currentMission.lightingPreset);
        }

        // 2. Apply Real Water Normal Map to FloodWaterSurface shader
        if (assets.waterNormals) {
          this.waterSurface.setWaterNormalTexture(
            assets.waterNormals,
            !!this.currentMission.hasActiveCurrents,
          );
        }

        // 3. Apply 1K CC0 PBR Normal, Roughness, and Diffuse maps to roofs, bamboo walls, plaster, wood, bark & concrete
        applyLoadedPbrMaterialsToScene(this.scene, assets);

        // 4. Populate CC0 glTF 3D Botanical Fern & Shrub Models on island banks & porches
        this.gltfFloraGroup.clear();
        if (assets.fernModelTemplate) {
          populateBundledGltfFerns(assets.fernModelTemplate, this.gltfFloraGroup);
        }
        if (assets.shrubModelTemplate) {
          populateBundledGltfShrubs(assets.shrubModelTemplate, this.gltfFloraGroup);
        }

        this.emitLabMetrics();
      })
      .catch(() => {
        // Fallback procedural materials are already active
      });
  }

  private initRendererAndScene(): void {
    this.isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.effectiveQuality =
      this.qualityPreset === 'Auto' ? (this.isSoftwareGl ? 'Low' : 'Medium') : this.qualityPreset === 'Ultra' || this.qualityPreset === 'Cinematic' ? 'High' : this.qualityPreset;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.effectiveQuality !== 'Low',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    this.renderer.setSize(
      this.container.clientWidth || window.innerWidth,
      this.container.clientHeight || window.innerHeight,
    );
    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88c9e4);
    this.scene.fog = new THREE.FogExp2(0x88c9e4, 0.0034);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnvironment=new RoomEnvironment();
    this.fallbackEnvironment=pmremGenerator.fromScene(roomEnvironment,0.04);
    this.scene.environment=this.fallbackEnvironment.texture;
    roomEnvironment.dispose();
    this.scene.environmentIntensity = 0.55;
    pmremGenerator.dispose();

    const aspect =
      (this.container.clientWidth || window.innerWidth) /
      Math.max(1, this.container.clientHeight || window.innerHeight);
    this.cameraController = new CameraController(aspect);

    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e3a2f, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 2.05);
    this.sunLight.position.set(60, 82, 55);
    const d = 125;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    this.applyQualitySettings(this.effectiveQuality);
  }

  private buildStaticVillageWorld(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const tinTex = createCorrugatedTinTexture(maxAniso);
    const bambooTex = createBambooWeaveTexture(maxAniso);
    const plasterTex = createPlasterWallTexture(maxAniso);
    const contactShadowTex = createContactShadowTexture();

    // 1. Floodwater Surface with GLSL Vertex Wave Displacement
    this.waterSurface = new FloodWaterSurface(this.effectiveQuality);
    this.scene.add(this.waterSurface.mesh, this.waterSurface.reflection);

    // 2. Pooled Wake & Splash Particle System
    this.wakePool = new WakeParticlePool(150);
    this.scene.add(this.wakePool.instancedMesh);

    // 3. Raised Earthen Islands & Banks
    this.scene.add(createLandIslandsGroup());

    // 4. Elevated School Shelter ("SCHOOL (SHELTER)")
    const shelter = createSchoolShelterMesh(maxAniso, tinTex, contactShadowTex);
    this.scene.add(shelter.root);
    this.shelterDockRing = shelter.dockBeaconRing;
    this.shelterSafeSlots = shelter.safeVillagerSlots;

    // 5. Flooded Bazar Medical Clinic Depot
    const medDepot = createMedicalDepotMesh(tinTex);
    this.medicalDepotGroup = medDepot.root;
    this.medicalDockRing = medDepot.dockRing;
    this.medicalCrateOnDock = medDepot.supplyCrateOnDock;
    this.scene.add(this.medicalDepotGroup);

    // 6. Kaliganj Canal Bridge (North-West Sector)
    const bridge = createCanalBridgeMesh();
    this.bridgeBlockadeGroup = bridge.blockadeGroup;
    this.scene.add(bridge.root);

    // 7. All Stilted Bangladeshi Village Houses
    for (const h of VILLAGE_HOUSES) {
      const houseMesh = createTinHouseMesh(h, tinTex, bambooTex, plasterTex, contactShadowTex);
      this.scene.add(houseMesh);
    }

    // 8. Lush Tropical Vegetation & Bundled glTF Botanical Flora Container
    this.vegetationGroup = createTropicalVegetationGroup(VEGETATION_PLACEMENTS);
    this.scene.add(this.vegetationGroup);
    this.scene.add(this.gltfFloraGroup);

    // 9. Natural Shoreline Perimeter Embankments
    this.buildNaturalShorelinePerimeter();

    // 10. Dynamic Mission Props Container
    this.scene.add(this.propsContainer);

    // 11. Rebuilt Hero Orange Rescue Motorboat
    const boatBuilt = createRescueBoatMesh();
    this.boatGroup = boatBuilt.root;
    const model = localStorage.getItem('rescue_boat_model');
    if (model === '2') {
      for (const side of [-1, 1]) {
        const tube = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.235, 3.55, 5, 16),
          new THREE.MeshStandardMaterial({ color: 0x252729 }),
        );
        tube.rotation.x = Math.PI / 2;
        tube.position.set(side * 1.17, 0.62, -0.08);
        this.boatGroup.add(tube);
      }
    } else if (model === '1') {
      const cover = new THREE.Mesh(
        new THREE.BoxGeometry(2.12, 0.13, 2.14),
        new THREE.MeshStandardMaterial({ color: 0x197b85 }),
      );
      cover.position.set(0, 2.07, -0.52);
      this.boatGroup.add(cover);
      for (const side of [-1, 1])
        for (const z of [0.3, -1.3]) {
          const bar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.04, 0.04, 1.28, 8),
            new THREE.MeshStandardMaterial({ color: 0xbbc6c3 }),
          );
          bar.position.set(side * 0.92, 1.42, z);
          this.boatGroup.add(bar);
        }
    }
    this.boatPropeller = boatBuilt.propeller;
    this.boatSteeringWheel = boatBuilt.steeringWheel;
    this.boatCargoCrate = boatBuilt.cargoCrateMesh;
    this.boatSeatAnchors = boatBuilt.seatAnchors;
    this.scene.add(this.boatGroup);

    // 12. NPC Rescue System Container
    this.npcManager = new NpcRescueManager(this.scene);

    // 13. Graphics Lab Educational Helpers
    this.worldAxesHelper = new THREE.AxesHelper(14);
    this.worldAxesHelper.position.set(0, 0.5, 0);
    this.worldAxesHelper.visible = false;
    this.scene.add(this.worldAxesHelper);

    this.boatAxesHelper = new THREE.AxesHelper(4.5);
    this.boatAxesHelper.position.set(0, 1.5, 0);
    this.boatAxesHelper.visible = false;
    this.boatGroup.add(this.boatAxesHelper);

    const boatColGeo = new THREE.CylinderGeometry(BOAT_RADIUS, BOAT_RADIUS, 1.6, 18, 1, true);
    this.boatColliderRing = new THREE.Mesh(
      boatColGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00ffff,
        wireframe: true,
      }),
    );
    this.boatColliderRing.position.y = 0.8;
    this.boatColliderRing.visible = false;
    this.boatGroup.add(this.boatColliderRing);

    this.colliderDebugGroup.visible = false;
    this.scene.add(this.colliderDebugGroup);
  }

  private buildNaturalShorelinePerimeter(): void {
    const bankMat = new THREE.MeshStandardMaterial({
      color: 0x2d4c2b,
      roughness: 0.92,
    });
    const buoyMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.4,
    });

    const bankPositions = [
      [0, -214, 460, 32],
      [0, 214, 460, 32],
      [-214, 0, 32, 460],
      [214, 0, 32, 460],
    ];
    for (const [bx, bz, bw, bd] of bankPositions) {
      const mound = new THREE.Mesh(new THREE.BoxGeometry(bw, 3.2, bd), bankMat);
      mound.position.set(bx, 0.4, bz);
      this.scene.add(mound);
    }

    const buoyGeo = new THREE.ConeGeometry(0.65, 1.6, 8);
    for (let c = -180; c <= 180; c += 60) {
      for (const [bx, bz] of [
        [c, -WORLD_HALF_EXTENT],
        [c, WORLD_HALF_EXTENT],
        [-WORLD_HALF_EXTENT, c],
        [WORLD_HALF_EXTENT, c],
      ]) {
        const b = new THREE.Mesh(buoyGeo, buoyMat);
        b.position.set(bx, 0.7, bz);
        this.scene.add(b);
      }
    }
  }

  private rebuildColliderDebugVisuals(): void {
    this.colliderDebugGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry?.dispose();
      }
    });
    this.colliderDebugGroup.clear();

    const aabbMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      wireframe: true,
    });
    const circleMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      wireframe: true,
    });

    for (const box of this.colliderGrid.allAABBs) {
      const w = box.maxX - box.minX;
      const d = box.maxZ - box.minZ;
      const h = box.type === 'shelter' ? 8 : 4.5;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), aabbMat);
      m.position.set((box.minX + box.maxX) * 0.5, h * 0.5, (box.minZ + box.maxZ) * 0.5);
      this.colliderDebugGroup.add(m);
    }

    for (const c of this.colliderGrid.allCircles) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(c.radius, c.radius, 2.5, 12, 1, true), circleMat);
      m.position.set(c.x, 1.25, c.z);
      this.colliderDebugGroup.add(m);
    }
  }

  public loadMission(
    mission: MissionDefinition,
    targetScreenMode: ScreenMode,
    checkpoint?: CheckpointData | null,
  ): void {
    this.currentMission = mission;
    const previousKit = this.boatGroup.getObjectByName('dispatchKit');
    if (previousKit) this.boatGroup.remove(previousKit);
    const kit = dispatchGear(mission.id + 1);
    kit.name = 'dispatchKit';
    kit.position.set(0.65, 0.37, 1.54);
    this.boatGroup.add(kit);
    this.screenMode = targetScreenMode;
    this.physicsAccumulator = 0;
    this.statusAlertMessage = '';
    this.statusAlertTimer = 0;
    this.bridgeAlertTimer = 0;

    this.bridgeBlocked = !!(checkpoint && checkpoint.missionId === mission.id && checkpoint.bridgeBlocked);
    this.bridgeBlockadeGroup.visible = this.bridgeBlocked;

    // 1. Apply Lighting & Atmosphere Preset
    this.applyLightingPreset(mission.lightingPreset);

    for (const id of this.fallingSaplings.keys()) this.vegetationGroup.userData.saplings.get(id)?.(0, 0);
    this.fallingSaplings.clear();
    // 2. Rebuild Colliders & Mission Props
    this.colliderGrid = buildWorldColliders(mission.extraDebrisIds, this.bridgeBlocked);
    this.rebuildColliderDebugVisuals();

    this.propsContainer.clear();
    const builtProps = createVillagePropsGroup(
      BAMBOO_WALKWAYS,
      DEBRIS_ITEMS,
      mission.extraDebrisIds,
      WATER_HYACINTH_PATCHES,
      !!mission.hasActiveCurrents,
      BREAKABLE_PROPS,
    );
    this.propsContainer.add(builtProps.propsGroup);
    this.debrisVisuals = builtProps.debrisVisuals;
    this.breakableVisuals = builtProps.breakableVisuals;
    this.hyacinthVisuals = builtProps.hyacinthVisuals;
    this.currentStreakGroup = builtProps.currentStreakGroup;
    this.waterSurface.setCurrentFlowMultiplier(mission.hasActiveCurrents ? 1.55 : 1.0);

    if (this.loadedAssets) {
      applyLoadedPbrMaterialsToScene(this.scene, this.loadedAssets);
    }

    // 3. Reset Boat & Particles
    if (checkpoint && checkpoint.missionId === mission.id) {
      this.boatController.reset(checkpoint.boatX, checkpoint.boatZ, checkpoint.boatHeading);
      this.boatController.collisionsCount = checkpoint.collisionsCount;
      this.boatController.hullHealth =
        typeof checkpoint.hullHealth === 'number' ? checkpoint.hullHealth : 100;
      this.timeRemainingSec = checkpoint.timeRemainingSec;
      this.recoveriesUsed = checkpoint.recoveriesUsed;
      this.npcManager.initMission(
        mission,
        this.shelterSafeSlots,
        checkpoint.deliveredNpcIds,
        checkpoint.medicalDeliveredIds || [],
        !!checkpoint.hasMedicalCargo,
      );
    } else {
      this.boatController.reset(mission.boatSpawn.x, mission.boatSpawn.z, mission.boatSpawn.heading);
      this.timeRemainingSec = mission.timeLimitSec;
      this.recoveriesUsed = 0;
      this.npcManager.initMission(mission, this.shelterSafeSlots, [], [], false);
    }

    this.boatCargoCrate.visible = this.npcManager.hasMedicalCargo;
    this.medicalDepotGroup.visible = !!mission.hasMedicalSupplyObjective;

    this.wakePool.reset();
    this.boatController.syncMesh(
      this.boatGroup,
      this.boatPropeller,
      this.boatSteeringWheel,
      0,
      this.freezeWater,
      1.0,
    );
    this.boatGroup.updateMatrixWorld(true);
    this.cameraController.snapToBoat(this.boatController);

    if (this.showWireframe) {
      this.setWireframeMode(true);
    }

    soundEngine.setGameplayActive(targetScreenMode === 'playing');

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraController.getActiveCamera());
    }

    this.emitHudSnapshot();
  }

  private blueHour = false;
  private applyLightingPreset(preset: 'daylight' | 'overcast_noon' | 'golden_hour'): void {
    if (preset === 'daylight') {
      const sky = new THREE.Color(0x95d0e8);
      this.scene.background = sky;
      this.scene.fog = new THREE.FogExp2(0x95d0e8, 0.0036);
      this.sunLight.color.setHex(0xfffbeb);
      this.sunLight.intensity = 2.08;
      this.sunLight.position.set(60, 82, 55);
      this.hemiLight.color.setHex(0xdbeafe);
      this.hemiLight.groundColor.setHex(0x1f3a32);
      this.hemiLight.intensity = 0.9;
    } else if (preset === 'overcast_noon') {
      const sky = new THREE.Color(0x7ca2b5);
      this.scene.background = sky;
      this.scene.fog = new THREE.FogExp2(0x7ca2b5, 0.0052);
      this.sunLight.color.setHex(0xe2e8f0);
      this.sunLight.intensity = 1.68;
      this.sunLight.position.set(-40, 82, 30);
      this.hemiLight.color.setHex(0xcbd5e1);
      this.hemiLight.groundColor.setHex(0x162e2a);
      this.hemiLight.intensity = 0.96;
    } else {
      // Golden Hour Before Nightfall (warm mist & limited visibility)
      const sky = new THREE.Color(0xd98a5b);
      this.scene.background = sky;
      this.scene.fog = new THREE.FogExp2(0xd98a5b, 0.0068);
      this.sunLight.color.setHex(0xffab5e);
      this.sunLight.intensity = 2.15;
      this.sunLight.position.set(-80, 38, -40);
      this.hemiLight.color.setHex(0xfde68a);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = 0.78;
    }
    this.blueHour = preset === 'golden_hour';
    if (this.blueHour) {
      this.scene.fog = new THREE.FogExp2(0x536b8c, 0.0055);
      this.sunLight.color.setHex(0xaabeec);
      this.sunLight.intensity = 0.9;
      this.hemiLight.color.setHex(0xaac3ef);
      this.hemiLight.intensity = 0.68;
    }
    if (this.loadedAssets?.sky) {
      this.scene.background = this.loadedAssets.sky;
      this.scene.backgroundIntensity = this.blueHour ? 0.23 : 0.85;
      this.scene.backgroundRotation.y = 0.78;
    }
    this.scene.environmentIntensity = this.blueHour ? 0.31 : 0.54;
    const reflection = this.waterSurface.reflection.material.uniforms;
    reflection.sunDirection.value.copy(this.sunLight.position).normalize();
    reflection.sunColor.value.setHex(this.blueHour ? 0xb3cbff : 0xffe1ba);
    reflection.waterColor.value.setHex(this.blueHour ? 0x88765d : 0xa49470);
    this.scene.traverse((node) => {
      const mat = (node as THREE.Mesh).material;
      if (mat instanceof THREE.MeshStandardMaterial && mat.name === 'Shelter glass') {
        mat.emissive.setHex(this.blueHour ? 0xffa843 : 0x715239);
        mat.emissiveIntensity = this.blueHour ? 2.6 : 0.24;
      }
    });
  }

  public setQualityPreset(preset: QualityPreset): void {
    this.qualityPreset = preset;
    if (preset !== 'Auto') {
      this.applyQualitySettings(preset === 'Ultra' || preset === 'Cinematic' ? 'High' : preset);
    }
    this.emitHudSnapshot();
  }

  private applyQualitySettings(target: 'Low' | 'Medium' | 'High'): void {
    this.effectiveQuality = target;
    this.waterSurface?.setQuality(target);
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      return;
    }

    if (target === 'Low') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
    } else if (target === 'Medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.85));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    }
  }

  public setScreenMode(mode: ScreenMode): void {
    this.screenMode = mode;
    if (mode !== 'playing') {
      this.clearHeldInputs();
    }
    soundEngine.setGameplayActive(mode === 'playing');
    this.emitHudSnapshot();
  }

  public clearHeldInputs(): void {
    this.input.forward = false;
    this.input.backward = false;
    this.input.left = false;
    this.input.right = false;
    this.input.analogSteer = 0;
    this.input.analogThrottle = 0;
  }

  public triggerInteractAction(): void {
    if (this.screenMode !== 'playing') return;

    const result = this.npcManager.triggerAction(this.boatGroup, this.boatSeatAnchors, this.shelterSafeSlots);

    if (result === 'medical_loaded') {
      soundEngine.playRescueChime();
      this.boatCargoCrate.visible = true;
      this.statusAlertMessage = 'Medical Crate loaded (1 seat occupied) — deliver to marked house';
      this.statusAlertTimer = 5.0;
      this.emitHudSnapshot();
    } else if (result === 'rescue') {
      soundEngine.playRescueChime();
      this.boatCargoCrate.visible = this.npcManager.hasMedicalCargo;

      // Mission 4 Dynamic Bridge Blockage Event after first rescue pickup!
      if (this.currentMission.triggersBridgeBlockAfterFirstPickup && !this.bridgeBlocked) {
        this.bridgeBlocked = true;
        this.bridgeBlockadeGroup.visible = true;
        const blockedGrid = buildWorldColliders(this.currentMission.extraDebrisIds, true);
        // The bridge event adds only its blocking volume. Keep displaced logs and fallen vegetation.
        for (const box of blockedGrid.allAABBs) {
          if (!this.colliderGrid.allAABBs.some((existing) => existing.id === box.id))
            this.colliderGrid.insertAABB(box);
        }
        this.rebuildColliderDebugVisuals();
        this.bridgeAlertTimer = 8.0;
        this.statusAlertMessage = 'Route blocked — alternate route available';
        this.statusAlertTimer = 8.0;
        soundEngine.playCollisionBump();
      }

      if (this.tutorialStep < 3) {
        this.tutorialStep = 3;
      }
      this.emitHudSnapshot();
    } else if (result === 'dropoff') {
      soundEngine.playDeliveryFanfare();
      this.boatController.repairHull();
      if (this.tutorialStep < 5) {
        this.tutorialStep = 5;
        this.callbacks.onTutorialComplete();
      }
      this.emitHudSnapshot();
    }
  }

  public triggerBoatRecovery(): boolean {
    if (this.screenMode !== 'playing') return false;
    if (this.npcManager.isAnimatingTransfer()) return false;

    const ok = this.boatController.recoverToSafeWater(this.colliderGrid);
    if (ok) {
      this.recoveriesUsed++;
      this.timeRemainingSec = Math.max(1, this.timeRemainingSec - 10);
      soundEngine.playCollisionBump();
      this.statusAlertMessage = 'Boat recovered to safe water near School Shelter (-10s)';
      this.statusAlertTimer = 4.0;
      this.emitHudSnapshot();
    }
    return ok;
  }

  public cycleCameraMode(): CameraMode {
    const mode = this.cameraController.cycleMode();
    soundEngine.playUiClick();
    this.emitHudSnapshot();
    return mode;
  }

  public setColliderVisibility(visible: boolean): void {
    this.showColliders = visible;
    this.colliderDebugGroup.visible = visible;
    this.boatColliderRing.visible = visible;
    this.emitLabMetrics();
  }

  public setWireframeMode(enabled: boolean): void {
    this.showWireframe = enabled;
    this.scene.traverse((obj) => {
      if (obj.parent === this.colliderDebugGroup || obj === this.boatColliderRing) {
        return;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && 'wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = enabled;
          }
        }
      }
    });
    this.emitLabMetrics();
  }

  public setAxesVisibility(visible: boolean): void {
    this.showAxes = visible;
    this.worldAxesHelper.visible = visible;
    this.boatAxesHelper.visible = visible;
    this.emitLabMetrics();
  }

  public setFreezeWater(freeze: boolean): void {
    this.freezeWater = freeze;
    this.emitLabMetrics();
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();

    const afterDraw = (cb: () => void) => {
      if (this.isDisposed) return;
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        this.frameId = requestAnimationFrame(cb);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.isDisposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = requestAnimationFrame(cb);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.isDisposed) return;

      const now = performance.now();
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;

      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const pad = this.gamepad;
      pad.poll();
      if (this.screenMode === 'playing') {
        if (pad.lost || pad.edge(9)) this.setScreenMode('paused');
        else if (pad.active) {
          this.input.analogThrottle = pad.drive;
          this.input.analogSteer = -pad.steer;
          this.orbitYaw -= pad.lookX * dt * 2.3;
          this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + pad.lookY * dt * 1.65, -0.1, 1.25);
          if (pad.edge(0)) this.triggerInteractAction();
          if (pad.edge(1)) this.triggerBoatRecovery();
          if (pad.edge(2)) this.applyLightingPreset(this.blueHour ? 'daylight' : 'golden_hour');
          if (pad.edge(3)) this.cycleCameraMode();
        }
        if (this.usingPad && !pad.active) {
          this.input.analogThrottle = 0;
          this.input.analogSteer = 0;
        }
      } else if (this.screenMode === 'paused' && (pad.edge(9) || pad.edge(1))) this.setScreenMode('playing');
      else if (pad.active) {
        const modal = document.querySelector('.atlas-home.modal-open > div:last-child, .fixed.z-30');
        pad.menu(modal || document);
      }
      if (pad.active !== this.usingPad) document.documentElement.classList.toggle('menu-pad',pad.active);
      this.usingPad = pad.active;
      document.documentElement.classList.toggle('river-pad', pad.active && this.screenMode === 'playing');
      this.updateFrame(dt, rawDt);
      // Village free play shares the campaign actuator mixer; menu input stays silent.
      if (pad.active && this.screenMode === 'playing') {
        const cruise = Math.min(1, Math.abs(this.boatController.speed) / this.boatController.maxForwardSpeed);
        pad.feedback.update(0.08 * Math.abs(pad.drive) + 0.09 * cruise, 0.08 * cruise, now);
      } else pad.feedback.stop();
      const cam = this.cameraController.getActiveCamera();
      if (
        this.screenMode === 'playing' &&
        (this.gamepad.active || document.pointerLockElement === this.renderer.domElement) &&
        this.cameraController.mode === 'chase'
      ) {
        const a = this.boatController.heading + this.orbitYaw,
          p = this.boatGroup.position;
        cam.position.set(
          p.x + 10 * Math.sin(a) * Math.cos(this.orbitPitch),
          p.y + 2 + 10 * Math.sin(this.orbitPitch),
          p.z + 10 * Math.cos(a) * Math.cos(this.orbitPitch),
        );
        cam.lookAt(p.x, p.y + 1, p.z);
      }
      cam.position.y = Math.max(1.05, cam.position.y);
      if (this.impactRoll > 0.002) {
        cam.rotateZ(this.impactRoll * Math.sin(now * 0.055));
        this.impactRoll *= Math.exp(-dt * 10);
      }
      this.renderer.render(this.scene, this.cameraController.getActiveCamera());

      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private updateFrame(dt: number, rawDt: number): void {
    // 1. Measure FPS & Auto Quality Hysteresis
    this.fpsFrameCount++;
    this.fpsAccumTime += rawDt;
    if (this.fpsAccumTime >= 0.5) {
      this.currentFps = Math.round(this.fpsFrameCount / this.fpsAccumTime);
      this.currentFrameMs = Number(((this.fpsAccumTime / this.fpsFrameCount) * 1000).toFixed(1));
      this.fpsFrameCount = 0;
      this.fpsAccumTime = 0;
    }

    if (this.qualityPreset === 'Auto' && !this.isSoftwareGl && this.screenMode === 'playing') {
      this.autoQualitySampleTimer += rawDt;
      this.autoQualityFrameAccum += rawDt;
      this.autoQualityFrames++;
      if (this.autoQualitySampleTimer >= 3.5) {
        const avgMs = (this.autoQualityFrameAccum / Math.max(1, this.autoQualityFrames)) * 1000;
        if (avgMs > 28 && this.effectiveQuality === 'High') {
          this.applyQualitySettings('Medium');
        } else if (avgMs > 34 && this.effectiveQuality === 'Medium') {
          this.applyQualitySettings('Low');
        } else if (avgMs < 18.5 && this.effectiveQuality === 'Medium') {
          this.applyQualitySettings('High');
        }
        this.autoQualitySampleTimer = 0;
        this.autoQualityFrameAccum = 0;
        this.autoQualityFrames = 0;
      }
    }

    // 2. When Paused, Victory, or Failure: freeze simulation & countdown completely
    if (this.screenMode === 'paused' || this.screenMode === 'victory' || this.screenMode === 'failure') {
      return;
    }

    this.elapsedTime += dt;
    this.waterSurface.update(dt, this.freezeWater);

    if (this.statusAlertTimer > 0) {
      this.statusAlertTimer = Math.max(0, this.statusAlertTimer - dt);
      if (this.statusAlertTimer === 0) {
        this.statusAlertMessage = '';
      }
    }
    if (this.bridgeAlertTimer > 0) {
      this.bridgeAlertTimer = Math.max(0, this.bridgeAlertTimer - dt);
    }

    // Synchronize Floating Dynamic Debris, Breakable Props, Soft Vegetation, & Water Wave Bobbing
    if (!this.freezeWater) {
      for (let i = 0; i < this.debrisVisuals.length; i++) {
        const dv = this.debrisVisuals[i];
        const col = this.colliderGrid.allCircles.find((c) => c.id === dv.def.id);

        if (this.currentMission.hasDriftingDebris && dv.def.driftAmplitudeZ && dv.def.driftSpeed) {
          const offsetZ = Math.sin(this.elapsedTime * dv.def.driftSpeed + i) * dv.def.driftAmplitudeZ;
          if (col && Math.abs(col.vz ?? 0) < 0.05) {
            col.z = dv.baseZ + offsetZ;
          }
        }

        if (col) {
          dv.mesh.position.x = col.x;
          dv.mesh.position.z = col.z;
          if (typeof col.rotationY === 'number') {
            dv.mesh.rotation.y = col.rotationY;
          }
        }

        const waveY = sampleWaterHeight(dv.mesh.position.x, dv.mesh.position.z, this.elapsedTime);
        dv.mesh.position.y = 0.04 + waveY;
      }

      // Update Category D: Breakable Bamboo Canal Fences & Drifting Fragments
      for (const bv of this.breakableVisuals) {
        const col = this.colliderGrid.allCircles.find((c) => c.id === bv.def.id);
        if (col && col.intact === false && !bv.isBroken) {
          bv.isBroken = true;
          bv.intactGroup.visible = false;
          bv.brokenGroup.visible = true;
        }
        if (bv.isBroken) {
          const waveY = sampleWaterHeight(bv.def.x, bv.def.z, this.elapsedTime);
          for (const frag of bv.fragments) {
            frag.offsetX += frag.vx * dt;
            frag.offsetZ += frag.vz * dt;
            frag.rotY += frag.rotVel * dt;
            frag.vx = THREE.MathUtils.damp(frag.vx, 0, 1.8, dt);
            frag.vz = THREE.MathUtils.damp(frag.vz, 0, 1.8, dt);
            frag.rotVel = THREE.MathUtils.damp(frag.rotVel, 0, 2.0, dt);
            frag.mesh.position.set(frag.offsetX, 0.04 + waveY, frag.offsetZ);
            frag.mesh.rotation.y = frag.rotY;
          }
        }
      }

      // Update Category C: Soft Vegetation Water Hyacinth Bobbing & Parting under Boat Hull
      for (const hv of this.hyacinthVisuals) {
        const waveY = sampleWaterHeight(hv.x, hv.z, this.elapsedTime);
        const distToBoat = Math.hypot(this.boatController.x - hv.x, this.boatController.z - hv.z);
        const partPress =
          distToBoat < hv.radius + BOAT_RADIUS ? (1 - distToBoat / (hv.radius + BOAT_RADIUS)) * 0.06 : 0;
        hv.group.position.y = 0.04 + waveY - partPress;
      }

      if (this.currentStreakGroup && this.currentStreakGroup.visible) {
        this.currentStreakGroup.position.z = ((this.elapsedTime * 4.5) % 18) - 9;
      }
    }

    // 3. Menu or Briefing Background Mode: showcase reference scene with gentle camera sway & boat wake!
    if (this.screenMode === 'menu' || this.screenMode === 'briefing') {
      this.boatController.syncMesh(
        this.boatGroup,
        this.boatPropeller,
        this.boatSteeringWheel,
        dt,
        this.freezeWater,
        1.0,
      );
      this.boatGroup.updateMatrixWorld(true);

      this.wakePool.spawnAtBoat(
        this.boatController.x,
        this.boatController.z,
        this.boatController.heading,
        3.5,
        dt,
        this.effectiveQuality,
      );
      this.wakePool.update(dt,this.waterSurface.time);

      this.npcManager.update(
        dt,
        this.elapsedTime,
        this.boatController,
        this.boatGroup,
        this.boatSeatAnchors,
        true,
      );

      this.cameraController.update(
        dt,
        this.boatController,
        this.colliderGrid,
        this.reducedMotion,
        true,
        this.elapsedTime,
      );
      return;
    }

    // 4. Active Gameplay Fixed-Timestep Physics Loop (60 Hz)
    const FIXED_STEP = 1 / 60;
    this.physicsAccumulator = Math.min(this.physicsAccumulator + dt, 0.15);
    let subStepsRun = 0;
    while (this.physicsAccumulator >= FIXED_STEP && subStepsRun < 5) {
      this.boatController.stepPhysics(
        FIXED_STEP,
        this.input,
        this.colliderGrid,
        !!this.currentMission.hasActiveCurrents,
      );
      for (const ev of this.boatController.lastCollisionEvents) {
        if (ev.brokeProp && this.vegetationGroup.userData.saplings.has(ev.targetId)) {
          this.fallingSaplings.set(ev.targetId, {
            angle: 0,
            direction: Math.atan2(this.boatController.vx, this.boatController.vz),
          });
        }
        if (ev.impactSpeed > 2) {
          if (this.gamepad.active) this.gamepad.feedback.hit(Math.min(1, ev.impactSpeed / 10));
          this.impactRoll = Math.min(0.065, ev.impactSpeed * 0.005);
          this.wakePool.spawnAtBoat(
            this.boatController.x,
            this.boatController.z,
            this.boatController.heading,
            ev.impactSpeed,
            1 / 12,
            this.effectiveQuality,
          );
        }
        soundEngine.playCollisionEvent(ev);
      }
      this.physicsAccumulator -= FIXED_STEP;
      subStepsRun++;
    }

    for (const [id, fall] of this.fallingSaplings) {
      if (fall.angle >= 1.49) continue;
      fall.angle = Math.min(1.49, fall.angle + dt * (1.1 + fall.angle * 3.6));
      this.vegetationGroup.userData.saplings.get(id)(fall.angle, fall.direction);
    }
    const alpha = THREE.MathUtils.clamp(this.physicsAccumulator / FIXED_STEP, 0, 1);
    this.boatController.syncMesh(
      this.boatGroup,
      this.boatPropeller,
      this.boatSteeringWheel,
      dt,
      this.freezeWater,
      alpha,
    );
    this.boatGroup.updateMatrixWorld(true);

    // Check for critical hull failure (0% Hull Health)
    if (this.boatController.hullHealth <= 0) {
      this.finishMission(
        false,
        'Hull critically damaged (0%) — rescue boat disabled before completing evacuation.',
      );
      return;
    }

    // Passive Hull Repair when slowed inside Shelter Dock
    const distToShelter = Math.hypot(
      this.boatController.x - SHELTER_CONFIG.dockX,
      this.boatController.z - SHELTER_CONFIG.dockZ,
    );
    if (
      distToShelter < SHELTER_CONFIG.dockRadius &&
      this.boatController.groundSpeed < 2.5 &&
      this.boatController.hullHealth < 100
    ) {
      this.boatController.repairHull();
    }

    this.wakePool.spawnAtBoat(
      this.boatController.x,
      this.boatController.z,
      this.boatController.heading,
      this.boatController.speed,
      dt,
      this.effectiveQuality,
    );
    this.wakePool.update(dt,this.waterSurface.time);

    soundEngine.updateEngineSound(this.boatController.speed, this.boatController.maxForwardSpeed);

    if (this.tutorialStep === 0 && Math.abs(this.boatController.speed) > 2.5) {
      this.tutorialStep = 1;
    }

    this.npcManager.evaluateInteraction(this.boatController, this.currentMission, this.colliderGrid);

    if (
      this.tutorialStep === 1 &&
      (this.npcManager.activePromptType === 'rescue_ready' ||
        this.npcManager.activePromptType === 'pickup_medical_ready' ||
        this.npcManager.activePromptType === 'deliver_medical_ready' ||
        this.npcManager.activePromptType === 'slow_down')
    ) {
      this.tutorialStep = 2;
    } else if (this.tutorialStep === 3 && this.npcManager.activePromptType === 'dropoff_ready') {
      this.tutorialStep = 4;
    }

    // Pulse Shelter & Medical Clinic Rings
    const countsBefore = this.npcManager.getCounts();
    if (countsBefore.onboard > 0) {
      this.shelterDockRing.scale.setScalar(1.05 + Math.sin(this.elapsedTime * 4.5) * 0.06);
    } else {
      this.shelterDockRing.scale.setScalar(1.0);
    }

    const needsMed = this.npcManager.needsMedicalCratePickup(this.currentMission);
    this.medicalCrateOnDock.visible = needsMed;
    this.medicalDockRing.visible = needsMed;
    if (needsMed) {
      this.medicalDockRing.scale.setScalar(1.05 + Math.sin(this.elapsedTime * 4.5) * 0.06);
    }

    this.npcManager.update(
      dt,
      this.elapsedTime,
      this.boatController,
      this.boatGroup,
      this.boatSeatAnchors,
      false,
      () => {
        this.onShelterDeliveryCompleted();
      },
    );

    this.cameraController.update(
      dt,
      this.boatController,
      this.colliderGrid,
      this.reducedMotion,
      false,
      this.elapsedTime,
    );

    if (this.screenMode !== 'playing') return;
    // Countdown Timer
    this.timeRemainingSec = Math.max(0, this.timeRemainingSec - dt);
    if (this.timeRemainingSec <= 0) {
      this.finishMission(false, 'Time expired before all villagers reached the School Shelter.');
      return;
    }

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.1) {
      this.hudEmitTimer = 0;
      this.emitHudSnapshot();
    }

    this.labEmitTimer += dt;
    if (this.labEmitTimer >= 0.25) {
      this.labEmitTimer = 0;
      this.emitLabMetrics();
    }
  }

  private onShelterDeliveryCompleted(): void {
    const counts = this.npcManager.getCounts();

    if (counts.safe >= this.currentMission.totalVillagers) {
      this.finishMission(true);
      return;
    }

    const checkpoint: CheckpointData = {
      version: 1,
      timestamp: Date.now(),
      missionId: this.currentMission.id,
      timeRemainingSec: Math.floor(this.timeRemainingSec),
      deliveredNpcIds: this.npcManager.getDeliveredNpcIds(),
      medicalDeliveredIds: Array.from(this.npcManager.medicalDeliveredPickupIds),
      hasMedicalCargo: this.npcManager.hasMedicalCargo,
      bridgeBlocked: this.bridgeBlocked,
      hullHealth: this.boatController.hullHealth,
      collisionsCount: this.boatController.collisionsCount,
      recoveriesUsed: this.recoveriesUsed,
      boatX: SHELTER_CONFIG.dockX,
      boatZ: SHELTER_CONFIG.dockZ + 6.5,
      boatHeading: 0,
    };
    this.callbacks.onCheckpointSaved(checkpoint);
    this.emitHudSnapshot();
  }

  private finishMission(victory: boolean, failureReason?: string): void {
    this.screenMode = victory ? 'victory' : 'failure';
    this.clearHeldInputs();
    soundEngine.setGameplayActive(false);

    const counts = this.npcManager.getCounts();
    const rescuePoints = counts.safe * 100;
    const priorityBonus = victory ? counts.priorityRescued * 100 : 0;
    const timeBonus = victory ? Math.round(this.timeRemainingSec * 5) : 0;
    const collisionPenalty = this.boatController.collisionsCount * 25;
    const totalScore = Math.max(0, rescuePoints + priorityBonus + timeBonus - collisionPenalty);

    let starsEarned = 0;
    if (victory) {
      const [s1, s2, s3] = this.currentMission.starThresholds;
      if (totalScore >= s3) starsEarned = 3;
      else if (totalScore >= s2) starsEarned = 2;
      else if (totalScore >= s1) starsEarned = 1;
      else starsEarned = 1;
    }

    const breakdown: MissionScoreBreakdown = {
      missionId: this.currentMission.id,
      victory,
      failureReason,
      rescuedCount: counts.safe,
      totalRequired: this.currentMission.totalVillagers,
      rescuePoints,
      priorityBonus,
      timeRemainingSec: Math.round(this.timeRemainingSec),
      timeBonus,
      collisionsCount: this.boatController.collisionsCount,
      collisionPenalty,
      recoveriesUsed: this.recoveriesUsed,
      totalScore,
      starsEarned,
    };

    this.emitHudSnapshot();
    this.callbacks.onMissionEnd(breakdown);
  }

  public emitHudSnapshot(): void {
    const counts = this.npcManager.getCounts();
    const speedKmh = Math.round(this.boatController.groundSpeed * 3.6);
    const throttleState =
      this.boatController.speed > 0.3 ? 'forward' : this.boatController.speed < -0.3 ? 'reverse' : 'idle';

    const needsMed = this.npcManager.needsMedicalCratePickup(this.currentMission);

    let objectiveText = 'Rescue villagers from flooded porches';
    if (needsMed && counts.freeSeats > 0) {
      objectiveText = 'Collect Medical Supplies at Bazar Clinic';
    } else if (this.npcManager.hasMedicalCargo) {
      objectiveText = 'Deliver Medical Supplies to marked home';
    } else if (counts.onboard >= BOAT_CAPACITY || (counts.waiting === 0 && counts.onboard > 0)) {
      objectiveText = 'Return to School Shelter to unload';
    } else if (counts.priorityRemaining > 0) {
      objectiveText = 'Evacuate Priority Villagers (Amber Markers)';
    }

    let statusBannerText = this.statusAlertMessage;
    if (!statusBannerText && this.boatController.inCurrentZone) {
      statusBannerText = 'Current ahead — steady throttle along channel';
    }

    this.callbacks.onHudUpdate({
      missionId: this.currentMission.id,
      missionTitle: this.currentMission.title,
      banglaTitle: this.currentMission.banglaTitle,
      objectiveText,
      statusBannerText,
      timeRemainingSec: Math.ceil(this.timeRemainingSec),
      totalTimeSec: this.currentMission.timeLimitSec,
      waitingCount: counts.waiting,
      onboardCount: counts.onboard,
      rescuedCount: counts.safe,
      totalRequired: this.currentMission.totalVillagers,
      boatCapacity: BOAT_CAPACITY,
      freeSeats: counts.freeSeats,
      hasMedicalCargo: this.npcManager.hasMedicalCargo,
      medicalDepotAvailable: needsMed,
      medicalDepotPos: {
        x: MEDICAL_DEPOT_CONFIG.dockX,
        z: MEDICAL_DEPOT_CONFIG.dockZ,
      },
      bridgeBlocked: this.bridgeBlocked,
      bridgePos: {
        x: CANAL_BRIDGE_CONFIG.centerX,
        z: CANAL_BRIDGE_CONFIG.centerZ,
      },
      inCurrentZone: this.boatController.inCurrentZone,
      hullHealth: Math.round(this.boatController.hullHealth),
      speedKmh,
      throttleState,
      promptType: this.npcManager.activePromptType,
      promptMessage: this.npcManager.activePromptMessage,
      activeTargetName: this.npcManager.activeTargetName,
      cameraMode: this.cameraController.mode,
      effectiveQuality: this.effectiveQuality,
      priorityRemaining: counts.priorityRemaining,
      collisionsCount: this.boatController.collisionsCount,
      tutorialStep: this.tutorialStep,
      boatX: this.boatController.x,
      boatZ: this.boatController.z,
      boatHeading: this.boatController.heading,
      pickups: this.npcManager.getPickupStatuses(this.currentMission),
      recoveryCooldownSec: Math.ceil(this.boatController.recoveryCooldown),
    });
  }

  public emitLabMetrics(): void {
    const info = this.renderer.info;
    this.callbacks.onLabUpdate({
      fps: this.currentFps,
      frameTimeMs: this.currentFrameMs,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      cameraMode: this.cameraController.mode,
      effectiveQuality: this.effectiveQuality,
      showColliders: this.showColliders,
      showWireframe: this.showWireframe,
      showAxes: this.showAxes,
      freezeWater: this.freezeWater,
    });
  }

  private handleResize = (): void => {
    if (this.isDisposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.cameraController.resize(w, h);
    this.renderer.setSize(w, h);
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
      if (this.screenMode === 'playing') {
        this.setScreenMode('paused');
      }
    } else {
      this.lastTimestamp = performance.now();
    }
  };

  private handleBlur = (): void => {
    this.clearHeldInputs();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    soundEngine.initOnUserGesture();
    const code = e.code;

    if (code === 'KeyL' && !e.repeat) {
      this.applyLightingPreset(this.blueHour ? 'daylight' : 'golden_hour');
      return;
    }
    if (code === 'KeyW' || code === 'ArrowUp') {
      this.input.forward = true;
    } else if (code === 'KeyS' || code === 'ArrowDown') {
      this.input.backward = true;
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      this.input.left = true;
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      this.input.right = true;
    } else if (code === 'KeyE' && !e.repeat) {
      this.triggerInteractAction();
    } else if (code === 'KeyC' && !e.repeat) {
      if (this.screenMode === 'playing') {
        this.cycleCameraMode();
      }
    } else if (code === 'KeyR' && !e.repeat) {
      if (this.screenMode === 'playing') {
        this.triggerBoatRecovery();
      }
    } else if (code === 'Escape' && !e.repeat) {
      if (this.screenMode === 'playing') {
        this.setScreenMode('paused');
      } else if (this.screenMode === 'paused') {
        this.setScreenMode('playing');
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') {
      this.input.forward = false;
    } else if (code === 'KeyS' || code === 'ArrowDown') {
      this.input.backward = false;
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      this.input.left = false;
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      this.input.right = false;
    }
  };

  private attachEvents(): void {
    this.renderer.domElement.addEventListener('click', this.lockMouse);
    document.addEventListener('mousemove', this.mouseLook);
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  public dispose(): void {
    if(this.isDisposed)return;
    this.isDisposed=true;
    this.gamepad.dispose();
    document.documentElement.classList.remove('river-pad');
    document.removeEventListener('mousemove', this.mouseLook);
    this.renderer.domElement.removeEventListener('click', this.lockMouse);
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    soundEngine.setGameplayActive(false);
    this.waterSurface.dispose();
    this.wakePool.dispose();
    this.npcManager.clear();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });

    if(this.loadedAssets){disposeBundledGameAssets(this.loadedAssets);this.loadedAssets=null;}
    this.fallbackEnvironment?.dispose();this.fallbackEnvironment=null;
    this.scene.environment=null;this.scene.background=null;
    this.renderer.dispose();
  }
}
