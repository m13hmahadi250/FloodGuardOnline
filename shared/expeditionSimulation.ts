/** Complete cooperative mission authority for the original six expeditions.
 * Only inputs and proximity-checked requests enter this class. Mission facts,
 * ownership, cargo, passengers, timers and completion are never accepted from a client. */
import { levelOf, type Level } from "../src/levels";
import { newHeli, hoverOk, HELI } from "../src/heliSim";
import {
  initTrailer,
  truckCorners,
  trailerCorners,
  foldAngle,
  RIG,
} from "../src/trailerSim";
import {
  cornersInsideRect,
  wrapPi,
  obb,
  obbOverlapsRect,
  hitObstacle,
} from "../src/geometry2d";
import { craneRate, pierContact } from "../src/world/shoreHandling";
import {
  environmentForMission,
  sampleEnvironment,
} from "../src/world/environment";
import { stepSling } from "./vehicleDynamics";
import {
  DOCK,
  HP,
  SHIP,
  GHAT_X,
  PLACES,
  ROAD_STYLES,
  BYPASS,
  roadX,
  bypassX,
  roadRise,
  clamp,
  smooth,
  groundAt,
  worldPoint,
  localPoint,
  sandHeight,
  channelDistance,
} from "./expeditionMap";
import {
  stepVehicle,
  stepPlayer,
  seatPosition,
  surveyFor,
  BOAT_SEAT_ANCHORS,
} from "./vehiclePhysics";
import {
  ZERO_INPUT,
  type WorldSnapshot,
  type MissionFacts,
  type VehicleId,
  type VehicleState,
  type CargoState,
  type GameInput,
  type PlayerGameState,
  type GameAction,
  type ActionResult,
  type ObjectiveState,
  type FleetSelection,
} from "./gameTypes";

type Anchor = {
  parentId: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
};
type Pending = { target: ObjectiveState; ready: boolean; act: () => void };
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
const target = (
  id: string,
  x: number,
  z: number,
  label: string,
  task: string,
  hold = 1.2,
  people?: number[],
): ObjectiveState => ({
  id,
  x,
  z,
  label,
  task,
  hold,
  people,
  ready: false,
  block: "",
});
const blankTarget = () =>
  target("", 0, 0, "Cooperative rescue", "Work with your team.");

function vehicle(
  id: VehicleId,
  x: number,
  y: number,
  z: number,
  active = true,
): VehicleState {
  return {
    id,
    kind: id,
    x,
    y,
    z,
    heading: 0,
    speed: 0,
    lat: 0,
    yawV: 0,
    yawRate: 0,
    curSteer: 0,
    brakeLatch: 0,
    throttleWater: 0,
    engineLever: 0,
    owner: "",
    parentId: "",
    active,
    health: 100,
    throttle: 0,
    turn: 0,
    brake: false,
    acceleration: 0,
    grounded: false,
    sliding: false,
    hop: 0,
    dynamics: {
      massKg: 0,
      payloadKg: 0,
      traction: 1,
      slip: 0,
      gear: 0,
      rpm: 0,
      pitch: 0,
      roll: 0,
      draft: 0,
      heave: 0,
    },
  };
}
const CARGO_META: Record<
  string,
  [number, number, number, number, number, string]
> = {
  kit: [0.75, 0.65, 0.95, 1.9, 0.45, "Rope and stretcher kit"],
  lifejackets: [0.48, 0.48, 0.8, 1.7, 0.35, "Lifejackets"],
  food: [0.48, 0.48, 0.8, 1.7, 0.35, "Dry food"],
  stretcher: [0.45, 1.05, 0.3, 1.6, 0.06, "Stretcher"],
  trauma: [0.46, 0.32, 0.6, 1.3, 0.12, "Trauma supplies"],
  medkit: [0.46, 0.32, 0.6, 1.3, 0.12, "Medical kit"],
  lights: [0.6, 0.45, 1.5, 2.2, 0.2, "Portable lights"],
  generator: [0.75, 0.6, 1.15, 2.1, 1.2, "Generator"],
  fuel: [0.65, 0.65, 1.05, 2, 0.9, "Fuel drums"],
  sacks: [0.65, 0.65, 0.95, 1.9, 0.6, "Relief sacks"],
};

export class ExpeditionSimulation {
  readonly level: Level;
  readonly world: WorldSnapshot;
  readonly survey: ReturnType<typeof surveyFor>;
  private readonly inputs = new Map<string, GameInput>();
  private readonly inputTimes = new Map<string, number>();
  // Scratch controls stay local to this simulation. Reuse them across 120 Hz
  // substeps instead of allocating a Map and safe-input object per crew per step.
  private readonly effectiveInputs = new Map<string, GameInput>();
  private readonly safetyInputs = new Map<string, GameInput>();
  private readonly previousFerryPose = { x: 0, y: 0, z: 0, heading: 0 };
  /** Server-selected accepted crew task; never grants controls or mission facts. */
  private readonly crewObjectives = new Map<string, string>();
  private readonly anchors = new Map<string, Anchor>();
  private readonly vehicleAnchors = new Map<string, Anchor>();
  private readonly impactTimes = new Map<string, number>();
  private readonly interactLatch = new Set<string>();
  private readonly potholesHit = new Set<number>();
  private readonly disconnectedSeats = new Map<
    string,
    { vehicleId: VehicleId; seat: number }
  >();
  private readonly disconnectedFoot = new Map<
    string,
    { supportId: string; x: number; y: number; z: number }
  >();
  private stowN = 0;
  private manifest: string[] = [];
  private accumulator = 0;
  constructor(missionId: number, fleet: Partial<FleetSelection> = {}) {
    if (!Number.isInteger(missionId) || missionId < 1 || missionId > 6)
      throw new Error("Unknown expedition mission");
    const selectedFleet = { truck: fleet.truck ?? 0, boat: fleet.boat ?? 0 };
    for (const variant of Object.values(selectedFleet))
      if (!Number.isInteger(variant) || variant < 0 || variant > 2)
        throw new Error("Unknown fleet variant");
    this.level = levelOf(missionId);
    this.survey = surveyFor(missionId);
    const z = this.survey.startZ,
      x = roadX(missionId, z),
      truck = vehicle("truck", x, 1.34, z);
    if (this.level.trailer) truck.trailer = initTrailer(x, z, 0);
    const S: MissionFacts = {
      aboard: [],
      sheltered: [],
      onBoat: {},
      delivered: {},
      stock: {},
      kitAboard: false,
      stretcherAboard: false,
      traumaAboard: false,
      comfort: 100,
      cargo: 100,
      released: false,
      boatAfloat: false,
      lightsSet: false,
      seat: [null, null, null, null],
      stats: { hits: 0, potholes: 0 },
      boatOnShip: false,
      anchored: false,
      shipSlots: {},
    };
    const vehicles: Record<string, VehicleState> = {
      truck,
      ferry: vehicle("ferry", GHAT_X, 0, this.survey.ferryZ),
      boat: vehicle("boat", x, 3.42, z + 2.32, false),
      crane: vehicle("crane", DOCK.console.x, 1.16, DOCK.console.z),
    };
    if (missionId === 5)
      vehicles.ship = vehicle("ship", SHIP.x, 0, SHIP.z, false);
    if (missionId === 6) {
      vehicles.heli = vehicle("heli", HP.pad.x, HP.pad.top, HP.pad.z, false);
      vehicles.heli.heading = Math.PI / 2;
      vehicles.heli.heli = newHeli(HP.pad.x, HP.pad.top, HP.pad.z, Math.PI / 2);
    }
    if (this.level.trailer)
      vehicles.trailer = vehicle(
        "trailer",
        truck.trailer!.ax,
        1.17,
        truck.trailer!.az,
        false,
      );
    this.world = {
      missionId,
      fleet: selectedFleet,
      environment: environmentForMission(missionId),
      stage: 0,
      elapsed: 0,
      done: false,
      success: false,
      failure: "",
      revision: 0,
      round: 1,
      vehicles,
      players: {},
      S,
      items: {},
      depots: this.level.depots.map(() => false),
      inspection: 0,
      channelGate: 0,
      dockPhase: 0,
      crane: {
        tz: -83,
        hy: 8,
        vz: 0,
        vy: 0,
        swayZ: 0,
        vsz: 0,
        liftId: "",
        tension: 0,
        attachT: 0,
        unhookT: 0,
        note: "",
        block: "",
        mode: false,
        owner: "",
        done: 0,
        hookHeld: false,
      },
      heliPhase: 0,
      heliHealth: 100,
      hoverT: 0,
      winchT: 0,
      shipPhase: 0,
      hull: 100,
      foodArrival: null,
      objective: blankTarget(),
      objectives: [],
      stars: 0,
      traffic: Array.from({ length: 6 + missionId }, (_, i) => {
        const bus = i % 3 === 0,
          truck = i % 3 === 1;
        return {
          id: "traffic:" + i,
          x: 0,
          y: 1.32,
          z: 110 + (i * (this.survey.startZ - 180)) / (6 + missionId),
          heading: 0,
          dir: i % 2 ? 1 : -1,
          pace: 8,
          maxSpeed: 8 + (i % 5),
          length: bus ? 8.2 : truck ? 6.8 : 4.3,
          width: bus || truck ? 2.3 : 1.8,
        };
      }),
    };
    this.level.depots.forEach((d, di) => {
      let n = 0;
      const center =
        this.level.closedRoad && d.z > BYPASS.min && d.z < BYPASS.max
          ? bypassX(missionId, d.z)
          : roadX(missionId, d.z);
      for (const kind of [d.cargo, ...(d.extra || [])])
        for (let i = 0; i < (kind === d.cargo ? d.qty : 1); i++) {
          const [halfX, halfZ, height, sling, mass, label] = CARGO_META[kind],
            id = kind + (di * 10 + n);
          this.world.items[id] = {
            id,
            kind,
            label,
            loc: "depot",
            parentId: "",
            x: center + ROAD_STYLES[missionId - 1].half + 1,
            y: 1.15,
            z: d.z + (n - (d.qty + (d.extra?.length || 0) - 1) / 2) * 1.9,
            heading: Math.PI / 2,
            scale: 1,
            halfX,
            halfZ,
            height,
            sling,
            mass,
            depot: di,
          };
          n++;
        }
    });
    this.world.items.boat = {
      id: "boat",
      kind: "boat",
      label: "Rescue launch",
      loc: "truck",
      parentId: "truck",
      x,
      y: 3.42,
      z: z + 2.32,
      heading: 0,
      scale: this.level.boatScale,
      halfX: 1.45 * this.level.boatScale,
      halfZ: 2.55 * this.level.boatScale,
      height: 2.3 * this.level.boatScale,
      sling: 3 * this.level.boatScale,
      mass: 1.4,
      depot: -1,
    };
    this.attachItem("boat", "truck", 0, 2.08, 2.32);
    this.attachVehicle("boat", "truck", 0, 2.08, 2.32);
    this.updateTraffic(0);
    this.updateTargets();
  }
  get players() {
    return this.world.players;
  }
  getSnapshot(): WorldSnapshot {
    return this.world;
  }
  addPlayer(id: string): PlayerGameState {
    const existing = this.players[id];
    if (existing) {
      existing.connected = true;
      return existing;
    }
    const v = this.world.vehicles.truck,
      n = Object.keys(this.players).length;
    const p: PlayerGameState = {
      id,
      x: v.x - 2.8,
      y: 1.34,
      z: v.z + 1,
      heading: 0,
      vehicleId: "",
      seat: -2,
      connected: true,
      ack: 0,
      ackSince: this.world.elapsed,
      hold: 0,
      interaction: "",
      animation: "idle",
      supportId: "",
      jumpOffset: 0,
      verticalVelocity: 0,
      jumpHeld: false,
      target: blankTarget(),
    };
    this.players[id] = p;
    this.inputs.set(id, { ...ZERO_INPUT });
    this.inputTimes.set(id, this.world.elapsed);
    if (this.world.stage <= 1) {
      if (!v.owner) this.claim(p, v, false);
      else this.claim(p, v, true);
    } else {
      const vehicle =
        Object.values(this.world.vehicles).find(
          (q) => q.owner && q.active && !q.parentId,
        ) || this.world.vehicles.boat;
      p.x = vehicle.x + 3;
      p.z = vehicle.z;
      p.y = vehicle.y + 1.16;
    }
    this.updateTargets();
    return p;
  }
  removePlayer(id: string) {
    const p = this.players[id];
    if (p) this.release(p, true);
    delete this.players[id];
    this.inputs.delete(id);
    this.inputTimes.delete(id);
    this.effectiveInputs.delete(id);
    this.safetyInputs.delete(id);
    this.crewObjectives.delete(id);
    this.interactLatch.delete(id);
    this.disconnectedSeats.delete(id);
    this.disconnectedFoot.delete(id);
  }
  disconnectPlayer(id: string) {
    const p = this.players[id];
    if (!p) return;
    this.resetJump(p);
    if (!p.vehicleId && p.supportId === "ferry") {
      const q = localPoint(this.world.vehicles.ferry, p.x, p.y, p.z);
      this.disconnectedFoot.set(id, { supportId: "ferry", ...q });
    }
    if (p.vehicleId)
      this.disconnectedSeats.set(id, { vehicleId: p.vehicleId, seat: p.seat });
    this.release(p, true);
    p.connected = false;
    p.hold = 0;
    p.interaction = "";
    p.animation = "disconnected";
    this.inputs.set(id, { ...ZERO_INPUT, seq: p.ack, brake: true });
  }
  /** Called only after Colyseus authenticates the reserved reconnect token.
   * Restoring a previous airborne seat is deliberately not a public action. */
  reconnectPlayer(id: string) {
    const p = this.players[id];
    if (!p) return;
    p.connected = true;
    p.animation = "idle";
    p.hold = 0;
    p.interaction = "";
    this.resetJump(p);
    this.inputs.set(id, { ...ZERO_INPUT, seq: p.ack, brake: true });
    this.inputTimes.set(id, this.world.elapsed);
    const previous = this.disconnectedSeats.get(id);
    this.disconnectedSeats.delete(id);
    const foot = this.disconnectedFoot.get(id);
    this.disconnectedFoot.delete(id);
    if (!previous) {
      const support = foot && this.world.vehicles[foot.supportId];
      if (foot && support) {
        Object.assign(p, worldPoint(support, foot.x, foot.y, foot.z));
        p.supportId = support.id;
      }
      return;
    }
    let v = this.world.vehicles[previous.vehicleId];
    if (
      v &&
      !this.accessible(v) &&
      this.world.stage === 5 &&
      (previous.vehicleId === "ship" || previous.vehicleId === "heli")
    )
      v = this.world.vehicles.boat;
    if (!v || !this.accessible(v)) return;
    if (previous.seat === -1 && !v.owner) {
      p.vehicleId = v.id;
      p.seat = -1;
      v.owner = id;
      if (v.kind === "crane") {
        this.world.crane.owner = id;
        this.world.crane.mode = true;
        this.world.crane.hookHeld = true;
      }
    } else if (v.kind !== "crane") {
      const used = Object.values(this.players)
          .filter((q) => q.vehicleId === v.id)
          .map((q) => q.seat),
        max = v.kind === "ship" || v.kind === "ferry" ? 8 : 3;
      const seat =
        v.kind === "boat"
          ? this.world.S.seat.findIndex((s) => !s)
          : (Array.from({ length: max }, (_, i) => i).find(
              (i) => !used.includes(i),
            ) ?? -1);
      if (seat < 0) return;
      p.vehicleId = v.id;
      p.seat = seat;
      if (v.kind === "boat") this.world.S.seat[seat] = "crew:" + id;
    } else return;
    Object.assign(p, seatPosition(v, p.seat));
    p.heading = v.heading;
    p.animation = p.seat === -1 ? "driving" : "sitting";
    p.supportId = "";
  }
  setInput(id: string, input: GameInput) {
    const p = this.players[id];
    if (!p || !p.connected || this.world.done) return;
    if (
      !Number.isInteger(input.seq) ||
      input.seq < p.ack ||
      input.seq > Number.MAX_SAFE_INTEGER
    )
      return;
    const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
    if (!finite(input.throttle) || !finite(input.turn) || !finite(input.climb))
      return;
    if (input.jump !== undefined && typeof input.jump !== "boolean") return;
    const previous = this.inputs.get(id);
    if (previous && input.seq < previous.seq) return;
    this.inputs.set(id, {
      seq: input.seq,
      throttle: clamp(input.throttle, -1, 1),
      turn: clamp(input.turn, -1, 1),
      climb: clamp(input.climb, -1, 1),
      strafe: finite(input.strafe) ? clamp(input.strafe!, -1, 1) : 0,
      brake: !!input.brake,
      jump: input.jump === true,
      interact: !!input.interact,
      run: !!input.run,
      heading: finite(input.heading) ? wrapPi(input.heading!) : undefined,
    });
    this.inputTimes.set(id, this.world.elapsed);
  }
  setCrewObjective(id: string, objectiveId?: string) {
    if (!this.players[id] || !objectiveId) this.crewObjectives.delete(id);
    else this.crewObjectives.set(id, objectiveId);
  }
  action(id: string, a: GameAction): ActionResult {
    const p = this.players[id];
    if (!p || !p.connected)
      return { ok: false, message: "Player is disconnected." };
    if (this.world.done)
      return {
        ok: false,
        message: "The operation has ended. Ask the host to restart.",
      };
    if (a.type === "exit") return this.release(p);
    if (a.type === "refloat") return this.refloat(p);
    if (a.type === "interact") {
      this.interactLatch.delete(id);
      return { ok: true, message: "Hold E to interact." };
    }
    const candidates = a.vehicleId
      ? [this.world.vehicles[a.vehicleId]].filter(Boolean)
      : Object.values(this.world.vehicles)
          .filter(
            (v) =>
              this.accessible(v) &&
              distance(p, this.entryPoint(v)) < this.entryRadius(v),
          )
          .sort(
            (a, b) =>
              distance(p, this.entryPoint(a)) - distance(p, this.entryPoint(b)),
          );
    const v = candidates[0];
    if (!v)
      return { ok: false, message: "Move beside a vehicle or its console." };
    return this.claim(p, v, a.type === "passenger");
  }
  tick(dt: number) {
    if (!Number.isFinite(dt) || dt <= 0 || this.world.done) return;
    // Bounded catch-up preserves 120 Hz vehicle substeps without a spiral of death.
    this.accumulator += Math.min(dt, 0.25);
    let substeps = 0;
    while (this.accumulator >= 1 / 120 && substeps < 30) {
      this.substep(1 / 120);
      this.accumulator -= 1 / 120;
      substeps++;
      if (this.world.done) break;
    }
    this.world.revision++;
    this.updateTargets();
  }
  private substep(h: number) {
    const w = this.world;
    const players = Object.values(this.players);
    if (!players.some((p) => p.connected)) return;
    w.elapsed += h;
    this.updateTraffic(h);
    const effective = this.effectiveInputs;
    for (const p of players) {
      const raw = this.inputs.get(p.id) || ZERO_INPUT;
      let input = raw;
      if (!p.connected || w.elapsed - (this.inputTimes.get(p.id) || 0) >= 0.55) {
        input = this.safetyInputs.get(p.id)!;
        if (!input) {
          input = { ...ZERO_INPUT, seq: raw.seq, brake: true };
          this.safetyInputs.set(p.id, input);
        }
        input.seq = raw.seq;
      }
      effective.set(p.id, input);
      if (p.connected) {
        // Echo when the control actually entered the fixed simulation. The
        // client can replay the remaining control interval without counting
        // an entire packet duration again on every state patch. This clock is
        // exclusively authoritative; no client time controls simulation speed.
        if (p.ack !== input.seq) p.ackSince = w.elapsed - h;
        p.ack = input.seq;
      }
      if (!input.interact) this.interactLatch.delete(p.id);
    }
    const ferry = w.vehicles.ferry,
      oldFerry = this.previousFerryPose;
    oldFerry.x = ferry.x;
    oldFerry.y = ferry.y;
    oldFerry.z = ferry.z;
    oldFerry.heading = ferry.heading;
    for (const v of Object.values(w.vehicles)) {
      if (v.kind === "crane") continue;
      // Empty controls brake immediately. Mooring an unattended vessel prevents
      // a disconnected driver's latched ferry throttle from carrying on.
      if (!v.owner) {
        v.throttle =
          v.turn =
          v.speed =
          v.lat =
          v.yawV =
          v.yawRate =
          v.engineLever =
          v.throttleWater =
            0;
        if (v.heli && !v.heli.engine)
          v.heli.rpm += (0 - v.heli.rpm) * (1 - Math.exp(-h / 7));
        continue;
      }
      const input = effective.get(v.owner) || ZERO_INPUT;
      const m = stepVehicle(v, input, h, w);
      if (m.heliDamage) {
        w.heliHealth = Math.max(0, w.heliHealth - m.heliDamage);
        v.health = w.heliHealth;
      }
      if (
        v.kind !== "heli" &&
        m.impact > (v.kind === "truck" ? 1 : 0.7) &&
        w.elapsed - (this.impactTimes.get(v.id) || -10) > 0.35
      ) {
        this.impactTimes.set(v.id, w.elapsed);
        w.S.stats.hits++;
        if (v.kind === "boat") {
          w.S.comfort = Math.max(0, w.S.comfort - m.impact * 1.6);
          if (m.impact > 2.2)
            w.hull = Math.max(0, w.hull - Math.round((m.impact - 1.6) * 3.4));
          v.health = w.hull;
        }
        if (v.kind === "truck")
          w.S.cargo = Math.max(0, w.S.cargo - Math.round(m.impact * 0.8));
      }
      if (v.kind === "truck" && w.stage <= 1) this.potholes(v);
    }
    this.followVehicles();
    for (const p of players) {
      if (!p.connected) continue;
      if (p.vehicleId) {
        const v = w.vehicles[p.vehicleId];
        if (v) {
          Object.assign(p, seatPosition(v, p.seat));
          p.heading = v.heading;
          p.animation = p.seat === -1 ? "driving" : "sitting";
        }
      } else {
        if (p.supportId === "ferry") {
          const q = localPoint(oldFerry, p.x, p.y, p.z),
            next = worldPoint(ferry, q.x, q.y, q.z);
          Object.assign(p, next);
        }
        stepPlayer(p, effective.get(p.id)!, h, w);
      }
    }
    if (w.stage === 2) this.gateProgress();
    if (w.stage === 4 && w.crane.owner)
      this.craneStep(effective.get(w.crane.owner) || ZERO_INPUT, h);
    this.followCargo();
    for (const p of players) {
      if (!p.connected) continue;
      const input = effective.get(p.id)!;
      if (p.vehicleId === "crane") continue;
      const pending = this.pending(p);
      p.target = pending.target;
      const id = pending.target.id;
      if (p.interaction !== id) {
        p.hold = 0;
        p.interaction = id;
      }
      if (
        input.interact &&
        pending.ready &&
        p.jumpOffset < 0.01 &&
        !this.interactLatch.has(p.id)
      ) {
        p.hold += h;
        p.animation = "interact";
        if (p.hold >= pending.target.hold) {
          p.hold = 0;
          this.interactLatch.add(p.id);
          pending.act();
        }
      } else p.hold = 0;
    }
    if (w.stage === 5 && w.missionId === 6) this.helicopterProgress(h);
    if (w.stage === 5 && this.missionComplete()) this.finish(true, "");
    if (w.elapsed >= this.level.seconds)
      this.finish(false, "The rescue deadline expired.");
    if (w.hull <= 0)
      this.finish(false, "The rescue launch is no longer seaworthy.");
    if (w.heliHealth <= 0)
      this.finish(false, "The helicopter was critically damaged.");
    if (w.missionId === 3 && w.S.comfort <= 0)
      this.finish(false, "The patient requires urgent assistance.");
  }
  private accessible(v: VehicleState) {
    const w = this.world;
    if (v.kind === "truck") return w.stage <= 1 || w.stage === 3;
    if (v.kind === "ferry") return w.stage === 2;
    if (v.kind === "crane") return w.stage === 4;
    if (v.kind === "boat") return w.stage === 5 && w.S.boatAfloat;
    if (v.kind === "ship")
      return w.stage === 5 && w.missionId === 5 && w.shipPhase < 2;
    if (v.kind === "heli")
      return w.stage === 5 && w.missionId === 6 && w.heliPhase < 6;
    return false;
  }
  private entryPoint(v: VehicleState) {
    if (v.kind === "ferry")
      return worldPoint(v, -2.12, 1.16, -this.survey.half - 1.05 + 5.9);
    if (v.kind === "ship") return worldPoint(v, 0, SHIP.deckY, 15);
    return v;
  }
  private entryRadius(v: VehicleState) {
    return v.kind === "crane"
      ? 2.4
      : v.kind === "ferry"
        ? 2
        : v.kind === "heli"
          ? 8
          : v.kind === "ship"
            ? 14
            : v.kind === "boat"
              ? 12
              : 4.2;
  }
  private claim(
    p: PlayerGameState,
    v: VehicleState,
    passenger: boolean,
  ): ActionResult {
    if (!this.accessible(v))
      return {
        ok: false,
        message: "This vehicle is not available at the current mission stage.",
      };
    // A passenger may take over an unattended helm without trying to disembark
    // into open water after a driver loses their connection.
    if (!passenger && p.vehicleId === v.id && p.seat >= 0 && !v.owner) {
      if (v.kind === "boat")
        this.world.S.seat = this.world.S.seat.map((s) =>
          s === "crew:" + p.id ? null : s,
        );
      p.seat = -1;
      v.owner = p.id;
      p.hold = 0;
      p.interaction = "";
      p.animation = "driving";
      return { ok: true };
    }
    if (p.vehicleId)
      return { ok: false, message: "Exit your current vehicle first." };
    if (p.jumpOffset > 0.01)
      return { ok: false, message: "Land before boarding a vehicle." };
    const entry = this.entryPoint(v);
    if (distance(p, entry) > this.entryRadius(v))
      return { ok: false, message: "Move closer to the vehicle or console." };
    if (
      v.kind === "heli" &&
      v.heli &&
      (!v.heli.onGround || Math.hypot(v.heli.vx, v.heli.vz) > 1.6)
    )
      return { ok: false, message: "Wait until the helicopter lands." };
    if (Math.abs(v.speed) > 1.4)
      return { ok: false, message: "Wait for the vehicle to stop." };
    if (!passenger && v.owner)
      return {
        ok: false,
        message: "A teammate is already operating this vehicle.",
      };
    if (passenger && v.kind === "crane")
      return { ok: false, message: "The crane console has one operator." };
    let seat = -1;
    if (passenger) {
      const used = Object.values(this.players)
        .filter((q) => q.vehicleId === v.id)
        .map((q) => q.seat);
      const max = v.kind === "ferry" || v.kind === "ship" ? 8 : 3;
      seat =
        Array.from({ length: max }, (_, i) => i).find(
          (i) => !used.includes(i),
        ) ?? -1;
      if (seat < 0)
        return { ok: false, message: "All crew passenger seats are occupied." };
      if (v.kind === "boat") {
        seat = this.world.S.seat.findIndex((s) => !s);
        if (seat < 0)
          return {
            ok: false,
            message: "The launch is full of people or cargo.",
          };
        this.world.S.seat[seat] = "crew:" + p.id;
      }
    }
    this.resetJump(p);
    p.vehicleId = v.id;
    p.seat = seat;
    p.hold = 0;
    p.interaction = "";
    p.supportId = "";
    // Boarding the moored truck establishes its world-space pose for every
    // occupant's camera. A passenger still has no input ownership or throttle.
    if (v.kind === "truck" && this.world.stage === 3) {
      this.detachVehicle("truck");
      this.world.dockPhase = Math.max(1, this.world.dockPhase);
    }
    if (!passenger) {
      v.owner = p.id;
      if (v.kind === "crane") {
        this.world.crane.owner = p.id;
        this.world.crane.mode = true;
        this.world.crane.hookHeld = true;
      }
      if (v.kind === "heli" && this.world.heliPhase === 0) {
        this.world.heliPhase = 1;
        v.active = true;
      }
    }
    Object.assign(p, seatPosition(v, seat));
    p.heading = v.heading;
    p.animation = passenger ? "sitting" : "driving";
    return { ok: true };
  }
  private resetJump(p: PlayerGameState) {
    p.y -= p.jumpOffset;
    p.jumpOffset = 0;
    p.verticalVelocity = 0;
    p.jumpHeld = false;
  }
  private release(p: PlayerGameState, forced = false): ActionResult {
    if (!p.vehicleId) return { ok: true };
    const w = this.world,
      v = w.vehicles[p.vehicleId];
    if (!v) {
      p.vehicleId = "";
      p.seat = -2;
      return { ok: true };
    }
    if (!forced && Math.abs(v.speed) > 1.4)
      return { ok: false, message: "Stop before exiting." };
    if (!forced && v.kind === "heli" && v.heli && !v.heli.onGround)
      return { ok: false, message: "Land before exiting the helicopter." };
    let exit = worldPoint(v, -2.3, 0, 1.2);
    exit.y = v.kind === "truck" ? v.y : 1.16;
    if (v.kind === "crane")
      exit = { x: DOCK.console.x - 1.5, y: 1.16, z: DOCK.console.z };
    if (v.kind === "ferry") {
      exit = worldPoint(v, -2.12, 1.16, -this.survey.half - 1.05 + 5.9);
      p.supportId = "ferry";
    }
    if (v.kind === "boat" || v.kind === "ship") {
      const landings = [
        { ...DOCK.launch, y: 1.16 },
        { ...PLACES.A, y: 1.42 },
        { ...PLACES.B, y: 1.42 },
        { ...PLACES.CLINIC, y: 1.42 },
        { ...PLACES.SCHOOL, y: 1.42 },
        { ...PLACES.CHAR, y: 1.42 },
      ].sort((a, b) => distance(v, a) - distance(v, b));
      if (!forced && distance(v, landings[0]) > 12)
        return { ok: false, message: "Moor beside a landing before exiting." };
      exit = {
        x: landings[0].x + 1.2,
        y: landings[0].y,
        z: landings[0].z - 3.7,
      };
      if (forced && distance(v, landings[0]) > 12) {
        exit = { x: v.x, y: 1.16, z: v.z };
        p.supportId = v.id;
      }
    }
    if (v.owner === p.id) {
      v.owner = "";
      v.speed = v.lat = v.yawV = v.engineLever = v.throttleWater = 0;
      v.brake = true;
      if (v.heli) v.heli.vx = v.heli.vy = v.heli.vz = 0;
    }
    if (v.kind === "crane" && w.crane.owner === p.id) {
      w.crane.owner = "";
      w.crane.mode = false;
      w.crane.vz = w.crane.vy = 0;
    }
    if (v.kind === "boat")
      w.S.seat = w.S.seat.map((s) => (s === "crew:" + p.id ? null : s));
    this.resetJump(p);
    p.vehicleId = "";
    p.seat = -2;
    p.hold = 0;
    p.interaction = "";
    p.animation = "idle";
    Object.assign(p, exit);
    return { ok: true };
  }
  private attachItem(
    id: string,
    parentId: string,
    x: number,
    y: number,
    z: number,
    heading = 0,
    scale = 1,
  ) {
    const it = this.world.items[id];
    it.parentId = parentId;
    it.scale = scale;
    this.anchors.set(id, { parentId, x, y, z, heading, scale });
  }
  private detachItem(id: string) {
    this.anchors.delete(id);
    this.world.items[id].parentId = "";
  }
  private attachVehicle(
    id: string,
    parentId: string,
    x: number,
    y: number,
    z: number,
    heading = 0,
  ) {
    this.world.vehicles[id].parentId = parentId;
    this.vehicleAnchors.set(id, { parentId, x, y, z, heading, scale: 1 });
  }
  private detachVehicle(id: string) {
    this.vehicleAnchors.delete(id);
    this.world.vehicles[id].parentId = "";
  }
  private followVehicles() {
    for (const [id, a] of this.vehicleAnchors) {
      const v = this.world.vehicles[id],
        parent = this.world.vehicles[a.parentId];
      if (!parent) continue;
      Object.assign(v, worldPoint(parent, a.x, a.y, a.z));
      v.heading = parent.heading + a.heading;
      v.speed = parent.speed;
    }
    const truck = this.world.vehicles.truck;
    if (truck.trailer && this.world.vehicles.trailer)
      Object.assign(this.world.vehicles.trailer, {
        x: truck.trailer.ax,
        y: truck.y,
        z: truck.trailer.az,
        heading: Math.atan2(-truck.trailer.ux, -truck.trailer.uz),
      });
  }
  private followCargo() {
    for (let pass = 0; pass < 2; pass++)
      for (const [id, a] of this.anchors) {
        const it = this.world.items[id],
          parent =
            this.world.vehicles[a.parentId] || this.world.items[a.parentId];
        if (!parent) continue;
        Object.assign(it, worldPoint(parent, a.x, a.y, a.z));
        it.heading = parent.heading + a.heading;
      }
    const b = this.world.vehicles.boat,
      it = this.world.items.boat;
    if (it.loc === "hook") {
      Object.assign(b, { x: it.x, y: it.y, z: it.z, heading: it.heading });
    } else if (b.active && !b.parentId) {
      Object.assign(it, { x: b.x, y: b.y, z: b.z, heading: b.heading });
    }
  }
  private collectDepot(di: number) {
    if (this.world.depots[di]) return;
    this.world.depots[di] = true;
    for (const it of Object.values(this.world.items)) {
      if (it.depot !== di) continue;
      const n = this.stowN++;
      it.loc = "truck";
      if (this.world.missionId !== 1) {
        const heavy = ["generator", "fuel", "sacks"].includes(it.kind);
        this.attachItem(
          it.id,
          "truck",
          0,
          1.52,
          heavy ? [5.4, 6.7, 8][n % 3] : [5.2, 6.15, 7.1, 8.05][n % 4],
          heavy ? Math.PI / 2 : 0,
        );
      } else this.attachItem(it.id, "truck", 0, 3.81, -1.72);
    }
    this.followCargo();
    if (this.world.depots.every(Boolean)) this.world.stage = 1;
  }
  private advanceStage() {
    const w = this.world,
      t = w.vehicles.truck,
      f = w.vehicles.ferry;
    if (w.stage === 1) {
      const q = localPoint(f, t.x, t.y, t.z);
      this.attachVehicle(
        "truck",
        "ferry",
        q.x,
        q.y,
        q.z,
        t.heading - f.heading,
      );
      for (const p of Object.values(this.players)) {
        if (p.vehicleId === "truck") this.release(p, true);
        p.x = f.x - 2.3;
        p.z =
          f.z +
          this.survey.parkRel +
          1.2 +
          Object.keys(this.players).indexOf(p.id) * 1.0;
        p.y = 1.16;
        p.supportId = "ferry";
      }
      t.active = false;
      w.stage = 2;
    } else if (w.stage === 2) {
      Object.assign(f, {
        x: DOCK.ferryX,
        y: 0,
        z: DOCK.ferryZ,
        heading: DOCK.heading,
        speed: 0,
        lat: 0,
        engineLever: 0,
        throttleWater: 0,
      });
      this.followVehicles();
      for (const p of Object.values(this.players)) {
        if (p.vehicleId === "ferry") this.release(p, true);
        const pos = worldPoint(
          f,
          -2.12,
          1.16,
          -this.survey.half -
            1.05 +
            6 +
            Object.keys(this.players).indexOf(p.id),
        );
        Object.assign(p, pos);
        p.supportId = "ferry";
      }
      f.owner = "";
      f.active = false;
      t.active = true;
      w.stage = 3;
      w.dockPhase = 0;
    } else if (w.stage === 3) {
      this.detachVehicle("truck");
      Object.assign(t, {
        x: 87,
        y: 1.17,
        z: -83,
        heading: 0,
        speed: 0,
        lat: 0,
      });
      this.followVehicles();
      this.followCargo();
      for (const p of Object.values(this.players))
        if (p.vehicleId === "truck") this.release(p, true);
      t.active = false;
      w.stage = 4;
      w.crane.mode = false;
    } else if (w.stage === 4) {
      const operator = w.crane.owner;
      for (const p of Object.values(this.players))
        if (p.vehicleId === "crane") this.release(p, true);
      w.stage = 5;
      w.vehicles.boat.active = w.S.boatAfloat;
      if (w.missionId === 5) {
        w.vehicles.ship.active = true;
        this.attachVehicle(
          "boat",
          "ship",
          0,
          SHIP.deckY + 0.38 + 0.14 * this.level.boatScale,
          SHIP.cradleZ,
        );
        this.attachItem(
          "boat",
          "ship",
          0,
          SHIP.deckY + 0.38 + 0.14 * this.level.boatScale,
          SHIP.cradleZ,
        );
      }
      if (w.missionId === 6) {
        w.vehicles.heli.active = true;
        w.heliPhase = 0;
      }
      // Stand the crane operator on the correct embarkation point. Every seat
      // remains available to teammates and roles can be handed over normally.
      if (operator && this.players[operator]) {
        const p = this.players[operator];
        p.x = w.missionId === 6 ? HP.pad.x - 6 : 95;
        p.z = w.missionId === 6 ? HP.pad.z : -99;
        p.y = 1.16;
      }
    }
    for (const p of Object.values(this.players)) {
      p.hold = 0;
      p.interaction = "";
    }
    this.followVehicles();
    this.followCargo();
  }
  private gateProgress() {
    const w = this.world;
    if (w.channelGate >= this.survey.gates.length) return;
    const v = w.vehicles.ferry,
      g = this.survey.gates[w.channelGate],
      dx = DOCK.ferryX - GHAT_X,
      dz = DOCK.ferryZ - this.survey.ferryZ,
      run = Math.hypot(dx, dz),
      gx = -dz / run,
      gz = dx / run,
      fx = -Math.sin(v.heading),
      fz = -Math.cos(v.heading);
    const hit = [
      [gx, gz],
      [gz, -gx],
      [fx, fz],
      [fz, -fx],
    ].every(
      ([ax, az]) =>
        Math.abs((v.x - g.x) * ax + (v.z - g.z) * az) <=
        10.45 * Math.abs(gx * ax + gz * az) +
          (this.survey.half + 1) * Math.abs(fx * ax + fz * az) +
          6.95 * Math.abs(fz * ax - fx * az),
    );
    if (hit) w.channelGate++;
  }
  private pending(p: PlayerGameState): Pending {
    const w = this.world,
      v = p.vehicleId ? w.vehicles[p.vehicleId] : undefined,
      where = v || p,
      driver = !!v && v.owner === p.id;
    const make = (
      t: ObjectiveState,
      ready: boolean,
      act: () => void,
      block = "",
    ): Pending => {
      t.ready = ready;
      t.block = block;
      return { target: t, ready, act };
    };
    const noop = () => {};
    if (w.done)
      return make(
        target(
          "complete",
          where.x,
          where.z,
          w.success ? "Operation complete" : "Operation failed",
          w.success ? "Everyone shares the mission result." : w.failure,
        ),
        false,
        noop,
      );
    // Additional crew perform real, proximity-checked work while the operator
    // retains exclusive vehicle controls. The same mission facts/capacity checks
    // are used, so simultaneous E presses cannot duplicate cargo or rescued NPCs.
    if (!driver) {
      const support = this.crewInteraction(p);
      if (support) return support;
    }
    // On foot, the current shared task remains visible until an interactable
    // vehicle is nearby; E then enters it without requiring a separate menu.
    if (!p.vehicleId) {
      if (w.stage === 4 && !w.S.released && distance(p, w.items.boat) < 5.5)
        return make(
          target(
            "lashings",
            w.items.boat.x,
            w.items.boat.z,
            "Launch lashings",
            "Hold E to release the launch lashings.",
            1.5,
          ),
          true,
          () => {
            w.S.released = true;
          },
        );
      const nearby = Object.values(w.vehicles)
        .filter(
          (q) =>
            this.accessible(q) &&
            !q.owner &&
            distance(p, this.entryPoint(q)) < this.entryRadius(q),
        )
        .sort(
          (a, b) =>
            distance(p, this.entryPoint(a)) - distance(p, this.entryPoint(b)),
        )[0];
      if (nearby) {
        const q = this.entryPoint(nearby);
        return make(
          target(
            "enter:" + nearby.id,
            q.x,
            q.z,
            nearby.kind === "crane"
              ? "Crane console"
              : nearby.kind + " controls",
            "Hold E to take the controls. Press G for a passenger seat.",
            0.65,
          ),
          true,
          () => {
            this.claim(p, nearby, false);
          },
        );
      }
      return make(
        this.sharedTarget(),
        false,
        noop,
        "Approach the vehicle controls or board as a passenger.",
      );
    }
    if (!driver) {
      if (!v!.owner && this.accessible(v!))
        return make(
          target(
            "takeover:" + v!.id,
            v!.x,
            v!.z,
            "Unattended controls",
            "Hold E to take over the controls.",
            0.65,
          ),
          true,
          () => {
            this.claim(p, v!, false);
          },
        );
      return make(
        this.sharedTarget(),
        false,
        noop,
        "Passenger · F exits after the vehicle stops.",
      );
    }
    if (w.stage === 0 && v!.kind === "truck") {
      const available = this.level.depots
        .map((d, i) => ({ d, i }))
        .filter((q) => !w.depots[q.i]);
      available.sort((a, b) => Math.abs(v!.z - a.d.z) - Math.abs(v!.z - b.d.z));
      const q = available[0];
      if (q) {
        const center =
            this.level.closedRoad && q.d.z > BYPASS.min && q.d.z < BYPASS.max
              ? bypassX(w.missionId, q.d.z)
              : roadX(w.missionId, q.d.z),
          x =
            center +
            (v!.x < center ? -1 : 1) *
              (ROAD_STYLES[w.missionId - 1].half - 2.5),
          t = target(
            "depot:" + q.i,
            x,
            q.d.z,
            q.d.label,
            "Stop beside the stack and hold E to load the truck.",
          );
        return make(t, distance(v!, t) < 5.8 && Math.abs(v!.speed) < 1.8, () =>
          this.collectDepot(q.i),
        );
      }
    }
    if (w.stage === 1 && v!.kind === "truck") {
      if (w.inspection < this.level.inspections.length) {
        const d = this.level.inspections[w.inspection],
          t = target(
            "inspection:" + w.inspection,
            roadX(w.missionId, d.z) + ROAD_STYLES[w.missionId - 1].half - 2.5,
            d.z,
            d.label,
            d.task,
          );
        return make(
          t,
          distance(v!, t) < 5.5 && Math.abs(v!.speed) < 1.5,
          () => {
            w.inspection++;
          },
        );
      }
      const t = target(
          "deck",
          GHAT_X + 0.45,
          this.survey.ferryZ + this.survey.parkRel,
          "Deck parking bay",
          "Park fully between the deck stripes, stop, and hold E.",
        ),
        block = this.deckCheck();
      return make(t, !block, () => this.advanceStage(), block);
    }
    if (w.stage === 2 && v!.kind === "ferry") {
      if (w.channelGate < this.survey.gates.length) {
        const g = this.survey.gates[w.channelGate];
        return make(
          target(
            "gate:" + w.channelGate,
            g.x,
            g.z,
            "Channel gate " + (w.channelGate + 1),
            "Steer through the buoy gates. W/S sets throttle; Space stops.",
          ),
          false,
          noop,
        );
      }
      const t = target(
          "moor",
          DOCK.ferryX,
          DOCK.ferryZ,
          "Transfer ghat",
          "Face east, stop at the berth, and hold E to moor.",
        ),
        a = Math.abs(wrapPi(v!.heading - DOCK.heading)),
        ready =
          distance(v!, t) < 4.5 &&
          a < 0.22 &&
          Math.abs(v!.speed) < 0.5 &&
          Math.abs(v!.lat) < 0.5;
      return make(
        t,
        ready,
        () => this.advanceStage(),
        a >= 0.22 ? "Turn the bow east towards the apron." : "",
      );
    }
    if (w.stage === 3 && v!.kind === "truck") {
      if (w.missionId === 6 && w.dockPhase < 2) {
        const t = target(
          "medkit",
          HP.pad.x,
          HP.pad.z,
          "Helipad",
          "Stop beside the H and hold E to deliver the medical kit.",
          1.4,
        );
        return make(t, distance(v!, t) < 9 && Math.abs(v!.speed) < 1, () => {
          const it = Object.values(w.items).find((i) => i.kind === "medkit");
          if (it) {
            this.detachItem(it.id);
            Object.assign(it, {
              loc: "gone",
              x: HP.pad.x + 3.4,
              y: 1.145,
              z: HP.pad.z + 3.4,
              heading: 0,
              scale: 1.2,
            });
          }
          w.dockPhase = 2;
        });
      }
      const t = target(
          "bay",
          87,
          -82.5,
          "Crane bay",
          "Park entirely inside the marked bay, stop, and hold E.",
        ),
        block = this.bayCheck();
      return make(t, !block, () => this.advanceStage(), block);
    }
    if (w.stage === 5 && v!.kind === "ship" && w.shipPhase < 2) {
      if (w.shipPhase === 0) {
        const a = SHIP.anchor,
          t = target(
            "anchor",
            a.x,
            a.z,
            "Anchorage",
            "Follow the deep channel. Stop inside the ring, then hold E to anchor.",
            2.2,
          );
        return make(
          t,
          distance(v!, a) < a.r - 4 && Math.abs(v!.speed) < 0.6,
          () => {
            w.S.anchored = true;
            w.shipPhase = 1;
            v!.speed = 0;
          },
        );
      }
      return make(
        target(
          "ship-launch",
          v!.x,
          v!.z,
          "Launch the boat",
          "Hold E to lower the rescue launch and relief sacks.",
          4,
        ),
        true,
        () => this.launchFromShip(p),
      );
    }
    if (w.stage === 5 && v!.kind === "heli") {
      if (w.heliPhase === 1)
        return make(
          target(
            "engine",
            v!.x,
            v!.z,
            "Engine start",
            "Hold E to start the helicopter engine.",
            1.6,
          ),
          true,
          () => {
            v!.heli!.engine = true;
            w.heliPhase = 2;
          },
        );
      if (w.heliPhase === 5) {
        const c = HP.clinic,
          s = v!.heli!,
          ready =
            distance(s, c) < 6.5 &&
            s.y <= groundAt(s.x, s.z) + 0.35 &&
            Math.hypot(s.vx, s.vz) < 1.6 &&
            Math.abs(s.vy) < 1.3;
        return make(
          target(
            "heli-clinic",
            c.x,
            c.z,
            "Field clinic helipad",
            "Land gently on the H, then hold E to hand the patient over.",
            2,
          ),
          ready,
          () => {
            if (!w.S.sheltered.includes(2)) w.S.sheltered.push(2);
            w.S.aboard = w.S.aboard.filter((i) => i !== 2);
            s.engine = false;
            w.heliPhase = 6;
            const crew = Object.values(this.players).filter(
              (q) => q.vehicleId === "heli",
            );
            for (const [i, q] of crew.entries()) {
              this.release(q, true);
              q.x = 95 + i;
              q.y = 1.16;
              q.z = -99;
            }
          },
        );
      }
      return make(this.heliTarget(), false, noop);
    }
    if (w.stage === 5 && v!.kind === "boat") {
      const objectives = this.boatObjectives(),
        calm = Math.abs(v!.speed) < 1.4 && Math.abs(v!.lat) < 1.1;
      const near = objectives.filter(
        (o) => distance(v!, o.target) < 5.8 && calm,
      );
      const chosen =
        near.find((o) => o.target.id === this.crewObjectives.get(p.id) && !o.target.block) ||
        near.find((o) => !o.target.block) ||
        objectives.sort(
          (a, b) =>
            distance(v!, a.target) +
            (a.target.block ? 10000 : 0) -
            (distance(v!, b.target) + (b.target.block ? 10000 : 0)),
        )[0];
      if (chosen)
        return make(
          chosen.target,
          calm && distance(v!, chosen.target) < 5.8 && !chosen.target.block,
          chosen.act,
          chosen.target.block ||
            (!calm && distance(v!, chosen.target) < 12
              ? "Slow below 5 km/h and control the sideways current."
              : ""),
        );
    }
    return make(this.sharedTarget(), false, noop);
  }
  private crewInteraction(p: PlayerGameState): Pending | undefined {
    const w = this.world, truck = w.vehicles.truck;
    const beside = (v: VehicleState) => p.vehicleId === v.id && p.seat >= 0 || !p.vehicleId && distance(p, v) <= 14 && Math.abs(p.y - v.y) < 5;
    const make = (t: ObjectiveState, act: () => void): Pending => {
      t.ready = p.jumpOffset < .01;
      return { target: t, ready: t.ready, act };
    };
    if (w.stage === 0 && beside(truck) && Math.abs(truck.speed) < .35 && Math.abs(truck.lat) < .4) {
      const depots = this.level.depots.map((d, i) => ({ d, i })).filter(q => !w.depots[q.i]);
      depots.sort((a, b) => Math.abs(truck.z - a.d.z) - Math.abs(truck.z - b.d.z));
      const next = depots[0];
      if (next) {
        const center = this.level.closedRoad && next.d.z > BYPASS.min && next.d.z < BYPASS.max ? bypassX(w.missionId, next.d.z) : roadX(w.missionId, next.d.z);
        const t = target(`depot:${next.i}`, center + (truck.x < center ? -1 : 1) * (ROAD_STYLES[w.missionId - 1].half - 2.5), next.d.z, next.d.label, "Crew loading: hold E beside the stopped truck to load the supplies.");
        if (distance(truck, t) < 5.8 && (p.vehicleId === "truck" || distance(p, t) < 12)) return make(t, () => this.collectDepot(next.i));
      }
    }
    if (w.stage === 1 && beside(truck) && Math.abs(truck.speed) < .35 && w.inspection < this.level.inspections.length) {
      const index = w.inspection, check = this.level.inspections[index];
      const t = target(`inspection:${index}`, roadX(w.missionId, check.z) + ROAD_STYLES[w.missionId - 1].half - 2.5, check.z, check.label, check.task);
      if (distance(truck, t) < 5.5 && (p.vehicleId === "truck" || distance(p, t) < 12)) return make(t, () => { if (w.inspection === index) w.inspection++; });
    }
    const boat = w.vehicles.boat;
    if (w.stage === 5 && w.S.boatAfloat && boat.active && !boat.parentId && beside(boat) && Math.abs(boat.speed) < .65 && Math.abs(boat.lat) < .7) {
      const nearby = this.boatObjectives().filter(o => !o.target.block && distance(boat, o.target) < 5.8 && (p.vehicleId === "boat" || distance(p, o.target) < 12));
      const chosen = nearby.find(o => o.target.id === this.crewObjectives.get(p.id)) || nearby[0];
      if (chosen) return make(chosen.target, chosen.act);
    }
    return undefined;
  }
  private sharedTarget(): ObjectiveState {
    const w = this.world,
      t = w.vehicles.truck;
    if (w.stage === 0) {
      const i = w.depots.findIndex((q) => !q),
        d = this.level.depots[Math.max(0, i)];
      return target(
        "depot:" + i,
        roadX(w.missionId, d.z) + ROAD_STYLES[w.missionId - 1].half - 2.5,
        d.z,
        d.label,
        "Help the truck collect emergency supplies.",
      );
    }
    if (w.stage === 1)
      return target(
        "deck",
        GHAT_X + 0.45,
        this.survey.ferryZ + this.survey.parkRel,
        "Ferry deck",
        "Help park the truck between the deck stripes.",
      );
    if (w.stage === 2) {
      const f = w.vehicles.ferry;
      if (!f.owner) {
        const q = this.entryPoint(f);
        return target(
          "ferry-console",
          q.x,
          q.z,
          "Ferry console",
          "Approach the console and hold E to operate the ferry.",
        );
      }
      if (w.channelGate < this.survey.gates.length) {
        const g = this.survey.gates[w.channelGate];
        return target(
          "gate:" + w.channelGate,
          g.x,
          g.z,
          "Channel gate " + (w.channelGate + 1),
          "Navigate through the shared buoy gates.",
        );
      }
      return target(
        "moor",
        DOCK.ferryX,
        DOCK.ferryZ,
        "Transfer ghat",
        "Moor the ferry bow-first against the apron.",
      );
    }
    if (w.stage === 3)
      return target(
        "truck",
        t.x,
        t.z,
        "Rescue truck",
        "Enter the truck and drive into the crane bay.",
      );
    if (w.stage === 4) {
      if (!w.S.released)
        return target(
          "lashings",
          w.items.boat.x,
          w.items.boat.z,
          "Launch lashings",
          "Walk to the launch and hold E to release the straps.",
          1.5,
        );
      return target(
        "crane",
        DOCK.console.x,
        DOCK.console.z,
        "Crane console",
        "Two lifts: launch the boat, then load the supply pallet.",
        0.8,
      );
    }
    if (w.stage === 5) {
      if (w.missionId === 5 && w.shipPhase < 2)
        return target(
          "ship",
          w.vehicles.ship.x,
          w.vehicles.ship.z,
          "Cargo ship",
          "Board the cargo ship and sail the deep channel to the anchorage.",
        );
      if (w.missionId === 6 && w.heliPhase < 6) return this.heliTarget();
      return (
        this.boatObjectives()[0]?.target ||
        target(
          "boat",
          w.vehicles.boat.x,
          w.vehicles.boat.z,
          "Rescue launch",
          "Board the launch for the shared rescue operation.",
        )
      );
    }
    return target(
      "complete",
      t.x,
      t.z,
      "Operation complete",
      "The rescue team has completed the mission.",
    );
  }
  private heliTarget() {
    const w = this.world,
      v = w.vehicles.heli;
    switch (w.heliPhase) {
      case 0:
        return target(
          "heli",
          HP.pad.x,
          HP.pad.z,
          "Rescue helicopter",
          "Approach the helicopter and hold E to board.",
        );
      case 1:
        return target(
          "engine",
          v.x,
          v.z,
          "Engine start",
          "Hold E to start the engine.",
          1.6,
        );
      case 2:
        return target(
          "rotor",
          v.x,
          v.z,
          "Rotor spin-up",
          "Wait until the rotor reaches flight speed.",
        );
      case 3:
        return target(
          "takeoff",
          HP.roof.x,
          HP.roof.z,
          "Take off",
          "Hold Space to climb above 12 metres.",
        );
      case 4:
        return target(
          "roof",
          HP.roof.x,
          HP.roof.z,
          "School roof",
          "Hover 10–25 m above the roof, steady for the winch rescue.",
        );
      default:
        return target(
          "heli-clinic",
          HP.clinic.x,
          HP.clinic.z,
          "Field clinic helipad",
          "Land gently and hold E to deliver the patient.",
          2,
        );
    }
  }
  private deckCheck() {
    const v = this.world.vehicles.truck,
      s = this.survey;
    if (Math.abs(v.speed) > 0.3) return "Stop completely.";
    if (v.z > s.ferryZ + s.parkRel + 1.1)
      return "Drive further onto the ferry to the stripes.";
    if (v.z < s.ferryZ + s.parkRel - 1.1) return "Reverse a little.";
    if (v.x < GHAT_X - 0.1 || v.x > GHAT_X + 1.1)
      return "Centre the truck between the stripes.";
    if (Math.cos(v.heading) < 0.985)
      return "Straighten the truck along the deck.";
    const rect = {
      minx: GHAT_X - 4.95,
      maxx: GHAT_X + 4.95,
      minz: s.ferryZ - s.half + 0.1,
      maxz: s.ferryZ + s.half - 0.1,
    };
    if (
      !cornersInsideRect(
        truckCorners(
          v.x,
          v.z,
          v.heading,
          this.world.missionId !== 1 ? 8.7 : RIG.truckBack,
        ),
        rect,
      )
    )
      return "The whole truck must be on deck.";
    if (
      v.trailer &&
      (!cornersInsideRect(trailerCorners(v.trailer), rect) ||
        Math.abs(foldAngle(v.heading, v.trailer)) > 0.1)
    )
      return "Straighten the trailer fully on the deck.";
    return "";
  }
  private bayCheck() {
    const v = this.world.vehicles.truck;
    if (Math.abs(v.speed) > 0.3) return "Stop completely.";
    const body = v.trailer
        ? trailerCorners(v.trailer)
        : truckCorners(
            v.x,
            v.z,
            v.heading,
            this.world.missionId !== 1 ? 8.7 : RIG.truckBack,
          ),
      rect = { minx: 82.7, maxx: 91.3, minz: -96, maxz: -69 };
    if (!cornersInsideRect(body, rect, 0.12))
      return "The whole truck must be inside the bay lines.";
    if (Math.abs(v.trailer ? v.trailer.ux : -Math.sin(v.heading)) > 0.34)
      return "Straighten parallel to the bay lines.";
    return "";
  }
  private updateTargets() {
    this.world.objective = this.sharedTarget();
    this.world.objectives = this.boatObjectives().map((o) => o.target);
    for (const p of Object.values(this.players)) {
      if (p.vehicleId === "crane") {
        const c = this.world.crane,
          q = c.liftId
            ? this.world.items[c.liftId]
            : this.world.items[
                this.world.S.boatAfloat || this.world.S.boatOnShip
                  ? "cargo-bundle"
                  : "boat"
              ];
        const destination = c.liftId
          ? this.world.missionId === 5
            ? SHIP.z + (c.liftId === "boat" ? SHIP.cradleZ : SHIP.slotZ[1])
            : this.world.vehicles.boat.z
          : (q?.z ?? c.tz);
        p.target = target(
          "crane",
          87,
          destination,
          c.liftId ? "Landing point" : "Lifting eye",
          c.block ||
            c.note ||
            "W/S hoist · A/D trolley · hold E hook/release · F leave",
        );
        p.target.block = c.block;
      } else p.target = this.pending(p).target;
    }
  }
  private boatObjectives(): Pending[] {
    const w = this.world,
      S = w.S,
      list: Pending[] = [];
    const sheltered = (ids: number[]) =>
      ids.every((i) => S.sheltered.includes(i));
    const free = () => S.seat.filter((s) => !s).length;
    const pickup = (
      id: string,
      pos: { x: number; z: number },
      label: string,
      ids: number[],
      stretcher = false,
    ) => {
      if (ids.every((i) => S.aboard.includes(i) || S.sheltered.includes(i)))
        return;
      const remaining = ids.filter(
          (i) => !S.aboard.includes(i) && !S.sheltered.includes(i),
        ),
        t = target(
          id,
          pos.x,
          pos.z,
          label,
          stretcher
            ? "Hold E to bring the patient aboard on the stretcher."
            : "Hold E to secure the rope and board the family.",
          stretcher ? 4 : 3,
          remaining,
        );
      t.block = stretcher
        ? !S.stretcherAboard
          ? "Load the stretcher before collecting the patient."
          : ""
        : free() < remaining.length
          ? "Free enough places for the whole family."
          : "";
      list.push({
        target: t,
        ready: true,
        act: () => {
          if (t.block) return;
          for (const id of remaining) {
            if (S.aboard.includes(id) || S.sheltered.includes(id)) continue;
            if (!stretcher) {
              const k = S.seat.findIndex((s) => !s);
              if (k < 0) return;
              S.seat[k] = "p" + id;
            }
            S.aboard.push(id);
          }
        },
      });
    };
    const shelter = (
      id: string,
      pos: { x: number; z: number },
      label: string,
      ids: number[],
      patient = false,
    ) => {
      if (!ids.some((i) => S.aboard.includes(i))) return;
      const t = target(
        id,
        pos.x,
        pos.z,
        label,
        patient
          ? "Hold E to hand over the patient and supplies."
          : "Hold E to deliver everyone aboard safely.",
        patient ? 3 : 1.4,
        ids.filter((i) => S.aboard.includes(i)),
      );
      list.push({
        target: t,
        ready: true,
        act: () => {
          for (const id of ids) {
            if (!S.aboard.includes(id) || S.sheltered.includes(id)) continue;
            S.aboard = S.aboard.filter((i) => i !== id);
            S.sheltered.push(id);
            S.seat = S.seat.map((s) =>
              s === "p" + id || (patient && s === "stretcher") ? null : s,
            );
          }
          if (patient) S.stretcherAboard = false;
        },
      });
    };
    const deliver = (
      id: string,
      pos: { x: number; z: number },
      label: string,
      kinds: string[],
      total: number,
    ) => {
      if (kinds.reduce((n, k) => n + (S.delivered[k] || 0), 0) >= total) return;
      const t = target(
        id,
        pos.x,
        pos.z,
        label,
        "Hold E to unload the cargo onto the landing.",
        2.4,
      );
      t.block = kinds.every((k) => (S.onBoat[k] || 0) <= 0)
        ? "The required cargo is not aboard."
        : "";
      list.push({
        target: t,
        ready: true,
        act: () => {
          let n = 0;
          for (const it of Object.values(w.items)) {
            if (it.loc !== "boat" || !kinds.includes(it.kind)) continue;
            this.detachItem(it.id);
            Object.assign(it, {
              loc: "gone",
              x: pos.x - 1.5 + n * 1.35,
              y: 1.42,
              z: pos.z - 4.25,
              heading: 0,
              scale: 0.8,
            });
            S.delivered[it.kind] = (S.delivered[it.kind] || 0) + 1;
            S.onBoat[it.kind] = Math.max(0, (S.onBoat[it.kind] || 0) - 1);
            S.seat = S.seat.map((s) => (s === "item:" + it.id ? null : s));
            n++;
          }
          if (
            id === "food" &&
            (S.delivered.food || 0) >= 2 &&
            w.foodArrival === null
          )
            w.foodArrival = Math.floor(w.elapsed);
        },
      });
    };
    if (w.missionId === 2) {
      deliver(
        "lj",
        PLACES.A,
        "Kadamtali ghat · lifejackets",
        ["lifejackets"],
        2,
      );
      pickup("famA", PLACES.A, "Kadamtali ghat · family", [0, 1]);
      deliver("food", PLACES.CLINIC, "Bazar ghat · dry food", ["food"], 2);
      if ((S.stock.lifejackets || 0) + (S.stock.food || 0) > 0) {
        const t = target(
          "quay",
          87,
          -103,
          "Quay · waiting crates",
          "Hold E to load waiting crates.",
          2,
        );
        t.block = free() <= 0 ? "No free cargo place." : "";
        list.push({
          target: t,
          ready: true,
          act: () => {
            for (const it of Object.values(w.items))
              if (
                it.loc === "apron" &&
                ["food", "lifejackets"].includes(it.kind) &&
                this.placeOnBoat(it)
              ) {
                S.stock[it.kind] = Math.max(0, (S.stock[it.kind] || 0) - 1);
              }
          },
        });
      }
      shelter("school", PLACES.SCHOOL, "School shelter", [0, 1]);
    } else if (w.missionId === 3) {
      pickup("patient", PLACES.A, "Paschim Para porch · patient", [2], true);
      shelter(
        "clinic",
        PLACES.CLINIC,
        "Clinic ghat · patient handover",
        [2],
        true,
      );
    } else if (w.missionId === 5) {
      deliver(
        "pallets",
        PLACES.CHAR,
        "Char landing · relief sacks",
        ["sacks"],
        1,
      );
      pickup("famB", PLACES.B, "Bridgehead porch · family", [3, 4]);
      shelter("school", PLACES.SCHOOL, "School shelter", [3, 4]);
    } else if (w.missionId === 4 || w.missionId === 6) {
      pickup("famA", PLACES.A, "Kadamtali ghat · family", [0, 1]);
      pickup("famPorch", PLACES.B, "Bridgehead house · resident", [3]);
      pickup("famChar", PLACES.CHAR, "Char homestead · resident", [4]);
      shelter("school", PLACES.SCHOOL, "School shelter", [0, 1, 3, 4]);
    } else {
      pickup("famA", PLACES.A, "ভোলার চর · stranded family", [0, 1]);
      if (S.aboard.includes(0) && free() > 0)
        pickup("famPriority", PLACES.B, "সাঁকোপাড়া · optional elder", [3]);
      shelter(
        "school",
        PLACES.SCHOOL,
        "শাপলা আশ্রয়ঘাট · raised school jetty",
        [0, 1, 3],
      );
    }
    return list;
  }
  private placeOnBoat(it: CargoState): boolean {
    const S = this.world.S,
      k = it.kind;
    if (k === "kit") {
      S.kitAboard = true;
      this.attachItem(it.id, "boat", 0.4, 0.53, -1.12, 0, 0.42);
    } else if (k === "trauma" || k === "medkit") {
      S.traumaAboard = true;
      this.attachItem(it.id, "boat", -0.1, 0.6, -1.5, 0, 0.5);
    } else if (k === "stretcher") {
      // The original canopy ambulance has its own stretcher bay; the open
      // launch and RIB use two passenger positions for the same equipment.
      if (this.world.fleet.boat !== 1) {
        const free = S.seat.flatMap((s, i) => (s ? [] : [i]));
        if (free.length < 2) return false;
        S.seat[free.at(-1)!] = S.seat[free.at(-2)!] = "stretcher";
      }
      S.stretcherAboard = true;
      this.attachItem(it.id, "boat", 0, 0.45, 0, 0, 1);
    } else {
      const seat = S.seat.findIndex((s) => !s);
      if (seat < 0) return false;
      S.seat[seat] = "item:" + it.id;
      S.onBoat[k] = (S.onBoat[k] || 0) + 1;
      const anchor = BOAT_SEAT_ANCHORS[seat];
      this.attachItem(
        it.id,
        "boat",
        anchor[0],
        anchor[1] - 0.18,
        anchor[2],
        0,
        0.5,
      );
    }
    it.loc = "boat";
    return true;
  }
  private rigCargo() {
    this.manifest = Object.values(this.world.items)
      .filter((i) => i.id !== "boat" && i.loc === "truck")
      .map((i) => i.id);
    if (!this.manifest.length) return;
    const mass = this.manifest.reduce(
        (s, id) => s + this.world.items[id].mass,
        0,
      ),
      t = this.world.vehicles.truck;
    this.world.items["cargo-bundle"] = {
      id: "cargo-bundle",
      kind: "bundle",
      label: "Supply pallet",
      loc: "truck",
      parentId: "truck",
      x: t.x,
      y: t.y + 1.52,
      z: t.z + 2.32,
      heading: t.heading,
      scale: 1,
      halfX: 0.88,
      halfZ: 1.36,
      height: 1.22,
      sling: 2.3,
      mass,
      depot: -1,
    };
    this.attachItem("cargo-bundle", "truck", 0, 1.52, 2.32);
    this.manifest.forEach((id, n) => {
      this.world.items[id].loc = "bundle";
      this.attachItem(
        id,
        "cargo-bundle",
        this.manifest.length === 1 ? 0 : ((n % 2) - 0.5) * 0.85,
        0.14,
        this.manifest.length > 2 ? (Math.floor(n / 2) - 0.5) * 1.32 : 0,
        0,
        this.manifest.length === 1 ? 0.85 : 0.65,
      );
    });
    this.followCargo();
  }
  private supportFor(it: CargoState, x: number, z: number) {
    const w = this.world,
      t = w.vehicles.truck,
      b = w.vehicles.boat,
      options: { y: number; kind: string }[] = [];
    const inside = (c: [number, number][]) =>
      obbOverlapsRect(c, {
        minx: x - 0.05,
        maxx: x + 0.05,
        minz: z - 0.05,
        maxz: z + 0.05,
      });
    const ext = w.missionId !== 1,
      bed = obb(
        t.x + Math.sin(t.heading) * (ext ? 4.1 : 2.1),
        t.z + Math.cos(t.heading) * (ext ? 4.1 : 2.1),
        -Math.sin(t.heading),
        -Math.cos(t.heading),
        ext ? 4.55 : 2.6,
        ext ? 4.55 : 2.6,
        1.2,
      );
    if (inside(bed)) options.push({ y: t.y + 1.52, kind: "truck" });
    if (
      w.S.boatAfloat &&
      it.id !== "boat" &&
      inside(
        obb(
          b.x,
          b.z,
          -Math.sin(b.heading),
          -Math.cos(b.heading),
          2.85,
          2.55,
          1.35,
        ),
      )
    )
      options.push({ y: b.y + 0.55, kind: "boat" });
    if (
      w.missionId === 5 &&
      w.shipPhase === 0 &&
      Math.abs(x - SHIP.x) < 3.9 &&
      Math.abs(z - SHIP.z) < 16.5
    )
      options.push({ y: SHIP.deckY + 0.1, kind: "ship" });
    const a = DOCK.apron;
    if (x >= a.minx && x <= a.maxx && z >= a.minz && z <= a.maxz)
      options.push({ y: 1.145, kind: "apron" });
    else if (it.id === "boat") options.push({ y: 0, kind: "water" });
    return options.length
      ? options.reduce((a, b) => (b.y > a.y ? b : a))
      : null;
  }
  private craneStep(input: GameInput, h: number) {
    const w = this.world,
      c = w.crane,
      it = c.liftId ? w.items[c.liftId] : undefined,
      p = this.players[c.owner];
    if (!p) return;
    c.block = "";
    const heavy = craneRate(it?.mass),
      prevVz = c.vz;
    c.vz += (input.turn * 2.3 * heavy - c.vz) * (1 - Math.exp(-2.6 * h));
    c.vy += (input.throttle * 1.6 * heavy - c.vy) * (1 - Math.exp(-3 * h));
    if (input.brake) {
      c.vz *= Math.exp(-20 * h);
      c.vy *= Math.exp(-20 * h);
    }
    const old = { tz: c.tz, hy: c.hy },
      ntz = clamp(c.tz + c.vz * h, w.missionId === 5 ? -124 : -112, -70);
    let nhy = clamp(c.hy + c.vy * h, 1.8, 9.3),
      sway = 0,
      vsw = 0;
    if (it) {
      const L = Math.max(1.8, 9.85 - (nhy - it.sling)),
        weather = sampleEnvironment(w.environment, w.elapsed, 87, c.tz),
        sling = stepSling(
          { offset: c.swayZ, velocity: c.vsz },
          h,
          L,
          c.vy,
          (c.vz - prevVz) / Math.max(h, 0.001),
          weather.windZ,
          it.mass * 1000,
        );
      vsw = sling.velocity;
      sway = sling.offset;
      const z = ntz + sway,
        sup = this.supportFor(it, 87, z),
        off =
          it.id === "boat"
            ? sup?.kind === "truck"
              ? 0.56
              : 0.14 * this.level.boatScale
            : 0,
        supY = sup ? sup.y + off : -99;
      let base = nhy - it.sling;
      if (sup && base < supY) {
        base = supY;
        nhy = Math.max(nhy, supY + it.sling * 0.55);
        if (nhy <= supY + it.sling * 0.55) c.vy = Math.max(0, c.vy);
      }
      const hanging = !sup || base > supY + 0.03;
      if (!sup && base < 1) {
        base = 1;
        nhy = base + it.sling;
        c.vy = Math.max(0, c.vy);
      }
      const t = w.vehicles.truck,
        cab = worldPoint(t, 0, 0, -1.76),
        body = obb(
          87,
          z,
          -Math.sin(it.heading),
          -Math.cos(it.heading),
          it.halfZ,
          it.halfZ,
          it.halfX,
        ),
        cabHit =
          base < t.y + (w.missionId !== 1 ? 3.54 : 3.81) &&
          obbOverlapsRect(body, {
            minx: cab.x - 1.18,
            maxx: cab.x + 1.18,
            minz: cab.z - 0.95,
            maxz: cab.z + 0.95,
          }),
        low =
          base < t.y + 1.52 + (it.id === "boat" ? 1.15 : 0.65) &&
          sup?.kind === "truck" &&
          Math.abs(ntz - old.tz) > 1e-4;
      if (
        cabHit ||
        hitObstacle(
          body,
          base,
          base + it.height,
          this.survey.dockObstacles,
          0.12,
        )
      ) {
        c.block =
          "Hoist clear of the truck, kerbs and crane fittings before travelling.";
        c.vz = c.vsz = 0;
        if (nhy > old.hy) {
          c.hy = nhy;
          it.y = Math.max(it.y, nhy - it.sling);
        }
      } else if (low) {
        c.vz = c.swayZ = c.vsz = 0;
        c.hy = nhy;
        it.y = Math.max(it.y, nhy - it.sling);
        c.note = "Hoist clear of the truck rails before travelling.";
      } else {
        c.tz = ntz;
        c.hy = nhy;
        c.swayZ = hanging ? sway : sway * Math.exp(-9.75 * h);
        c.vsz = vsw;
        it.x = 87;
        it.y = base;
        it.z = hanging ? z : ntz;
        c.tension = hanging
          ? 1
          : clamp(1 - (supY + it.sling - nhy) / (it.sling * 0.6), 0, 1);
      }
    } else {
      let floor = 2;
      for (const q of Object.values(w.items))
        if (
          (q.loc === "truck" || q.loc === "apron") &&
          Math.abs(q.x - 87) < q.halfX + 0.25 &&
          Math.abs(q.z - ntz) < q.halfZ + 0.25
        )
          floor = Math.max(floor, q.y + q.height * 0.55);
      c.tz = ntz;
      c.hy = Math.max(nhy, floor);
    }
    if (!input.interact) {
      c.hookHeld = false;
      c.attachT = c.unhookT = 0;
    }
    if (input.interact && !c.hookHeld) {
      if (!it) {
        const candidate =
          w.items[w.S.boatAfloat || w.S.boatOnShip ? "cargo-bundle" : "boat"];
        if (!candidate) {
          c.note = "Crane work complete.";
        } else {
          const dx = 87 - candidate.x,
            dz = c.tz - candidate.z,
            dy = c.hy - (candidate.y + candidate.height);
          if (Math.hypot(dx, dz) > 1) {
            c.note =
              "Move the trolley above " + candidate.label.toLowerCase() + ".";
            c.attachT = 0;
          } else if (dy > 1.1 || dy < -0.4) {
            c.note =
              dy > 0
                ? "Lower the hook to the lifting eye."
                : "Raise the hook slightly.";
            c.attachT = 0;
          } else if (candidate.id === "boat" && !w.S.released) {
            c.note = "Exit the console and release the launch lashings first.";
            c.attachT = 0;
          } else {
            c.attachT += h / 0.9;
            c.note = "Hooking on…";
            p.hold = c.attachT * 0.9;
            if (c.attachT >= 1) {
              c.hookHeld = true;
              c.attachT = 0;
              c.liftId = candidate.id;
              candidate.loc = "hook";
              this.detachItem(candidate.id);
              if (candidate.id === "boat") {
                this.detachVehicle("boat");
                w.vehicles.boat.parentId = "crane";
                w.S.boatOnShip = false;
              }
              delete w.S.shipSlots[candidate.id];
              p.hold = 0;
            }
          }
        }
      } else {
        const sup = this.supportFor(it, it.x, it.z),
          off =
            it.id === "boat"
              ? sup?.kind === "truck"
                ? 0.56
                : 0.14 * this.level.boatScale
              : 0,
          rest = !!sup && it.y <= sup.y + off + 0.03;
        if (!rest) {
          c.note = "Lower the load onto a valid support before releasing.";
          c.unhookT = 0;
        } else if (
          it.id === "boat" &&
          !["water", "truck", "ship"].includes(sup!.kind)
        ) {
          c.note = "Land the launch in water or on its cradle.";
          c.unhookT = 0;
        } else {
          c.unhookT += h / 0.9;
          p.hold = c.unhookT * 0.9;
          c.note = "Releasing the sling…";
          if (c.unhookT >= 1) {
            c.unhookT = 0;
            if (this.releaseCargo(it, sup!.kind)) {
              c.hookHeld = true;
              p.hold = 0;
            }
          }
        }
      }
    }
    if ((w.S.boatAfloat || w.S.boatOnShip) && !w.items["cargo-bundle"]) {
      c.done += h;
      if (c.done > 1.2) this.advanceStage();
    } else c.done = 0;
  }
  private releaseCargo(it: CargoState, kind: string): boolean {
    const w = this.world,
      c = w.crane;
    if (it.id === "cargo-bundle") {
      if (kind !== (w.missionId === 5 ? "ship" : "boat")) {
        c.block =
          w.missionId === 5
            ? "Lower the supply pallet onto the cargo deck."
            : "Lower the supply pallet into the launch.";
        return false;
      }
      for (const id of this.manifest) {
        const member = w.items[id];
        if (w.missionId === 5) {
          const slot =
            member.kind === "generator" ? 1 : member.kind === "fuel" ? 2 : 0;
          this.attachItem(id, "ship", 0, SHIP.deckY + 0.1, SHIP.slotZ[slot]);
          member.loc = "ship";
          w.S.shipSlots[id] = slot;
        } else if (!this.placeOnBoat(member)) {
          this.detachItem(id);
          Object.assign(member, {
            loc: "apron",
            x: 92 + this.manifest.indexOf(id),
            y: 1.145,
            z: -98,
          });
          w.S.stock[member.kind] = (w.S.stock[member.kind] || 0) + 1;
        }
      }
      this.detachItem(it.id);
      delete w.items[it.id];
      this.manifest = [];
      c.liftId = "";
      return true;
    }
    if (kind === "ship") {
      if (Math.abs(it.z - (SHIP.z + SHIP.cradleZ)) > 2) {
        c.block = "Set the launch on the two aft cradle bunks.";
        return false;
      }
      Object.assign(it, {
        x: SHIP.x,
        y: SHIP.deckY + 0.38 + 0.14 * this.level.boatScale,
        z: SHIP.z + SHIP.cradleZ,
        heading: 0,
        loc: "ship",
      });
      Object.assign(w.vehicles.boat, {
        x: it.x,
        y: it.y,
        z: it.z,
        heading: 0,
        parentId: "ship",
      });
      w.S.boatOnShip = true;
      w.S.boatAfloat = false;
    } else if (kind === "water") {
      w.S.boatAfloat = true;
      w.S.boatOnShip = false;
      Object.assign(it, { y: 0, loc: "gone" });
      Object.assign(w.vehicles.boat, {
        x: it.x,
        y: 0,
        z: it.z,
        heading: it.heading,
        parentId: "",
        active: false,
      });
    } else {
      it.loc = "truck";
      this.attachItem("boat", "truck", 0, 2.08, 2.32);
      this.attachVehicle("boat", "truck", 0, 2.08, 2.32);
      c.liftId = "";
      return true;
    }
    c.liftId = "";
    this.rigCargo();
    return true;
  }
  private launchFromShip(p: PlayerGameState) {
    const w = this.world,
      s = w.vehicles.ship,
      b = w.vehicles.boat,
      q = worldPoint(s, -8.6, 0, 3);
    this.detachItem("boat");
    this.detachVehicle("boat");
    Object.assign(b, {
      x: q.x,
      y: 0,
      z: q.z,
      heading: s.heading,
      active: true,
      parentId: "",
    });
    Object.assign(w.items.boat, {
      loc: "gone",
      x: q.x,
      y: 0,
      z: q.z,
      heading: s.heading,
    });
    w.S.boatOnShip = false;
    w.S.boatAfloat = true;
    for (const it of Object.values(w.items))
      if (w.S.shipSlots[it.id] !== undefined) {
        if (it.kind === "sacks") {
          this.placeOnBoat(it);
          delete w.S.shipSlots[it.id];
        } else if (it.kind === "generator" || it.kind === "fuel")
          w.S.delivered[it.kind] = 1;
      }
    w.shipPhase = 2;
    s.active = false;
    const crew = Object.values(this.players).filter(
      (q) => q.vehicleId === "ship",
    );
    for (const q of crew) {
      q.vehicleId = "";
      q.seat = -2;
      Object.assign(q, { x: b.x + 2, y: 0.5, z: b.z });
    }
    s.owner = "";
    this.claim(p, b, false);
    for (const q of crew) if (q.id !== p.id) this.claim(q, b, true);
    this.followCargo();
  }
  private helicopterProgress(h: number) {
    const w = this.world,
      s = w.vehicles.heli?.heli;
    if (!s) return;
    if (w.heliPhase === 2 && s.rpm >= HELI.rpmReady) w.heliPhase = 3;
    if (w.heliPhase === 3 && s.y - groundAt(s.x, s.z) > 12) w.heliPhase = 4;
    if (w.heliPhase === 4) {
      const hv = hoverOk(
        s,
        HP.roof.x,
        HP.roof.z,
        HP.roof.top,
        w.winchT > 0 ? 5.5 : 3.5,
      );
      if (hv.ok && w.vehicles.heli.owner) {
        w.hoverT = Math.min(2, w.hoverT + h);
        if (w.hoverT >= 2) w.winchT = Math.min(1, w.winchT + h / 9);
      } else w.hoverT = 0;
      if (w.winchT >= 1) {
        if (!w.S.aboard.includes(2) && !w.S.sheltered.includes(2))
          w.S.aboard.push(2);
        w.heliPhase = 5;
      }
    }
  }
  private missionComplete() {
    const w = this.world,
      S = w.S,
      has = (ids: number[]) => ids.every((i) => S.sheltered.includes(i));
    switch (w.missionId) {
      case 1:
        return has([0, 1]) && !S.aboard.includes(3);
      case 2:
        return (
          has([0, 1]) &&
          (S.delivered.lifejackets || 0) >= 2 &&
          (S.delivered.food || 0) >= 2
        );
      case 3:
        return has([2]);
      case 4:
        return has([0, 1, 3, 4]);
      case 5:
        return (
          w.shipPhase === 2 &&
          has([3, 4]) &&
          (S.delivered.sacks || 0) >= 1 &&
          (S.delivered.generator || 0) >= 1 &&
          (S.delivered.fuel || 0) >= 1
        );
      case 6:
        return w.heliPhase === 6 && has([0, 1, 2, 3, 4]);
      default:
        return false;
    }
  }
  private finish(success: boolean, why: string) {
    if (this.world.done) return;
    const w = this.world;
    w.done = true;
    w.success = success;
    w.failure = why;
    if (success) {
      w.stage = 6;
      w.stars =
        1 +
        Number(w.elapsed <= this.level.stars.time) +
        Number(w.hull >= this.level.stars.hull && w.S.cargo >= 70);
    }
    for (const v of Object.values(w.vehicles)) {
      v.speed = v.lat = v.yawV = v.engineLever = v.throttleWater = 0;
    }
    for (const p of Object.values(this.players)) {
      p.hold = 0;
      p.interaction = "";
    }
  }
  private refloat(p: PlayerGameState): ActionResult {
    const w = this.world,
      v = p.vehicleId ? w.vehicles[p.vehicleId] : undefined;
    if (
      !v ||
      v.owner !== p.id ||
      !["boat", "ferry", "ship"].includes(v.kind) ||
      !v.grounded
    )
      return {
        ok: false,
        message:
          "Refloat is available only to the operator of a grounded vessel.",
      };
    const margin =
      v.kind === "boat" ? 3 : v.kind === "ship" ? 18 : this.survey.half + 2;
    for (let radius = 4; radius <= 160; radius += 4)
      for (let i = 0; i < 32; i++) {
        const angle = (i * Math.PI) / 16,
          x = v.x + radius * Math.cos(angle),
          z = v.z + radius * Math.sin(angle);
        if (
          x < (v.kind === "ferry" ? GHAT_X - 85 : -265) + margin ||
          x > 620 - margin ||
          z < -790 + margin ||
          z > 206 - margin
        )
          continue;
        const a = DOCK.apron;
        if (
          x > a.minx - margin &&
          x < a.maxx + margin &&
          z > a.minz - margin &&
          z < a.maxz + margin
        )
          continue;
        if (v.kind === "ship" && channelDistance(x, z) > SHIP.half * 0.65)
          continue;
        if (
          this.survey.wetObstacles.some(([cx, cz, ww, dd]) =>
            pierContact(x, z, margin, cx, cz, ww, dd),
          )
        )
          continue;
        if (
          [0, 1, 2, 3, 4, 5, 6, 7, 8].some(
            (k) =>
              sandHeight(
                x + (k === 8 ? 0 : margin * Math.cos((k * Math.PI) / 4)),
                z + (k === 8 ? 0 : margin * Math.sin((k * Math.PI) / 4)),
                this.survey.shoals,
              ) > -1.2,
          )
        )
          continue;
        Object.assign(v, {
          x,
          y: 0,
          z,
          speed: 0,
          lat: 0,
          yawV: 0,
          hop: 0,
          throttleWater: 0,
          engineLever: 0,
          grounded: false,
          sliding: false,
        });
        return { ok: true };
      }
    return {
      ok: false,
      message: "No clear deep water is within safe refloat distance.",
    };
  }
  private updateTraffic(h: number) {
    const w = this.world,
      player = w.vehicles.truck,
      onRoad = w.stage <= 1;
    for (const a of w.traffic) {
      const lane = (z: number) =>
        (this.level.closedRoad
          ? bypassX(w.missionId, z)
          : roadX(w.missionId, z)) +
        a.dir * 5.4;
      const ahead = (player.z - a.z) * a.dir;
      const gap = w.traffic.reduce(
        (best, b) =>
          b !== a && b.dir === a.dir && (b.z - a.z) * a.dir > 0
            ? Math.min(best, (b.z - a.z) * a.dir - (a.length + b.length) / 2)
            : best,
        Infinity,
      );
      const jam =
          a.z > 175 && a.z < 250 && w.elapsed % 16 < 5 + w.missionId * 0.5,
        desired = Math.min(
          jam ? 1.8 : a.maxSpeed,
          Math.max(0, (gap - 3) * 0.8),
        );
      a.pace += (desired - a.pace) * (1 - Math.exp(-2 * h));
      if (!(
        onRoad &&
        ahead >= 0 &&
        ahead < a.length * 0.5 + 9 &&
        Math.abs(player.x - lane(a.z)) < 2.5
      ))
        a.z += a.dir * Math.min(a.pace * h, Math.max(0, gap - 2));
      if (a.z > this.survey.startZ + 15) a.z = 70;
      if (a.z < 70) a.z = this.survey.startZ + 15;
      a.x = lane(a.z);
      a.y = 1.32 + roadRise(a.z, w.missionId);
      a.heading =
        Math.atan2(lane(a.z + 1) - lane(a.z - 1), 2) +
        (a.dir > 0 ? Math.PI : 0);
    }
  }
  private potholes(v: VehicleState) {
    const w = this.world;
    if (Math.abs(v.speed) <= 3.5) return;
    const points = [];
    for (let i = 0; i < Math.min(7, w.missionId + 1); i++) {
      const z = 295 - i * 9.6;
      points.push({
        z,
        x: roadX(w.missionId, z) + 2.4 + Math.sin(i * 3) * 0.55,
      });
    }
    if (this.level.bypass)
      for (let i = 0; i < 18; i++) {
        const z = BYPASS.min + 12 + (i * (BYPASS.max - BYPASS.min - 24)) / 17;
        points.push({
          z,
          x: roadX(w.missionId, z) + (((i * 37) % 7) - 3) * 0.95,
        });
      }
    for (const [i, { x, z }] of points.entries()) {
      if (this.potholesHit.has(i) || Math.hypot(v.x - x, v.z - z) >= 1.5)
        continue;
      this.potholesHit.add(i);
      w.S.stats.potholes++;
      w.S.cargo = Math.max(0, w.S.cargo - Math.round(Math.abs(v.speed) * 0.22));
      w.S.comfort = Math.max(0, w.S.comfort - Math.abs(v.speed) * 0.6);
    }
  }
}
