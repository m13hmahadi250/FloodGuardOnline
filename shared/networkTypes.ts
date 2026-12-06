/** Public protocol shared by the browser and the dedicated room server. */
import type {
  CargoState,
  CraneState,
  TrafficState,
  VehicleDynamicsState,
} from "./gameTypes";
export const PROTOCOL_VERSION = "1.2.1";
export const ROOM_TYPE = "floodguard";
export const PLAYER_COLORS = [
  "#efb64e",
  "#46c2b5",
  "#73a7ed",
  "#df8ba7",
] as const;
export const PLAYER_ROLES = [
  "driver",
  "ferry",
  "crane",
  "rescue",
  "pilot",
] as const;
export const QUICK_CHAT = {
  help: "I need assistance.",
  ready: "Ready to move.",
  stop: "Stop here, please.",
  follow: "Follow me.",
  thanks: "Thank you!",
} as const;
export type PlayerRole = (typeof PLAYER_ROLES)[number];
export type RoomPhase = "lobby" | "playing" | "success" | "failed";
export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "error";
export interface PlayerProfile {
  nickname: string;
  color: string;
  appearance: number;
  role: PlayerRole;
}
export interface RoomOptions extends PlayerProfile {
  protocolVersion?: string;
  missionId: number;
  capacity: number;
  isPublic: boolean;
  truckVariant?: number;
  boatVariant?: number;
}
export interface LobbyPlayer extends PlayerProfile {
  id: string;
  ready: boolean;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  heading: number;
  vehicleId: string;
  seat: number;
  supportId: string;
  jumpOffset: number;
  verticalVelocity: number;
  jumpHeld: boolean;
  target: string;
  ack: number;
  hold: number;
  interaction: string;
  animation: string;
}
export interface NetworkVehicle {
  id: string;
  kind: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  lat: number;
  yawV: number;
  yawRate: number;
  brakeLatch: number;
  health: number;
  throttle: number;
  turn: number;
  brake: boolean;
  acceleration: number;
  grounded: boolean;
  sliding: boolean;
  hop: number;
  curSteer: number;
  throttleWater: number;
  engineLever: number;
  owner: string;
  parentId: string;
  active: boolean;
  extra: string;
  dynamics: VehicleDynamicsState;
}
export interface LobbyState {
  protocolVersion: string;
  code: string;
  hostId: string;
  missionId: number;
  capacity: number;
  isPublic: boolean;
  truckVariant: number;
  boatVariant: number;
  phase: RoomPhase;
  round: number;
  simTime: number;
  serverTime: number;
  revision: number;
  hoverT: number;
  winchT: number;
  players: Record<string, LobbyPlayer>;
  vehicles: Record<string, NetworkVehicle>;
  items: Record<string, CargoState>;
  crane: CraneState;
  traffic: Record<string, TrafficState>;
  /** Discrete mission state. Transforms are delta encoded separately. */
  game: string;
  /** Server-authored tasks, chat, expiring map markers and shared result. */
  coordination: string;
}
export interface NetworkError {
  code: string;
  message: string;
}
export interface CoordinationMessage {
  playerId: string;
  nickname: string;
  key: keyof typeof QUICK_CHAT;
  text: string;
  x: number;
  z: number;
  at: number;
}
