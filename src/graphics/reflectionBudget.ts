import type { Quaternion, Vector3 } from 'three';

/** A colour reflection is an additional complete scene render. Bound its rate
 * independently of vehicle speed, while keeping waves and the main view at the
 * display rate. Camera cuts invalidate the cached view immediately. */
export class ReflectionBudget {
  private next = -Infinity;
  private x = NaN; private y = NaN; private z = NaN;
  private qx = 0; private qy = 0; private qz = 0; private qw = 1;

  reset(): void { this.next = -Infinity; this.x = NaN; }

  ready(now: number, eye: Vector3, rotation: Quaternion, rate: number): boolean {
    if (!Number.isFinite(now)) return false;
    const displacement = (eye.x - this.x) ** 2 + (eye.y - this.y) ** 2 + (eye.z - this.z) ** 2;
    const dot = Math.abs(rotation.x * this.qx + rotation.y * this.qy + rotation.z * this.qz + rotation.w * this.qw);
    const cut = !Number.isFinite(this.x) || displacement > 36 || dot < Math.cos(.24 / 2);
    if (!cut && now + .5 < this.next) return false;
    const interval = 1000 / Math.max(1, Math.min(60, rate || 20));
    this.next = cut || now - this.next > interval * 2
      ? now + interval
      : this.next + (Math.max(0, Math.floor((now - this.next + .5) / interval)) + 1) * interval;
    this.x = eye.x; this.y = eye.y; this.z = eye.z;
    this.qx = rotation.x; this.qy = rotation.y; this.qz = rotation.z; this.qw = rotation.w;
    return true;
  }
}
