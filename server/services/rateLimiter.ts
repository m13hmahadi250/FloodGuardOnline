/** Small bounded token bucket for lobby, action and HTTP abuse limits. */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(
    private capacity: number,
    private refillPerSecond: number,
    private maxEntries = 4096,
  ) {}
  allow(key: string, now = Date.now()): boolean {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= this.maxEntries) this.sweep(now);
      if (this.buckets.size >= this.maxEntries) return false;
      bucket = { tokens: this.capacity, at: now };
      this.buckets.set(key, bucket);
    }
    bucket.tokens = Math.min(
      this.capacity,
      bucket.tokens +
        (Math.max(0, now - bucket.at) * this.refillPerSecond) / 1000,
    );
    // A wall-clock correction must not create a second refill for the same time.
    bucket.at = Math.max(bucket.at, now);
    if (bucket.tokens < 1) return false;
    bucket.tokens--;
    return true;
  }
  delete(key: string) {
    this.buckets.delete(key);
  }
  private sweep(now: number) {
    for (const [key, bucket] of this.buckets)
      if (now - bucket.at > 120000) this.buckets.delete(key);
  }
}
