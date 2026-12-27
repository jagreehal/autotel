/** A burst window's weight before and after recording one more event. */
interface BurstCount {
  before: number;
  after: number;
}

/**
 * Weighted sliding-window counter with bounded key cardinality.
 * Weight 1 per hit counts occurrences; token counts as weights sum usage.
 */
export class SlidingWindow {
  private readonly hits = new Map<string, Array<[number, number]>>();

  constructor(
    private readonly windowMs: number,
    private readonly maxKeys: number,
  ) {}

  /**
   * Record a hit; returns the totals inside the window before and after it,
   * so callers can signal exactly once on a threshold crossing.
   */
  record(key: string, now: number, weight = 1): BurstCount {
    let entries = this.hits.get(key);
    if (!entries) {
      // Bound memory: random client addresses must not grow the map forever.
      if (this.hits.size >= this.maxKeys) {
        const oldest = this.hits.keys().next().value;
        if (oldest !== undefined) this.hits.delete(oldest);
      }
      entries = [];
      this.hits.set(key, entries);
    }

    const cutoff = now - this.windowMs;
    // SAFETY: the loop condition established the array is non-empty, and every
    // entry it holds was pushed as a [timestamp, weight] pair below.
    while (entries.length > 0 && (entries[0] as [number, number])[0] < cutoff) {
      entries.shift();
    }

    let before = 0;
    for (const [, w] of entries) before += w;
    entries.push([now, weight]);
    return { before, after: before + weight };
  }
}
