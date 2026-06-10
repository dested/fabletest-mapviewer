// Semantic catalog of the Kenney Map Pack tiles (derived from pixel analysis of all 188 tiles).

export type Biome = 'sand' | 'grass' | 'stone' | 'snow' | 'dirt' | 'savanna';

export interface TerrainSet {
  nw: number; n: number; ne: number;     // top coast (water above)
  w: number; e: number;                  // side coasts
  centers: number[];                     // full-land variants
  innerSE: number; innerSW: number;      // diagonal water pockets (bottom)
  cliffs: [number, number, number][];    // [SW, S, SE] south cliff faces, 2 styles
}

export const TERRAIN: Record<Biome, TerrainSet> = {
  sand:    { nw: 1,  n: 2,  ne: 3,  innerSE: 4,  innerSW: 5,  w: 16, e: 18, centers: [17, 19, 20],  cliffs: [[31, 32, 33], [46, 47, 48]] },
  grass:   { nw: 6,  n: 7,  ne: 8,  innerSE: 9,  innerSW: 10, w: 21, e: 23, centers: [22, 24, 25],  cliffs: [[36, 37, 38], [51, 52, 53]] },
  stone:   { nw: 11, n: 12, ne: 13, innerSE: 14, innerSW: 15, w: 26, e: 28, centers: [27, 29, 30],  cliffs: [[41, 42, 43], [56, 57, 58]] },
  snow:    { nw: 61, n: 62, ne: 63, innerSE: 64, innerSW: 65, w: 76, e: 78, centers: [77, 79, 80],  cliffs: [[91, 92, 93], [106, 107, 108]] },
  dirt:    { nw: 66, n: 67, ne: 68, innerSE: 69, innerSW: 70, w: 81, e: 83, centers: [82, 84, 85],  cliffs: [[96, 97, 98], [111, 112, 113]] },
  savanna: { nw: 71, n: 72, ne: 73, innerSE: 74, innerSW: 75, w: 86, e: 88, centers: [87, 89, 90],  cliffs: [[101, 102, 103], [116, 117, 118]] },
};

// Water tiles
export const WATER = { base: 187, pattern: 188, ice: 171 };
export const WATER_BG = '#a6e1f5'; // base color of tile 187 / Kenney sample background

// Path tiles keyed by connection bitmask: N=1, E=2, S=4, W=8
export const PATH: Record<number, number> = {
  1: 146, 2: 147, 3: 140, 4: 129, 5: 126, 6: 123, 7: 143, 8: 130,
  9: 141, 10: 127, 11: 142, 12: 124, 13: 144, 14: 125, 15: 128,
};
export const PATH_ROUNDED: Record<number, number> = { 3: 138, 6: 121, 9: 139, 12: 122 };

// Same connections but with a green diamond stop on top
export const NODE: Record<number, number> = {
  0: 179, 1: 180, 2: 181, 3: 174, 4: 163, 5: 160, 6: 157, 7: 177,
  8: 164, 9: 175, 10: 161, 11: 176, 12: 158, 13: 178, 14: 159, 15: 162,
};
export const NODE_ROUNDED: Record<number, number> = { 3: 172, 6: 155, 9: 173, 12: 156 };

// Numbered level markers 1..20 (white box + green diamond), and the blank box
export const LEVEL_NUMBERS = [
  131, 132, 133, 134, 135, 148, 149, 150, 151, 152,
  165, 166, 167, 168, 169, 182, 183, 184, 185, 186,
];
export const LEVEL_BLANK = 145;

// Decorations
export const DECOR = {
  leaf: 34, cactus: 35, rock: 39, pine: 40, crystalPink: 44, crystalPurple: 45,
  mesaRock: 49, pyramid: 50, bush: 54, tree: 55, spring: 59, sapling: 60,
  snowman: 94, igloo: 95, tower: 99, castle: 100, mushroomRed: 104, mushroomBrown: 105,
  treeSnowy: 109, pineSnowy: 110, chest: 114, oak: 115, reeds: 119, deadBush: 120,
};

export const CHARACTERS = [136, 137, 153, 154, 170]; // teal, blue, pink, yellow, tan aliens

// Per-biome decoration weight tables [tile, weight]
export const DECOR_TABLE: Record<Biome, [number, number][]> = {
  grass: [
    [DECOR.tree, 30], [DECOR.oak, 18], [DECOR.pine, 14], [DECOR.bush, 16],
    [DECOR.sapling, 10], [DECOR.rock, 5], [DECOR.mushroomRed, 4], [DECOR.reeds, 3],
  ],
  sand: [
    [DECOR.cactus, 34], [DECOR.mesaRock, 20], [DECOR.leaf, 14],
    [DECOR.deadBush, 16], [DECOR.reeds, 10], [DECOR.rock, 6],
  ],
  snow: [
    [DECOR.treeSnowy, 26], [DECOR.pineSnowy, 28], [DECOR.snowman, 8],
    [DECOR.crystalPink, 10], [DECOR.crystalPurple, 8], [DECOR.rock, 12],
  ],
  stone: [
    [DECOR.rock, 45], [DECOR.crystalPink, 12], [DECOR.crystalPurple, 10],
    [DECOR.pineSnowy, 8], [DECOR.deadBush, 12], [DECOR.mushroomBrown, 6],
  ],
  dirt: [
    [DECOR.mushroomBrown, 24], [DECOR.mushroomRed, 16], [DECOR.deadBush, 18],
    [DECOR.reeds, 14], [DECOR.oak, 10], [DECOR.rock, 10],
  ],
  savanna: [
    [DECOR.mesaRock, 26], [DECOR.leaf, 20], [DECOR.deadBush, 20],
    [DECOR.cactus, 12], [DECOR.mushroomBrown, 8], [DECOR.rock, 8],
  ],
};

// Rare landmark per biome (placed near quest nodes, scaled by the landmarks slider)
export const LANDMARK: Record<Biome, number[]> = {
  grass: [DECOR.castle, DECOR.tower, DECOR.spring],
  sand: [DECOR.pyramid, DECOR.chest],
  snow: [DECOR.igloo, DECOR.crystalPurple],
  stone: [DECOR.tower, DECOR.castle],
  dirt: [DECOR.spring, DECOR.chest],
  savanna: [DECOR.tower, DECOR.chest],
};
