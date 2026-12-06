/**
 * Advances helicopter velocity, rotor speed and altitude one time step. Hover checks decide when roof rescue can progress.
 * Referenced by: relief.ts.
 */
/**
 * Assisted helicopter flight model (pure, no three.js). Forward is -Z; yaw follows the same convention as the truck:
 * forward = (-sin yaw, -cos yaw). Simple keyboard control: climb/descend sets a vertical speed, forward/back tilts the
 * disc, yaw turns the nose. With no input the aircraft holds its altitude and bleeds speed off (hover assist).
 */
import {windEast,windNorth} from './world/monsoon';
export interface HeliState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  yawRate: number;
  rpm: number;
  engine: boolean;
  pitch: number;
  roll: number;
  onGround: boolean;
  touchVy: number;
  lastTouch: number;
}
export interface HeliInput {
  fwd: number;
  yaw: number;
  climb: number;
  strafe?: number;
}
export const HELI = { maxSpeed: 38, climbRate: 4.6, accel: 9, rpmReady: 0.9, ceiling: 140 };

export const newHeli = (x: number, y: number, z: number, yaw = 0): HeliState => ({
  x,
  y,
  z,
  vx: 0,
  vy: 0,
  vz: 0,
  yaw,
  yawRate: 0,
  rpm: 0,
  engine: false,
  pitch: 0,
  roll: 0,
  onGround: true,
  touchVy: 0,
  lastTouch: 0,
});

/** One physics step. `t` is game time in seconds (drives the gusts). v13 adds gusts, translational lift, ground effect, weathervaning. */
export function stepHeli(s: HeliState, inp: HeliInput, h: number, groundY: number, t = 0): void {
  // rotor speed: ~8 s to get to flight idle, a slow wind-down when the engine is off
  s.rpm += ((s.engine ? 1 : 0) - s.rpm) * (1 - Math.exp(-h / (s.engine ? 3.4 : 7)));
  const lift = s.rpm >= HELI.rpmReady;
  const fx = -Math.sin(s.yaw),
    fz = -Math.cos(s.yaw),
    rx = Math.cos(s.yaw),
    rz = -Math.sin(s.yaw);
  // vertical channel
  // ground cushion: the commanded descent rate shrinks towards the ground so a normal landing touches down softly
  const agl = s.y - groundY;
  let wantUp = lift ? inp.climb * HELI.climbRate : 0;
  if (wantUp < 0) wantUp *= Math.min(1, 0.16 + agl / 7);
  // translational lift: air moving through the rotor disc makes the climb easier above ~6 m/s
  if (wantUp > 0) wantUp *= 1 + Math.min(0.25, Math.hypot(s.vx, s.vz) / 60);
  // the collective response lags a little, and the ground cushions a hover below ~6 m (ground effect)
  if (lift) s.vy += (wantUp - s.vy) * (1 - Math.exp(-h * 1.8));
  if (lift && agl < 6) s.vy += (1 - agl / 6) * 0.35 * h;
  else s.vy -= 9.8 * (1 - s.rpm) * h; // not enough rotor speed: no lift
  // horizontal channel: the assist bleeds speed quickly when the stick is centred
  // Skid friction holds the aircraft on the pad. Translation and yaw blend in as the skids clear it.
  const gain = lift ? Math.max(0, Math.min(1, agl / 1.2)) : 0;
  const ax = (fx * inp.fwd + rx * (inp.strafe || 0)) * HELI.accel * gain,
    az = (fz * inp.fwd + rz * (inp.strafe || 0)) * HELI.accel * gain;
  const centred = Math.abs(inp.fwd) < 0.06 && Math.abs(inp.strafe || 0) < 0.06;
  const drag = s.onGround ? 5 : centred ? 1.15 : 0.16;
  s.vx += ax * h;
  s.vz += az * h;
  const dk = Math.exp(-drag * h);
  s.vx *= dk;
  s.vz *= dk;
  // gusts: a slowly varying side wind that grows with height above the ground (calm in ground effect)
  const gustK = Math.min(1, Math.max(0, (agl - 4) / 20));
  s.vx += windEast(t,s.x,s.z)*.22 * gustK * h;
  s.vz += windNorth(t,s.x)*.32 * gustK * h;
  const sp = Math.hypot(s.vx, s.vz);
  if (sp > HELI.maxSpeed) {
    s.vx *= HELI.maxSpeed / sp;
    s.vz *= HELI.maxSpeed / sp;
  }
  // weathervaning: with no yaw input the tail fin slowly swings the nose into the direction of travel at speed
  let vane = 0;
  if (lift && Math.abs(inp.yaw) < 0.01 && sp > 8) {
    const want = Math.atan2(-s.vx, -s.vz);
    let d = want - s.yaw;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    vane = d * 0.35 * Math.min(1, (sp - 8) / 12);
  }
  s.yawRate += (gain * inp.yaw * 0.95 + gain * vane - s.yawRate) * (1 - Math.exp(-h * 3));
  s.yaw += s.yawRate * h;
  s.x += s.vx * h;
  s.y += s.vy * h;
  s.z += s.vz * h;
  s.x = Math.max(-265, Math.min(620, s.x));
  s.z = Math.max(-790, Math.min(206, s.z));
  if (s.y > HELI.ceiling) {
    s.y = HELI.ceiling;
    s.vy = Math.min(0, s.vy);
  }
  // ground contact
  const was = s.onGround;
  if (s.y <= groundY) {
    if (!was && s.vy < -0.2) {
      s.touchVy = s.vy;
      s.lastTouch = 1;
    }
    s.y = groundY;
    s.vy = Math.max(0, s.vy);
    s.onGround = true;
    if (!lift) {
      s.vx *= Math.exp(-3 * h);
      s.vz *= Math.exp(-3 * h);
    }
  } else s.onGround = s.y <= groundY + 0.02;
  // attitude for the model
  const fwdSpeed = s.vx * fx + s.vz * fz,
    sideSpeed = s.vx * rx + s.vz * rz;
  s.pitch +=
    (-Math.max(-0.28, Math.min(0.28, fwdSpeed * 0.012 + inp.fwd * 0.06)) - s.pitch) * (1 - Math.exp(-h * 3));
  s.roll +=
    (Math.max(-0.3, Math.min(0.3, -s.yawRate * Math.abs(fwdSpeed) * 0.02 - sideSpeed * 0.01)) - s.roll) *
    (1 - Math.exp(-h * 3));
}

/** Hover test over a marked spot: horizontally inside `radius`, height above the spot in [lo, hi], and nearly still. */
export function hoverOk(
  s: HeliState,
  tx: number,
  tz: number,
  groundAtTarget: number,
  radius = 3.5,
  lo = 10,
  hi = 25,
  maxSpeed = 2.2,
): { ok: boolean; why: string } {
  const d = Math.hypot(s.x - tx, s.z - tz),
    alt = s.y - groundAtTarget,
    sp = Math.hypot(s.vx, s.vz);
  if (d > radius) return { ok: false, why: 'Move over the marked spot (' + d.toFixed(0) + ' m off)' };
  if (alt < lo) return { ok: false, why: 'Too low: climb to ' + lo + ' m above the roof' };
  if (alt > hi) return { ok: false, why: 'Too high for the winch: descend below ' + hi + ' m' };
  if (sp > maxSpeed || Math.abs(s.vy) > 1.6)
    return { ok: false, why: 'Hold still: speed ' + sp.toFixed(1) + ' m/s' };
  return { ok: true, why: '' };
}
