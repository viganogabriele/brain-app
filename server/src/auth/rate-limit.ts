/** A fixed-window counter per key (a client address): enough to stop sign-in floods from one source. */
export class RateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #hits = new Map<string, { start: number; count: number }>();

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** Counts `cost` requests; false when the key is over its limit for the current window. */
  take(key: string, cost = 1): boolean {
    const units = Math.max(1, cost);
    const now = this.#now();
    const entry = this.#hits.get(key);

    if (!entry || now - entry.start >= this.#windowMs) {
      // Bounded memory: drop finished windows, never live ones (that would reset everyone's limit).
      if (this.#hits.size > 10_000)
        for (const [other, hit] of this.#hits)
          if (now - hit.start >= this.#windowMs) this.#hits.delete(other);
      this.#hits.set(key, { start: now, count: units });

      return units <= this.#limit;
    }

    entry.count += units;

    return entry.count <= this.#limit;
  }
}
