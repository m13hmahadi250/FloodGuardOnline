import type {
  GameInput,
  PlayerGameState,
  VehicleState,
  WorldSnapshot,
} from "../../shared/gameTypes";
import { ZERO_INPUT } from "../../shared/gameTypes";
import { seatPosition, stepPlayer, stepVehicle } from "../../shared/vehiclePhysics";
import { localPoint, worldPoint } from "../../shared/expeditionMap";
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
  /** Smoothed render clock for waves/rotors only; never a mission timer. */
  presentationTime = 0;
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
  private controls: { at: number; input: GameInput }[] = [];
  private predicted?: VehicleState | PlayerGameState;
  private predictedId = "";
  private predictionTime = 0;
  private lastAdvanceAt = 0;
  private lastSnapshotAt = 0;
  private inputClockOffset?: number;
  private correction = { x: 0, y: 0, z: 0, heading: 0 };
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
    now = Math.max(this.lastAdvanceAt, now);
    if (
      !this.latest ||
      this.latest.done ||
      !this.client.connected ||
      document.hidden ||
      now + 1 < this.nextSend
    )
      return;
    this.advancePrediction(now);
    // Do not let animation frame / timer phase continuously move the send
    // deadline. A late callback sends one current input, never a stale burst.
    this.nextSend = now + 1000 / 30;
    this.currentInput = {
      ...(this.inputSource?.() || this.currentInput),
      seq: ++this.seq,
    };
    this.rememberControl(now);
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
    const now = Math.max(this.lastAdvanceAt, performance.now());
    this.advancePrediction(now);
    this.latest = world;
    this.lastSnapshotAt = now;
    if (this.lastRound !== world.round) {
      this.lastRound = world.round;
      this.history.clear();
      this.pending.length = 0;
      this.predicted = undefined;
      this.predictedId = "";
      this.controls.length = 0;
      this.inputClockOffset = undefined;
      this.correction = { x: 0, y: 0, z: 0, heading: 0 };
      this.lastInputAt = 0;
      this.reconciliationError = this.replaySeconds = 0;
    }
    this.history.push(world, now, world.elapsed * 1000);
    const player = world.players[this.client.sessionId];
    if (!player) return;
    this.seq = Math.max(this.seq, player.ack || 0);
    // Retain the acknowledged entry as a clock anchor. Only retaining entries
    // after ack loses the partially simulated duration of that same control.
    this.pending = this.pending.filter((p) => p.seq >= player.ack && now - p.at < 1500);
    const own =
      player.vehicleId && player.seat === -1
        ? world.vehicles[player.vehicleId]
        : undefined;
    const id =
      own && own.kind !== "crane" ? own.id : player.vehicleId ? "" : player.id;
    if (!id) {
      this.predicted = undefined;
      this.predictedId = "";
      this.correction = { x: 0, y: 0, z: 0, heading: 0 };
      return;
    }
    const switched = id !== this.predictedId;
    if (switched) {
      this.pending.length = 0;
      this.controls.length = 0;
      this.inputClockOffset = undefined;
      this.correction = { x: 0, y: 0, z: 0, heading: 0 };
      this.predictedId = id;
    }
    // Only movement is predicted. Rescue, ownership, cargo, damage and checkpoints wait for the server.
    const previousPrediction = this.predicted;
    this.predicted = structuredClone(own || player);
    this.predictionTime = world.elapsed;
    const anchor = this.pending.find((p) => p.seq === player.ack);
    const precise = anchor && Number.isFinite(player.ackSince);
    if (precise) {
      const observedOffset = anchor.at - player.ackSince! * 1000;
      if (this.inputClockOffset === undefined || Math.abs(observedOffset - this.inputClockOffset) > 500)
        this.inputClockOffset = observedOffset;
      else {
        // Arrival jitter must not move the prediction clock by a whole input
        // packet on every acknowledgement. Slowly track path/clock drift,
        // while genuine long interruptions reset the anchor above.
        this.inputClockOffset += Math.max(-2, Math.min(2, (observedOffset - this.inputClockOffset) * .08));
      }
    }
    const fallback = this.pending.filter((p) => p.seq > player.ack).reduce((sum, p) => sum + p.duration, 0);
    // Map the authoritative acknowledgement back to the local control clock.
    // Render delta is never added a second time after this replay. This also
    // keeps 30/60/144 Hz clients on the same prediction timeline.
    const from = Math.max(now - 500, Math.min(now, precise
      ? world.elapsed * 1000 + this.inputClockOffset!
      : now - Math.min(.5, fallback) * 1000));
    this.replaySeconds = (now - from) / 1000;
    let cursor = from;
    let input = anchor?.input || this.controls[0]?.input || this.currentInput;
    for (const control of this.controls) {
      if (control.at <= from) { input = control.input; continue; }
      if (control.at > now) break;
      this.integrate(this.predicted, input, (control.at - cursor) / 1000, world);
      cursor = control.at;
      input = control.input;
    }
    this.integrate(this.predicted, input, (now - cursor) / 1000, world);
    this.lastAdvanceAt = now;
    this.reconciliationError = previousPrediction && !switched ? Math.hypot(previousPrediction.x - this.predicted.x, previousPrediction.y - this.predicted.y, previousPrediction.z - this.predicted.z) : 0;
    if (previousPrediction && !switched && this.reconciliationError < 12) {
      // Smooth only the correction, not the player's entire movement. A
      // chasing-position lerp adds control lag and turns packet phase into a
      // repeating acceleration/braking pulse even at constant speed.
      this.correction.x += previousPrediction.x - this.predicted.x;
      this.correction.y += previousPrediction.y - this.predicted.y;
      this.correction.z += previousPrediction.z - this.predicted.z;
      this.correction.heading += angleDelta(this.predicted.heading, previousPrediction.heading);
      if (Math.hypot(this.correction.x, this.correction.y, this.correction.z) >= 12)
        this.correction = { x: 0, y: 0, z: 0, heading: 0 };
    } else this.correction = { x: 0, y: 0, z: 0, heading: 0 };
  }

  private rememberControl(now: number): void {
    const last = this.controls[this.controls.length - 1]?.input;
    if (!last || (Object.keys(this.currentInput) as (keyof GameInput)[])
      .some((key) => key !== "seq" && last[key] !== this.currentInput[key]))
      this.controls.push({ at: now, input: { ...this.currentInput } });
    // Keep one entry before the retention boundary to know the held control.
    while (this.controls.length > 1 && this.controls[1].at < now - 1500) this.controls.shift();
    if (this.controls.length > 180) this.controls.splice(0, this.controls.length - 180);
  }

  private advancePrediction(now: number): void {
    now = Math.max(this.lastAdvanceAt, now);
    if (!this.predicted || !this.latest || this.latest.done || !this.client.connected || document.hidden) {
      this.lastAdvanceAt = now;
      return;
    }
    const seconds = Math.min(.25, Math.max(0, (now - this.lastAdvanceAt) / 1000));
    this.lastAdvanceAt = now;
    if (now - this.lastSnapshotAt > 500) return;
    this.integrate(this.predicted, this.currentInput, seconds, this.latest);
    const decay = Math.exp(-8 * seconds);
    this.correction.x *= decay;
    this.correction.y *= decay;
    this.correction.z *= decay;
    this.correction.heading *= decay;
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
      let remaining = Math.min(dt, 0.5);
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
    // requestAnimationFrame's timestamp can precede a network callback that
    // ran earlier in the same browser frame. Never integrate that time twice.
    now = Math.max(this.lastAdvanceAt, now);
    const connected = this.client.connected && !document.hidden;
    this.advancePrediction(now);
    this.currentInput = { ...(connected ? raw : ZERO_INPUT), seq: this.seq };
    this.rememberControl(now);
    if (connected) this.transmit(now);
    if (!connected && !this.disconnected) {
      this.client.sendInput({ ...ZERO_INPUT, seq: ++this.seq });
      this.pending.length = 0;
      this.predicted = undefined;
      this.controls.length = 0;
      this.correction = { x: 0, y: 0, z: 0, heading: 0 };
    }
    this.disconnected = !connected;
    const sample = this.history.sample(now);
    this.stale = !!sample?.stale;
    const base = this.latest;
    this.presentationTime = sample
      ? sample.a.elapsed + (sample.b.elapsed - sample.a.elapsed) * sample.alpha
      : base.elapsed;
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
      const pose = {
        x: this.predicted.x + this.correction.x,
        y: this.predicted.y + this.correction.y,
        z: this.predicted.z + this.correction.z,
        heading: this.predicted.heading + this.correction.heading,
      };
      if ("kind" in this.predicted) {
        const key = this.predicted.id;
        vehicles[key] = {
          ...this.predicted,
          ...pose,
        };
      } else
        players[this.client.sessionId] = {
          ...this.predicted,
          ...pose,
          target: base.players[this.client.sessionId]?.target,
        };
    }
    // A carrier, its load and occupants must use one presentation transform.
    // Interpolating a truck/boat/passenger independently from the predicted
    // ferry made the models slide against their deck between state patches.
    for (let pass = 0; pass < 2; pass++) for (const [id, target] of Object.entries(base.vehicles)) {
      const parent = vehicles[target.parentId], sourceParent = base.vehicles[target.parentId];
      if (!parent || !sourceParent || target.id === parent.id) continue;
      const local = localPoint(sourceParent, target.x, target.y, target.z);
      Object.assign(vehicles[id], worldPoint(parent, local.x, local.y, local.z), {
        heading: parent.heading + angleDelta(sourceParent.heading, target.heading),
      });
    }
    for (const [id, player] of Object.entries(players)) {
      const vehicle = vehicles[player.vehicleId];
      if (vehicle) {
        Object.assign(player, seatPosition(vehicle, player.seat));
        player.heading = vehicle.heading;
      } else if (id === this.client.sessionId && player.supportId === "ferry" && this.predicted) {
        const ferry = vehicles.ferry, source = base.vehicles.ferry;
        const local = localPoint(source, player.x, player.y, player.z);
        Object.assign(player, worldPoint(ferry, local.x, local.y, local.z));
      }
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
    for (let pass = 0; pass < 2; pass++) for (const [id, target] of Object.entries(base.items)) {
      const parent = vehicles[target.parentId] || items[target.parentId];
      const sourceParent = base.vehicles[target.parentId] || base.items[target.parentId];
      if (!parent || !sourceParent || id === target.parentId) continue;
      const local = localPoint(sourceParent, target.x, target.y, target.z);
      Object.assign(items[id], worldPoint(parent, local.x, local.y, local.z), {
        heading: parent.heading + angleDelta(sourceParent.heading, target.heading),
      });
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
    const ack = this.latest?.players[this.client.sessionId]?.ack ?? -1;
    return { ...this.history.statistics, unacknowledgedInputs: this.pending.filter((input) => input.seq > ack).length, replaySeconds: this.replaySeconds,
      reconciliationErrorM: this.reconciliationError, correctionOffsetM: Math.hypot(this.correction.x, this.correction.z),
      snapshotAgeMs: Math.max(0, performance.now() - this.lastSnapshotAt), stale: this.stale };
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
    this.controls.length = 0;
  }
}
