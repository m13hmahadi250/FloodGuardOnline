/** Bounded, server-authored crew coordination. These records never grant gameplay progress. */
import type { PlayerRole } from "./networkTypes";

export const TEAM_COMMANDS = {
  help: "I need assistance.",
  stop: "Stop and hold position.",
  follow: "Follow my position.",
  ready: "Ready to move.",
  drive: "Please take the truck controls.",
  boat: "Please operate the rescue launch.",
  crane: "Please work the crane controls.",
  ferry: "Please operate the ferry crossing.",
  helicopter: "Please pilot the rescue helicopter.",
  rescue: "Help rescue the people at this landing.",
  supplies: "Help load or unload the supplies.",
  pickup: "Pickup requested at my position.",
  deliver: "Deliver the people or supplies to the marked destination.",
  shelter: "Take the rescued people to the shelter or clinic.",
  complete: "This objective has been verified complete.",
  scout: "I am checking this route or landing.",
  regroup: "Regroup at my position.",
  danger: "Danger near my position. Slow down.",
  thanks: "Thank you, team!",
} as const;
export type TeamCommandKey = keyof typeof TEAM_COMMANDS;
export const TEAM_MARKER_KINDS = ["help", "danger", "waypoint", "pickup", "supply"] as const;
export type TeamMarkerKind = typeof TEAM_MARKER_KINDS[number];
export interface TeamTarget {
  kind: "objective" | "vehicle" | "cargo" | "npc" | "location";
  id: string;
  label: string;
  x: number;
  z: number;
}
export interface TeamTask {
  id: string;
  title: string;
  description: string;
  kind: "transport" | "supply" | "rescue" | "preparation" | "navigation" | "spotting";
  target: TeamTarget;
  optional: boolean;
  status: "available" | "assigned" | "accepted" | "complete";
  assignedTo: string | null;
  suggestedRole: PlayerRole;
  progress: number;
  progressLabel: string;
}
export interface TeamMessage {
  id: string;
  kind: "command" | "chat";
  playerId: string;
  nickname: string;
  text: string;
  key?: TeamCommandKey;
  targetPlayerId?: string;
  taskId?: string;
  x: number;
  z: number;
  at: number;
}
export interface TeamMarker {
  id: string;
  kind: TeamMarkerKind;
  playerId: string;
  x: number;
  z: number;
  label: string;
  taskId?: string;
  createdAt: number;
  expiresAt: number;
}
export interface TeamReport {
  success: boolean;
  elapsed: number;
  rescued: number;
  delivered: number;
  completedTasks: number;
  optionalTasks: number;
  crew: { playerId: string; nickname: string; tasksCompleted: number }[];
  failure: string;
}
export interface TeamCoordinationState {
  revision: number;
  round: number;
  crewSize: number;
  tasks: TeamTask[];
  messages: TeamMessage[];
  markers: TeamMarker[];
  summary: TeamReport | null;
}
export interface TeamTaskRequest {
  action: "claim" | "assign" | "accept" | "release" | "complete";
  taskId: string;
  playerId?: string;
}
export interface TeamCommandRequest { key: TeamCommandKey; targetPlayerId?: string; taskId?: string; }
export interface TeamMarkerRequest { kind: TeamMarkerKind; x: number; z: number; taskId?: string; }
export const TEAM_LIMITS = Object.freeze({ chatLength: 160, messages: 24, markersPerPlayer: 2, markerLifetimeMs: 30000, maxTasks: 32 });
export const TEAM_MAP_BOUNDS = Object.freeze({ minX: -1100, maxX: 1100, minZ: -1200, maxZ: 1300 });
export function readCoordination(raw?: string): TeamCoordinationState | null {
  if (!raw || raw.length > 65536) return null;
  try {
    const value = JSON.parse(raw);
    return value && Number.isFinite(value.revision) && Array.isArray(value.tasks) && Array.isArray(value.messages) && Array.isArray(value.markers)
      ? value as TeamCoordinationState : null;
  } catch { return null; }
}
