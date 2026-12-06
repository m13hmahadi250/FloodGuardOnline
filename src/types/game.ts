/**
 * Shared TypeScript contracts for mission data, player inputs, HUD snapshots and persistent state.
 * Referenced by: App.tsx, GameMenus.tsx, GraphicsLab.tsx, HUD.tsx, Minimap.tsx, boatController.ts, cameraController.ts, mapData.ts, missions.ts, npcSystem.ts, proceduralAssets.ts, saveSystem.ts, sceneManager.ts.
 */
export enum NpcState {
  WAITING = 'WAITING',
  RESERVED = 'RESERVED',
  BOARDING = 'BOARDING',
  ONBOARD = 'ONBOARD',
  DISEMBARKING = 'DISEMBARKING',
  SAFE = 'SAFE',
}

export type QualityPreset = 'Low' | 'Medium' | 'High' | 'Ultra' | 'Cinematic' | 'Auto';

export type CameraMode = 'chase' | 'elevated' | 'orthographic';

export type ScreenMode = 'menu' | 'briefing' | 'playing' | 'paused' | 'victory' | 'failure';

export type MenuModal = 'none' | 'missions' | 'howto' | 'settings' | 'credits';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ObstacleCategory =
  'solid' | 'floating_debris' | 'soft_vegetation' | 'breakable_prop' | 'decorative';

export interface AABBCollider {
  id: string;
  type: 'house' | 'shelter' | 'fence' | 'bridge' | 'boundary';
  category?: ObstacleCategory;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  label?: string;
}

export interface CircleCollider {
  id: string;
  type: 'debris' | 'tree' | 'piling' | 'soft_vegetation' | 'breakable_prop';
  category?: ObstacleCategory;
  x: number;
  z: number;
  radius: number;
  vx?: number;
  vz?: number;
  rotationY?: number;
  angularVel?: number;
  mass?: number;
  intact?: boolean;
  breakSpeedThreshold?: number;
}

export interface BreakablePropDef {
  id: string;
  kind: 'bamboo_fence' | 'fish_trap_barrier';
  x: number;
  z: number;
  rotationY: number;
  radius: number;
  breakSpeedThreshold: number;
}

export interface BoatCollisionEvent {
  category: 'solid' | 'floating_debris' | 'soft_vegetation' | 'breakable_prop';
  impactSpeed: number;
  severity: number; // 0..1
  damageDealt: number;
  targetId: string;
  brokeProp?: boolean;
}

export interface CurrentZoneDef {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  forceX: number; // m/s drift velocity applied to boat
  forceZ: number;
}

export interface HouseDefinition {
  id: string;
  name: string;
  banglaName: string;
  x: number;
  z: number;
  rotationY: number; // radians, porch is along local +Z
  width: number;
  depth: number;
  roofColor: number;
  wallStyle: 'tin' | 'bamboo' | 'mud_tin';
  hasPickupZone?: boolean;
  dockSideOffset?: Vec2; // World coordinates of the boat docking sweet-spot
  porchWorldPos?: Vec3; // Where NPCs stand waiting
}

export interface PickupPointConfig {
  id: string;
  houseId: string;
  name: string;
  banglaName: string;
  villagerCount: number;
  isPriority?: boolean;
  requiresMedical?: boolean;
  description: string;
}

export interface MissionDefinition {
  id: number;
  title: string;
  banglaTitle: string;
  subtitle: string;
  timeLimitSec: number;
  lightingPreset: 'daylight' | 'overcast_noon' | 'golden_hour';
  briefingText: string;
  priorityNote?: string;
  objectiveSequence: string[];
  totalVillagers: number;
  pickups: PickupPointConfig[];
  hasMedicalSupplyObjective?: boolean;
  hasActiveCurrents?: boolean;
  triggersBridgeBlockAfterFirstPickup?: boolean;
  hasDriftingDebris?: boolean;
  extraDebrisIds: string[];
  starThresholds: [number, number, number]; // [1-star, 2-star, 3-star] scores
  boatSpawn: { x: number; z: number; heading: number };
}

export interface VillagerInstance {
  id: string;
  pickupId: string;
  name: string;
  outfit: 'lungi_shirt' | 'saree' | 'salwar' | 'tupi_kurta';
  primaryColor: number;
  secondaryColor: number;
  state: NpcState;
  isPriority: boolean;
  homePos: Vec3;
  currentPos: Vec3;
  animStartPos: Vec3;
  animTargetPos: Vec3;
  animProgress: number; // 0..1
  seatIndex: number; // 0..3 when onboard, -1 otherwise
  shelterSlotIndex: number;
  wavePhase: number;
}

export interface PickupStatus {
  id: string;
  name: string;
  banglaName: string;
  dockX: number;
  dockZ: number;
  porchX: number;
  porchZ: number;
  waitingCount: number;
  totalCount: number;
  isPriority: boolean;
  requiresMedical: boolean;
  medicalDelivered: boolean;
}

export type InteractionPromptType =
  | 'none'
  | 'rescue_ready'
  | 'dropoff_ready'
  | 'pickup_medical_ready'
  | 'deliver_medical_ready'
  | 'medical_required'
  | 'slow_down'
  | 'move_closer_dock'
  | 'boat_full'
  | 'wrong_angle';

export interface HudSnapshot {
  missionId: number;
  missionTitle: string;
  banglaTitle: string;
  objectiveText: string;
  statusBannerText: string; // e.g. "Current ahead" or "Route blocked — alternate route available"
  timeRemainingSec: number;
  totalTimeSec: number;
  waitingCount: number;
  onboardCount: number;
  rescuedCount: number;
  totalRequired: number;
  boatCapacity: number;
  freeSeats: number;
  hasMedicalCargo: boolean;
  medicalDepotAvailable: boolean;
  medicalDepotPos: Vec2;
  bridgeBlocked: boolean;
  bridgePos: Vec2;
  inCurrentZone: boolean;
  hullHealth: number; // 0..100
  speedKmh: number;
  throttleState: 'forward' | 'reverse' | 'idle';
  promptType: InteractionPromptType;
  promptMessage: string;
  activeTargetName: string;
  cameraMode: CameraMode;
  effectiveQuality: 'Low' | 'Medium' | 'High';
  priorityRemaining: number;
  collisionsCount: number;
  tutorialStep: number;
  boatX: number;
  boatZ: number;
  boatHeading: number;
  pickups: PickupStatus[];
  recoveryCooldownSec: number;
}

export interface GraphicsLabMetrics {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  cameraMode: CameraMode;
  effectiveQuality: 'Low' | 'Medium' | 'High';
  showColliders: boolean;
  showWireframe: boolean;
  showAxes: boolean;
  freezeWater: boolean;
}

export interface MissionScoreBreakdown {
  missionId: number;
  victory: boolean;
  failureReason?: string;
  rescuedCount: number;
  totalRequired: number;
  rescuePoints: number;
  priorityBonus: number;
  timeRemainingSec: number;
  timeBonus: number;
  collisionsCount: number;
  collisionPenalty: number;
  recoveriesUsed: number;
  totalScore: number;
  starsEarned: number;
}

export interface CheckpointData {
  version: number;
  timestamp: number;
  missionId: number;
  timeRemainingSec: number;
  deliveredNpcIds: string[];
  medicalDeliveredIds?: string[];
  hasMedicalCargo?: boolean;
  bridgeBlocked?: boolean;
  hullHealth?: number;
  collisionsCount: number;
  recoveriesUsed: number;
  boatX: number;
  boatZ: number;
  boatHeading: number;
}

export interface SaveData {
  version: number;
  unlockedMissionId: number;
  bestScores: Record<number, number>;
  bestStars: Record<number, number>;
  tutorialCompleted: boolean;
  settings: {
    qualityPreset: QualityPreset;
    masterVolume: number;
    muted: boolean;
    reducedMotion: boolean;
  };
  checkpoint: CheckpointData | null;
}
