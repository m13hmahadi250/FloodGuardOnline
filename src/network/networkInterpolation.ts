/** Bounded, optionally adaptive presentation history. No snapshot facts are
 * extrapolated; when updates stop, remote poses hold the last confirmed frame. */
export interface NetworkPose { x: number; y: number; z: number; heading: number; }
export const angleDelta = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export interface SnapshotBufferOptions {
  adaptive?: boolean; minDelayMs?: number; maxDelayMs?: number; expectedIntervalMs?: number;
}

export class SnapshotBuffer<T> {
  private frames: { at: number; value: T }[] = [];
  private lastArrival?: number;
  private lastSource?: number;
  private sourceOffset?: number;
  private interval: number;
  private jitter = 0;
  private delay: number;
  private lastTarget = -Infinity;
  private lastSample?: number;
  private readonly minimum: number;
  private readonly maximum: number;
  constructor(private readonly initialDelayMs = 100, readonly maxFrames = 40, private readonly options: SnapshotBufferOptions = {}) {
    this.interval = options.expectedIntervalMs ?? 50;
    this.minimum = options.minDelayMs ?? 70;
    this.maximum = Math.max(this.minimum, options.maxDelayMs ?? 240);
    this.delay = options.adaptive ? Math.max(this.minimum, Math.min(this.maximum, initialDelayMs)) : initialDelayMs;
  }
  get delayMs() { return this.delay; }
  get statistics() { return { delayMs: this.delay, jitterMs: this.jitter, intervalMs: this.interval, bufferedFrames: this.frames.length }; }
  push(value: T, at: number, sourceTimeMs?: number): void {
    if (!Number.isFinite(at)) return;
    const arrival = at;
    const hasSource = Number.isFinite(sourceTimeMs);
    if (this.options.adaptive && hasSource && this.lastArrival !== undefined && this.lastSource !== undefined) {
      const wallGap = arrival - this.lastArrival, sourceGap = sourceTimeMs! - this.lastSource;
      // A whole-team disconnect pauses the authoritative mission clock. The
      // old source offset cannot interpolate a resumed stream several seconds
      // behind the render cursor; refill from the first recovered snapshot.
      if (wallGap > 1000 && wallGap - sourceGap > 500) this.clear();
    }
    if (this.options.adaptive && this.lastArrival !== undefined) {
      const arrivalGap = Math.max(0, arrival - this.lastArrival);
      const sourceGap = hasSource && this.lastSource !== undefined ? sourceTimeMs! - this.lastSource : undefined;
      const cadence = sourceGap !== undefined && sourceGap > 0 ? sourceGap : arrivalGap;
      if (cadence > 0 && cadence < 500) this.interval += (Math.min(100, cadence) - this.interval) * .08;
      const variation = Math.abs(arrivalGap - (sourceGap !== undefined && sourceGap > 0 ? sourceGap : this.interval));
      this.jitter += (Math.min(200, variation) - this.jitter) * .12;
      const late = hasSource && this.sourceOffset !== undefined ? Math.max(0, arrival - sourceTimeMs! - this.sourceOffset) : 0;
      const desired = Math.max(this.minimum, Math.min(this.maximum, this.interval * 1.5 + this.jitter * 3 + late));
      // React quickly to jitter, restore responsiveness gradually. The sampling
      // cursor below never moves backwards when this delay increases.
      this.delay += (desired - this.delay) * (desired > this.delay ? .25 : .025);
    }
    this.lastArrival = arrival;
    if (hasSource) {
      const observedOffset = arrival - sourceTimeMs!;
      if (this.sourceOffset === undefined) this.sourceOffset = observedOffset;
      else if (this.options.adaptive) {
        // Slowly follow a changed network path or simulation-clock drift. This
        // avoids permanently starving the buffer after latency rises, without
        // placing each remote frame directly on its jittery arrival timestamp.
        this.sourceOffset += (observedOffset - this.sourceOffset) * .02;
      }
      if (this.options.adaptive) at = sourceTimeMs! + this.sourceOffset;
      this.lastSource = sourceTimeMs;
    }
    const last = this.frames[this.frames.length - 1];
    if (last && at <= last.at) at = last.at + .001;
    this.frames.push({ at, value });
    while (this.frames.length > this.maxFrames) this.frames.shift();
  }
  clear(): void {
    this.frames.length = 0; this.lastArrival = this.lastSource = this.sourceOffset = undefined;
    this.lastTarget = -Infinity; this.jitter = 0; this.interval = this.options.expectedIntervalMs ?? 50;
    this.lastSample = undefined;
    this.delay = this.options.adaptive ? Math.max(this.minimum, Math.min(this.maximum, this.initialDelayMs)) : this.initialDelayMs;
  }
  sample(now: number): { a: T; b: T; alpha: number; stale: boolean } | undefined {
    if (!this.frames.length || !Number.isFinite(now)) return;
    let target = now - this.delay;
    if (this.options.adaptive && this.lastSample !== undefined && Number.isFinite(this.lastTarget)) {
      const elapsed = Math.max(0, now - this.lastSample);
      if (elapsed <= 500) {
        const natural = this.lastTarget + elapsed;
        // Changing buffer depth must not freeze a moving teammate and then
        // leap forward. Fill/drain the reservoir with a bounded 10% playback
        // adjustment; authoritative interactions still use the newest state.
        const rate = 1 + Math.max(-.1, Math.min(.1, (target - natural) / 200));
        target = this.lastTarget + elapsed * rate;
      } else target = Math.max(this.lastTarget, target);
    }
    this.lastSample = now;
    this.lastTarget = target;
    while (this.frames.length > 2 && this.frames[1].at <= target) this.frames.shift();
    const a = this.frames[0], b = this.frames[1] || a;
    return { a: a.value, b: b.value, alpha: Math.max(0, Math.min(1, (target - a.at) / Math.max(.001, b.at - a.at))),
      stale: now - (this.lastArrival ?? now) > 500 };
  }
}

export function interpolatePose<T extends NetworkPose>(a: T | undefined, b: T, alpha: number): T {
  if (!a || Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 35) return { ...b };
  return { ...b, x: mix(a.x, b.x, alpha), y: mix(a.y, b.y, alpha), z: mix(a.z, b.z, alpha),
    heading: a.heading + angleDelta(a.heading, b.heading) * alpha };
}

/** Delay motion only. Ownership, connections, item locations, health and mission
 * facts always come from the newest authority, never an older interpolation frame. */
export function interpolateCurrentPose<T extends NetworkPose>(a: T | undefined, b: T, current: T, alpha: number): T {
  const pose = interpolatePose(a, b, alpha);
  return { ...current, x: pose.x, y: pose.y, z: pose.z, heading: pose.heading };
}
