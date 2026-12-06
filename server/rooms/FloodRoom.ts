import { randomInt } from "node:crypto";
import {
  Room,
  ServerError,
  type AuthContext,
  type Client,
} from "@colyseus/core";
import {
  FloodRoomState,
  PlayerSchema,
  VehicleSchema,
  CargoSchema,
  TrafficSchema,
} from "../../shared/networkSchemas";
import {
  QUICK_CHAT,
  PLAYER_COLORS,
  type CoordinationMessage,
} from "../../shared/networkTypes";
import { ExpeditionSimulation } from "../../shared/expeditionSimulation";
import {
  gameAction,
  gameInput,
  joinProfile,
  object,
  profile,
  roomOptions,
  settings,
  teamCommand,
  teamChat,
  teamMarker,
  teamTask,
  ValidationError,
} from "../validation/messages";
import { RateLimiter } from "../services/rateLimiter";
import { originAllowed, serverConfig } from "../config/config";
import { TeamCoordinator } from "../services/teamCoordinator";

const codes = new Set<string>();
const joinLimits = new RateLimiter(40, 0.75);
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const motionFields = [
  "x",
  "y",
  "z",
  "heading",
  "vehicleId",
  "seat",
  "ack",
  "ackSince",
  "hold",
  "interaction",
  "animation",
  "connected",
  "supportId",
  "jumpOffset",
  "verticalVelocity",
  "jumpHeld",
] as const;
const vehicleFields = [
  "kind",
  "x",
  "y",
  "z",
  "heading",
  "speed",
  "lat",
  "yawV",
  "curSteer",
  "throttleWater",
  "engineLever",
  "yawRate",
  "brakeLatch",
  "health",
  "throttle",
  "turn",
  "brake",
  "acceleration",
  "grounded",
  "sliding",
  "hop",
  "owner",
  "parentId",
  "active",
] as const;
type Metadata = { missionId: number; phase: string; protocolVersion: string };

/** One authoritative expedition, independent of any browser or room host. */
export class FloodRoom extends Room<{
  state: FloodRoomState;
  metadata: Metadata;
}> {
  state = new FloodRoomState();
  maxClients = 4;
  patchRate = 50;
  maxMessagesPerSecond = 90;
  autoDispose = true;
  autoBatchMessages = true;
  simulation?: ExpeditionSimulation;
  private actions = new RateLimiter(12, 8, 8);
  private management = new RateLimiter(10, 3, 8);
  private chatter = new RateLimiter(3, 0.5, 8);
  private markers = new RateLimiter(3, 0.5, 8);
  private coordination = new TeamCoordinator();
  private nextCoordination = 0;
  private lastInput = new Map<string, { sequence: number; at: number; stopped?: boolean }>();
  private removed = new Set<string>();
  private cancelReconnect = new Map<string, () => void>();
  private lastActivity = Date.now();
  private starting = false;
  private snapshotDirty = true;
  private publishedRevision = -1;

  static async onAuth(_token: string, value: unknown, context: AuthContext) {
    if (!originAllowed(context.headers.get("origin")))
      throw new ServerError(
        403,
        "ORIGIN_DENIED: This website is not allowed to connect.",
      );
    if (!joinLimits.allow(context.ip || "anonymous"))
      throw new ServerError(
        429,
        "RATE_LIMIT: Too many connection attempts. Try again shortly.",
      );
    try {
      return joinProfile(value);
    } catch (error) {
      throw FloodRoom.authenticationError(error);
    }
  }

  async onCreate(value: unknown) {
    const options = roomOptions(value);
    if (codes.size >= serverConfig.maxRooms)
      throw new ServerError(503, "SERVER_FULL: All expedition slots are busy.");
    let code: string;
    do {
      code = `FLOOD-${Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("")}`;
    } while (codes.has(code));
    // Synchronous allocation prevents duplicate codes within this single-process deployment.
    codes.add(code);
    this.roomId = code;
    this.state.code = code;
    Object.assign(this.state, {
      missionId: options.missionId,
      capacity: options.capacity,
      isPublic: options.isPublic,
      truckVariant: options.truckVariant ?? 0,
      boatVariant: options.boatVariant ?? 0,
    });
    this.maxClients = options.capacity;
    await this.updateListing();
    this.setFixedTimestep(({ dt }) => this.tick(dt), 30);
    this.clock.setInterval(() => {
      if (
        this.state.phase === "lobby" &&
        Date.now() - this.lastActivity > serverConfig.lobbyMinutes * 60000
      ) {
        this.broadcast("error", {
          code: "ROOM_EXPIRED",
          message: "This inactive lobby has expired. Create a new expedition.",
        });
        void this.disconnect(4012);
      }
    }, 30000);
  }

  onJoin(client: Client, value: unknown) {
    if (this.state.phase !== "lobby")
      throw new ServerError(
        409,
        "MISSION_STARTED: This expedition is already underway.",
      );
    const data = profile(client.auth || value);
    const usedColors = new Set(
      [...this.state.players.values()].map((player) => player.color),
    );
    if (usedColors.has(data.color))
      data.color =
        PLAYER_COLORS.find((color) => !usedColors.has(color)) || data.color;
    const player = new PlayerSchema();
    Object.assign(player, data, { id: client.sessionId, connected: true });
    this.state.players.set(client.sessionId, player);
    if (!this.state.hostId) this.state.hostId = client.sessionId;
    this.lastActivity = Date.now();
    this.updateCoordination(true);
    this.broadcast(
      "notice",
      { text: `${player.nickname} joined the rescue team.` },
      { afterNextPatch: true },
    );
  }

  messages = {
    ready: (client: Client, value: unknown) =>
      this.handle(client, () => {
        this.requireLobby();
        const data = object(value);
        if (typeof data.ready !== "boolean")
          throw new ValidationError(
            "INVALID_MESSAGE",
            "Ready must be true or false.",
          );
        this.player(client).ready = data.ready;
      }),
    profile: (client: Client, value: unknown) =>
      this.handle(client, () => {
        const data = object(value);
        const current = this.player(client);
        const updated = profile({
          nickname: current.nickname,
          color: current.color,
          appearance: current.appearance,
          role: current.role,
          ...data,
        });
        if (
          [...this.state.players.values()].some(
            (player) =>
              player.id !== current.id && player.color === updated.color,
          )
        )
          throw new ValidationError(
            "COLOR_TAKEN",
            "That color belongs to a teammate. Choose another color.",
          );
        Object.assign(current, updated);
        if (this.state.phase === "lobby") current.ready = false;
        this.updateCoordination(true);
      }),
    settings: (client: Client, value: unknown) =>
      this.handle(client, async () => {
        this.requireHost(client);
        this.requireLobby();
        const selected = settings(value, this.state);
        if (selected.capacity < this.state.players.size)
          throw new ValidationError(
            "ROOM_CAPACITY",
            "Capacity cannot be smaller than the current team.",
          );
        Object.assign(this.state, selected);
        this.maxClients = selected.capacity;
        for (const player of this.state.players.values()) player.ready = false;
        await this.updateListing();
      }),
    start: (client: Client) =>
      this.handle(client, () => {
        this.requireHost(client);
        this.requireLobby();
        return this.startMission();
      }),
    restart: (client: Client) =>
      this.handle(client, () => {
        this.requireHost(client);
        if (this.state.phase === "lobby")
          throw new ValidationError(
            "NOT_STARTED",
            "Start the expedition from the lobby.",
          );
        return this.startMission(true);
      }),
    kick: (client: Client, value: unknown) =>
      this.handle(client, () => {
        this.requireHost(client);
        const id = object(value).sessionId;
        if (typeof id !== "string" || id === client.sessionId)
          throw new ValidationError("INVALID_TARGET", "Choose another player.");
        const target = this.clients.getById(id);
        const cancelReservation = this.cancelReconnect.get(id);
        if (!target && !cancelReservation)
          throw new ValidationError(
            "PLAYER_UNAVAILABLE",
            "That player is no longer in this room.",
          );
        this.removed.add(id);
        if (!target) {
          // The public Colyseus Deferred cancellation also invalidates the old
          // token and performs normal seat/onLeave cleanup. No private room
          // reservation data or client-controlled identity is manipulated.
          cancelReservation!();
          return;
        }
        target.send("error", {
          code: "REMOVED",
          message: "The host removed you from this expedition.",
        });
        target.leave(4013);
      }),
    input: (client: Client, value: unknown) =>
      this.handle(
        client,
        () => {
          if (this.state.phase !== "playing" || !this.simulation) return;
          const input = gameInput(value);
          const last = this.lastInput.get(client.sessionId);
          if (last && input.seq <= last.sequence) return;
          this.lastInput.set(client.sessionId, {
            sequence: input.seq,
            at: Date.now(),
          });
          this.simulation.setInput(client.sessionId, input);
        },
        "input",
      ),
    action: (client: Client, value: unknown) =>
      this.handle(
        client,
        () => {
          if (this.state.phase !== "playing" || !this.simulation)
            throw new ValidationError(
              "NOT_PLAYING",
              "The expedition is not running.",
            );
          const result = this.simulation.action(
            client.sessionId,
            gameAction(value),
          );
          if (!result.ok)
            throw new ValidationError(
              "ACTION_DENIED",
              result.message || "That action is not available here.",
            );
        },
        "action",
      ),
    chat: (client: Client, value: unknown) =>
      this.handle(
        client,
        () => {
          const key = object(value).key;
          if (typeof key !== "string" || !Object.hasOwn(QUICK_CHAT, key))
            throw new ValidationError(
              "INVALID_CHAT",
              "Choose a quick message.",
            );
          this.updateCoordination(true);
          const message = this.coordination.command(client.sessionId, { key: key as keyof typeof QUICK_CHAT });
          this.broadcast("chat", message);
          this.updateCoordination(true);
        },
        "chat",
      ),
    teamCommand: (client: Client, value: unknown) => this.handle(client, () => {
      this.updateCoordination(true);
      const message = this.coordination.command(client.sessionId, teamCommand(value));
      this.broadcast("chat", message);
      this.updateCoordination(true);
    }, "chat"),
    teamChat: (client: Client, value: unknown) => this.handle(client, () => {
      this.updateCoordination(true);
      const message = this.coordination.chat(client.sessionId, teamChat(value));
      this.broadcast("chat", message);
      this.updateCoordination(true);
    }, "chat"),
    teamMarker: (client: Client, value: unknown) => this.handle(client, () => {
      this.updateCoordination(true);
      this.coordination.marker(client.sessionId, teamMarker(value));
      this.updateCoordination(true);
    }, "marker"),
    teamTask: (client: Client, value: unknown) => this.handle(client, () => {
      this.updateCoordination(true);
      this.coordination.taskRequest(client.sessionId, this.state.hostId, teamTask(value));
      this.updateCoordination(true);
    }),
    ping: (client: Client, value: unknown) =>
      this.handle(
        client,
        () => {
          const at = object(value).at;
          if (typeof at !== "number" || !Number.isFinite(at) || at < 0)
            throw new ValidationError("INVALID_MESSAGE", "Invalid heartbeat.");
          client.send("pong", { at, serverTime: Date.now() });
        },
        "heartbeat",
      ),
  };

  onDrop(client: Client, code?: number) {
    // Policy violations, kicks and server lifecycle closures are terminal.
    // Only transport loss receives a reserved reconnection seat.
    if (
      this.removed.has(client.sessionId) ||
      [1008, 1009, 4002, 4012, 4013, 4014].includes(code || 0)
    )
      return;
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    player.connected = false;
    player.ready = false;
    this.simulation?.disconnectPlayer(client.sessionId);
    this.lastInput.delete(client.sessionId);
    this.snapshotDirty = true;
    const reservation = this.allowReconnection(
      client,
      serverConfig.reconnectionSeconds,
    );
    this.cancelReconnect.set(client.sessionId, () => reservation.reject());
    this.electHost();
    this.updateCoordination(true);
    this.broadcast("notice", {
      text: `${player.nickname} lost connection. Their seat is held for ${serverConfig.reconnectionSeconds} seconds.`,
    });
  }

  onReconnect(client: Client) {
    this.snapshotDirty = true;
    this.cancelReconnect.delete(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    player.connected = true;
    this.simulation?.reconnectPlayer(client.sessionId);
    this.lastInput.delete(client.sessionId);
    this.lastActivity = Date.now();
    this.electHost();
    this.publishSnapshot();
    this.updateCoordination(true);
    this.broadcast(
      "notice",
      { text: `${player.nickname} reconnected.` },
      { afterNextPatch: true },
    );
  }

  onLeave(client: Client) {
    this.snapshotDirty = true;
    this.cancelReconnect.delete(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    this.simulation?.removePlayer(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.lastInput.delete(client.sessionId);
    this.actions.delete(client.sessionId);
    this.management.delete(client.sessionId);
    this.chatter.delete(client.sessionId);
    this.markers.delete(client.sessionId);
    this.removed.delete(client.sessionId);
    this.electHost();
    this.updateCoordination(true);
    if (player)
      this.broadcast("notice", {
        text: `${player.nickname} left the expedition.`,
      });
  }

  onBeforePatch() {
    this.publishSnapshot();
    this.updateCoordination();
  }
  onDispose() {
    codes.delete(this.roomId);
    this.lastInput.clear();
    this.cancelReconnect.clear();
    this.simulation = undefined;
    this.coordination.reset(0);
  }
  onBeforeShutdown() {
    this.broadcast("error", {
      code: "SERVER_RESTART",
      message:
        "The expedition server is restarting. This room cannot be restored after the process exits.",
    });
    void this.disconnect(4014);
  }

  private tick(dt: number) {
    if (this.state.phase !== "playing" || !this.simulation) return;
    const now = Date.now();
    for (const [id, last] of this.lastInput) {
      if (!last.stopped && now - last.at > 750) {
        this.simulation.setInput(id, {
          seq: last.sequence,
          throttle: 0,
          turn: 0,
          brake: true,
          interact: false,
          run: false,
          climb: 0,
          strafe: 0,
        });
        last.stopped = true;
      }
    }
    // Pause mission time during a whole-team outage; ownership is already released.
    if (![...this.state.players.values()].some((player) => player.connected))
      return;
    this.simulation.tick(dt);
    const snapshot = this.simulation.getSnapshot();
    if (snapshot.done) {
      this.state.phase = snapshot.success ? "success" : "failed";
      void this.updateListing();
    }
  }

  private publishSnapshot() {
    if (!this.simulation) {
      // Lobby readiness still patches immediately; an otherwise idle lobby does
      // not need to send a timestamp-only packet twenty times every second.
      if (Date.now() - this.state.serverTime >= 1000)
        this.state.serverTime = Date.now();
      return;
    }
    const snapshot = this.simulation.getSnapshot();
    // Preserve full live 20 Hz patches, but avoid allocating/stringifying the
    // unchanged finished world or an expedition paused during a full-team outage.
    if (!this.snapshotDirty && snapshot.revision === this.publishedRevision) return;
    this.snapshotDirty = false;
    this.publishedRevision = snapshot.revision;
    this.state.serverTime = Date.now();
    this.state.simTime = snapshot.elapsed;
    this.state.revision = snapshot.revision;
    this.state.hoverT = snapshot.hoverT;
    this.state.winchT = snapshot.winchT;
    Object.assign(this.state.crane, snapshot.crane);
    for (const [id, source] of Object.entries(snapshot.players)) {
      const target = this.state.players.get(id);
      if (!target) continue;
      for (const field of motionFields)
        (target as unknown as Record<string, unknown>)[field] = source[field];
      target.target = JSON.stringify(source.target);
    }
    for (const [id, source] of Object.entries(snapshot.vehicles)) {
      let target = this.state.vehicles.get(id);
      if (!target) {
        target = new VehicleSchema();
        target.id = id;
        this.state.vehicles.set(id, target);
      }
      for (const field of vehicleFields)
        (target as unknown as Record<string, unknown>)[field] = source[field];
      Object.assign(target.dynamics, source.dynamics);
      target.extra = JSON.stringify({
        ...(source.heli ? { heli: source.heli } : {}),
        ...(source.trailer ? { trailer: source.trailer } : {}),
      });
    }
    for (const id of this.state.vehicles.keys())
      if (!snapshot.vehicles[id]) this.state.vehicles.delete(id);
    for (const [id, source] of Object.entries(snapshot.items)) {
      let target = this.state.items.get(id);
      if (!target) {
        target = new CargoSchema();
        this.state.items.set(id, target);
      }
      Object.assign(target, source);
    }
    for (const id of this.state.items.keys())
      if (!snapshot.items[id]) this.state.items.delete(id);
    for (const source of snapshot.traffic || []) {
      let target = this.state.traffic.get(source.id);
      if (!target) {
        target = new TrafficSchema();
        this.state.traffic.set(source.id, target);
      }
      Object.assign(target, source);
    }
    const trafficIds = new Set(
      (snapshot.traffic || []).map((vehicle) => vehicle.id),
    );
    for (const id of this.state.traffic.keys())
      if (!trafficIds.has(id)) this.state.traffic.delete(id);
    const {
      players: _players,
      vehicles: _vehicles,
      elapsed: _elapsed,
      items: _items,
      crane: _crane,
      revision: _revision,
      hoverT: _hoverT,
      winchT: _winchT,
      traffic: _traffic,
      ...discrete
    } = snapshot;
    this.state.game = JSON.stringify(discrete);
  }

  private async startMission(restarting = false) {
    if (this.starting) return;
    const players = [...this.state.players.values()];
    if (players.filter((player) => player.connected).length < 2)
      throw new ValidationError(
        "TEAM_TOO_SMALL",
        "At least two connected players are needed to start.",
      );
    if (
      !restarting &&
      players.some((player) => !player.connected || !player.ready)
    )
      throw new ValidationError(
        "TEAM_NOT_READY",
        "Every player must be connected and ready.",
      );
    this.starting = true;
    try {
      this.simulation = new ExpeditionSimulation(this.state.missionId, {
        truck: this.state.truckVariant,
        boat: this.state.boatVariant,
      });
      this.snapshotDirty = true;
      this.publishedRevision = -1;
      this.state.round++;
      this.simulation.world.round = this.state.round;
      this.coordination.reset(this.state.round);
      this.lastInput.clear();
      for (const player of [...players].sort(
        (a, b) => Number(b.connected) - Number(a.connected),
      )) {
        const gamePlayer = this.simulation.addPlayer(player.id);
        gamePlayer.connected = player.connected;
        if (!player.connected) this.simulation.disconnectPlayer(player.id);
      }
      this.state.phase = "playing";
      await this.lock();
      await this.updateListing();
      this.publishSnapshot();
      this.updateCoordination(true);
      this.broadcast("notice", {
        text: restarting
          ? "The team restarted the expedition."
          : "All stations, begin the rescue operation.",
      });
    } finally {
      this.starting = false;
    }
  }

  private player(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !player.connected)
      throw new ValidationError(
        "NOT_CONNECTED",
        "Reconnect before performing an action.",
      );
    return player;
  }
  private updateCoordination(force = false) {
    const now = Date.now();
    // Mission tasks and text change slowly. Keep them off the physics loop and
    // out of the 20 Hz transform stream; direct team requests still publish now.
    if (!force && now < this.nextCoordination) return;
    this.nextCoordination = now + 1000;
    this.state.coordination = this.coordination.sync(this.simulation?.world,
      [...this.state.players.values()].map(p => ({ id: p.id, nickname: p.nickname, connected: p.connected, role: p.role as import("../../shared/networkTypes").PlayerRole, x: this.simulation?.players[p.id]?.x ?? p.x, z: this.simulation?.players[p.id]?.z ?? p.z })), now);
    if (this.simulation) for (const p of this.state.players.values()) {
      const task = this.coordination.state.tasks.find(t => t.assignedTo === p.id && t.status === "accepted" && (t.id.startsWith("rescue:fam") || t.id === "rescue:patient" || t.id.startsWith("shelter:") || t.id.startsWith("delivery:") || t.id.startsWith("depot:") || t.id.startsWith("inspection:")));
      let objective = task?.id;
      if (objective?.startsWith("rescue:")) objective = objective.slice(7);
      else if (objective?.startsWith("shelter:")) objective = this.state.missionId === 3 ? "clinic" : "school";
      else if (objective?.startsWith("delivery:")) objective = ({ lifejackets: "lj", food: "food", sacks: "pallets" } as Record<string, string>)[objective.slice(9)];
      this.simulation.setCrewObjective(p.id, objective);
    }
  }
  private requireHost(client: Client) {
    if (this.state.hostId !== client.sessionId)
      throw new ValidationError("HOST_ONLY", "Only the room host can do that.");
  }
  private requireLobby() {
    if (this.state.phase !== "lobby")
      throw new ValidationError(
        "LOBBY_ONLY",
        "These settings are available before the expedition starts.",
      );
  }
  private electHost() {
    const current = this.state.players.get(this.state.hostId);
    if (current?.connected) return;
    const next = [...this.state.players.values()].find(
      (player) => player.connected,
    );
    this.state.hostId =
      next?.id || this.state.players.keys().next().value || "";
    if (next)
      this.broadcast("notice", {
        text: `${next.nickname} is now the room host.`,
      });
  }
  private updateListing() {
    return this.setMatchmaking({
      metadata: {
        missionId: this.state.missionId,
        phase: this.state.phase,
        protocolVersion: this.state.protocolVersion,
      },
      private: !this.state.isPublic,
      maxClients: this.state.capacity,
    });
  }
  private handle(
    client: Client,
    callback: () => unknown | Promise<unknown>,
    category = "management",
  ) {
    try {
      this.player(client);
      const limiter =
        category === "action"
          ? this.actions
          : category === "chat"
            ? this.chatter
            : category === "marker"
              ? this.markers
            : category === "input"
              ? undefined
              : this.management;
      if (limiter && !limiter.allow(client.sessionId))
        throw new ValidationError(
          "RATE_LIMIT",
          "Please wait before sending another request.",
        );
      // Heartbeats prove connectivity, but must not keep abandoned lobbies alive.
      if (category !== "heartbeat") this.lastActivity = Date.now();
      if (category !== "input" && category !== "heartbeat") this.snapshotDirty = true;
      const result = callback();
      if (result && typeof (result as Promise<unknown>).catch === "function")
        return (result as Promise<unknown>).catch((error) =>
          this.report(client, error),
        );
      return result;
    } catch (error) {
      this.report(client, error);
    }
  }
  private report(client: Client, error: unknown) {
    if (error instanceof ValidationError)
      client.send("error", { code: error.code, message: error.message });
    else {
      console.error("Expedition operation failed", error);
      client.send("error", {
        code: "SERVER_ERROR",
        message: "The server could not complete that action. Try again.",
      });
    }
  }
  private static authenticationError(error: unknown) {
    return new ServerError(
      400,
      error instanceof ValidationError
        ? `${error.code}: ${error.message}`
        : "Invalid connection options.",
    );
  }
}

export function activeRoomCount() {
  return codes.size;
}
