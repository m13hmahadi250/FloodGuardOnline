/**
 * Represents footprints in the horizontal XZ plane. Separating-axis tests detect overlap between vehicles, crane loads and dock obstacles.
 * Referenced by: relief.ts, trailerSim.ts.
 */
/** Small 2D helpers shared by the trailer, the parking bays and the crane clearance checks (pure, no three.js). */
export type V2 = [number, number];
export interface Rect {
  minx: number;
  maxx: number;
  minz: number;
  maxz: number;
}
export interface Obstacle extends Rect {
  name: string;
  miny: number;
  maxy: number;
}

/** Corners of an oriented box. (fx,fz) is its forward unit vector; front/back are extents along it. */
export function obb(
  cx: number,
  cz: number,
  fx: number,
  fz: number,
  front: number,
  back: number,
  halfW: number,
): V2[] {
  const rx = -fz,
    rz = fx; // right-hand side in the xz plane
  return [
    [cx + fx * front + rx * halfW, cz + fz * front + rz * halfW],
    [cx + fx * front - rx * halfW, cz + fz * front - rz * halfW],
    [cx - fx * back - rx * halfW, cz - fz * back - rz * halfW],
    [cx - fx * back + rx * halfW, cz - fz * back + rz * halfW],
  ];
}

export const cornersInsideRect = (c: V2[], r: Rect, margin = 0) =>
  c.every(
    ([x, z]) => x >= r.minx + margin && x <= r.maxx - margin && z >= r.minz + margin && z <= r.maxz - margin,
  );

/** Separating-axis test between an oriented box and an axis-aligned rectangle. */
export function obbOverlapsRect(c: V2[], r: Rect): boolean {
  const cx=(r.minx+r.maxx)*.5,cz=(r.minz+r.maxz)*.5;
  const hx=(r.maxx-r.minx)*.5,hz=(r.maxz-r.minz)*.5;
  for(let i=0;i<4;i++){
    const ax=i===0?1:i===1?0:c[i-2][1]-c[i-1][1];
    const az=i===0?0:i===1?1:c[i-1][0]-c[i-2][0];
    const reach=hx*Math.abs(ax)+hz*Math.abs(az);
    let lo=Infinity,hi=-Infinity;
    for(const p of c){const d=(p[0]-cx)*ax+(p[1]-cz)*az;lo=Math.min(lo,d);hi=Math.max(hi,d);}
    if(lo>reach || hi < -reach)return false;
  }
  return true;
}

/** Which named obstacle (if any) an oriented item (with a vertical extent) touches. */
export function hitObstacle(
  c: V2[],
  y0: number,
  y1: number,
  obstacles: Obstacle[],
  margin = 0,
): Obstacle | null {
  for (const o of obstacles) {
    if (y1 < o.miny || y0 > o.maxy) continue;
    const r = { minx: o.minx - margin, maxx: o.maxx + margin, minz: o.minz - margin, maxz: o.maxz + margin };
    if (obbOverlapsRect(c, r)) return o;
  }
  return null;
}

export const wrapPi = (a: number) => {
  if(!Number.isFinite(a))return 0;
  a %= 2*Math.PI;
  if(a>Math.PI)a-=2*Math.PI;
  if(a< -Math.PI)a+=2*Math.PI;
  return a;
};
