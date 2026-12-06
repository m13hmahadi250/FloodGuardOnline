/** Authoritative motion uses the original expedition coefficients and pure map
 * helpers. No renderer, DOM, client positions, or client clocks are consulted. */
import { BOAT_SPECS as BS } from "../src/world/fleet";
import { steeringGain } from "../src/world/waterZones";
import { sampleEnvironment } from "../src/world/environment";
import {
  vehicleLoad,
  sampleGroundSurface,
  truckResponse,
  marineResponse,
  updateVehicleTrim,
  stepHeliInEnvironment,
  environmentCurrent,
} from "./vehicleDynamics";
import { pierContact, roadSection } from "../src/world/shoreHandling";
import { landingSupport } from "../src/world/westLanding";
import { deckFloor } from "../src/world/ferryDeck";
import {
  truckCorners,
  stepTrailer,
  hitchPoint,
  foldAngle,
  RIG,
} from "../src/trailerSim";
import { obb, obbOverlapsRect } from "../src/geometry2d";
import { levelOf } from "../src/levels";
import {
  clamp,
  smooth,
  expeditionSurvey,
  DOCK,
  HP,
  PLACES,
  GHAT_X,
  ROAD_STYLES,
  nearestRoad,
  truckGround,
  sandHeight,
  riverLand,
  channelDistance,
  groundAt,
  localPoint,
  worldPoint,
  onWestQuay,
} from "./expeditionMap";
import type {
  GameInput,
  VehicleState,
  WorldSnapshot,
  PlayerGameState,
} from "./gameTypes";

type Context = Pick<
  WorldSnapshot,
  | "missionId"
  | "stage"
  | "elapsed"
  | "S"
  | "items"
  | "vehicles"
  | "shipPhase"
  | "traffic"
  | "players"
  | "heliPhase"
  | "environment"
  | "fleet"
>;
export interface MotionResult {
  impact: number;
  recovered: boolean;
  pothole: boolean;
  heliDamage?: number;
}
const surveys = new Map<number, ReturnType<typeof expeditionSurvey>>();
export function surveyFor(mission: number) {
  let s = surveys.get(mission);
  if (!s) {
    s = expeditionSurvey(mission);
    surveys.set(mission, s);
  }
  return s;
}
const damp = (a: number, b: number, k: number, h: number) =>
  a + (b - a) * (1 - Math.exp(-k * h));
const TS = {
  max: [27, 29, 26],
  acc: [6.8, 7.8, 5.4],
  steer: [0.55, 0.5, 0.45],
};

/** The same function is called by server fixed steps and client input replay. */
export function stepVehicle(
  v: VehicleState,
  input: GameInput,
  h: number,
  w: Context,
): MotionResult {
  const result: MotionResult = { impact: 0, recovered: false, pothole: false };
  if (!v.active || v.parentId || v.kind === "crane" || v.kind === "trailer")
    return result;
  const survey = surveyFor(w.missionId),
    level = levelOf(w.missionId),
    boat = v.kind === "boat",
    land = v.kind === "truck",
    ferry = v.kind === "ferry" || v.kind === "ship",
    ft = w.fleet.truck,
    fb = w.fleet.boat;
  const old = { x: v.x, z: v.z, heading: v.heading, speed: v.speed },
    ext = w.missionId !== 1,
    weather = sampleEnvironment(w.environment, w.elapsed, v.x, v.z),
    load = vehicleLoad(v, w);
  v.throttle = land ? damp(v.throttle, input.throttle, 6.5, h) : input.throttle;
  v.turn = input.turn;
  v.brake = input.brake;
  if (v.kind === "heli" && v.heli) {
    const s = v.heli,
      ground = groundAt(s.x, s.z);
    stepHeliInEnvironment(
      s,
      {
        fwd: input.throttle,
        yaw: input.turn,
        climb: input.climb,
        strafe: input.strafe || 0,
      },
      h,
      ground,
      w.elapsed,
      weather,
      load.payloadKg,
    );
    const r = HP.roof,
      dx = s.x - r.x,
      dz = s.z - r.z;
    if (
      Math.abs(dx) < 16.4 &&
      Math.abs(dz) < 8.9 &&
      !(Math.abs(dx) < 13.4 && Math.abs(dz) < 5.9) &&
      s.y < r.top - 0.2
    ) {
      if (Math.abs(dx) / 16.4 > Math.abs(dz) / 8.9)
        s.x = r.x + Math.sign(dx) * 16.45;
      else s.z = r.z + Math.sign(dz) * 8.95;
      result.impact = Math.hypot(s.vx, s.vz);
      result.heliDamage =
        result.impact > 2 ? Math.round(result.impact * 1.5) : 0;
      s.vx = s.vz = 0;
    }
    if (s.lastTouch) {
      const down = -s.touchVy;
      result.heliDamage =
        (result.heliDamage || 0) +
        (down > 4.2 ? Math.round((down - 3.5) * 14) : down > 2.4 ? 6 : 0);
      s.lastTouch = 0;
    }
    Object.assign(v, {
      x: s.x,
      y: s.y,
      z: s.z,
      heading: s.yaw,
      speed: Math.hypot(s.vx, s.vz),
      yawRate: s.yawRate,
    });
    v.acceleration = (v.speed - old.speed) / Math.max(h, 0.001);
    updateVehicleTrim(v, load, weather, w.elapsed, h);
    return result;
  }
  const half = ROAD_STYLES[w.missionId - 1].half,
    surface = land
      ? sampleGroundSurface(w.missionId, w.stage, v.x, v.z, v.heading, weather)
      : undefined,
    response = surface
      ? truckResponse(load.payloadKg, surface, v.speed, v.throttle, v.yawRate)
      : undefined,
    marine =
      boat || ferry
        ? marineResponse(
            v.kind as "boat" | "ferry" | "ship",
            load,
            level.boatScale,
            BS.draft[fb],
          )
        : undefined,
    soft = !!surface?.soft,
    grip = surface?.grip || 1;
  if (soft) v.speed *= Math.exp(-0.19 * h);
  const mass = (load.payloadKg + (level.trailer ? 1200 : 0)) / 1000;
  const accK = response?.accelerationScale || 1,
    brakeK = response?.brakeScale || 1,
    engineK = v.health < 25 ? 0.45 : v.health < 50 ? 0.75 : 1;
  if (v.kind === "ferry") {
    v.engineLever = clamp(v.engineLever + input.throttle * h * 0.55, -0.4, 1);
    if (input.brake) v.engineLever = 0;
    v.throttleWater = v.engineLever;
  } else if (boat || ferry)
    v.throttleWater = damp(
      v.throttleWater,
      input.throttle,
      boat ? 2.8 : v.kind === "ship" ? 0.48 : 0.68,
      h,
    );
  const max = land
    ? TS.max[ft] * (1 - Math.min(0.15, mass * 0.03))
    : v.kind === "ship"
      ? 12.5
      : ferry
        ? 10.8
        : BS.max[fb] * engineK;
  const effectiveMax = max * (marine?.speedScale || 1);
  const th =
    boat && v.sliding && sandHeight(v.x, v.z, survey.shoals) > 0.05
      ? 0
      : boat || ferry
        ? Math.abs(v.throttleWater) < 0.025
          ? 0
          : v.throttleWater
        : v.throttle;
  const v0 = Math.abs(v.speed);
  if (!th || input.brake) {
    const resist = input.brake
      ? land
        ? 13 * brakeK
        : 6 * (marine?.accelerationScale || 1)
      : land
        ? 0.66 + 0.0016 * v0 * v0
        : ferry
          ? 0.24 + 0.011 * v0 * v0
          : 0.34 + 0.021 * v0 * v0;
    v.speed =
      Math.sign(v.speed) *
      Math.max(0, v0 - resist * (marine?.dragScale || 1) * h);
    v.brakeLatch = 0;
  } else if (v.speed * th < 0 && v0 > 0.45) {
    v.speed =
      Math.sign(v.speed) *
      Math.max(
        0,
        v0 -
          (land ? 13 * brakeK : 7 * (marine?.accelerationScale || 1)) *
            Math.abs(th) *
            h,
      );
    v.brakeLatch = 0.3;
  } else if (v.brakeLatch > 0 && th < 0 && v.speed >= 0 && v.speed < 0.6) {
    v.speed = Math.max(0, v.speed - 3 * h);
    v.brakeLatch -= h;
  } else {
    const frac = v0 / Math.max(effectiveMax, 1),
      planing =
        (th < 0 ? 0.6 : 1) *
        (1 - 0.38 * Math.exp(-(((frac - 0.42) / 0.16) ** 2))) *
        (1 + 0.16 * smooth(frac, 0.55, 0.85));
    const a = land
      ? TS.acc[ft] * accK * grip
      : ferry
        ? (v.kind === "ship" ? 0.94 : 1.4) * (marine?.accelerationScale || 1)
        : BS.acc[fb] * planing * (marine?.accelerationScale || 1);
    if (land && th > 0 && v.speed > effectiveMax * th)
      v.speed = damp(v.speed, effectiveMax * th, 1.15, h);
    else
      v.speed = clamp(
        v.speed +
          th *
            a *
            h *
            ((boat || ferry) && old.speed * th >= 0
              ? Math.max(0.06, 1 - (v0 / effectiveMax) ** 2)
              : 1),
        -effectiveMax * (land && level.trailer ? 0.22 : 0.36),
        effectiveMax,
      );
  }
  if (land && surface && response) {
    // Gravity follows the surveyed road profile. A brake holds the truck at
    // rest; surface resistance never reverses a stationary vehicle by itself.
    if (!input.brake && (Math.abs(v.speed) > 0.05 || Math.abs(th) > 0.05))
      v.speed -= 9.81 * surface.gradeAlong * h;
    v.speed =
      Math.sign(v.speed) *
      Math.max(0, Math.abs(v.speed) - response.resistance * h);
  }
  if (land) {
    const speed = Math.abs(v.speed),
      sa = (1.48 * grip * input.turn * TS.steer[ft]) / (1 + (speed / 7.4) ** 2);
    v.curSteer = damp(v.curSteer, sa, 9, h);
    v.yawRate = (v.speed / 4.4) * Math.tan(v.curSteer);
    const limit =
      (0.95 * grip * 9.81 * (response?.stabilityScale || 1)) /
      Math.max(speed, 3);
    if (Math.abs(v.yawRate) > limit) {
      v.speed *= Math.exp(-0.35 * (Math.abs(v.yawRate) / limit - 1) * h * 6);
      v.yawRate = Math.sign(v.yawRate) * limit;
    }
    v.speed *= Math.exp(-0.012 * Math.abs(v.yawRate) * speed * h);
    v.heading += v.yawRate * h;
    v.lat = damp(
      v.lat,
      clamp(-v.yawRate * v.speed * (soft ? 0.19 : 0.055), -3.2, 3.2),
      soft ? 3.1 : 7.8,
      h,
    );
  } else {
    const rate = ferry
      ? v.kind === "ship"
        ? 0.42
        : 0.79
      : 1.45 * BS.turn[fb] * steeringGain(load.people);
    const target =
      ((input.turn *
        rate *
        (marine?.turnScale || 1) *
        Math.max(
          Math.min(1, Math.abs(v.speed) / 2.5),
          input.throttle !== 0 && !ferry ? 0.45 : 0,
        )) /
        (1 + (v.speed / 18) ** 2)) *
      (v.speed < 0 ? -1 : 1);
    v.yawV = damp(
      v.yawV,
      target,
      (ferry ? 1.3 : 3.4) * (marine?.turnScale || 1),
      h,
    );
    v.heading += v.yawV * h;
    v.yawRate = v.yawV;
    v.lat += v.yawV * v.speed * (ferry ? 0.18 : 0.2) * h;
    v.lat *= Math.exp(-(ferry ? 2.4 : 1.35) * (marine?.dragScale || 1) * h);
  }
  const flow = { x: 0, z: 0 };
  if (boat || ferry) {
    environmentCurrent(weather, v.x, v.z, flow, marine?.windage || 1);
    if (ferry) {
      flow.x *= 0.35;
      flow.z *= 0.35;
    }
    if (boat && v.sliding && sandHeight(v.x, v.z, survey.shoals) > 0.05)
      flow.x = flow.z = 0;
  }
  let x =
      v.x +
      (-Math.sin(v.heading) * v.speed + Math.cos(v.heading) * v.lat + flow.x) *
        h,
    z =
      v.z +
      (-Math.cos(v.heading) * v.speed - Math.sin(v.heading) * v.lat + flow.z) *
        h;
  function impact(nx: number, nz: number) {
    const fx = -Math.sin(v.heading),
      fz = -Math.cos(v.heading),
      rx = Math.cos(v.heading),
      rz = -Math.sin(v.heading),
      vx = fx * v.speed + rx * v.lat,
      vz = fz * v.speed + rz * v.lat,
      vn = vx * nx + vz * nz;
    if (vn >= -0.05) return;
    result.impact = Math.max(result.impact, -vn);
    const e = land ? 0.18 : 0.1,
      nvx = (vx - vn * nx) * 0.97 - vn * e * nx,
      nvz = (vz - vn * nz) * 0.97 - vn * e * nz;
    v.speed = nvx * fx + nvz * fz;
    v.lat = nvx * rx + nvz * rz;
  }
  function recover() {
    x = nearestRoad(w.missionId, old.x, Math.max(35, old.z));
    z = Math.max(35, old.z);
    v.speed = v.lat = v.yawRate = v.curSteer = 0;
    result.recovered = true;
  }
  if (land) {
    if (w.stage <= 1) {
      z = Math.min(z, survey.startZ + 10);
      if (z < 21 && !landingSupport(x, z, survey.half, survey.ferryZ))
        recover();
      else if (
        z >= 21 &&
        roadSection(Math.abs(x - nearestRoad(w.missionId, x, z)), half).water &&
        !onWestQuay(x, z) &&
        !survey.pads.some((p) => Math.hypot(x - p.x, z - p.z) < 17)
      )
        recover();
      for (const other of w.traffic || []) {
        const dx = x - other.x,
          dz = z - other.z;
        if (Math.abs(dx) > 15 || Math.abs(dz) > 18) continue;
        const cosine = Math.cos(other.heading),
          sine = Math.sin(other.heading);
        const corners = truckCorners(
          x,
          z,
          v.heading,
          ext ? 8.7 : RIG.truckBack,
        ).map(([wx, wz]): [number, number] => {
          const u = wx - other.x,
            q = wz - other.z;
          return [cosine * u - sine * q, sine * u + cosine * q];
        });
        if (
          obbOverlapsRect(corners, {
            minx: -other.width / 2,
            maxx: other.width / 2,
            minz: -other.length / 2,
            maxz: other.length / 2,
          }) &&
          dx * (x - old.x) + dz * (z - old.z) < 0
        ) {
          x = old.x;
          z = old.z;
          v.speed *= Math.exp(-9 * h);
        }
      }
      const body = truckCorners(x, z, v.heading, ext ? 8.7 : RIG.truckBack);
      const obstacles =
        z < 143 ? [...survey.walls, ...survey.boardingObstacles] : survey.walls;
      if (
        obstacles.some(
          (o) =>
            Math.abs(z - o.minz) < 40 &&
            Math.abs(x - o.minx) < 24 &&
            obbOverlapsRect(body, o),
        )
      ) {
        x = old.x;
        z = old.z;
        v.heading = old.heading;
        v.speed = v.lat = v.yawRate = 0;
      }
    } else {
      const a = DOCK.apron,
        along = x - DOCK.ferryX,
        side = z - DOCK.ferryZ;
      const supported =
        (x >= a.minx && x <= a.maxx && z >= a.minz && z <= a.maxz) ||
        (Math.abs(along) <= survey.half && Math.abs(side) <= 6.9) ||
        (along >= survey.half - 0.1 &&
          along <= survey.half + 3.55 &&
          Math.abs(side) <= 2.35);
      if (!supported) {
        x = old.x;
        z = old.z;
        v.speed = v.lat = 0;
      }
      const body = truckCorners(x, z, v.heading, ext ? 8.7 : RIG.truckBack);
      const dockRects = [...survey.dockObstacles, ...survey.ferryObstacles];
      if (dockRects.some((o) => obbOverlapsRect(body, o))) {
        result.impact = Math.max(result.impact, Math.abs(v.speed));
        x = old.x;
        z = old.z;
        v.heading = old.heading;
        v.speed *= -0.15;
      }
    }
    if (v.trailer) {
      const a = hitchPoint(old.x, old.z, old.heading),
        b = hitchPoint(x, z, v.heading),
        previous = { ...v.trailer };
      stepTrailer(v.trailer, b[0] - a[0], b[1] - a[1], b[0], b[1]);
      if (Math.abs(foldAngle(v.heading, v.trailer)) > RIG.maxFold) {
        x = old.x;
        z = old.z;
        v.heading = old.heading;
        Object.assign(v.trailer, previous);
        v.speed *= 0.3;
      }
    }
    v.y = truckGround(w.missionId, x, z, w.stage);
  } else {
    const radius = ferry
      ? v.kind === "ship"
        ? 9
        : 3.3
      : 1.4 * level.boatScale;
    if (
      ferry &&
      obbOverlapsRect(
        obb(
          x,
          z,
          -Math.sin(v.heading),
          -Math.cos(v.heading),
          v.kind === "ship" ? 18 : survey.half + 1,
          v.kind === "ship" ? 17.5 : survey.half + 0.15,
          v.kind === "ship" ? 4.3 : 6.95,
        ),
        DOCK.apron,
      )
    ) {
      x = old.x;
      z = old.z;
      impact(-1, 0);
    }
    for (const o of survey.obstacles) {
      const dx = x - o.x,
        dz = z - o.z,
        d = Math.hypot(dx, dz);
      if (d < o.r + radius) {
        const nx = dx / (d || 1),
          nz = dz / (d || 1);
        x = o.x + nx * (o.r + radius + 0.02);
        z = o.z + nz * (o.r + radius + 0.02);
        impact(nx, nz);
      }
    }
    if (boat && w.shipPhase === 2 && w.vehicles.ship) {
      const ship = w.vehicles.ship;
      for (let i = -2; i <= 2; i++) {
        const cx = ship.x - Math.sin(ship.heading) * i * 8,
          cz = ship.z - Math.cos(ship.heading) * i * 8,
          dx = x - cx,
          dz = z - cz,
          d = Math.hypot(dx, dz);
        if (d < 5.5 + radius) {
          const nx = dx / (d || 1),
            nz = dz / (d || 1);
          x = cx + nx * (5.5 + radius + 0.02);
          z = cz + nz * (5.5 + radius + 0.02);
          impact(nx, nz);
        }
      }
    }
    if (boat || v.kind === "ferry") {
      const wet = boat
        ? [...survey.wetObstacles, [129, -47, 112, 106]]
        : survey.wetObstacles;
      for (const [cx, cz, width, depth] of wet)
        for (const along of boat
          ? [-2.15 * level.boatScale, 0, 1.72 * level.boatScale]
          : [0]) {
          const hit = pierContact(
            x + along * Math.sin(v.heading),
            z + along * Math.cos(v.heading),
            boat ? (along === 0 ? 1.2 : 0.61) * level.boatScale : 6.95,
            cx,
            cz,
            width,
            depth,
          );
          if (hit) {
            x += hit.nx * hit.depth;
            z += hit.nz * hit.depth;
            impact(hit.nx, hit.nz);
          }
        }
    }
    const bed = boat ? sandHeight(x, z, survey.shoals) : riverLand(x, z);
    v.grounded =
      bed > -0.8 || (v.kind === "ship" && channelDistance(x, z) > 39);
    if (boat && bed > -0.35 && Math.abs(v.speed) > 6 && !v.sliding) {
      v.sliding = true;
      v.hop = 0.48;
    }
    if (v.sliding && bed < -0.85) v.sliding = false;
    if (v.sliding) {
      v.speed *= Math.exp(-1.45 * h);
      v.lat *= Math.exp(-1.6 * h);
      v.hop = Math.max(0, v.hop - h);
      if (Math.abs(v.speed) < 0.8) v.speed = v.lat = 0;
    }
    if (boat && bed < -0.12 && bed > -0.85) {
      const drag = smooth(bed, -0.85, -0.12);
      v.speed *= Math.exp(-1.45 * drag * h);
      v.lat *= Math.exp(-2.1 * drag * h);
    }
    if (!v.sliding && bed > -0.12 && bed >= riverLand(old.x, old.z)) {
      const nx = riverLand(x - 0.5, z) - riverLand(x + 0.5, z),
        nz = riverLand(x, z - 0.5) - riverLand(x, z + 0.5),
        n = Math.hypot(nx, nz);
      if (n > 0.001) impact(nx / n, nz / n);
      if (riverLand(x, old.z) <= -0.12) z = old.z;
      else if (riverLand(old.x, z) <= -0.12) x = old.x;
      else {
        x = old.x;
        z = old.z;
      }
    }
    x = clamp(x, v.kind === "ferry" ? GHAT_X - 85 : -265, 620);
    z = clamp(z, -790, 206);
    if (v.kind === "ship" && w.shipPhase === 0 && channelDistance(x, z) > 39) {
      const k = Math.exp(
        -(0.15 + 1.45 * smooth(channelDistance(x, z) - 39, 0, 12)) * h,
      );
      v.speed *= k;
      v.lat *= k;
      v.grounded = true;
    }
    if (boat || v.kind === "ship")
      for (const sh of survey.shoals) {
        const dx = x - sh.x,
          dz = z - sh.z,
          d = Math.hypot(dx, dz),
          draft = marine?.draft || BS.draft[fb] * level.boatScale;
        if (!v.sliding && sh.solid && d < sh.r * 0.78 + radius) {
          const nx = dx / (d || 1),
            nz = dz / (d || 1);
          x = sh.x + nx * (sh.r * 0.78 + radius + 0.02);
          z = sh.z + nz * (sh.r * 0.78 + radius + 0.02);
          impact(nx, nz);
        } else if (!v.sliding && d < sh.r * 1.5 && draft > sh.depth) {
          v.grounded = true;
          const k = Math.exp(-2 * (1 - smooth(d / sh.r, 0.7, 1.5)) * h);
          v.speed *= k;
          v.lat *= k;
        }
      }
    const s = survey.shallow;
    if (
      boat &&
      Math.hypot(x - s.x, z - s.z) < s.r &&
      (marine?.draft || BS.draft[fb] * level.boatScale) > s.depth
    ) {
      const k = Math.exp(
        -1.8 * (1 - smooth(Math.hypot(x - s.x, z - s.z) / s.r, 0.55, 1)) * h,
      );
      v.speed *= k;
      v.lat *= k;
      v.grounded = true;
    }
    v.y = 0;
  }
  v.x = x;
  v.z = z;
  v.acceleration = (v.speed - old.speed) / Math.max(h, 0.001);
  updateVehicleTrim(v, load, weather, w.elapsed, h, surface, marine);
  return result;
}

/** Camera yaw is supplied as an input direction; position always comes from integration. */
export function stepPlayer(
  p: PlayerGameState,
  input: GameInput,
  h: number,
  w: WorldSnapshot,
) {
  if (p.vehicleId || !p.connected) return;
  const ferry = w.vehicles.ferry,
    survey = surveyFor(w.missionId),
    baseY = p.y - p.jumpOffset;
  if (Number.isFinite(input.heading)) p.heading = input.heading!;
  const scale =
    (input.run ? 5.4 : 3.1) /
    Math.max(1, Math.hypot(input.turn, input.throttle));
  const f = input.throttle * scale,
    side = -input.turn * scale;
  const dx = (-Math.sin(p.heading) * f + Math.cos(p.heading) * side) * h,
    dz = (-Math.cos(p.heading) * f - Math.sin(p.heading) * side) * h;
  const floor = (
    x: number,
    z: number,
  ): { y: number; support: string; ceiling?: number } | null => {
    const q = localPoint(ferry, x, ferry.y, z),
      deck = deckFloor(q.x, q.z, survey.half, baseY - ferry.y);
    if (deck !== null && Math.abs(q.x) < 6.9 && Math.abs(q.z) < survey.half) {
      const dz = q.z + survey.half * 0.28;
      return {
        y: ferry.y + deck,
        support: "ferry",
        // The wheelhouse roof is solid above its narrow upper walkway. A
        // jump never promotes the supporting floor to another deck level.
        ...(deck > 6.55 &&
        deck < 9.14 &&
        Math.abs(q.x) <= 4.73 &&
        Math.abs(dz) <= 2.15
          ? { ceiling: ferry.y + 9.48 }
          : {}),
      };
    }
    if (
      w.stage <= 1 &&
      z >= 20 &&
      Math.abs(x - nearestRoad(w.missionId, x, z)) <
        ROAD_STYLES[w.missionId - 1].half + 3
    )
      return { y: truckGround(w.missionId, x, z, w.stage), support: "" };
    if (w.stage <= 1 && onWestQuay(x, z)) return { y: 1.34, support: "" };
    const a = DOCK.apron;
    if (x >= a.minx && x <= a.maxx && z >= a.minz && z <= a.maxz)
      return { y: 1.16, support: "" };
    if (
      w.stage >= 3 &&
      x >= DOCK.ferryX - survey.half - 1 &&
      x <= 73 &&
      Math.abs(z - DOCK.ferryZ) <= 4.9
    )
      return { y: 1.16, support: "" };
    // Raised landing boards, narrow gangways and porches must stay walkable
    // even where the underlying flood survey is below the water line.
    for (const landing of Object.values(PLACES)) {
      const dx = Math.abs(x - landing.x),
        dz = z - landing.z;
      if (
        (dx <= 2.55 && dz >= -5.35 && dz <= -2.05) ||
        (dx <= 1.05 && dz >= -10 && dz <= -5.25) ||
        (dx <= 5.7 && dz >= -14 && dz <= -8)
      )
        return { y: 1.42, support: "" };
    }
    if (Math.hypot(x - HP.clinic.x, z - HP.clinic.z) < 8.5)
      return { y: HP.clinic.top, support: "" };
    if (riverLand(x, z) > 0.9 && Math.hypot(x - p.x, z - p.z) < 2)
      return { y: Math.max(1.16, riverLand(x, z)), support: "" };
    return null;
  };
  let x = p.x + dx,
    z = p.z + dz,
    ground = floor(x, z);
  if (!ground) {
    ground = floor(x, p.z);
    if (ground) z = p.z;
    else {
      ground = floor(p.x, z);
      x = p.x;
    }
  }
  let moved = false;
  if (ground) {
    const body = truckCorners(
        w.vehicles.truck.x,
        w.vehicles.truck.z,
        w.vehicles.truck.heading,
        w.missionId !== 1 ? 8.7 : RIG.truckBack,
      ),
      r = { minx: x - 0.25, maxx: x + 0.25, minz: z - 0.25, maxz: z + 0.25 },
      blocked =
        w.stage >= 3 &&
        survey.dockObstacles.some(
          (o) =>
            r.maxx > o.minx &&
            r.minx < o.maxx &&
            r.maxz > o.minz &&
            r.minz < o.maxz,
        );
    if (!blocked && !obbOverlapsRect(body, r)) {
      p.x = x;
      p.z = z;
      moved = Math.hypot(dx, dz) > 0.0001;
    } else ground = floor(p.x, p.z);
  }
  if (!ground) ground = floor(p.x, p.z);
  const pressed = input.jump === true && !p.jumpHeld;
  p.jumpHeld = input.jump === true;
  if (ground) {
    if (pressed && p.jumpOffset <= 0.001 && p.verticalVelocity <= 0)
      p.verticalVelocity = 4.8;
    if (p.jumpOffset > 0 || p.verticalVelocity > 0) {
      p.verticalVelocity -= 9.81 * h;
      p.jumpOffset = Math.max(0, p.jumpOffset + p.verticalVelocity * h);
      if (ground.ceiling !== undefined) {
        const headroom = Math.max(0, ground.ceiling - ground.y - 1.72);
        if (p.jumpOffset >= headroom) {
          p.jumpOffset = headroom;
          p.verticalVelocity = Math.min(0, p.verticalVelocity);
        }
      }
      if (p.jumpOffset === 0) p.verticalVelocity = 0;
    }
    p.y = ground.y + p.jumpOffset;
    p.supportId = ground.support;
  } else {
    // Unsupported water/edges remain impassable. Neutralization on a lost
    // support cannot create an airborne launch or a second jump.
    p.y = baseY;
    p.jumpOffset = p.verticalVelocity = 0;
  }
  p.animation =
    p.jumpOffset > 0.001
      ? "jump"
      : moved
        ? input.run
          ? "run"
          : "walk"
        : "idle";
}

export const BOAT_SEAT_ANCHORS = [
  [-0.46, 0.48, 1.05],
  [0.46, 0.48, 1.05],
  [-0.46, 0.48, -0.15],
  [-0.42, 0.48, -1.15],
] as const;
export function seatPosition(v: VehicleState, seat: number) {
  if (v.kind === "truck")
    return worldPoint(
      v,
      seat === -1 ? 0.52 : seat === 0 ? -0.52 : seat % 2 ? -0.76 : 0.76,
      seat === -1 || seat === 0 ? 2.28 : 1.65,
      seat === -1 || seat === 0
        ? -1.39
        : 5.3 + Math.floor((seat - 1) / 2) * 1.0,
    );
  if (v.kind === "ferry")
    return worldPoint(
      v,
      seat === -1 ? -2.12 : seat % 2 ? -4.2 : 4.2,
      1.16,
      seat === -1 ? -13.15 : 4 + Math.floor(seat / 2) * 2,
    );
  if (v.kind === "boat") {
    if (seat === -1) return worldPoint(v, 0.38, 0.48, -0.15);
    const anchor = BOAT_SEAT_ANCHORS[seat];
    return anchor
      ? worldPoint(v, anchor[0], anchor[1], anchor[2])
      : { x: v.x, y: v.y, z: v.z };
  }
  if (v.kind === "ship")
    return worldPoint(
      v,
      seat === -1 ? 0 : seat % 2 ? -2 : 2,
      seat === -1 ? 6.3 : 3.2,
      seat === -1 ? -11.2 : 0,
    );
  if (v.kind === "heli")
    return worldPoint(
      v,
      seat === -1 ? 0.62 : seat % 2 ? -0.62 : 0.62,
      2.2,
      seat === -1 ? -1.1 : 1,
    );
  return { x: v.x, y: v.y, z: v.z };
}
