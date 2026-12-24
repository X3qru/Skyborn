// World definition: biome layout and terrain height. Deterministic and shared
// between the render thread (collision, camera, minimap) and the tile workers.
import { clamp, fbm2, hash2, lerp, noise2, ridged2, smoothstep } from "./noise";

export const WATER_LEVEL = 0;
export const CLOUD_BASE = 245;
export const CLOUD_TOP = 355;
export const HEX_SIZE = 1700;
const BIOME_BLEND = 620;
const SQRT3 = Math.sqrt(3);

const sunLen = Math.hypot(-0.55, 0.42, 0.72);
export const SUN_DIR: readonly [number, number, number] = [-0.55 / sunLen, 0.42 / sunLen, 0.72 / sunLen];

export interface Biomes {
  v: number; // Golden Autumn Valley
  c: number; // Mossy Waterfall Canyon
  p: number; // High Cloud Peaks
}
export const newBiomes = (): Biomes => ({ v: 1, c: 0, p: 0 });

const dist = new Float64Array(9);
const colr = new Int8Array(9);

/**
 * Biomes live on a hex lattice (which is 3-colourable), so every region is
 * surrounded by the other two in every direction. Domain warping makes the
 * borders organic and a soft-min blend makes them seamless.
 */
export function biomesAt(x: number, z: number, out: Biomes): Biomes {
  const spawnD = Math.sqrt(x * x + (z - 230) * (z - 230));
  const warp = smoothstep(260, 950, spawnD);
  let wx = x;
  let wz = z;
  if (warp > 0) {
    wx += fbm2(x / 640 + 11.3, z / 640 - 7.1, 3) * 300 * warp;
    wz += fbm2(x / 640 - 3.7, z / 640 + 19.9, 3) * 300 * warp;
  }
  const q = wx / HEX_SIZE + wz / (SQRT3 * HEX_SIZE);
  const r = wz / (SQRT3 * HEX_SIZE) - wx / HEX_SIZE;
  const q0 = Math.round(q);
  const r0 = Math.round(r);
  let dmin = Infinity;
  let k = 0;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const cq = q0 + i;
      const cr = r0 + j;
      const cx = HEX_SIZE * 0.5 * (cq - cr);
      const cz = HEX_SIZE * (SQRT3 / 2) * (cq + cr);
      const ex = wx - cx;
      const ez = wz - cz;
      const d = Math.sqrt(ex * ex + ez * ez);
      dist[k] = d;
      colr[k] = (((cq - cr) % 3) + 3) % 3;
      if (d < dmin) dmin = d;
      k++;
    }
  }
  let v = 0;
  let c = 0;
  let pk = 0;
  for (let i = 0; i < 9; i++) {
    const t = 1 - (dist[i] - dmin) / BIOME_BLEND;
    if (t <= 0) continue;
    const w = t * t * (3 - 2 * t);
    if (colr[i] === 0) v += w;
    else if (colr[i] === 1) c += w;
    else pk += w;
  }
  const s = v + c + pk;
  out.v = v / s;
  out.c = c / s;
  out.p = pk / s;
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
  return spawnShape(x, z, h);
}

export function forestDensity(x: number, z: number) {
  return smoothstep(-0.08, 0.38, fbm2(x / 210 + 40.5, z / 210 - 12.2, 3));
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
