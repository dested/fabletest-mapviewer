// Seeded 2D simplex noise + fBm + domain warp.
import { mulberry32 } from './rng';

const GRAD: [number, number][] = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1],
];

export class Simplex2 {
  private perm: Uint8Array;

  constructor(seed: number) {
    const rand = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  noise(xin: number, yin: number): number {
    const F2 = 0.5 * (Math.sqrt(3) - 1);
    const G2 = (3 - Math.sqrt(3)) / 6;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let n = 0;
    const corners: [number, number, number][] = [
      [x0, y0, this.perm[ii + this.perm[jj]]],
      [x1, y1, this.perm[ii + i1 + this.perm[jj + j1]]],
      [x2, y2, this.perm[ii + 1 + this.perm[jj + 1]]],
    ];
    for (const [x, y, gi] of corners) {
      let tt = 0.5 - x * x - y * y;
      if (tt < 0) continue;
      tt *= tt;
      const g = GRAD[gi & 7];
      n += tt * tt * (g[0] * x + g[1] * y);
    }
    return 70 * n; // ~[-1, 1]
  }

  // fractal brownian motion, normalized to [0, 1]
  fbm(x: number, y: number, octaves: number, persistence: number, lacunarity = 2): number {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.noise(x * freq, y * freq);
      norm += amp;
      amp *= persistence;
      freq *= lacunarity;
    }
    return sum / norm * 0.5 + 0.5;
  }
}
