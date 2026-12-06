/** Small, bounded response models layered over the original expedition physics.
 * Positions are metres, time seconds, masses kilograms, angles radians. These
 * are playable calibrated approximations, not manufacturer-certified models. */
import type { EnvironmentSample } from "../src/world/environment";
import { sampleWave } from "../src/world/environment";
import { passengerDraft, surveyCurrent } from "../src/world/waterZones";
import { windEast, windNorth } from "../src/world/monsoon";
import { stepHeli, HELI, type HeliState, type HeliInput } from "../src/heliSim";
import type { VehicleState, WorldSnapshot, VehicleId } from "./gameTypes";
import {
  ROAD_STYLES,
  muddy,
  nearestRoad,
  truckGround,
  clamp,
} from "./expeditionMap";

export const VEHICLE_BASE_MASS_KG = Object.freeze({
  truck: 4200,
  boat: 1400,
  ferry: 22000,
  ship: 90000,
  heli: 2100,
  crane: 18000,
  trailer: 1200,
});
export const CREW_MASS_KG = 80;
export interface VehicleLoad {
  massKg: number;
  payloadKg: number;
  cargoKg: number;
  people: number;
}
/** Adapter for original single-player scalar state. Legacy item masses are in
 * tonnes; people includes the operator. transportedKg is e.g. a truck on ferry. */
export function loadFromLegacy(
  kind: VehicleId,
  cargoTonnes: number,
  people: number,
  transportedKg = 0,
): VehicleLoad {
  const cargoKg = Math.max(0, cargoTonnes) * 1000 + Math.max(0, transportedKg),
    crew = Math.max(0, people),
    payloadKg = cargoKg + crew * CREW_MASS_KG;
  return {
    massKg: VEHICLE_BASE_MASS_KG[kind] + payloadKg,
    payloadKg,
    cargoKg,
    people: crew,
  };
}
type LoadWorld = Pick<
  WorldSnapshot,
  "missionId" | "items" | "vehicles" | "players" | "S" | "heliPhase"
>;

/** Cargo metadata's legacy mass units are tonnes. A cargo bundle represents its
 * contained crates, so only top-level supported cargo is counted. Transported
 * truck mass is counted once on the ferry; its crew/cargo travel with that mass. */
export function vehicleLoad(v: VehicleState, w: LoadWorld): VehicleLoad {
  let people = Object.values(w.players).filter(
    (p) =>
      p.connected &&
      (p.vehicleId === v.id ||
        (v.kind === "ferry" && !p.vehicleId && p.supportId === "ferry")),
  ).length;
  if (v.kind === "boat")
    people += w.S.aboard.filter(
      (id) => !(w.missionId === 6 && w.heliPhase < 6 && id === 2),
    ).length;
  if (v.kind === "heli" && w.heliPhase === 5 && w.S.aboard.includes(2))
    people++;
  let cargoKg = Object.values(w.items).reduce(
    (mass, item) =>
      mass +
      (item.loc === v.id && item.id !== v.id
        ? Math.max(0, item.mass) * 1000
        : 0),
    0,
  );
  if (v.kind === "ferry") {
    const truck = w.vehicles.truck;
    if (truck?.parentId === v.id) cargoKg += vehicleLoad(truck, w).massKg;
  }
  const payloadKg = cargoKg + people * CREW_MASS_KG;
  return {
    massKg: VEHICLE_BASE_MASS_KG[v.kind] + payloadKg,
    payloadKg,
    cargoKg,
    people,
  };
}

export interface GroundSurface {
  kind: "asphalt" | "gravel" | "mud" | "apron";
  soft: boolean;
  grip: number;
  rollingResistance: number;
  waterDepth: number;
  gradeAlong: number;
  gradeAcross: number;
  roughness: number;
}

/** Uses the same road curves, muddy strips, puddle footprints and heights as the
 * original scenery. There is no quality-dependent or random collision survey. */
export function sampleGroundSurface(
  mission: number,
  stage: number,
  x: number,
  z: number,
  heading: number,
  weather: EnvironmentSample,
): GroundSurface {
  const half = ROAD_STYLES[mission - 1].half,
    trackX = Math.cos(heading) * 1.08,
    trackZ = -Math.sin(heading) * 1.08,
    wheelMud =
      stage <= 1
        ? (Number(muddy(mission, x - trackX, z - trackZ)) +
            Number(muddy(mission, x + trackX, z + trackZ))) *
          0.5
        : 0,
    soft =
      stage <= 1 &&
      ((z >= 25 && z < 126) ||
        wheelMud > 0 ||
        Math.abs(x - nearestRoad(mission, x, z)) > half),
    fx = -Math.sin(heading),
    fz = -Math.cos(heading),
    gradeAlong = clamp(
      (truckGround(mission, x + fx * 2.2, z + fz * 2.2, stage) -
        truckGround(mission, x - fx * 2.2, z - fz * 2.2, stage)) /
        4.4,
      -0.2,
      0.2,
    ),
    gradeAcross = clamp(
      (truckGround(mission, x + trackX, z + trackZ, stage) -
        truckGround(mission, x - trackX, z - trackZ, stage)) /
        2.16,
      -0.2,
      0.2,
    ),
    waterDepth = wheelMud * (0.015 + weather.wetness * 0.065),
    grip = clamp(
      (soft ? 0.74 - 0.19 * wheelMud : 1 - 0.15 * wheelMud) *
        (1 - 0.14 * weather.wetness - 0.09 * weather.rain),
      0.38,
      1,
    );
  return {
    kind: stage >= 3 ? "apron" : wheelMud ? "mud" : soft ? "gravel" : "asphalt",
    soft,
    grip,
    waterDepth,
    gradeAlong,
    gradeAcross,
    rollingResistance: soft
      ? 0.18 + weather.wetness * 0.22
      : weather.wetness * 0.05,
    roughness: soft
      ? 0.6 + wheelMud * 0.4
      : Math.min(0.4, Math.abs(gradeAlong) * 12),
  };
}

export interface TruckResponse {
  accelerationScale: number;
  brakeScale: number;
  stabilityScale: number;
  resistance: number;
  gear: number;
  rpm: number;
  slip: number;
}
/** Original torque/steering coefficients remain in vehiclePhysics. This helper
 * supplies the shared surface/load response for both online and SP adapters. */
export function truckResponse(
  payloadKg: number,
  surface: GroundSurface,
  speed: number,
  throttle: number,
  yawRate = 0,
): TruckResponse {
  const load = Math.max(0, payloadKg) / VEHICLE_BASE_MASS_KG.truck,
    v = Math.abs(speed),
    gear =
      speed < -0.1
        ? -1
        : v < 0.15 && Math.abs(throttle) < 0.02
          ? 0
          : v < 4.5
            ? 1
            : v < 8
              ? 2
              : v < 13
                ? 3
                : v < 18
                  ? 4
                  : v < 23
                    ? 5
                    : 6,
    ratio = gear <= 1 ? v / 5.8 : v / [1, 1, 10.2, 15.8, 21.5, 27, 33][gear],
    tractionDemand =
      (Math.abs(throttle) * 6.8) / (1 + load * 0.85) +
      Math.abs(yawRate * speed) * 0.55,
    tireBudget = surface.grip * 9.81 * 0.65;
  return {
    accelerationScale: 1 / (1 + load * 0.85),
    brakeScale: surface.grip / (1 + load * 0.45),
    stabilityScale: 1 / (1 + load * 0.12 + Math.abs(surface.gradeAcross) * 0.8),
    resistance: surface.rollingResistance + surface.waterDepth * v * 0.8,
    gear,
    rpm: clamp(
      750 + clamp(ratio, 0, 1.2) * 1900 + Math.abs(throttle) * 330,
      700,
      3400,
    ),
    slip: clamp(
      (tractionDemand - tireBudget) / Math.max(tireBudget, 1),
      0,
      0.75,
    ),
  };
}

export interface MarineResponse {
  accelerationScale: number;
  turnScale: number;
  dragScale: number;
  speedScale: number;
  draft: number;
  windage: number;
}
export function marineResponse(
  kind: "boat" | "ferry" | "ship",
  load: VehicleLoad,
  boatScale = 1,
  baseBoatDraft = 0.36,
): MarineResponse {
  const ratio = load.payloadKg / VEHICLE_BASE_MASS_KG[kind];
  return {
    accelerationScale: 1 / (1 + ratio * (kind === "boat" ? 0.52 : 0.72)),
    turnScale: 1 / (1 + ratio * 0.22),
    dragScale: 1 + Math.min(0.65, ratio * 0.25),
    speedScale: 1 / (1 + ratio * (kind === "boat" ? 0.12 : 0.045)),
    draft:
      kind === "boat"
        ? baseBoatDraft * boatScale +
          passengerDraft(load.people) +
          load.cargoKg / (14000 * boatScale * boatScale)
        : (kind === "ferry" ? 0.85 : 2.4) +
          load.payloadKg / (kind === "ferry" ? 180000 : 420000),
    windage: 1 / (1 + ratio * 0.3),
  };
}

/** Callers retain the original ferry's 0.35 current coupling and grounded-hull
 * checks. Both SP and co-op use this same weather-adjusted base current. */
export function environmentCurrent(
  weather: EnvironmentSample,
  x: number,
  z: number,
  out: { x: number; z: number },
  windage = 1,
) {
  surveyCurrent(x, z, out);
  out.x = out.x * weather.currentScale + 0.058 * weather.windX * windage;
  out.z = out.z * weather.currentScale + 0.058 * weather.windZ * windage;
  return out;
}

/** Wraps the existing assisted rotor model without replacing its spin-up,
 * landing, ground effect or flight assistance. Use for original SP heliStep too. */
export function stepHeliInEnvironment(
  s: HeliState,
  input: HeliInput,
  h: number,
  groundY: number,
  elapsed: number,
  weather: EnvironmentSample,
  payloadKg: number,
): void {
  const x = s.x,
    z = s.z,
    loadFactor =
      1 / (1 + (Math.max(0, payloadKg) / VEHICLE_BASE_MASS_KG.heli) * 0.65),
    airGain = Math.min(1, Math.max(0, (s.y - groundY - 4) / 20));
  stepHeli(
    s,
    {
      ...input,
      fwd: input.fwd * loadFactor,
      climb: input.climb * (input.climb > 0 ? loadFactor : 1),
      strafe: (input.strafe || 0) * loadFactor,
    },
    h,
    groundY,
    elapsed,
  );
  const dx =
      (weather.windX * loadFactor - windEast(elapsed, x, z)) *
      0.22 *
      airGain *
      h,
    dz =
      (weather.windZ * loadFactor - windNorth(elapsed, x)) * 0.32 * airGain * h;
  s.vx += dx;
  s.vz += dz;
  const speed = Math.hypot(s.vx, s.vz);
  if (speed > HELI.maxSpeed) {
    s.vx *= HELI.maxSpeed / speed;
    s.vz *= HELI.maxSpeed / speed;
  }
  s.x = clamp(s.x + dx * h, -265, 620);
  s.z = clamp(s.z + dz * h, -790, 206);
}

const damp = (a: number, b: number, rate: number, h: number) =>
  a + (b - a) * (1 - Math.exp(-rate * h));
/** Presentation trim is replicated but does not move the collision waterline.
 * Payload increases draft and damps wave response; accelerations induce bounded
 * pitch/roll. Existing deck/cargo anchors keep their stable local coordinates. */
export function updateVehicleTrim(
  v: VehicleState,
  load: VehicleLoad,
  weather: EnvironmentSample,
  elapsed: number,
  h: number,
  surface?: GroundSurface,
  marine?: MarineResponse,
): void {
  const d = v.dynamics;
  d.massKg = load.massKg;
  d.payloadKg = load.payloadKg;
  if (v.kind === "truck" && surface) {
    const response = truckResponse(
      load.payloadKg,
      surface,
      v.speed,
      v.throttle,
      v.yawRate,
    );
    d.traction = surface.grip;
    d.slip = damp(d.slip, response.slip, 8, h);
    d.gear = response.gear;
    d.rpm = damp(d.rpm || 750, response.rpm, 4.2, h);
    d.pitch = damp(
      d.pitch,
      Math.atan(surface.gradeAlong) -
        clamp(v.acceleration * 0.006, -0.07, 0.07),
      5,
      h,
    );
    d.roll = damp(
      d.roll,
      clamp(
        Math.atan(surface.gradeAcross) +
          v.yawRate * v.speed * (0.012 + load.payloadKg / 2000000),
        -0.14,
        0.14,
      ),
      4.5,
      h,
    );
  } else if (marine) {
    const heavy = v.kind === "boat" ? 1 : v.kind === "ferry" ? 0.38 : 0.24,
      forwardX = -Math.sin(v.heading),
      forwardZ = -Math.cos(v.heading),
      length = v.kind === "boat" ? 2.5 : 10,
      bow = sampleWave(
        weather,
        elapsed,
        v.x + forwardX * length,
        v.z + forwardZ * length,
      ),
      stern = sampleWave(
        weather,
        elapsed,
        v.x - forwardX * length,
        v.z - forwardZ * length,
      ),
      beam = v.kind === "boat" ? 1 : 5,
      port = sampleWave(
        weather,
        elapsed,
        v.x - Math.cos(v.heading) * beam,
        v.z + Math.sin(v.heading) * beam,
      ),
      starboard = sampleWave(
        weather,
        elapsed,
        v.x + Math.cos(v.heading) * beam,
        v.z - Math.sin(v.heading) * beam,
      ),
      rate =
        (v.kind === "boat" ? 3.2 : 1.3) /
        (1 + (load.payloadKg / VEHICLE_BASE_MASS_KG[v.kind]) * 0.3);
    d.traction = v.grounded ? 0.35 : 1;
    d.slip = 0;
    d.gear = v.throttleWater < -0.03 ? -1 : v.throttleWater > 0.03 ? 1 : 0;
    d.rpm = damp(
      d.rpm || 700,
      700 + Math.abs(v.throttleWater) * (v.kind === "boat" ? 3800 : 1100),
      2.5,
      h,
    );
    d.draft = marine.draft;
    d.heave = damp(
      d.heave,
      sampleWave(weather, elapsed, v.x, v.z) * heavy,
      rate,
      h,
    );
    d.pitch = damp(
      d.pitch,
      clamp(
        ((bow - stern) / (length * 2)) * heavy - v.acceleration * 0.006,
        -0.12,
        0.12,
      ),
      rate,
      h,
    );
    d.roll = damp(
      d.roll,
      clamp(
        ((port - starboard) / (beam * 2)) * heavy +
          v.yawRate * v.speed * 0.009 * heavy,
        -0.14,
        0.14,
      ),
      rate,
      h,
    );
  } else if (v.heli) {
    d.traction = v.heli.onGround ? 1 : 0;
    d.rpm = v.heli.rpm * 390;
    d.pitch = v.heli.pitch;
    d.roll = v.heli.roll;
  }
}

export interface SlingState {
  offset: number;
  velocity: number;
}
/** Variable-length, damped pendulum in the gantry's travel plane. A finite
 * travel bound dissipates energy at the limit instead of reflecting/exploding. */
export function stepSling(
  state: SlingState,
  h: number,
  cableLength: number,
  hoistVelocity: number,
  trolleyAcceleration: number,
  windVelocity: number,
  massKg: number,
): SlingState {
  const length = Math.max(1.8, cableLength),
    damping = Math.max(0.3, 0.9 - (2 * hoistVelocity) / length),
    windAcceleration = clamp(
      (windVelocity * Math.abs(windVelocity) * 0.24) / Math.max(100, massKg),
      -0.08,
      0.08,
    ),
    velocity =
      (state.velocity +
        (-9.81 * Math.sin(state.offset / length) -
          trolleyAcceleration +
          windAcceleration) *
          h) *
      Math.exp(-damping * h),
    raw = state.offset + velocity * h,
    offset = clamp(raw, -1.1, 1.1);
  return {
    offset,
    velocity: offset !== raw && velocity * raw > 0 ? 0 : velocity,
  };
}
