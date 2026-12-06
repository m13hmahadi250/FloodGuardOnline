import {
  PLAYER_COLORS,
  PLAYER_ROLES,
  PROTOCOL_VERSION,
  type PlayerProfile,
  type RoomOptions,
} from "../../shared/networkTypes";
import type { GameAction, GameInput } from "../../shared/gameTypes";
import { TEAM_COMMANDS, TEAM_LIMITS, TEAM_MAP_BOUNDS, TEAM_MARKER_KINDS, type TeamCommandRequest, type TeamMarkerRequest, type TeamTaskRequest } from "../../shared/coordination";

export class ValidationError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ValidationError("INVALID_MESSAGE", "Invalid message.");
  return value as Record<string, unknown>;
};
export function integer(
  value: unknown,
  min: number,
  max: number,
  name: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new ValidationError("INVALID_MESSAGE", `Invalid ${name}.`);
  return value as number;
}
const axis = (value: unknown, name: string): number => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > 1
  )
    throw new ValidationError("INVALID_INPUT", `Invalid ${name}.`);
  return value;
};
export function nickname(value: unknown): string {
  if (typeof value !== "string")
    throw new ValidationError("INVALID_NAME", "Enter a nickname.");
  const result = value
    .trim()
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g,
      "",
    )
    .replace(/\s+/g, " ");
  if (result.length < 2 || result.length > 24)
    throw new ValidationError(
      "INVALID_NAME",
      "Use a nickname with 2–24 characters.",
    );
  return result;
}
export function profile(value: unknown): PlayerProfile {
  const data = object(value);
  if (
    typeof data.color !== "string" ||
    !(PLAYER_COLORS as readonly string[]).includes(data.color)
  )
    throw new ValidationError("INVALID_PROFILE", "Choose a team color.");
  if (
    typeof data.role !== "string" ||
    !(PLAYER_ROLES as readonly string[]).includes(data.role)
  )
    throw new ValidationError("INVALID_PROFILE", "Choose an available role.");
  return {
    nickname: nickname(data.nickname),
    color: data.color,
    appearance: integer(data.appearance, 0, 3, "appearance"),
    role: data.role as PlayerProfile["role"],
  };
}
export function joinProfile(value: unknown): PlayerProfile {
  const data = object(value);
  if (data.protocolVersion !== PROTOCOL_VERSION)
    throw new ValidationError(
      "VERSION_MISMATCH",
      "This client and server use different game versions. Reload or update the game.",
    );
  return profile(data);
}
interface RoomSettings {
  missionId: number;
  capacity: number;
  isPublic: boolean;
  truckVariant: number;
  boatVariant: number;
}
export function settings(value: unknown, current?: RoomSettings) {
  const data = object(value);
  const isPublic =
    data.isPublic === undefined ? current?.isPublic : data.isPublic;
  if (typeof isPublic !== "boolean")
    throw new ValidationError(
      "INVALID_SETTINGS",
      "Choose a public or private room.",
    );
  return {
    missionId: integer(
      data.missionId === undefined ? current?.missionId : data.missionId,
      1,
      6,
      "mission",
    ),
    capacity: integer(
      data.capacity === undefined ? current?.capacity : data.capacity,
      2,
      4,
      "capacity",
    ),
    isPublic,
    truckVariant:
      data.truckVariant === undefined
        ? (current?.truckVariant ?? 0)
        : integer(data.truckVariant, 0, 2, "truck variant"),
    boatVariant:
      data.boatVariant === undefined
        ? (current?.boatVariant ?? 0)
        : integer(data.boatVariant, 0, 2, "boat variant"),
  };
}
export function roomOptions(value: unknown): RoomOptions {
  return {
    ...joinProfile(value),
    ...settings(value),
    protocolVersion: PROTOCOL_VERSION,
  };
}
export function gameInput(value: unknown): GameInput {
  const data = object(value);
  if (data.jump !== undefined && typeof data.jump !== "boolean")
    throw new ValidationError("INVALID_INPUT", "Invalid jump.");
  for (const key of ["brake", "interact", "run"])
    if (typeof data[key] !== "boolean")
      throw new ValidationError("INVALID_INPUT", `Invalid ${key}.`);
  const result: GameInput = {
    seq: integer(data.seq, 0, 2147483647, "input sequence"),
    throttle: axis(data.throttle, "throttle"),
    turn: axis(data.turn, "steering"),
    brake: data.brake as boolean,
    jump: data.jump === true,
    interact: data.interact as boolean,
    run: data.run as boolean,
    climb: axis(data.climb ?? 0, "climb"),
    strafe: axis(data.strafe ?? 0, "strafe"),
  };
  if (data.heading !== undefined) {
    if (
      typeof data.heading !== "number" ||
      !Number.isFinite(data.heading) ||
      Math.abs(data.heading) > Math.PI * 4
    )
      throw new ValidationError("INVALID_INPUT", "Invalid heading.");
    result.heading = data.heading;
  }
  return result;
}
export function gameAction(value: unknown): GameAction {
  const data = object(value);
  if (
    !["enter", "exit", "passenger", "interact", "refloat"].includes(
      String(data.type),
    )
  )
    throw new ValidationError("INVALID_ACTION", "Unknown action.");
  if (
    data.vehicleId !== undefined &&
    (typeof data.vehicleId !== "string" ||
      !["truck", "trailer", "ferry", "boat", "crane", "heli", "ship"].includes(
        data.vehicleId,
      ))
  )
    throw new ValidationError("INVALID_ACTION", "Unknown vehicle.");
  return {
    type: data.type as GameAction["type"],
    ...(data.vehicleId !== undefined
      ? { vehicleId: data.vehicleId as GameAction["vehicleId"] }
      : {}),
  };
}

const coordinationId = (value: unknown, label: string): string => {
  if (typeof value !== "string" || value.length < 1 || value.length > 80 || /[\s<>\u0000-\u001f\u007f]/.test(value))
    throw new ValidationError("INVALID_TEAM_MESSAGE", `Invalid ${label}.`);
  return value;
};
export function teamCommand(value: unknown): TeamCommandRequest {
  const data = object(value);
  if (typeof data.key !== "string" || !Object.hasOwn(TEAM_COMMANDS, data.key))
    throw new ValidationError("INVALID_TEAM_MESSAGE", "Choose one of the available team commands.");
  return { key: data.key as TeamCommandRequest["key"],
    ...(data.targetPlayerId !== undefined ? { targetPlayerId: coordinationId(data.targetPlayerId, "teammate") } : {}),
    ...(data.taskId !== undefined ? { taskId: coordinationId(data.taskId, "task") } : {}) };
}
export function teamChat(value: unknown): string {
  const raw = object(value).text;
  if (typeof raw !== "string" || raw.length > 512) throw new ValidationError("INVALID_CHAT", `Use 1–${TEAM_LIMITS.chatLength} characters.`);
  const text = raw.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069<>]/g, "").replace(/\s+/g, " ").trim();
  if (!text || text.length > TEAM_LIMITS.chatLength) throw new ValidationError("INVALID_CHAT", `Use 1–${TEAM_LIMITS.chatLength} characters.`);
  return text;
}
export function teamMarker(value: unknown): TeamMarkerRequest {
  const data = object(value), { minX, maxX, minZ, maxZ } = TEAM_MAP_BOUNDS;
  if (!(TEAM_MARKER_KINDS as readonly unknown[]).includes(data.kind) || typeof data.x !== "number" || typeof data.z !== "number" || !Number.isFinite(data.x) || !Number.isFinite(data.z) || data.x < minX || data.x > maxX || data.z < minZ || data.z > maxZ)
    throw new ValidationError("INVALID_MARKER", "Choose a marker inside the mission map.");
  return { kind: data.kind as TeamMarkerRequest["kind"], x: Math.round(data.x * 10) / 10, z: Math.round(data.z * 10) / 10,
    ...(data.taskId !== undefined ? { taskId: coordinationId(data.taskId, "task") } : {}) };
}
export function teamTask(value: unknown): TeamTaskRequest {
  const data = object(value);
  if (!["claim", "assign", "accept", "release", "complete"].includes(String(data.action)))
    throw new ValidationError("INVALID_TEAM_MESSAGE", "Choose a valid task action.");
  return { action: data.action as TeamTaskRequest["action"], taskId: coordinationId(data.taskId, "task"),
    ...(data.playerId !== undefined ? { playerId: coordinationId(data.playerId, "teammate") } : {}) };
}
