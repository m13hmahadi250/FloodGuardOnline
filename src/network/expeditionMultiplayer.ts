import type {
  GameInput,
  PlayerGameState,
  VehicleState,
  WorldSnapshot,
} from "../../shared/gameTypes";
import { ZERO_INPUT } from "../../shared/gameTypes";
import { stepPlayer, stepVehicle } from "../../shared/vehiclePhysics";
import type { MultiplayerClient } from "./multiplayerClient";
import {
  SnapshotBuffer,
  interpolateCurrentPose,
  angleDelta,
} from "./networkInterpolation";

/** Bridges authoritative game facts to the original expedition, without allowing render code to mutate the room. */
export class ExpeditionMultiplayer {
  readonly history = new SnapshotBuffer<WorldSnapshot>(100, 40, { adaptive: true, minDelayMs: 70, maxDelayMs: 240, expectedIntervalMs: 50 });
  latest?: WorldSnapshot;
  view?: WorldSnapshot;
  private unsubscribe: () => void;
  private lastRound = -1;
  private lastStamp = "";
  private nextSend = 0;
  private seq = 0;
  private pending: { seq: number; input: GameInput; at: number; duration: number }[] = [];
  private lastInputAt = 0;
  private reconciliationError = 0;
  private replaySeconds = 0;
  private stale = false;
  private predicted?: VehicleState | PlayerGameState;
  private predictedId = "";
  private predictionTime = 0;
  private rendered?: VehicleState | PlayerGameState;
  private accumulator = 0;
  private currentInput: GameInput = { ...ZERO_INPUT };
  private disconnected = false;
  private inputTimer: ReturnType<typeof setInterval>;

  constructor(
    readonly client: MultiplayerClient,
    private inputSource?: () => Omit<GameInput, "seq">,
  ) {
    this.unsubscribe = client.onChange(() => this.receive());
    this.receive();
    // Input delivery must continue between slow graphics frames. The provider
    // reads live keyboard/HUD state, including release and local pause events.
    this.inputTimer = setInterval(
      () => this.transmit(performance.now()),
      1000 / 30,
    );
    (this.inputTimer as unknown as { unref?: () => void }).unref?.();
  }

  private transmit(now: number): void {
    if (
      !this.latest ||
      this.latest.done ||
      !this.client.connected ||
      document.hidden ||
      now + 1 < this.nextSend
    )
      return;
    this.nextSend = now + 1000 / 30;
    this.currentInput = {
      ...(this.inputSource?.() || this.currentInput),
      seq: ++this.seq,
    };
    this.client.sendInput(this.currentInput);
    const duration = this.lastInputAt ? Math.max(1 / 120, Math.min(.1, (now - this.lastInputAt) / 1000)) : 1 / 30;
    this.lastInputAt = now;
    this.pending.push({ seq: this.seq, input: { ...this.currentInput }, at: now, duration });
    if (this.pending.length > 90)
      this.pending.splice(0, this.pending.length - 90);
  }

  private receive(): void {
    const world = this.client.world;
    if (!world) return;
    const stamp = `${world.round}:${world.elapsed}:${world.revision}`;
    if (stamp === this.lastStamp) return;
    this.lastStamp = stamp;
    this.latest = world;
    if (this.lastRound !== world.round) {
      this.lastRound = world.round;
      this.history.clear();
      this.pending.length = 0;
      this.predicted = this.rendered = undefined;
      this.predictedId = "";
      this.accumulator = 0;
      this.lastInputAt = 0;
      this.reconciliationError = this.replaySeconds = 0;
    }
    const now = performance.now();
    this.history.push(world, now, world.elapsed * 1000);
    const player = world.players[this.client.sessionId];
    if (!player) return;
    this.seq = Math.max(this.seq, player.ack || 0);
    this.pending = this.pending.filter((p) => p.seq > player.ack && now - p.at < 1500);
    const own =
      player.vehicleId && player.seat === -1
        ? world.vehicles[player.vehicleId]
        : undefined;
    const id =
      own && own.kind !== "crane" ? own.id : player.vehicleId ? "" : player.id;
    if (!id) {
      this.predicted = this.rendered = undefined;
      this.predictedId = "";
      return;
    }
    if (id !== this.predictedId) {
      this.pending.length = 0;
      this.rendered = undefined;
      this.predictedId = id;
    }
    // Only movement is predicted. Rescue, ownership, cargo, damage and checkpoints wait for the server.
    const previousPrediction = this.predicted;
    this.predicted = structuredClone(own || player);
    this.predictionTime = world.elapsed;
    // A loss/stall must not replay seconds of obsolete movement or monopolize
    // the main thread. Replay at most 500 ms of recent unacknowledged controls.
    const replay: { input: GameInput; duration: number }[] = [];
    let remaining = .5;
    for (let i = this.pending.length - 1; i >= 0 && remaining > .00001; i--) {
      const duration = Math.min(remaining, this.pending[i].duration);
      replay.push({ input: this.pending[i].input, duration }); remaining -= duration;
    }
    this.replaySeconds = .5 - remaining;
    for (let i = replay.length - 1; i >= 0; i--) this.integrate(this.predicted, replay[i].input, replay[i].duration, world);
    this.reconciliationError = previousPrediction ? Math.hypot(previousPrediction.x - this.predicted.x, previousPrediction.z - this.predicted.z) : 0;
  }

  private integrate(
    entity: VehicleState | PlayerGameState,
    input: GameInput,
    dt: number,
    world: WorldSnapshot,
  ): void {
    // Weather, current and wave response use simulated time. Replaying every
    // input against the same packet timestamp would freeze gusts during replay.
    // Only this shallow context's elapsed is changed; authority is immutable.
    const context = { ...world, elapsed: this.predictionTime };
    for (
      let remaining = Math.min(dt, 0.1);
      remaining > 0.00001;
      remaining -= 1 / 120
    ) {
      const h = Math.min(1 / 120, remaining);
      context.elapsed += h;
      if ("kind" in entity) stepVehicle(entity, input, h, context);
      else stepPlayer(entity, input, h, context);
    }
    this.predictionTime = context.elapsed;
  }

  update(
    dt: number,
    now: number,
    raw: Omit<GameInput, "seq">,
  ): WorldSnapshot | undefined {
    if (!this.latest) return;
    const connected = this.client.connected && !document.hidden;
    this.currentInput = { ...(connected ? raw : ZERO_INPUT), seq: this.seq };
    if (connected) this.transmit(now);
    if (!connected && !this.disconnected) {
      this.client.sendInput({ ...ZERO_INPUT, seq: ++this.seq });
      this.pending.length = 0;
      this.predicted = this.rendered = undefined;
    }
    this.disconnected = !connected;
    const sample = this.history.sample(now);
    this.stale = !!sample?.stale;
    const base = this.latest;
    const vehicles: WorldSnapshot["vehicles"] = {},
      players: WorldSnapshot["players"] = {};
    for (const [id, target] of Object.entries(base.vehicles)) {
      const a = sample?.a.vehicles[id],
        b = sample?.b.vehicles[id] || target;
      const stable = a?.parentId === b.parentId && b.parentId === target.parentId && b.active === target.active && b.owner === target.owner;
      vehicles[id] = stable ? interpolateCurrentPose(a, b, target, sample?.alpha ?? 1) : { ...target };
      if (stable && a?.dynamics && b.dynamics) {
        const alpha = sample?.alpha ?? 1,
          dynamics = { ...target.dynamics };
        for (const key of [
          "traction",
          "slip",
          "rpm",
          "pitch",
          "roll",
          "draft",
          "heave",
        ] as const)
          dynamics[key] =
            a.dynamics[key] + (b.dynamics[key] - a.dynamics[key]) * alpha;
        vehicles[id].dynamics = dynamics;
      }
      if (stable && a?.heli && b.heli) {
        const alpha = sample?.alpha ?? 1;
        vehicles[id].heli = {
          ...target.heli!,
          pitch: a.heli.pitch + (b.heli.pitch - a.heli.pitch) * alpha,
          roll: a.heli.roll + (b.heli.roll - a.heli.roll) * alpha,
          rpm: a.heli.rpm + (b.heli.rpm - a.heli.rpm) * alpha,
        };
      }
    }
    for (const [id, target] of Object.entries(base.players)) {
      const a = sample?.a.players[id],
        b = sample?.b.players[id] || target;
      const stable = a?.vehicleId === b.vehicleId && b.vehicleId === target.vehicleId && b.supportId === target.supportId;
      players[id] = stable ? interpolateCurrentPose(a, b, target, sample?.alpha ?? 1) : { ...target };
      players[id].target = target.target;
      players[id].hold = target.hold;
    }
    if (this.predicted && connected && !base.done && !sample?.stale) {
      this.integrate(this.predicted, this.currentInput, dt, base);
      if (
        !this.rendered ||
        Math.hypot(
          this.rendered.x - this.predicted.x,
          this.rendered.z - this.predicted.z,
        ) > 12
      ) {
        this.rendered = { ...this.predicted };
      } else {
        const weight = 1 - Math.exp(-22 * dt);
        this.rendered.x += (this.predicted.x - this.rendered.x) * weight;
        this.rendered.y += (this.predicted.y - this.rendered.y) * weight;
        this.rendered.z += (this.predicted.z - this.rendered.z) * weight;
        this.rendered.heading +=
          angleDelta(this.rendered.heading, this.predicted.heading) * weight;
      }
      if ("kind" in this.predicted) {
        const key = this.predicted.id;
        vehicles[key] = {
          ...this.predicted,
          x: this.rendered.x,
          y: this.rendered.y,
          z: this.rendered.z,
          heading: this.rendered.heading,
        };
        const me = players[this.client.sessionId];
        if (me) {
          me.x = vehicles[key].x;
          me.y = vehicles[key].y;
          me.z = vehicles[key].z;
        }
      } else
        players[this.client.sessionId] = {
          ...this.predicted,
          x: this.rendered.x,
          y: this.rendered.y,
          z: this.rendered.z,
          heading: this.rendered.heading,
          target: base.players[this.client.sessionId]?.target,
        };
    }
    const items: WorldSnapshot["items"] = {};
    for (const [id, target] of Object.entries(base.items)) {
      const a = sample?.a.items[id],
        b = sample?.b.items[id] || target;
      const stable = a?.parentId === b.parentId && a?.loc === b.loc && b.parentId === target.parentId && b.loc === target.loc;
      // Static/attached cargo needs current authoritative parent/location, not
      // independent presentation work. Moving free/hook cargo remains smooth.
      items[id] = stable && !target.parentId ? interpolateCurrentPose(a, b, target, sample?.alpha ?? 1) : { ...target };
    }
    const crane = { ...base.crane };
    if (sample && sample.a.crane.liftId === sample.b.crane.liftId && sample.b.crane.liftId === base.crane.liftId) {
      for (const key of ["tz", "hy", "swayZ"] as const)
        crane[key] =
          sample.a.crane[key] +
          (sample.b.crane[key] - sample.a.crane[key]) * sample.alpha;
    }
    const traffic = base.traffic.map((target, i) => {
      const a = sample?.a.traffic?.[i],
        b = sample?.b.traffic?.[i] || target;
      return interpolateCurrentPose(a, b, target, sample?.alpha ?? 1);
    });
    this.view = { ...base, vehicles, players, items, crane, traffic };
    return this.view;
  }

  get diagnostics() {
    return { ...this.history.statistics, unacknowledgedInputs: this.pending.length, replaySeconds: this.replaySeconds,
      reconciliationErrorM: this.reconciliationError, stale: this.stale };
  }

  /** Teammates share the existing moving minimap projection. */
  drawMap(
    ctx: CanvasRenderingContext2D,
    X: (x: number) => number,
    Y: (z: number) => number,
  ): void {
    if (!this.view || !this.client.snapshot) return;
    ctx.save();
    for (const [id, p] of Object.entries(this.view.players)) {
      if (id === this.client.sessionId) continue;
      const px = Math.min(ctx.canvas.width - 8, Math.max(8, X(p.x))),
        py = Math.min(ctx.canvas.height - 8, Math.max(8, Y(p.z)));
      ctx.globalAlpha = p.connected ? 1 : 0.4;
      ctx.fillStyle = this.client.snapshot.players[id]?.color || "#46c2b5";
      ctx.strokeStyle = "#112f36";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  dispose(): void {
    clearInterval(this.inputTimer);
    this.unsubscribe();
    this.history.clear();
    this.pending.length = 0;
  }
}
