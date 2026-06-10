// Deterministic seeded RNG (mulberry32) + hash helpers.

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stable per-cell hash so tile variants don't reshuffle when unrelated params change.
export function hash2(seed: number, x: number, y: number): number {
  let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function pick<T>(arr: readonly T[], r: number): T {
  return arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];
}

export function weightedPick<T>(entries: readonly [T, number][], r: number): T {
  let total = 0;
  for (const [, w] of entries) total += w;
  let t = r * total;
  for (const [v, w] of entries) {
    t -= w;
    if (t <= 0) return v;
  }
  return entries[entries.length - 1][0];
}
