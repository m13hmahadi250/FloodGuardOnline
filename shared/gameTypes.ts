import type { HeliState } from "../src/heliSim";
import type { TrailerState } from "../src/trailerSim";
import type { EnvironmentConfig } from "../src/world/environment";

export type VehicleId =
  "truck" | "ferry" | "boat" | "crane" | "heli" | "ship" | "trailer";
export type CargoLocation =
  "depot" | "truck" | "apron" | "boat" | "hook" | "gone" | "ship" | "bundle";
export interface GameInput {
  seq: number;
  throttle: number;
  turn: number;
  brake: boolean;
  /** Separate from brake: safety braking/pause must never trigger a foot jump. */
  jump?: boolean;
  interact: boolean;
  run: boolean;
  climb: number;
  strafe?: number;
  heading?: number;
}
export type GameAction = {
  type: "enter" | "passenger" | "exit" | "interact" | "refloat";
  vehicleId?: VehicleId;
};
export interface ActionResult {
  ok: boolean;
  message?: string;
}
export interface PlayerGameState {
  id: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  vehicleId: VehicleId | "";
  seat: number;
  connected: boolean;
  ack: number;
  /** Server simulation time when the acknowledged control first took effect. */
  ackSince?: number;
  hold: number;
  interaction: string;
  animation: string;
  supportId: string;
  jumpOffset: number;
  verticalVelocity: number;
  jumpHeld: boolean;
  target: ObjectiveState;
}
export interface FleetSelection {
  truck: number;
  boat: number;
}
export interface VehicleState {
  id: VehicleId;
  kind: VehicleId;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  lat: number;
  yawV: number;
  yawRate: number;
  curSteer: number;
  brakeLatch: number;
  throttleWater: number;
  engineLever: number;
  owner: string;
  parentId: string;
  active: boolean;
  health: number;
  throttle: number;
  turn: number;
  brake: boolean;
  acceleration: number;
  grounded: boolean;
  sliding: boolean;
  hop: number;
  dynamics: VehicleDynamicsState;
  heli?: HeliState;
  trailer?: TrailerState;
}
/** Bounded physical diagnostics/trim; numeric schema fields avoid a JSON blob
 * per moving vehicle. Metres, kilograms, radians and revolutions/minute. */
export interface VehicleDynamicsState {
  massKg: number;
  payloadKg: number;
  traction: number;
  slip: number;
  gear: number;
  rpm: number;
  pitch: number;
  roll: number;
  draft: number;
  heave: number;
}
export interface MissionFacts {
  aboard: number[];
  sheltered: number[];
  onBoat: Record<string, number>;
  delivered: Record<string, number>;
  stock: Record<string, number>;
  kitAboard: boolean;
  stretcherAboard: boolean;
  traumaAboard: boolean;
  comfort: number;
  cargo: number;
  released: boolean;
  boatAfloat: boolean;
  lightsSet: boolean;
  seat: (string | null)[];
  stats: { hits: number; potholes: number };
  boatOnShip: boolean;
  anchored: boolean;
  shipSlots: Record<string, number>;
}
export interface CargoState {
  id: string;
  kind: string;
  label: string;
  loc: CargoLocation;
  parentId: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
  halfX: number;
  halfZ: number;
  height: number;
  sling: number;
  mass: number;
  depot: number;
}
export interface CraneState {
  tz: number;
  hy: number;
  vz: number;
  vy: number;
  swayZ: number;
  vsz: number;
  liftId: string;
  tension: number;
  attachT: number;
  unhookT: number;
  note: string;
  block: string;
  mode: boolean;
  owner: string;
  done: number;
  hookHeld: boolean;
}
export interface ObjectiveState {
  id: string;
  x: number;
  z: number;
  label: string;
  task: string;
  hold: number;
  people?: number[];
  ready?: boolean;
  block?: string;
}
export interface TrafficState {
  id: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  dir: number;
  pace: number;
  maxSpeed: number;
  length: number;
  width: number;
}
export interface WorldSnapshot {
  missionId: number;
  fleet: FleetSelection;
  environment: EnvironmentConfig;
  stage: number;
  elapsed: number;
  done: boolean;
  success: boolean;
  failure: string;
  revision: number;
  round: number;
  vehicles: Record<string, VehicleState>;
  players: Record<string, PlayerGameState>;
  S: MissionFacts;
  items: Record<string, CargoState>;
  depots: boolean[];
  inspection: number;
  channelGate: number;
  dockPhase: number;
  crane: CraneState;
  heliPhase: number;
  heliHealth: number;
  hoverT: number;
  winchT: number;
  shipPhase: number;
  hull: number;
  foodArrival: number | null;
  objective: ObjectiveState;
  objectives: ObjectiveState[];
  stars: number;
  traffic: TrafficState[];
}

export const ZERO_INPUT: GameInput = Object.freeze({
  seq: 0,
  throttle: 0,
  turn: 0,
  brake: false,
  jump: false,
  interact: false,
  run: false,
  climb: 0,
  strafe: 0,
});
