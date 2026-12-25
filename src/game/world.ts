// World definition: a bounded, massive island (~14 km across) with six smooth
// climate biomes (no hard borders), carved fly-through ravines, and a mountain
// rim + ocean around the edge. Deterministic and shared between the render
// thread (collision, camera, maps) and the tile workers.
//
// Biomes: v = Golden Autumn Valley, c = Mossy Waterfall Canyon,
//         p = High Cloud Peaks,     j = Emerald Jungle,
//         d = Crimson Dunes,        t = Frozen Tundra
import { clamp, fbm2, hash2, lerp, noise2, ridged2, smoothstep } from "./noise";

export const WATER_LEVEL = 0;
export const CLOUD_BASE = 245;
export const CLOUD_TOP = 355;
/** Island radius: playable land fades into a rim of peaks then open ocean. */
export const WORLD_RADIUS = 7000;
const LAND_RADIUS = 6100;

const sunLen = Math.hypot(-0.55, 0.42, 0.72);
export const SUN_DIR: readonly [number, number, number] = [-0.55 / sunLen, 0.42 / sunLen, 0.72 / sunLen];

export interface Biomes {
  v: number; // Golden Autumn Valley
  c: number; // Mossy Waterfall Canyon
  p: number; // High Cloud Peaks
  j: number; // Emerald Jungle
  d: number; // Crimson Dunes
  t: number; // Frozen Tundra
}
export const newBiomes = (): Biomes => ({ v: 1, c: 0, p: 0, j: 0, d: 0, t: 0 });

/** Dominant biome index (0..5) for a weight set. */
export function dominantBiome(b: Biomes): number {
  let best = 0;
  let bv = b.v;
  if (b.c > bv) { best = 1; bv = b.c; }
  if (b.p > bv) { best = 2; bv = b.p; }
  if (b.j > bv) { best = 3; bv = b.j; }
  if (b.d > bv) { best = 4; bv = b.d; }
  if (b.t > bv) { best = 5; bv = b.t; }
  return best;
}
export function biomeWeight(b: Biomes, i: number): number {
  return i === 0 ? b.v : i === 1 ? b.c : i === 2 ? b.p : i === 3 ? b.j : i === 4 ? b.d : b.t;
}

/**
 * Smooth climate-field biomes: temperature / moisture / ruggedness are broad
 * warped noise fields, turned into soft weights with a sharpened softmax.
 * The spawn valley is hand-guaranteed around the start lake.
 */
export function biomesAt(x: number, z: number, out: Biomes): Biomes {
  const spawnD = Math.sqrt(x * x + (z - 230) * (z - 230));
  const wx = x + fbm2(x / 850 + 11.3, z / 850 - 7.1, 3) * 420;
  const wz = z + fbm2(x / 850 - 3.7, z / 850 + 19.9, 3) * 420;
  const temp = fbm2(wx / 2700 + 3.1, wz / 2700 - 7.7, 3);
  const moist = fbm2(wx / 2500 - 11.3, wz / 2500 + 5.9, 3);
  const rugged = fbm2(wx / 2100 + 19.1, wz / 2100 - 13.7, 3);
  // Each biome owns a niche of the (temp, moist, rugged) climate space; the
  // valley (home) wins the mild centre, peaks take only extreme ruggedness.
  let wv = Math.exp((1.0 - 1.15 * Math.abs(moist - 0.02) - 1.25 * Math.abs(rugged + 0.02) - 0.85 * Math.abs(temp)) * 2.2);
  let wc = Math.exp((0.35 + 2.8 * rugged - 2.4 * smoothstep(0.3, 0.5, rugged) - 1.5 * Math.max(0, moist)) * 2.2);
  let wp = Math.exp((-0.65 + 3.6 * smoothstep(0.24, 0.46, rugged) - 0.3 * moist) * 2.2);
  let wj = Math.exp((-0.4 + 2.6 * moist - 1.8 * rugged + 0.9 * temp - 1.2 * smoothstep(0.3, 0.5, rugged)) * 2.2);
  let wd = Math.exp((-0.35 - 2.8 * moist + 1.0 * temp - 0.8 * Math.max(0, rugged)) * 2.2);
  let wt = Math.exp((-0.45 - 2.8 * temp + 0.4 * rugged - 1.0 * smoothstep(0.26, 0.48, rugged)) * 2.2);
  const sharp = (w: number) => Math.pow(w, 1.5);
  wv = sharp(wv); wc = sharp(wc); wp = sharp(wp); wj = sharp(wj); wd = sharp(wd); wt = sharp(wt);
  const s = wv + wc + wp + wj + wd + wt;
  // Blend the *normalised* mix toward pure valley near spawn: the raw exp()
  // weights span orders of magnitude, so an additive boost would be swamped.
  const spawnW = (1 - smoothstep(500, 1500, spawnD)) * 0.92;
  const keep = 1 - spawnW;
  out.v = (wv / s) * keep + spawnW;
  out.c = (wc / s) * keep; out.p = (wp / s) * keep; out.j = (wj / s) * keep;
  out.d = (wd / s) * keep; out.t = (wt / s) * keep;
  return out;
}

function terrace(t: number, n: number) {
  const s = t * n;
  const i = Math.floor(s);
  return (i + smoothstep(0.18, 0.82, s - i)) / n;
}

function valleyHeight(x: number, z: number) {
  const broad = fbm2(x / 900 + 1.7, z / 900 - 4.2, 3);
  const roll = fbm2(x / 230, z / 230, 4);
  let h = 16 + broad * 18 + roll * 10;
  const hill = smoothstep(0.18, 0.8, noise2(x / 720 + 5.1, z / 720 - 9.7));
  if (hill > 0) h += hill * (44 + 26 * fbm2(x / 150, z / 150, 3));
  // meandering rivers
  const wx = x + noise2(x / 280, z / 280) * 55;
  const wz = z + noise2(x / 280 + 9.2, z / 280 + 4.4) * 55;
  const r = Math.abs(noise2(wx / 660 + 3.3, wz / 660 + 8.1));
  const river = 1 - smoothstep(0.03, 0.22, r);
  h = lerp(h, -7, river);
  const lake = smoothstep(0.3, 0.6, -fbm2(x / 520 + 13, z / 520 - 3, 2));
  h = lerp(h, -6, lake);
  return h;
}

/** Signed gorge field; the canyon centre line is its zero set. */
export function canyonGorge(x: number, z: number) {
  const wx = x + fbm2(x / 260 + 4.1, z / 260, 3) * 85;
  const wz = z + fbm2(x / 260 - 8.3, z / 260 + 2.2, 3) * 85;
  return noise2(wx / 760, wz / 760);
}

function pillarHeight(x: number, z: number) {
  const S = 150;
  const ix = Math.floor(x / S);
  const iz = Math.floor(z / S);
  let best = -40;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const cx = ix + dx;
      const cz = iz + dz;
      if (hash2(cx, cz, 7) > 0.16) continue;
      const px = (cx + 0.2 + 0.6 * hash2(cx, cz, 8)) * S;
      const pz = (cz + 0.2 + 0.6 * hash2(cx, cz, 9)) * S;
      const rad = 8 + 9 * hash2(cx, cz, 10);
      let d = Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
      if (d > rad * 1.7) continue;
      d += noise2(x / 11, z / 11) * 2.8;
      const prof = 1 - smoothstep(rad * 0.72, rad * 1.28, d);
      const top = 48 + 78 * hash2(cx, cz, 11) + noise2(x / 7, z / 7) * 2.5;
      best = Math.max(best, lerp(-40, top, prof));
    }
  }
  return best;
}

function canyonHeight(x: number, z: number) {
  const wx = x + fbm2(x / 260 + 4.1, z / 260, 3) * 85;
  const wz = z + fbm2(x / 260 - 8.3, z / 260 + 2.2, 3) * 85;
  const plateau = 122 + fbm2(x / 480, z / 480, 3) * 30 + fbm2(x / 90, z / 90, 3) * 5;
  const d = Math.abs(noise2(wx / 760, wz / 760));
  // wider flat gorge floor with gentler, more distant walls
  const t = terrace(smoothstep(0.07, 0.5, d), 3);
  const floor = -9 + fbm2(x / 70, z / 70, 2) * 3;
  let h = lerp(floor, plateau, t);
  // side ravines
  const d2 = Math.abs(noise2(wx / 240 + 17.1, wz / 240 - 4.6));
  if (d2 < 0.24) {
    const side = lerp(26 + fbm2(x / 80, z / 80, 2) * 14, plateau + 4, terrace(smoothstep(0.02, 0.26, d2), 2));
    h = Math.min(h, side);
  }
  // karst pillars standing in the gorges
  if (t < 0.6) {
    const pil = pillarHeight(x, z);
    if (pil > h) h = lerp(h, pil, smoothstep(0.6, 0.3, t));
  }
  h += fbm2(x / 26, z / 26, 3) * 8 * clamp(4 * t * (1 - t), 0, 1);
  return h;
}

function peaksHeight(x: number, z: number) {
  const wx = x + fbm2(x / 520, z / 520, 3) * 140;
  const wz = z + fbm2(x / 520 + 3.1, z / 520 + 8.7, 3) * 140;
  // broad massifs carrying jagged ridge lines
  const mass = smoothstep(-0.5, 0.6, noise2(x / 1450 + 2.2, z / 1450 + 5.5));
  const r = clamp(ridged2(wx / 1250, wz / 1250, 5), 0, 1.1);
  const summit = Math.pow(Math.max(0, mass * 0.75 + r * 0.55 - 0.2), 1.35);
  return 50 + summit * 410 + r * r * 90 + fbm2(x / 110, z / 110, 4) * 16;
}

function jungleHeight(x: number, z: number) {
  const broad = fbm2(x / 820 + 21.4, z / 820 - 9.1, 3);
  const roll = fbm2(x / 210 + 4.4, z / 210 - 2.2, 4);
  let h = 20 + broad * 20 + roll * 11;
  const hill = smoothstep(0.25, 0.85, noise2(x / 640 + 8.8, z / 640 - 3.3));
  if (hill > 0) h += hill * (36 + 24 * fbm2(x / 170 + 6.6, z / 170, 3));
  // slow winding rivers + mirror lakes
  const wx = x + noise2(x / 300 + 2.2, z / 300) * 60;
  const wz = z + noise2(x / 300, z / 300 + 9.2) * 60;
  const r = Math.abs(noise2(wx / 620 + 7.7, wz / 620 - 4.1));
  const river = 1 - smoothstep(0.03, 0.24, r);
  h = lerp(h, -7, river);
  const lake = smoothstep(0.32, 0.62, -fbm2(x / 500 + 33.3, z / 500 - 8.8, 2));
  h = lerp(h, -6, lake);
  return h;
}

function desertHeight(x: number, z: number) {
  const broad = fbm2(x / 950 + 44.1, z / 950 - 17.2, 3);
  const dune = ridged2(x / 340 + 9.9, z / 340 - 4.4, 4);
  let h = 12 + broad * 9 + dune * dune * 13 + fbm2(x / 90, z / 90, 3) * 3;
  // dry lake pans and rare oasis pools
  const pan = smoothstep(0.42, 0.72, -fbm2(x / 560 + 27.7, z / 560 - 12.9, 2));
  h = lerp(h, 1.5, pan * 0.85);
  const oasis = smoothstep(0.55, 0.8, -fbm2(x / 380 + 51.2, z / 380 - 25.5, 2));
  h = lerp(h, -5, oasis * 0.9);
  return h;
}

function tundraHeight(x: number, z: number) {
  const broad = fbm2(x / 900 + 63.3, z / 900 - 29.4, 3);
  let h = 14 + broad * 9 + fbm2(x / 260 + 8.8, z / 260 - 5.5, 4) * 5;
  const hill = smoothstep(0.3, 0.85, noise2(x / 780 + 14.1, z / 780 - 6.6));
  if (hill > 0) h += hill * (22 + 14 * fbm2(x / 200 + 3.3, z / 200, 3));
  // frozen lakes (just under the ice sheen of the water plane)
  const lake = smoothstep(0.35, 0.65, -fbm2(x / 540 + 71.7, z / 540 - 33.3, 2));
  h = lerp(h, -3.5, lake);
  return h;
}

/**
 * Fly-through ravine field: a winding noise channel (zero set) carved into the
 * softer biomes. Returns carve depth in metres (0 away from the channel).
 */
export function ravineDepthAt(x: number, z: number): number {
  const wx = x + fbm2(x / 310 + 5.5, z / 310 - 2.2, 3) * 80;
  const wz = z + fbm2(x / 310 - 8.8, z / 310 + 4.4, 3) * 80;
  const d = Math.abs(noise2(wx / 900 + 13.7, wz / 900 - 6.1));
  const prof = 1 - smoothstep(0.02, 0.115, d);
  if (prof <= 0) return 0;
  const depth = 22 + 30 * (fbm2(x / 560 + 8.9, z / 560 - 3.3, 2) * 0.5 + 0.5);
  return depth * Math.pow(prof, 1.4);
}

/** Hand-shaped valley around the spawn point: a lake, gate path and pagoda hill. */
function spawnShape(x: number, z: number, h: number) {
  const d = Math.sqrt(x * x + (z - 230) * (z - 230));
  if (d > 640) return h;
  const calm = 1 - smoothstep(300, 640, d);
  h = lerp(h, 10 + fbm2(x / 95, z / 95, 3) * 7, calm * 0.9);
  const lr = Math.hypot((x - 6) * 1.12, z - 196) + noise2(x / 60, z / 60) * 20;
  const lake = 1 - smoothstep(112, 176, lr);
  h = lerp(h, -7, lake);
  const hill = 1 - smoothstep(38, 135, Math.hypot(x, z - 480));
  h = lerp(h, 26, hill);
  return h;
}

const tmp = newBiomes();

export function heightAt(x: number, z: number, outBiomes?: Biomes): number {
  const b = biomesAt(x, z, outBiomes ?? tmp);
  let h = 0;
  if (b.v > 0.001) h += b.v * valleyHeight(x, z);
  if (b.c > 0.001) h += b.c * canyonHeight(x, z);
  if (b.p > 0.001) h += b.p * peaksHeight(x, z);
  if (b.j > 0.001) h += b.j * jungleHeight(x, z);
  if (b.d > 0.001) h += b.d * desertHeight(x, z);
  if (b.t > 0.001) h += b.t * tundraHeight(x, z);
  // Ravines the dragon can truly thread (the canyon has its own gorge system).
  const ravineMask = b.v * 0.85 + b.j * 0.7 + b.d * 0.6 + b.t * 0.35 + b.p * 0.3;
  if (ravineMask > 0.01) h -= ravineDepthAt(x, z) * ravineMask;
  h = spawnShape(x, z, h);
  // Island edge: land sinks to ocean, a ring of rim peaks guards the shore.
  const r = Math.sqrt(x * x + z * z);
  if (r > LAND_RADIUS - 100) {
    const sink = smoothstep(LAND_RADIUS - 100, LAND_RADIUS + 350, r);
    const rimBand = smoothstep(LAND_RADIUS + 150, LAND_RADIUS + 550, r) * (1 - smoothstep(LAND_RADIUS + 950, LAND_RADIUS + 1450, r));
    const jag = 0.65 + 0.35 * Math.abs(noise2(x / 420 + 3.3, z / 420 - 7.7));
    const rim = Math.exp(-Math.pow((r - (LAND_RADIUS + 620)) / 300, 2)) * 300 * jag;
    h = lerp(h, -26, sink) + rim * rimBand;
  }
  return h;
}

export function forestDensity(x: number, z: number) {
  return smoothstep(-0.08, 0.38, fbm2(x / 210 + 40.5, z / 210 - 12.2, 3));
}

export function jungleDensity(x: number, z: number) {
  return smoothstep(-0.28, 0.32, fbm2(x / 190 + 77.7, z / 190 - 31.1, 3));
}

export const SPAWN = { x: 0, y: 24, z: -30, yaw: 0 };
export const SPAWN_GATES = [
  { x: 0, z: 88, yaw: 0, top: 45, width: 38 },
  { x: 0, z: 194, yaw: 0, top: 48, width: 38 },
  { x: 0, z: 300, yaw: 0, top: 51, width: 38 },
];
export const SPAWN_PAGODA = { x: 0, z: 480, yaw: Math.PI, s: 1.3 };
export const SPAWN_HUTS: [number, number, number][] = [
  [92, 70, -1.9],
  [118, 96, -1.7],
  [97, 122, -2.2],
  [132, 134, -1.5],
  [-140, 236, 1.7],
  [-146, 268, 1.4],
  [-118, 296, 2.0],
  [-62, 404, 2.6],
  [66, 418, -2.5],
];
