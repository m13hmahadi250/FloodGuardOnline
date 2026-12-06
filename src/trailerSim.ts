/**
 * Tracks the trailer axle behind the hitch. Its orientation and footprint determine jackknife limits and whether the rig fits inside the ferry or crane bay.
 * Referenced by: relief.ts.
 */
import { obb, V2, wrapPi } from './geometry2d';

/**
 * Articulated rig geometry and kinematics. Truck local space: forward is -Z, so with heading h the forward
 * vector is (-sin h, -cos h) and the back vector is (sin h, cos h). The trailer is a rigid body whose single
 * axle slides along its own axis; the hitch drags the front of it.
 */
export const RIG = {
  hitch: 4.9, // truck origin -> hitch (behind the truck origin)
  L: 6.4, // hitch -> trailer axle
  trailerBack: 4.4, // axle -> trailer tail
  trailerHalfW: 1.55,
  truckFront: 3.1,
  truckBack: 4.85,
  truckHalfW: 1.3,
  maxFold: 1.3, // rad: beyond this the rig is jack-knifed
};

export interface TrailerState {
  ax: number;
  az: number;
  ux: number;
  uz: number;
} // axle point, unit axis axle -> hitch

export const hitchPoint = (px: number, pz: number, h: number): V2 => [
  px + Math.sin(h) * RIG.hitch,
  pz + Math.cos(h) * RIG.hitch,
];

export function initTrailer(px: number, pz: number, h: number): TrailerState {
  const [hx, hz] = hitchPoint(px, pz, h);
  const ux = -Math.sin(h),
    uz = -Math.cos(h);
  return { ax: hx - ux * RIG.L, az: hz - uz * RIG.L, ux, uz };
}

/** Advance the trailer given how far the hitch moved this step. */
export function stepTrailer(s: TrailerState, dHx: number, dHz: number, hx: number, hz: number): void {
  const dot = dHx * s.ux + dHz * s.uz;
  s.ux += (dHx - dot * s.ux) / RIG.L;
  s.uz += (dHz - dot * s.uz) / RIG.L;
  const n = Math.hypot(s.ux, s.uz) || 1;
  s.ux /= n;
  s.uz /= n;
  s.ax = hx - s.ux * RIG.L;
  s.az = hz - s.uz * RIG.L;
}

export const trailerHeading = (s: TrailerState) => Math.atan2(-s.ux, -s.uz);
/** Signed fold angle between truck and trailer (0 = straight). */
export const foldAngle = (truckHeading: number, s: TrailerState) => wrapPi(trailerHeading(s) - truckHeading);

export const truckCorners = (px: number, pz: number, h: number, back = RIG.truckBack): V2[] =>
  obb(px, pz, -Math.sin(h), -Math.cos(h), RIG.truckFront, back, RIG.truckHalfW);

export const trailerCorners = (s: TrailerState): V2[] => {
  // the deck starts 1 m behind the hitch eye; the drawbar itself is not part of the parking footprint
  const front = RIG.L - 1.0,
    mid = (front - RIG.trailerBack) / 2,
    half = (front + RIG.trailerBack) / 2;
  return obb(s.ax + s.ux * mid, s.az + s.uz * mid, s.ux, s.uz, half, half, RIG.trailerHalfW);
};
