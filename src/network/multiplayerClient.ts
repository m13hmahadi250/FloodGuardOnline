import { Client, type Room } from "@colyseus/sdk";
import { normalizeServerAddress, resolveServerAddress } from "./serverAddress";
import type {
  GameAction,
  GameInput,
  WorldSnapshot,
} from "../../shared/gameTypes";

import {
  PROTOCOL_VERSION,
  ROOM_TYPE,
  PLAYER_COLORS,
  PLAYER_ROLES,
} from "../../shared/networkTypes";
import type {
  LobbyState,
  PlayerProfile,
  RoomOptions,
  ConnectionStatus,
} from "../../shared/networkTypes";
export { PROTOCOL_VERSION, PLAYER_COLORS, PLAYER_ROLES };
export type {
  PlayerProfile,
  RoomOptions,
  ConnectionStatus,
  LobbyPlayer,
  PlayerRole,
} from "../../shared/networkTypes";
export type MultiplayerSnapshot = LobbyState;

/** Only connection tokens/preferences are stored locally; gameplay always comes from the server. */
export interface NetworkNotice {
  text: string;
  at: number;
  kind: "notice" | "error" | "chat";
}
const SESSION_KEY = "floodguard_coop_session_v1";
const PREFS_KEY = "floodguard_coop_preferences_v1";

export function defaultServerUrl(): string {
  return resolveServerAddress(import.meta.env.VITE_MULTIPLAYER_URL, location);
}
export function readPreferences(): Partial<PlayerProfile> & {
  serverUrl?: string;
} {
  try {
    const raw = JSON.parse(sessionStorage.getItem(PREFS_KEY) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return {
      nickname: typeof raw.nickname === "string" ? raw.nickname.slice(0, 24) : undefined,
      color: PLAYER_COLORS.includes(raw.color) ? raw.color : undefined,
      role: PLAYER_ROLES.includes(raw.role) ? raw.role : undefined,
      appearance: Number.isInteger(raw.appearance) && raw.appearance >= 0 && raw.appearance < 4 ? raw.appearance : undefined,
      serverUrl: typeof raw.serverUrl === "string" ? raw.serverUrl.slice(0, 2048) : undefined,
    };
  } catch {
    return {};
  }
}
export function savePreferences(
  profile: PlayerProfile,
  serverUrl: string,
): void {
  try {
    sessionStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ ...profile, serverUrl }),
    );
  } catch {
    /* Storage may be disabled. */
  }
}
export function connectionError(error: unknown): string {
  const e = error as { message?: string; code?: number };
  const text = e?.message || String(error || "Connection failed.");
  // Preserve the configuration guidance instead of masking it as a network failure.
  if (text.startsWith("Online co-op is not configured")) return text;
  if (
    /no rooms found|not found|not available|does not exist|expired|invalid room/i.test(
      text,
    )
  )
    return "This room is unavailable or expired. Check the room code with your friend, or create a new room.";
  if (/full|maxClients|locked/i.test(text))
    return "This room is full or the expedition has already started. Ask the host to return to the lobby.";
  if (/version|protocol/i.test(text))
    return "Your game and the server use different versions. Update both from the same project ZIP.";
  if (/fetch|network|websocket|connect|timeout|ECONNREFUSED/i.test(text))
    return "Could not reach the multiplayer server. Check the server address and your internet connection, then try again.";
  return text.slice(0, 280);
}

/** Owns one long-lived Colyseus connection across lobby and the existing expedition renderer. */
export class MultiplayerClient {
  readonly serverUrl: string;
  private readonly sdk: Client;
  room: Room<any, any> | null = null;
  snapshot: MultiplayerSnapshot | null = null;
  world: WorldSnapshot | undefined;
  status: ConnectionStatus = "idle";
  pingMs = 0;
  serverTimeOffset = 0;
  error = "";
  notices: NetworkNotice[] = [];
  private listeners = new Set<() => void>();
  private stateListeners = new Set<(snapshot: MultiplayerSnapshot) => void>();
  private events = new Map<string, Set<(data: any) => void>>();
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private leaving = false;
  private sequence = 0;
  private lastPong = 0;
  private lastGameJSON = "";
  private discreteGame: Record<string, unknown> | null = null;
  private generation = 0;

  constructor(serverUrl = defaultServerUrl()) {
    this.serverUrl = normalizeServerAddress(serverUrl, location.protocol);
    this.sdk = new Client(this.serverUrl, {
      // Bound failed matchmaking attempts so a dead region cannot leave the
      // lobby waiting indefinitely. Active WebSocket sessions use their own
      // heartbeat/reconnection lifecycle and are not subject to this timer.
      fetchFn: async (input, init) => {
        const controller = new AbortController();
        const upstream = init?.signal;
        const abort = () => controller.abort(upstream?.reason);
        upstream?.addEventListener("abort", abort, { once: true });
        if (upstream?.aborted) abort();
        const timeout = setTimeout(() => controller.abort(new Error("Multiplayer connection timeout. Try another available region.")), 10000);
        // Guest rooms use bearer reconnection tokens, never cross-site cookies.
        // Omit the SDK's default credentials so exact-origin public backends
        // work without credentialed CORS or third-party-cookie permission.
        try { return await fetch(input, { ...init, credentials: "omit", signal: controller.signal }); }
        finally { clearTimeout(timeout); upstream?.removeEventListener("abort", abort); }
      },
    });
  }
  get sessionId(): string {
    return this.room?.sessionId || "";
  }
  get state(): MultiplayerSnapshot | null {
    return this.snapshot;
  }
  get connected(): boolean {
    return this.status === "connected";
  }
  get connectionStatus(): ConnectionStatus {
    return this.status;
  }
  get latency(): number {
    return this.pingMs;
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  onChange(listener: (snapshot: MultiplayerSnapshot) => void): () => void {
    this.stateListeners.add(listener);
    if (this.snapshot) listener(this.snapshot);
    return () => this.stateListeners.delete(listener);
  }
  onMessage(type: string, listener: (payload: any) => void): () => void {
    if (!this.events.has(type)) this.events.set(type, new Set());
    this.events.get(type)!.add(listener);
    return () => this.events.get(type)?.delete(listener);
  }
  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }
  private notify(text: string, kind: NetworkNotice["kind"] = "notice"): void {
    this.notices = [
      ...this.notices.slice(-7),
      { text: String(text).slice(0, 280), at: Date.now(), kind },
    ];
    this.emit();
  }
  clearError(): void {
    this.error = "";
    this.emit();
  }
  private options(
    profile: PlayerProfile,
  ): PlayerProfile & { protocolVersion: string } {
    const nickname = profile.nickname.trim();
    if (nickname.length < 2 || nickname.length > 24)
      throw new Error("Choose a nickname with 2–24 characters.");
    return { ...profile, nickname, protocolVersion: PROTOCOL_VERSION };
  }
  async create(options: RoomOptions): Promise<void> {
    await this.connect(() =>
      this.sdk.create(ROOM_TYPE, { ...options, ...this.options(options) }),
    );
  }
  async join(code: string, profile: PlayerProfile): Promise<void> {
    const normalized = code.trim().toUpperCase();
    if (!/^FLOOD-[A-Z0-9]{6}$/.test(normalized))
      throw new Error("Enter a room code such as FLOOD-7KR2M9.");
    await this.connect(() =>
      this.sdk.joinById(normalized, this.options(profile)),
    );
  }
  async quickMatch(profile: PlayerProfile): Promise<void> {
    await this.connect(() => this.sdk.join(ROOM_TYPE, this.options(profile)));
  }
  private async connect(join: () => Promise<Room<any, any>>): Promise<void> {
    if (this.room || this.status === "connecting")
      throw new Error("A room connection is already active.");
    this.error = "";
    this.status = "connecting";
    this.leaving = false;
    this.snapshot = null;
    this.world = undefined;
    this.lastGameJSON = "";
    this.discreteGame = null;
    this.emit();
    const generation = ++this.generation;
    try {
      const room = await join();
      if (generation !== this.generation) {
        await room.leave();
        return;
      }
      this.attach(room);
    } catch (error) {
      if (generation !== this.generation) return;
      this.status = "error";
      this.error = connectionError(error);
      this.emit();
      throw error;
    }
  }
  async restore(): Promise<boolean> {
    let saved: { token: string; serverUrl: string; until: number } | null =
      null;
    try {
      saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    } catch {
      /* No usable token. */
    }
    if (
      !saved ||
      typeof saved.token !== "string" ||
      !Number.isFinite(saved.until) ||
      saved.serverUrl !== this.serverUrl ||
      saved.until < Date.now()
    )
      return false;
    try {
      await this.connect(() => this.sdk.reconnect(saved!.token));
      return true;
    } catch {
      this.forgetToken();
      this.status = "idle";
      this.error =
        "Your previous session has expired. Join the room again or create a new one.";
      this.emit();
      return false;
    }
  }
  private rememberToken(): void {
    if (!this.room?.reconnectionToken) return;
    try {
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          token: this.room.reconnectionToken,
          serverUrl: this.serverUrl,
          until: Date.now() + 90000,
        }),
      );
    } catch {
      /* Reconnect within the open tab still works. */
    }
  }
  private forgetToken(): void {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* Storage disabled. */
    }
  }
  private attach(room: Room<any, any>): void {
    this.room = room;
    this.status = "connected";
    this.error = "";
    this.lastPong = Date.now();
    room.reconnection.maxRetries = 12;
    room.reconnection.minDelay = 500;
    room.reconnection.maxDelay = 4000;
    this.rememberToken();
    const receive = (state: any) => {
      if (this.room !== room) return;
      const raw = typeof state?.toJSON === "function" ? state.toJSON() : state;
      if (!raw?.code || !raw.players) return;
      this.snapshot = raw as MultiplayerSnapshot;
      const gameValue = raw.game;
      if (gameValue) {
        try {
          if (
            typeof gameValue === "string" &&
            gameValue !== this.lastGameJSON
          ) {
            this.discreteGame = JSON.parse(gameValue);
            this.lastGameJSON = gameValue;
          }
          const discrete =
            typeof gameValue === "string" ? this.discreteGame : gameValue;
          const vehicles: WorldSnapshot["vehicles"] = {};
          for (const [id, value] of Object.entries(raw.vehicles || {})) {
            const v = value as Record<string, any>;
            let extra = {};
            try {
              extra = v.extra ? JSON.parse(v.extra) : {};
            } catch {
              /* Ignore malformed optional extension. */
            }
            vehicles[id] = {
              ...extra,
              ...v,
            } as WorldSnapshot["vehicles"][string];
          }
          const players: WorldSnapshot["players"] = {};
          for (const [id, value] of Object.entries(raw.players || {})) {
            const p = value as Record<string, any>;
            let target: unknown = undefined;
            try {
              target = p.target ? JSON.parse(p.target) : undefined;
            } catch {
              /* Optional target absent. */
            }
            players[id] = {
              ...p,
              id,
              seat: Number(p.seat),
              target,
            } as WorldSnapshot["players"][string];
          }
          this.world = {
            ...discrete,
            elapsed: raw.simTime,
            round: raw.round,
            revision: raw.revision,
            hoverT: raw.hoverT,
            winchT: raw.winchT,
            items: raw.items || discrete?.items || {},
            crane: raw.crane || discrete?.crane,
            traffic: Object.values(raw.traffic || {}).sort(
              (a: any, b: any) =>
                Number(a.id.split(":")[1]) - Number(b.id.split(":")[1]),
            ),
            vehicles,
            players,
          } as WorldSnapshot;
          this.sequence = Math.max(
            this.sequence,
            players[this.sessionId]?.ack || 0,
          );
        } catch {
          this.world = undefined;
        }
      } else this.world = undefined;
      this.stateListeners.forEach((listener) => listener(this.snapshot!));
      this.emit();
    };
    room.onStateChange(receive);
    room.onDrop(() => {
      if (this.room !== room || this.leaving) return;
      this.status = "reconnecting";
      this.rememberToken();
      this.notify("Connection interrupted. Reconnecting to your expedition…");
    });
    room.onReconnect(() => {
      if (this.room !== room) return;
      this.status = "connected";
      this.error = "";
      this.lastPong = Date.now();
      this.rememberToken();
      receive(room.state);
      this.notify(
        "Connection restored. Your team’s mission is still in progress.",
      );
    });
    room.onLeave((code, reason) => {
      if (this.room !== room) return;
      this.stopHeartbeat();
      this.room = null;
      this.forgetToken();
      if (!this.leaving) {
        this.status = "disconnected";
        this.error =
          reason ||
          (code === 4013
            ? "You were removed from this room by the host."
            : "The connection ended. Rejoin the room or create a new expedition.");
      } else {
        this.status = "idle";
        this.snapshot = null;
      }
      this.emit();
    });
    room.onError((_code, message) => {
      if (this.room !== room) return;
      this.error = connectionError({ message });
      this.notify(this.error, "error");
    });
    room.onMessage("*", (type, payload) => {
      if (this.room !== room) return;
      if (type === "pong" && payload && Number.isFinite(payload.at)) {
        const now = Date.now();
        const rtt = Math.max(0, now - payload.at);
        this.pingMs = Math.round(
          this.pingMs ? this.pingMs * 0.65 + rtt * 0.35 : rtt,
        );
        if (Number.isFinite(payload.serverTime))
          this.serverTimeOffset = payload.serverTime - (payload.at + rtt / 2);
        this.lastPong = now;
        if (
          this.error ===
          "The server is not responding. Waiting for the connection to recover…"
        )
          this.error = "";
        this.rememberToken();
        this.emit();
      } else if (type === "error") {
        this.error = String(
          payload?.message || "The server could not perform that action.",
        ).slice(0, 280);
        this.notify(this.error, "error");
      } else if (type === "notice")
        this.notify(payload?.text || payload?.message || "Room updated.");
      else if (type === "chat")
        this.notify(
          `${payload?.nickname || "Teammate"}: ${payload?.text || payload?.key || "Ready"}`,
          "chat",
        );
      this.events.get(String(type))?.forEach((listener) => listener(payload));
    });
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => {
      if (this.connected && this.room === room) {
        room.send("ping", { at: Date.now() });
        if (Date.now() - this.lastPong > 12000 && !this.error) {
          this.error =
            "The server is not responding. Waiting for the connection to recover…";
          this.emit();
        }
      }
    }, 2000);
    room.send("ping", { at: Date.now() });
    receive(room.state);
    this.emit();
  }
  request(type: string, payload: unknown = {}): void {
    if (!this.connected || !this.room) return;
    this.room.send(type, payload);
  }
  send(type: string, payload: unknown = {}): void {
    this.request(type, payload);
  }
  sendInput(input: Omit<GameInput, "seq"> & { seq?: number }): number {
    const seq = input.seq ?? ++this.sequence;
    this.sequence = Math.max(this.sequence, seq);
    this.request("input", { ...input, seq });
    return seq;
  }
  sendAction(action: GameAction): void {
    this.request("action", action);
  }
  async leave(): Promise<void> {
    this.leaving = true;
    this.generation++;
    this.stopHeartbeat();
    this.forgetToken();
    const room = this.room;
    this.room = null;
    this.snapshot = null;
    this.world = undefined;
    this.status = "idle";
    this.error = "";
    this.emit();
    if (room) await room.leave(true);
  }
  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = undefined;
  }
  dispose(): void {
    void this.leave().catch(() => { /* A closed transport is already disposed. */ });
    this.listeners.clear();
    this.stateListeners.clear();
    this.events.clear();
  }
}
