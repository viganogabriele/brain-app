import { clientNetwork } from "../http/client-ip.ts";

const MAX_KEYS = 10_000;

/**
 * A fixed-window counter per key: enough to stop floods from one source. A key that is a client address
 * counts for its whole network (`clientNetwork`).
 */
export class RateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  /** Ordered by window start, oldest first: a key is always re-inserted when its window restarts. */
  readonly #hits = new Map<string, { start: number; count: number }>();

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** How many keys are being counted. */
  get size(): number {
    return this.#hits.size;
  }

  /** Counts `cost` requests; false when the key is over its limit for the current window. */
  take(key: string, cost = 1): boolean {
    const counted = clientNetwork(key);
    const units = Math.max(1, cost);
    const now = this.#now();
    const entry = this.#hits.get(counted);

    if (entry && now - entry.start < this.#windowMs) {
      entry.count += units;

      return entry.count <= this.#limit;
    }

    this.#hits.delete(counted);

    // When full of live windows the oldest one goes. Refusing new keys instead would let whoever fills the
    // map lock everyone else out; restarting one window early costs a flooder thousands of addresses.
    for (const [oldest, hit] of this.#hits) {
      if (now - hit.start < this.#windowMs && this.#hits.size < MAX_KEYS) break;
      this.#hits.delete(oldest);
    }

    this.#hits.set(counted, { start: now, count: units });

    return units <= this.#limit;
  }
}
