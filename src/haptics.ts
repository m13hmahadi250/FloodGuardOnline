/**
 * Converts normalized forces into short controller motor effects. Device selection belongs to Controller; the physics loop supplies motion and impact intensity.
 * Referenced by: controller.ts.
 */
// Controller.poll selects the device. relief.ts sends forces measured by the simulation.
// All durations here are milliseconds. Neither audio volume nor rendering quality affects the motors.
type Motor = {
  playEffect?: (
    type: 'dual-rumble',
    options: { duration: number; startDelay: number; strongMagnitude: number; weakMagnitude: number },
  ) => Promise<unknown>;
  pulse?: (power: number, duration: number) => Promise<unknown>;
  reset?: () => Promise<unknown>;
};
type FeedbackPad = Gamepad & { hapticActuators?: Motor[] };
const unit = (value: number) => Math.max(0, Math.min(1, value));

export class Haptics {
  private motor?: Motor;
  private next = 0;
  private until = 0;
  private peak = 0;
  private busy = false;
  private retryAfter = 0;

  // Prefer the two-motor actuator. Older implementations sometimes expose a single pulse motor.
  select(pad?: Gamepad) {
    const source = pad as FeedbackPad | undefined;
    const motor = source?.vibrationActuator || source?.hapticActuators?.[0];
    if (motor === this.motor) return;
    this.stop();
    this.motor = motor;
    this.retryAfter = 0;
  }

  // A short collision envelope takes priority over the quieter continuous road or water texture.
  hit(power: number) {
    if (!this.motor) return;
    const now = performance.now();
    this.peak = Math.max(now < this.until ? this.peak : 0, unit(power));
    this.until = now + 90 + 120 * this.peak;
    this.next = 0;
    // Deliver the initial contact immediately, including on slow rendering frames.
    this.update(0, 0, now);
  }

  // Send short overlapping pulses at most ten times per second during continuous movement.
  update(strong: number, weak: number, now: number) {
    const motor = this.motor;
    if (!motor || now < this.next || now < this.retryAfter) return;
    const impact = this.peak * unit((this.until - now) / 100);
    strong = unit(Math.max(strong, impact));
    weak = unit(Math.max(weak, impact));
    if (Math.max(strong, weak) < 0.012) {
      if (this.busy) this.stop();
      return;
    }
    this.next = now + 95;
    try {
      const result = motor.playEffect
        ? motor.playEffect('dual-rumble', {
            duration: 125,
            startDelay: 0,
            strongMagnitude: strong,
            weakMagnitude: weak,
          })
        : motor.pulse?.(Math.max(strong, weak), 125);
      this.busy = true;
      // Unsupported drivers can reject asynchronously. Avoid probing again on every frame.
      Promise.resolve(result).catch(() => {
        if (this.motor === motor) this.retryAfter = performance.now() + 3000;
      });
    } catch {
      this.retryAfter = now + 3000;
    }
  }

  // Pause, focus loss and keyboard takeover should silence the last issued pulse immediately.
  stop() {
    this.peak = this.until = this.next = 0;
    if (this.busy) {
      try {
        Promise.resolve(this.motor?.reset?.() ?? this.motor?.pulse?.(0, 0)).catch(() => {});
      } catch {}
    }
    this.busy = false;
  }
}
