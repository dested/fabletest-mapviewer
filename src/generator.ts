// Procedural world generation: layered islands, climate biomes, decorations and a quest route.
import { Simplex2 } from './noise';
import { mulberry32, hash2, pick, weightedPick } from './rng';
import type { Biome } from './tiles';
import {
  TERRAIN, PATH, PATH_ROUNDED, NODE, NODE_ROUNDED,
  LEVEL_NUMBERS, DECOR_TABLE, LANDMARK, CHARACTERS, DECOR,
} from './tiles';

export interface Params {
  seed: number;
  width: number;
  height: number;
  landCover: number;      // 0..1 how much land
  continentScale: number; // tiles per noise feature
  ruggedness: number;     // 0..1 coastline complexity
  warp: number;           // 0..1 domain warp ("weird coastlines")
  falloff: number;        // 0..1 push land away from map edges
  temperature: number;    // -1..1 bias (cold..hot)
  moisture: number;       // -1..1 bias (dry..wet)
  latitude: number;       // 0..1 north-cold gradient strength
  biomeScale: number;     // climate noise wavelength
  highlands: number;      // 0..1 plateau amount
  peaks: number;          // 0..1 second-tier plateau amount
  decorDensity: number;   // 0..1
  landmarks: number;      // 0..1
  levels: number;         // quest stops 0..20
  rounded: boolean;       // rounded path corners
  seaRoutes: boolean;     // let the route ferry across water
  hero: boolean;
}

export const DEFAULT_PARAMS: Params = {
  seed: 1337,
  width: 72,
  height: 48,
  landCover: 0.38,
  continentScale: 22,
  ruggedness: 0.55,
  warp: 0.35,
  falloff: 0.75,
  temperature: 0,
  moisture: 0.1,
  latitude: 0.65,
  biomeScale: 34,
  highlands: 0.55,
  peaks: 0.5,
  decorDensity: 0.45,
  landmarks: 0.6,
  levels: 12,
  rounded: true,
  seaRoutes: true,
  hero: true,
};

export interface Placed { x: number; y: number; t: number }

export interface World {
  w: number;
  h: number;
  water: Placed[];        // water texture tiles (base/pattern/ice)
  terrain: Placed[];      // all terrain layers, bottom-up
  paths: Placed[];        // path tiles
  decor: Placed[];        // decorations
  overlays: Placed[];     // numbered level boxes
  route: { x: number; y: number }[]; // hero walking line (cell coords)
  heroTile: number;
}

const NDIR = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const; // N E S W (bit order 1,2,4,8)

type Mask = Uint8Array;

function inB(w: number, h: number, x: number, y: number) {
  return x >= 0 && y >= 0 && x < w && y < h;
}

// Remove cells until every land cell has a tile in the set:
// no water on opposite sides, max 2 water orthogonal neighbors.
function cleanupMask(mask: Mask, w: number, h: number) {
  let changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const wat = NDIR.map(([dx, dy]) =>
          !inB(w, h, x + dx, y + dy) || !mask[(y + dy) * w + x + dx] ? 1 : 0);
        const count = wat[0] + wat[1] + wat[2] + wat[3];
        if (count >= 3 || (wat[0] && wat[2]) || (wat[1] && wat[3])) {
          mask[i] = 0;
          changed = true;
        }
      }
    }
  }
}

// Drop connected regions smaller than minSize. Returns region id per cell (-1 water) and region list.
function regions(mask: Mask, w: number, h: number, minSize: number) {
  const id = new Int32Array(w * h).fill(-1);
  const list: { cells: number[] }[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || id[i] !== -1) continue;
    const cells: number[] = [];
    const stack = [i];
    id[i] = list.length;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const cx = c % w, cy = (c / w) | 0;
      for (const [dx, dy] of NDIR) {
        const nx = cx + dx, ny = cy + dy;
        if (!inB(w, h, nx, ny)) continue;
        const n = ny * w + nx;
        if (mask[n] && id[n] === -1) { id[n] = list.length; stack.push(n); }
      }
    }
    list.push({ cells });
  }
  // erase small regions
  for (let r = 0; r < list.length; r++) {
    if (list[r].cells.length < minSize) {
      for (const c of list[r].cells) { mask[c] = 0; id[c] = -1; }
      list[r].cells = [];
    }
  }
  return { id, list };
}

// 8-neighborhood erosion: keep only cells fully surrounded by parent land.
function erode8(mask: Mask, w: number, h: number): Mask {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      let ok = true;
      for (let dy = -1; dy <= 1 && ok; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (!inB(w, h, nx, ny) || !mask[ny * w + nx]) { ok = false; break; }
        }
      }
      if (ok) out[y * w + x] = 1;
    }
  }
  return out;
}

function quantile(values: number[], q: number): number {
  if (!values.length) return Infinity;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

// Resolve a land cell of a layer to a terrain tile.
function terrainTile(
  mask: Mask, w: number, h: number, x: number, y: number,
  biome: Biome, seed: number,
): number {
  const t = TERRAIN[biome];
  const land = (xx: number, yy: number) => inB(w, h, xx, yy) && !!mask[yy * w + xx];
  const wn = !land(x, y - 1), we = !land(x + 1, y), ws = !land(x, y + 1), ww = !land(x - 1, y);
  const r = hash2(seed ^ 0x51ab, x, y);
  if (ws) {
    const cliff = t.cliffs[r < 0.5 ? 0 : 1];
    return ww ? cliff[0] : we ? cliff[2] : cliff[1];
  }
  if (wn && ww) return t.nw;
  if (wn && we) return t.ne;
  if (wn) return t.n;
  if (ww) return t.w;
  if (we) return t.e;
  // full center: check diagonal water pockets that have dedicated art
  if (!land(x + 1, y + 1)) return t.innerSE;
  if (!land(x - 1, y + 1)) return t.innerSW;
  return pick(t.centers, r);
}

// Dijkstra over the grid; returns the cell path from a to b (inclusive) or null.
function findPath(
  w: number, h: number,
  cost: (x: number, y: number, fromX: number, fromY: number) => number,
  ax: number, ay: number, bx: number, by: number,
): number[] | null {
  const dist = new Float64Array(w * h).fill(Infinity);
  const prev = new Int32Array(w * h).fill(-1);
  const start = ay * w + ax, goal = by * w + bx;
  dist[start] = 0;
  // binary heap of [dist, cell]
  const heap: number[] = [start];
  const hd: number[] = [0];
  const push = (c: number, d: number) => {
    heap.push(c); hd.push(d);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hd[p] <= hd[i]) break;
      [hd[p], hd[i]] = [hd[i], hd[p]];
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const lastC = heap.pop()!, lastD = hd.pop()!;
    if (heap.length) {
      heap[0] = lastC; hd[0] = lastD;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && hd[l] < hd[m]) m = l;
        if (r < heap.length && hd[r] < hd[m]) m = r;
        if (m === i) break;
        [hd[m], hd[i]] = [hd[i], hd[m]];
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const c = pop();
    if (c === goal) break;
    const cx = c % w, cy = (c / w) | 0;
    for (const [dx, dy] of NDIR) {
      const nx = cx + dx, ny = cy + dy;
      if (!inB(w, h, nx, ny)) continue;
      const step = cost(nx, ny, cx, cy);
      if (!isFinite(step)) continue;
      const nd = dist[c] + step;
      const n = ny * w + nx;
      if (nd < dist[n] - 1e-9) { dist[n] = nd; prev[n] = c; push(n, nd); }
    }
  }
  if (!isFinite(dist[goal])) return null;
  const out: number[] = [];
  for (let c = goal; c !== -1; c = prev[c]) out.push(c);
  return out.reverse();
}

export function generate(p: Params): World {
  const { width: w, height: h, seed } = p;
  const rng = mulberry32(seed);
  const elevNoise = new Simplex2(seed * 7 + 1);
  const warpNoise = new Simplex2(seed * 7 + 2);
  const tempNoise = new Simplex2(seed * 7 + 3);
  const moistNoise = new Simplex2(seed * 7 + 4);

  // --- elevation field ---
  const elev = new Float32Array(w * h);
  const octaves = 3 + Math.round(p.ruggedness * 3);
  const persistence = 0.42 + p.ruggedness * 0.18;
  const scale = Math.max(6, p.continentScale);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const wx = p.warp * 8 * warpNoise.fbm(x / 14 + 100, y / 14, 2, 0.5);
      const wy = p.warp * 8 * warpNoise.fbm(x / 14, y / 14 + 100, 2, 0.5);
      let e = elevNoise.fbm((x + wx) / scale, (y + wy) / scale, octaves, persistence);
      // radial falloff keeps oceans at the borders
      const nx = (x / (w - 1)) * 2 - 1;
      const ny = (y / (h - 1)) * 2 - 1;
      const d = Math.max(Math.abs(nx), Math.abs(ny));
      e -= p.falloff * Math.pow(d, 3) * 0.85;
      elev[y * w + x] = e;
    }
  }

  // sea level from land coverage quantile so the slider is truthful
  const sorted = [...elev].sort((a, b) => a - b);
  const seaLevel = sorted[Math.floor((1 - p.landCover) * sorted.length)] ?? 0.5;

  const base: Mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) base[i] = elev[i] > seaLevel ? 1 : 0;
  cleanupMask(base, w, h);
  const baseRegions = regions(base, w, h, 5);

  // --- climate / island biomes ---
  const islandBiome = new Map<number, Biome>();
  for (let r = 0; r < baseRegions.list.length; r++) {
    const cells = baseRegions.list[r].cells;
    if (!cells.length) continue;
    let tSum = 0, mSum = 0;
    for (const c of cells) {
      const x = c % w, y = (c / w) | 0;
      const lat = y / (h - 1); // 0 north .. 1 south
      const tn = tempNoise.fbm(x / p.biomeScale, y / p.biomeScale, 3, 0.5);
      tSum += lat * p.latitude + tn * (1 - p.latitude);
      mSum += moistNoise.fbm(x / p.biomeScale, y / p.biomeScale, 3, 0.5);
    }
    const t = tSum / cells.length + p.temperature * 0.25;
    const m = mSum / cells.length + p.moisture * 0.25;
    let b: Biome;
    if (t < 0.34) b = 'snow';
    else if (t > 0.66 && m < 0.42) b = 'sand';
    else if (t > 0.58) b = m < 0.55 ? 'savanna' : 'grass';
    else if (m < 0.42) b = 'dirt';
    else b = 'grass';
    islandBiome.set(r, b);
  }

  // --- highland + peak layers ---
  const landElevs: number[] = [];
  for (let i = 0; i < w * h; i++) if (base[i]) landElevs.push(elev[i]);
  const plateauLevel = p.highlands <= 0 ? Infinity : quantile(landElevs, 1 - p.highlands * 0.55);
  const eroded1 = erode8(base, w, h);
  const mid: Mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mid[i] = eroded1[i] && elev[i] > plateauLevel ? 1 : 0;
  cleanupMask(mid, w, h);
  regions(mid, w, h, 4);

  const midElevs: number[] = [];
  for (let i = 0; i < w * h; i++) if (mid[i]) midElevs.push(elev[i]);
  const peakLevel = p.peaks <= 0 ? Infinity : quantile(midElevs, 1 - p.peaks * 0.5);
  const eroded2 = erode8(mid, w, h);
  const top: Mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) top[i] = eroded2[i] && elev[i] > peakLevel ? 1 : 0;
  cleanupMask(top, w, h);
  regions(top, w, h, 4);

  // biome per layer cell
  const biomeOf = (layer: number, i: number): Biome => {
    const baseB = islandBiome.get(baseRegions.id[i]) ?? 'grass';
    if (layer === 0) return baseB;
    if (baseB === 'sand' || baseB === 'savanna') return layer === 1 ? 'savanna' : 'dirt'; // mesa stack
    if (baseB === 'snow') return layer === 1 ? 'stone' : 'snow';
    return layer === 1 ? 'stone' : 'snow'; // classic mountain w/ snowy top
  };

  // --- terrain draw list ---
  const terrain: Placed[] = [];
  const layers: Mask[] = [base, mid, top];
  const topLayer = new Int8Array(w * h).fill(-1);
  for (let li = 0; li < layers.length; li++) {
    const m = layers[li];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!m[y * w + x]) continue;
        topLayer[y * w + x] = li;
        terrain.push({ x, y, t: terrainTile(m, w, h, x, y, biomeOf(li, y * w + x), seed + li * 101) });
      }
    }
  }

  // is the cell a "full interior" cell of its top layer? (safe for decor / quest stops)
  const isOpen = (x: number, y: number): boolean => {
    const li = topLayer[y * w + x];
    if (li < 0) return false;
    const m = layers[li];
    for (const [dx, dy] of NDIR) {
      const nx = x + dx, ny = y + dy;
      if (!inB(w, h, nx, ny) || !m[ny * w + nx]) return false;
    }
    // also avoid sitting under a higher layer's footprint
    for (let lj = li + 1; lj < layers.length; lj++) if (layers[lj][y * w + x]) return false;
    return true;
  };

  // --- quest route ---
  const paths: Placed[] = [];
  const overlays: Placed[] = [];
  const route: { x: number; y: number }[] = [];
  const usedByPath = new Uint8Array(w * h);
  const pois: number[] = [];

  if (p.levels >= 2) {
    const candidates: number[] = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        if (isOpen(x, y)) candidates.push(y * w + x);
      }
    }
    if (candidates.length > p.levels) {
      // farthest-point sampling, favoring elevated spots
      const weight = (c: number) => 1 + topLayer[c] * 1.5;
      let cur = candidates[Math.floor(rng() * candidates.length)];
      pois.push(cur);
      const dmin = new Float64Array(candidates.length).fill(Infinity);
      while (pois.length < p.levels) {
        let best = -1, bestScore = -1;
        for (let k = 0; k < candidates.length; k++) {
          const c = candidates[k];
          const cx = c % w, cy = (c / w) | 0;
          const px = cur % w, py = (cur / w) | 0;
          const d = Math.abs(cx - px) + Math.abs(cy - py);
          if (d < dmin[k]) dmin[k] = d;
          const score = dmin[k] * weight(c) * (0.7 + 0.6 * hash2(seed, cx, cy));
          if (dmin[k] > 2 && score > bestScore) { bestScore = score; best = k; }
        }
        if (best < 0) break;
        cur = candidates[best];
        pois.push(cur);
      }

      // order stops as a greedy tour starting from the west-most
      pois.sort((a, b) => (a % w) - (b % w));
      const tour = [pois.shift()!];
      while (pois.length) {
        const last = tour[tour.length - 1];
        const lx = last % w, ly = (last / w) | 0;
        let bi = 0, bd = Infinity;
        for (let i = 0; i < pois.length; i++) {
          const d = Math.abs((pois[i] % w) - lx) + Math.abs(((pois[i] / w) | 0) - ly);
          if (d < bd) { bd = d; bi = i; }
        }
        tour.push(pois.splice(bi, 1)[0]);
      }

      // connect consecutive stops
      const conn = new Uint8Array(w * h); // path connection bitmask
      const seaCost = p.seaRoutes ? 3.5 : 30;
      const cost = (x: number, y: number, fx: number, fy: number) => {
        const i = y * w + x;
        let c: number;
        if (topLayer[i] < 0) c = seaCost;
        else c = usedByPath[i] ? 0.45 : 1;
        if (topLayer[i] >= 0 && topLayer[fy * w + fx] >= 0 && topLayer[i] !== topLayer[fy * w + fx]) c += 4; // climbing cliffs
        if ((topLayer[i] < 0) !== (topLayer[fy * w + fx] < 0)) c += 1.5; // embark/disembark
        c += 0.6 * hash2(seed ^ 0x77, x, y); // wiggle
        return c;
      };
      const legs: number[][] = [];
      const reached = [tour[0]];
      for (let i = 1; i < tour.length; i++) {
        const a = reached[reached.length - 1], b = tour[i];
        const leg = findPath(w, h, cost, a % w, (a / w) | 0, b % w, (b / w) | 0);
        if (!leg) continue;
        legs.push(leg);
        reached.push(b);
        for (const c of leg) usedByPath[c] = 1;
      }

      for (const leg of legs) {
        for (let i = 0; i < leg.length; i++) {
          const c = leg[i];
          const cx = c % w, cy = (c / w) | 0;
          if (i > 0) {
            const pc = leg[i - 1];
            const px = pc % w, py = (pc / w) | 0;
            if (py < cy) { conn[c] |= 1; conn[pc] |= 4; }
            if (px > cx) { conn[c] |= 2; conn[pc] |= 8; }
            if (py > cy) { conn[c] |= 4; conn[pc] |= 1; }
            if (px < cx) { conn[c] |= 8; conn[pc] |= 2; }
          }
        }
      }

      // resolve path tiles
      const poiSet = new Set(reached);
      const nodeEvery = 5;
      let stepCount = 0;
      const cells = new Set<number>();
      for (const leg of legs) for (const c of leg) cells.add(c);
      // build route polyline for the hero
      for (const leg of legs) {
        for (let i = route.length ? 1 : 0; i < leg.length; i++) {
          route.push({ x: leg[i] % w, y: (leg[i] / w) | 0 });
        }
        if (!route.length && leg.length) route.push({ x: leg[0] % w, y: (leg[0] / w) | 0 });
      }
      const orderedCells: number[] = [];
      for (const leg of legs) for (const c of leg) orderedCells.push(c);
      const nodeCells = new Set<number>();
      for (const c of orderedCells) {
        stepCount++;
        if (poiSet.has(c)) { stepCount = 0; continue; }
        const bits = conn[c];
        if (stepCount % nodeEvery === 0 && (bits === 5 || bits === 10) && topLayer[c] >= 0) {
          nodeCells.add(c);
        }
      }
      for (const c of cells) {
        const cx = c % w, cy = (c / w) | 0;
        const bits = conn[c];
        let tile: number;
        if (poiSet.has(c)) {
          tile = (p.rounded && PATH_ROUNDED[bits]) || PATH[bits] || PATH[5];
        } else if (nodeCells.has(c)) {
          tile = (p.rounded && NODE_ROUNDED[bits]) || NODE[bits] || NODE[0];
        } else {
          tile = (p.rounded && PATH_ROUNDED[bits]) || PATH[bits] || PATH[5];
        }
        if (bits !== 0 || poiSet.has(c)) paths.push({ x: cx, y: cy, t: tile });
      }
      // numbered boxes on top of POIs
      let num = 0;
      for (const c of reached) {
        overlays.push({ x: c % w, y: (c / w) | 0, t: LEVEL_NUMBERS[Math.min(num, 19)] });
        num++;
      }
    }
  }

  // --- decorations ---
  const decor: Placed[] = [];
  const occupied = new Uint8Array(w * h);
  for (const pl of paths) occupied[pl.y * w + pl.x] = 1;
  for (const pl of overlays) occupied[pl.y * w + pl.x] = 1;

  // landmarks next to quest stops
  const lmRng = mulberry32(seed ^ 0xbeef);
  for (let i = 0; i < overlays.length; i++) {
    if (lmRng() > p.landmarks * 0.8) continue;
    const ox = overlays[i].x, oy = overlays[i].y;
    const spots = [[1, 0], [-1, 0], [0, -1], [1, -1], [-1, -1], [0, 1]];
    for (const [dx, dy] of spots) {
      const nx = ox + dx, ny = oy + dy;
      if (!inB(w, h, nx, ny) || occupied[ny * w + nx] || !isOpen(nx, ny)) continue;
      const li = topLayer[ny * w + nx];
      const b = biomeOf(li, ny * w + nx);
      const isLast = i === overlays.length - 1;
      const options = LANDMARK[b];
      const t = isLast ? (b === 'sand' ? DECOR.pyramid : DECOR.castle) : pick(options, lmRng());
      decor.push({ x: nx, y: ny, t });
      occupied[ny * w + nx] = 1;
      break;
    }
  }

  // secret little islands (no quest stop, tiny) get a treasure or a lone villager
  const poiCells = new Set(overlays.map((o) => o.y * w + o.x));
  for (const reg of baseRegions.list) {
    if (!reg.cells.length || reg.cells.length > 14) continue;
    if (reg.cells.some((c) => poiCells.has(c) || usedByPath[c])) continue;
    const open = reg.cells.filter((c) => isOpen(c % w, (c / w) | 0) && !occupied[c]);
    if (!open.length) continue;
    const c = pick(open, lmRng());
    const t = lmRng() < 0.55 ? DECOR.chest : pick(CHARACTERS, lmRng());
    decor.push({ x: c % w, y: (c / w) | 0, t });
    occupied[c] = 1;
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (occupied[i] || !isOpen(x, y)) continue;
      const r = hash2(seed ^ 0xdec0, x, y);
      if (r > p.decorDensity * 0.42) continue;
      const li = topLayer[i];
      const b = biomeOf(li, i);
      decor.push({ x, y, t: weightedPick(DECOR_TABLE[b], hash2(seed ^ 0xdec1, x, y)) });
      occupied[i] = 1;
    }
  }

  // --- water texturing ---
  const water: Placed[] = [];
  // mark cells near snow islands for icy water
  const nearSnow = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!base[i]) continue;
      if ((islandBiome.get(baseRegions.id[i]) ?? 'grass') !== 'snow') continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx, ny = y + dy;
          if (inB(w, h, nx, ny) && !base[ny * w + nx]) nearSnow[ny * w + nx] = 1;
        }
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (base[i]) continue;
      const r = hash2(seed ^ 0xaaaa, x, y);
      if (nearSnow[i]) water.push({ x, y, t: 171 });
      else if (r < 0.05) water.push({ x, y, t: 188 });
      else water.push({ x, y, t: 187 });
    }
  }

  return {
    w, h, water, terrain, paths, decor, overlays, route,
    heroTile: pick(CHARACTERS, rng()),
  };
}
