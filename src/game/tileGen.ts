// Runs inside the terrain worker: builds one streamed terrain tile including
// baked lighting, vegetation instances and procedural landmarks.
import { clamp, hash2, mulberry32, noise2 } from "./noise";
import {
  biomesAt,
  canyonGorge,
  forestDensity,
  heightAt,
  jungleDensity,
  newBiomes,
  ravineDepthAt,
  SPAWN_HUTS,
  SPAWN_PAGODA,
  SUN_DIR,
} from "./world";

export type Structure =
  | { t: "hut"; x: number; y: number; z: number; yaw: number; roof: number; s: number }
  | { t: "pagoda"; x: number; y: number; z: number; yaw: number; s: number }
  | { t: "fall"; pts: number[]; w: number }
  | { t: "stones"; x: number; y: number; z: number; yaw: number; s: number }
  | { t: "arch"; x: number; y: number; z: number; yaw: number; s: number }
  | { t: "obelisk"; x: number; y: number; z: number; yaw: number; s: number };

export interface TileRequest {
  type: "tile";
  key: string;
  level: number;
  x0: number;
  z0: number;
  size: number;
  res: number;
}

export interface TileData {
  type: "tile";
  key: string;
  level: number;
  x0: number;
  z0: number;
  size: number;
  res: number;
  positions: Uint16Array; // quantized: xz = q * size/65535, y = POS_Y0 + q * POS_YRANGE/65535
  normals: Float32Array;
  biome: Float32Array; // vec4: valley, canyon, peaks, jungle
  biome2: Float32Array; // vec4: desert, tundra, spare, spare
  light: Float32Array;
  maple: Float32Array;
  broadleaf: Float32Array;
  pine: Float32Array;
  snowPine: Float32Array;
  bush: Float32Array;
  rock: Float32Array;
  palm: Float32Array;
  cactus: Float32Array;
  deadTree: Float32Array;
  iceShard: Float32Array;
  grass: Float32Array;
  flowers: Float32Array;
  structures: Structure[];
}

const B = newBiomes();

/** Terrain position quantization range for y (xz uses the tile size). */
export const POS_Y0 = -256;
export const POS_YRANGE = 1536;

function slopeAt(x: number, z: number, h: number) {
  const hx = heightAt(x + 3, z) - h;
  const hz = heightAt(x, z + 3) - h;
  return Math.sqrt(hx * hx + hz * hz) / 3;
}

const spawnDist = (x: number, z: number) => Math.sqrt(x * x + (z - 230) * (z - 230));
const dom = () => {
  let bi = 0;
  let bv = B.v;
  if (B.c > bv) { bi = 1; bv = B.c; }
  if (B.p > bv) { bi = 2; bv = B.p; }
  if (B.j > bv) { bi = 3; bv = B.j; }
  if (B.d > bv) { bi = 4; bv = B.d; }
  if (B.t > bv) { bi = 5; bv = B.t; }
  return bi;
};

type Feature = { ax: number; az: number; s: Structure };

// ---------------------------------------------------------------- features

function villageCell(ix: number, iz: number, out: Feature[]) {
  const S = 560;
  if (hash2(ix, iz, 31) > 0.62) return;
  const cx = (ix + 0.25 + 0.5 * hash2(ix, iz, 32)) * S;
  const cz = (iz + 0.25 + 0.5 * hash2(ix, iz, 33)) * S;
  if (spawnDist(cx, cz) < 600) return;
  const ch = heightAt(cx, cz, B);
  const d = dom();
  if (d !== 0 && d !== 3 && d !== 4) return;
  if (ch < 3.5 || ch > 34 || slopeAt(cx, cz, ch) > 0.28) return;
  const n = 4 + Math.floor(hash2(ix, iz, 34) * 4);
  const huts: { x: number; y: number; z: number }[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + hash2(ix, iz, 35 + k) * 0.7;
    const r = 18 + hash2(ix, iz, 45 + k) * 24;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < 2.2 || h > 42 || slopeAt(x, z, h) > 0.38) continue;
    const yaw = Math.atan2(cx - x, cz - z);
    const roof = d === 3 || hash2(ix, iz, 55 + k) > 0.6 ? 1 : 0;
    huts.push({ x, y: h, z });
    out.push({ ax: cx, az: cz, s: { t: "hut", x, y: h - 0.6, z, yaw, roof, s: 0.9 + hash2(ix, iz, 65 + k) * 0.35 } });
  }
}

function pagodaCell(ix: number, iz: number, out: Feature[]) {
  const S = 1050;
  if (hash2(ix, iz, 71) > 0.75) return;
  let best: { x: number; z: number; h: number } | null = null;
  for (let k = 0; k < 7; k++) {
    const x = (ix + 0.1 + 0.8 * hash2(ix, iz, 72 + k)) * S;
    const z = (iz + 0.1 + 0.8 * hash2(ix, iz, 82 + k)) * S;
    if (spawnDist(x, z) < 750) continue;
    const h = heightAt(x, z, B);
    const d = dom();
    const ok = (d === 0 && h >= 5 && h <= 80) || (d === 2 && h >= 90 && h <= 340);
    if (!ok) continue;
    if (slopeAt(x, z, h) > 0.45) continue;
    if (!best || h > best.h) best = { x, z, h };
  }
  if (!best) return;
  const yaw = Math.floor(hash2(ix, iz, 90) * 4) * (Math.PI / 2) + 0.3;
  out.push({ ax: best.x, az: best.z, s: { t: "pagoda", x: best.x, y: best.h - 1, z: best.z, yaw, s: 1 + hash2(ix, iz, 91) * 0.35 } });
}

/** Newton-iterate onto the canyon centre line. Returns the across-gorge axis. */
function toGorge(x: number, z: number) {
  let px = x;
  let pz = z;
  let gx = 0;
  let gz = 0;
  for (let k = 0; k < 4; k++) {
    const n = canyonGorge(px, pz);
    gx = (canyonGorge(px + 3, pz) - n) / 3;
    gz = (canyonGorge(px, pz + 3) - n) / 3;
    const g2 = gx * gx + gz * gz;
    if (g2 < 1e-10) return null;
    let sx = (-n * gx) / g2;
    let sz = (-n * gz) / g2;
    const l = Math.hypot(sx, sz);
    if (l > 55) {
      sx *= 55 / l;
      sz *= 55 / l;
    }
    px += sx;
    pz += sz;
  }
  if (Math.abs(canyonGorge(px, pz)) > 0.07) return null;
  const gl = Math.hypot(gx, gz);
  if (gl < 1e-6) return null;
  return { x: px, z: pz, ax: gx / gl, az: gz / gl };
}

function fallCell(ix: number, iz: number, out: Feature[]) {
  const S = 140;
  if (hash2(ix, iz, 111) > 0.62) return;
  const cx = (ix + 0.2 + 0.6 * hash2(ix, iz, 112)) * S;
  const cz = (iz + 0.2 + 0.6 * hash2(ix, iz, 113)) * S;
  biomesAt(cx, cz, B);
  const jungle = B.j >= 0.72;
  if (!jungle && B.c < 0.72) return;
  const g = toGorge(cx, cz);
  if (!g) return;
  const side = hash2(ix, iz, 114) > 0.5 ? 1 : -1;
  const ax = g.ax * side;
  const az = g.az * side;
  const rimH = jungle ? 48 : 88;
  let rim = -1;
  for (let s = 12; s <= 210; s += 3) {
    if (heightAt(g.x + ax * s, g.z + az * s) > rimH) {
      rim = s;
      break;
    }
  }
  if (rim < 0) return;
  const rx = g.x + ax * (rim + 4);
  const rz = g.z + az * (rim + 4);
  const topH = heightAt(rx, rz);
  const pts: number[] = [];
  for (let k = 7; k >= 1; k--) {
    const x = rx + ax * k * 4 + noise2(k * 0.7, ix) * 3 * az;
    const z = rz + az * k * 4 - noise2(k * 0.7, iz) * 3 * ax;
    const h = heightAt(x, z);
    if (h > topH + 14) continue;
    pts.push(x, Math.max(h, topH - 4) + 0.8, z);
  }
  pts.push(rx, topH + 0.8, rz);
  let prev = topH + 0.8;
  for (let k = 1; k <= 60; k++) {
    const d = k * 2;
    const x = rx - ax * d;
    const z = rz - az * d;
    const ground = heightAt(x, z);
    const fall = topH + 1 - d * d * 0.085;
    let y = Math.min(prev, Math.max(ground + 1.6, fall));
    const base = Math.max(ground, 0);
    if (y <= base + 2.2 && d > 10) {
      pts.push(x, base + 0.4, z);
      break;
    }
    if (d > 80) y = Math.max(y - 2, base + 0.4);
    pts.push(x, y, z);
    prev = y;
  }
  const lastY = pts[pts.length - 2];
  if (topH - lastY < (jungle ? 26 : 40)) return;
  out.push({ ax: rx, az: rz, s: { t: "fall", pts, w: 7 + hash2(ix, iz, 115) * 12 } });
}

/** Standing-stone rings for the tundra, dunes and high peaks. */
function stonesCell(ix: number, iz: number, out: Feature[]) {
  const S = 760;
  if (hash2(ix, iz, 131) > 0.55) return;
  const x = (ix + 0.2 + 0.6 * hash2(ix, iz, 132)) * S;
  const z = (iz + 0.2 + 0.6 * hash2(ix, iz, 133)) * S;
  const h = heightAt(x, z, B);
  const d = dom();
  if (d !== 5 && d !== 4 && d !== 2) return;
  if (h < 6 || slopeAt(x, z, h) > 0.45) return;
  out.push({
    ax: x,
    az: z,
    s: { t: "stones", x, y: h - 0.5, z, yaw: hash2(ix, iz, 134) * Math.PI * 2, s: 0.9 + hash2(ix, iz, 135) * 0.9 },
  });
}

/** Lone desert monoliths. */
function obeliskCell(ix: number, iz: number, out: Feature[]) {
  const S = 840;
  if (hash2(ix, iz, 141) > 0.5) return;
  const x = (ix + 0.2 + 0.6 * hash2(ix, iz, 142)) * S;
  const z = (iz + 0.2 + 0.6 * hash2(ix, iz, 143)) * S;
  const h = heightAt(x, z, B);
  if (dom() !== 4 || h < 6 || slopeAt(x, z, h) > 0.5) return;
  out.push({
    ax: x,
    az: z,
    s: { t: "obelisk", x, y: h - 1, z, yaw: hash2(ix, iz, 144) * Math.PI * 2, s: 0.9 + hash2(ix, iz, 145) * 0.9 },
  });
}

/** Natural rock arches spanning the fly-through ravines. */
function archCell(ix: number, iz: number, out: Feature[]) {
  const S = 460;
  if (hash2(ix, iz, 151) > 0.55) return;
  let x = (ix + 0.2 + 0.6 * hash2(ix, iz, 152)) * S;
  let z = (iz + 0.2 + 0.6 * hash2(ix, iz, 153)) * S;
  // walk downhill in the ravine field toward its centre line
  for (let k = 0; k < 10; k++) {
    const gx = ravineDepthAt(x + 6, z) - ravineDepthAt(x - 6, z);
    const gz = ravineDepthAt(x, z + 6) - ravineDepthAt(x, z - 6);
    const gl = Math.hypot(gx, gz);
    if (gl < 1e-5) break;
    x += (gx / gl) * 14;
    z += (gz / gl) * 14;
  }
  const depth = ravineDepthAt(x, z);
  if (depth < 15) return;
  biomesAt(x, z, B);
  const d = dom();
  if (d !== 0 && d !== 3 && d !== 4) return;
  const h = heightAt(x, z);
  if (h < 2) return;
  const gx = ravineDepthAt(x + 8, z) - ravineDepthAt(x - 8, z);
  const gz = ravineDepthAt(x, z + 8) - ravineDepthAt(x, z - 8);
  const gl = Math.hypot(gx, gz) || 1;
  // along-ravine direction = perpendicular to the depth gradient
  const dirX = -gz / gl;
  const dirZ = gx / gl;
  const yaw = Math.atan2(dirX, dirZ);
  const s = clamp(0.8 + depth / 26, 0.9, 2.4) * (0.9 + hash2(ix, iz, 154) * 0.3);
  out.push({ ax: x, az: z, s: { t: "arch", x, y: h - 2, z, yaw, s } });
}

function spawnFeatures(out: Feature[]) {
  const p = SPAWN_PAGODA;
  out.push({ ax: p.x, az: p.z, s: { t: "pagoda", x: p.x, y: heightAt(p.x, p.z) - 1, z: p.z, yaw: p.yaw, s: p.s } });
  SPAWN_HUTS.forEach(([x, z, yaw], i) => {
    const h = heightAt(x, z);
    if (h < 1) return;
    out.push({ ax: x, az: z, s: { t: "hut", x, y: h - 0.6, z, yaw, roof: i % 3 === 1 ? 1 : 0, s: 1 + (i % 4) * 0.08 } });
  });
}

const CELL_FNS: [number, (ix: number, iz: number, out: Feature[]) => void, number][] = [
  // cell size, generator, minimum detail level that shows it
  [560, villageCell, 1],
  [1050, pagodaCell, 2],
  [140, fallCell, 2],
  [760, stonesCell, 1],
  [840, obeliskCell, 1],
  [460, archCell, 1],
];

function collectFeatures(x0: number, z0: number, size: number, level: number): Feature[] {
  const out: Feature[] = [];
  if (level > 2) return out;
  const margin = level <= 1 ? 60 : 0;
  for (const [S, fn, maxLevel] of CELL_FNS) {
    if (level > maxLevel) continue;
    const ax = Math.floor((x0 - margin) / S);
    const bx = Math.floor((x0 + size + margin) / S);
    const az = Math.floor((z0 - margin) / S);
    const bz = Math.floor((z0 + size + margin) / S);
    for (let ix = ax; ix <= bx; ix++) for (let iz = az; iz <= bz; iz++) fn(ix, iz, out);
  }
  if (x0 < 300 && x0 + size > -300 && z0 < 700 && z0 + size > -100) spawnFeatures(out);
  return out;
}

function exclusions(features: Feature[]) {
  const ex: number[] = [];
  for (const { s } of features) {
    if (s.t === "hut") ex.push(s.x, s.z, 9);
    else if (s.t === "pagoda") ex.push(s.x, s.z, 24 * s.s);
    else if (s.t === "fall") for (let i = 0; i < s.pts.length; i += 6) ex.push(s.pts[i], s.pts[i + 2], s.w);
    else if (s.t === "stones") ex.push(s.x, s.z, 17 * s.s);
    else if (s.t === "obelisk") ex.push(s.x, s.z, 6 * s.s);
    else if (s.t === "arch") ex.push(s.x, s.z, 10 * s.s);
  }
  return ex;
}

// ---------------------------------------------------------------- tile

export function generateTile(req: TileRequest): TileData {
  const { x0, z0, size, res, level } = req;
  const n = res + 1;
  const step = size / res;
  const M = 2;
  const G = n + 2 * M;
  const H = new Float32Array(G * G);
  const BV = new Float32Array(G * G);
  const BC = new Float32Array(G * G);
  const BP = new Float32Array(G * G);
  const BJ = new Float32Array(G * G);
  const BD = new Float32Array(G * G);
  const BT = new Float32Array(G * G);
  for (let j = 0; j < G; j++) {
    const z = z0 + (j - M) * step;
    for (let i = 0; i < G; i++) {
      const x = x0 + (i - M) * step;
      const k = j * G + i;
      H[k] = heightAt(x, z, B);
      BV[k] = B.v;
      BC[k] = B.c;
      BP[k] = B.p;
      BJ[k] = B.j;
      BD[k] = B.d;
      BT[k] = B.t;
    }
  }

  // Baked soft sun shadows (marched toward the sun at half resolution).
  const hl = Math.hypot(SUN_DIR[0], SUN_DIR[2]);
  const sx = SUN_DIR[0] / hl;
  const sz = SUN_DIR[2] / hl;
  const slopeSun = SUN_DIR[1] / hl;
  const DIST =
    level === 0 ? [8, 18, 32, 52, 80, 125, 190, 280] : level === 1 ? [18, 36, 60, 95, 145, 220, 330] : [45, 90, 160, 260, 420];
  const half = Math.floor(res / 2) + 1;
  const vis = new Float32Array(half * half);
  for (let j = 0; j < half; j++) {
    for (let i = 0; i < half; i++) {
      const gi = Math.min(i * 2, res) + M;
      const gj = Math.min(j * 2, res) + M;
      const h = H[gj * G + gi];
      const x = x0 + (gi - M) * step;
      const z = z0 + (gj - M) * step;
      let v = 1;
      for (let k = 0; k < DIST.length; k++) {
        const d = DIST[k];
        const ray = h + 1.5 + d * slopeSun;
        if (ray > 660) break;
        const pen = (heightAt(x + sx * d, z + sz * d) - ray) / (d * 0.06 + 2);
        if (pen > 0) v = Math.min(v, 1 - Math.min(pen, 1));
        if (v <= 0.02) break;
      }
      vis[j * half + i] = v;
    }
  }

  // Baked directional horizon occlusion for near tiles: sky visibility from
  // terrain mass in 6 directions (soft crevice/contact darkening, zero runtime cost).
  const ao = level <= 1 ? new Float32Array(half * half) : null;
  if (ao) {
    const RADII = level === 0 ? [12, 36] : [24, 72];
    for (let j = 0; j < half; j++) {
      for (let i = 0; i < half; i++) {
        const gi = Math.min(i * 2, res) + M;
        const gj = Math.min(j * 2, res) + M;
        const h = H[gj * G + gi];
        const x = x0 + (gi - M) * step;
        const z = z0 + (gj - M) * step;
        let acc = 0;
        for (let d = 0; d < 6; d++) {
          const a = (d / 6) * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          let tMax = 0;
          for (const r of RADII) {
            const t = (heightAt(x + ca * r, z + sa * r) - h) / r;
            if (t > tMax) tMax = t;
          }
          acc += tMax / (1 + tMax);
        }
        ao[j * half + i] = Math.max(0.3, 1 - (acc / 6) * 1.5);
      }
    }
  }

  const skirtCount = 4 * n;
  const vcount = n * n + skirtCount;
  const positions = new Float32Array(vcount * 3);
  const normals = new Float32Array(vcount * 3);
  const biome = new Float32Array(vcount * 4);
  const biome2 = new Float32Array(vcount * 4);
  const light = new Float32Array(vcount * 3);

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gi = i + M;
      const gj = j + M;
      const k = gj * G + gi;
      const h = H[k];
      const v = j * n + i;
      positions[v * 3] = i * step;
      positions[v * 3 + 1] = h;
      positions[v * 3 + 2] = j * step;
      let nx = H[k - 1] - H[k + 1];
      let ny = 2 * step;
      let nz = H[k - G] - H[k + G];
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      normals[v * 3] = nx;
      normals[v * 3 + 1] = ny;
      normals[v * 3 + 2] = nz;
      biome[v * 4] = BV[k];
      biome[v * 4 + 1] = BC[k];
      biome[v * 4 + 2] = BP[k];
      biome[v * 4 + 3] = BJ[k];
      biome2[v * 4] = BD[k];
      biome2[v * 4 + 1] = BT[k];
      const avg = (H[k - 2] + H[k + 2] + H[k - 2 * G] + H[k + 2 * G]) / 4;
      const occ = Math.max(0, (avg - h) / (2 * step));
      const hi = Math.min(half - 1, i >> 1);
      const hj = Math.min(half - 1, j >> 1);
      const hi2 = Math.min(half - 1, hi + (i & 1));
      const hj2 = Math.min(half - 1, hj + (j & 1));
      light[v * 3] = (vis[hj * half + hi] + vis[hj * half + hi2] + vis[hj2 * half + hi] + vis[hj2 * half + hi2]) / 4;
      light[v * 3 + 1] = ao ? (ao[hj * half + hi] + ao[hj * half + hi2] + ao[hj2 * half + hi] + ao[hj2 * half + hi2]) / 4 : clamp(1 - occ * 1.2, 0.3, 1);
      light[v * 3 + 2] = BV[k] > 0.05 ? forestDensity(x0 + i * step, z0 + j * step) * BV[k] : BJ[k] > 0.05 ? jungleDensity(x0 + i * step, z0 + j * step) * BJ[k] : 0;
    }
  }

  // skirts hide cracks between detail levels
  const skirtDepth = size * 0.018 + 5;
  const edge = (e: number, t: number) => (e === 0 ? t : e === 1 ? res * n + t : e === 2 ? t * n : t * n + res);
  let s = n * n;
  for (let e = 0; e < 4; e++) {
    for (let t = 0; t < n; t++) {
      const src = edge(e, t);
      for (let c = 0; c < 3; c++) {
        positions[s * 3 + c] = positions[src * 3 + c];
        normals[s * 3 + c] = normals[src * 3 + c];
        light[s * 3 + c] = light[src * 3 + c];
      }
      for (let c = 0; c < 4; c++) {
        biome[s * 4 + c] = biome[src * 4 + c];
        biome2[s * 4 + c] = biome2[src * 4 + c];
      }
      positions[s * 3 + 1] -= skirtDepth;
      s++;
    }
  }

  const features = collectFeatures(x0, z0, size, level);
  const inTile = (x: number, z: number) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
  const structures = features.filter((f) => inTile(f.ax, f.az)).map((f) => f.s);

  // bilinear samplers on the tile grid so objects sit exactly on the mesh
  const sample = (x: number, z: number) => {
    const fx = clamp((x - x0) / step + M, 0, G - 1.001);
    const fz = clamp((z - z0) / step + M, 0, G - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const k = j * G + i;
    const h00 = H[k];
    const h10 = H[k + 1];
    const h01 = H[k + G];
    const h11 = H[k + G + 1];
    let h: number;
    if (tx + tz <= 1) h = h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    else h = h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    const slope = Math.hypot(h10 - h00 + h11 - h01, h01 - h00 + h11 - h10) / (2 * step);
    return { h, slope, k };
  };

  const maple: number[] = [];
  const broadleaf: number[] = [];
  const pine: number[] = [];
  const snowPine: number[] = [];
  const bush: number[] = [];
  const rock: number[] = [];
  const palm: number[] = [];
  const cactus: number[] = [];
  const deadTree: number[] = [];
  const iceShard: number[] = [];
  const grass: number[] = [];
  const flowers: number[] = [];

  if (level <= 1) {
    const ex = exclusions(features);
    const blocked = (x: number, z: number) => {
      for (let e = 0; e < ex.length; e += 3) {
        const dx = x - ex[e];
        const dz = z - ex[e + 1];
        if (dx * dx + dz * dz < ex[e + 2] * ex[e + 2]) return true;
      }
      return false;
    };

    const S = 12.5;
    for (let ix = Math.floor(x0 / S); ix <= Math.floor((x0 + size) / S); ix++) {
      for (let iz = Math.floor(z0 / S); iz <= Math.floor((z0 + size) / S); iz++) {
        const x = (ix + 0.1 + 0.8 * hash2(ix, iz, 51)) * S;
        const z = (iz + 0.1 + 0.8 * hash2(ix, iz, 52)) * S;
        if (!inTile(x, z)) continue;
        if (level === 1 && hash2(ix, iz, 59) > 0.5) continue; // sparser mid-range LOD
        const { h, slope, k } = sample(x, z);
        if (h < 1.6) continue;
        if (blocked(x, z)) continue;
        const r = hash2(ix, iz, 53);
        const roll = hash2(ix, iz, 54);
        const rot = hash2(ix, iz, 55) * Math.PI * 2;
        const sc = 0.75 + hash2(ix, iz, 56) * 0.6;
        const lx = x - x0;
        const lz = z - z0;
        const rd = ravineDepthAt(x, z);
        let kind = -1;
        if (r < BV[k]) kind = 0;
        else if (r < BV[k] + BC[k]) kind = 1;
        else if (r < BV[k] + BC[k] + BP[k]) kind = 2;
        else if (r < BV[k] + BC[k] + BP[k] + BJ[k]) kind = 3;
        else if (r < BV[k] + BC[k] + BP[k] + BJ[k] + BD[k]) kind = 4;
        else kind = 5;

        if (kind === 0) {
          // Golden Autumn Valley
          const forest = forestDensity(x, z);
          if (slope < 0.85 && roll < forest * 0.82 + 0.03) {
            let col = Math.floor((noise2(x / 95, z / 95) * 0.5 + 0.5) * 3.2 + hash2(ix, iz, 57) * 1.3);
            col = ((col % 4) + 4) % 4;
            maple.push(lx, h - 0.4, lz, sc * (1 + forest * 0.2), rot, col);
          } else if (roll > 0.982) rock.push(lx, h - 0.8, lz, 0.6 + sc, rot, 0);
          else if (roll > 0.955 && slope < 0.6) bush.push(lx, h - 0.2, lz, sc * 0.9, rot, 0);
        } else if (kind === 1) {
          // Mossy Canyon
          if (h > 60 && slope < 0.7) {
            if (roll < 0.4) pine.push(lx, h - 0.6, lz, sc * 0.95, rot, 1);
            else if (roll < 0.68) bush.push(lx, h - 0.5, lz, sc * 1.4, rot, 1);
            else if (roll > 0.95) rock.push(lx, h - 0.9, lz, 0.8 + sc, rot, 1);
          } else if (h < 40 && slope < 0.9) {
            if (roll < 0.42) bush.push(lx, h - 0.4, lz, sc * 1.2, rot, 2);
            else if (roll < 0.52) pine.push(lx, h - 0.6, lz, sc * 0.7, rot, 1);
            else if (roll > 0.92) rock.push(lx, h - 1, lz, 0.7 + sc * 1.3, rot, 1);
          } else if (slope < 1.8 && roll < 0.14) bush.push(lx, h - 1, lz, sc * 1.1, rot, 1);
        } else if (kind === 2) {
          // High Cloud Peaks
          if (h < 165 && slope < 0.8 && roll < 0.42 * (noise2(x / 130, z / 130) + 0.8)) pine.push(lx, h - 0.6, lz, sc, rot, 0);
          else if (h >= 165 && h < 265 && slope < 0.8 && roll < 0.24) snowPine.push(lx, h - 0.8, lz, sc * 0.9, rot, 0);
          else if (h >= 200 && slope < 0.9 && roll > 0.955) iceShard.push(lx, h - 0.5, lz, 0.8 + sc * 1.1, rot, 0);
          else if (roll > 0.972 && slope < 0.75) rock.push(lx, h - 1.6, lz, 0.9 + sc * 1.3, rot, h > 190 ? 3 : 2);
        } else if (kind === 3) {
          // Emerald Jungle
          const dens = jungleDensity(x, z);
          if (slope < 0.9 && roll < dens * 0.8 + 0.04) {
            const giant = hash2(ix, iz, 57) > 0.86;
            let col = Math.floor((noise2(x / 110 + 9, z / 110) * 0.5 + 0.5) * 3.6);
            col = clamp(col, 0, 3);
            broadleaf.push(lx, h - 0.5, lz, sc * (giant ? 2.1 : 1.15 + dens * 0.35), rot, col);
          } else if (h < 7 && slope < 0.6 && roll > 0.86) {
            palm.push(lx, h - 0.3, lz, sc * 1.1, rot, 0);
          } else if (roll > 0.94 && slope < 0.7) bush.push(lx, h - 0.3, lz, sc * 1.5, rot, 2);
          else if (roll > 0.98) rock.push(lx, h - 0.8, lz, 0.7 + sc, rot, 4);
        } else if (kind === 4) {
          // Crimson Dunes
          if (h < 5 && slope < 0.5 && roll > 0.82) palm.push(lx, h - 0.3, lz, sc * 1.05, rot, 1);
          else if (slope < 0.45 && roll < 0.035) cactus.push(lx, h - 0.3, lz, sc * (1 + hash2(ix, iz, 58) * 0.8), rot, 0);
          else if (slope < 0.6 && roll > 0.97 && roll <= 0.985) deadTree.push(lx, h - 0.3, lz, sc * 1.2, rot, 0);
          else if (roll > 0.93 && slope < 1.4) rock.push(lx, h - 0.9, lz, 0.8 + sc * 1.2, rot, 5);
        } else {
          // Frozen Tundra
          if (h < 130 && slope < 0.8 && roll < 0.11) snowPine.push(lx, h - 0.7, lz, sc * 0.95, rot, 0);
          else if (slope < 0.7 && roll > 0.93 && roll <= 0.965) iceShard.push(lx, h - 0.6, lz, 0.9 + sc * 1.4, rot, 0);
          else if (slope < 0.6 && roll > 0.975 && roll <= 0.985) deadTree.push(lx, h - 0.3, lz, sc * 1.1, rot, 1);
          else if (roll > 0.94 && slope < 0.6) bush.push(lx, h - 0.3, lz, sc * 0.9, rot, 3);
          else if (roll > 0.96 && slope < 1.2) rock.push(lx, h - 1, lz, 0.8 + sc * 1.2, rot, 6);
        }
        void rd;
      }
    }

    if (level === 0) {
      const GS = 3.9;
      const records: number[][] = [];
      for (let ix = Math.floor(x0 / GS); ix <= Math.floor((x0 + size) / GS); ix++) {
        for (let iz = Math.floor(z0 / GS); iz <= Math.floor((z0 + size) / GS); iz++) {
          const x = (ix + hash2(ix, iz, 61)) * GS;
          const z = (iz + hash2(ix, iz, 62)) * GS;
          if (!inTile(x, z)) continue;
          const { h, slope, k } = sample(x, z);
          if (h < 0.7 || slope > 0.7) continue;
          const r = hash2(ix, iz, 63);
          const patch = noise2(x / 34, z / 34);
          let col = -1;
          if (r < BV[k]) {
            if (patch > -0.45) col = noise2(x / 80, z / 80) > 0.35 ? 2 : 0;
          } else if (r < BV[k] + BC[k]) {
            if (patch > 0.05 && slope < 0.5) col = 1;
          } else if (r < BV[k] + BC[k] + BP[k]) {
            if (h < 150 && patch > 0.2 && slope < 0.5) col = 3;
          } else if (r < BV[k] + BC[k] + BP[k] + BJ[k]) {
            if (patch > -0.2) col = 4;
          } else if (r < BV[k] + BC[k] + BP[k] + BJ[k] + BD[k]) {
            if (patch > 0.45 && slope < 0.4) col = 5;
          } else {
            if (patch > 0.3 && slope < 0.5) col = 6;
          }
          if (col < 0 || blocked(x, z)) continue;
          records.push([x - x0, h - 0.15, z - z0, 0.7 + hash2(ix, iz, 64) * 0.7 + Math.max(0, patch) * 0.4, hash2(ix, iz, 65) * 6.28, col]);
        }
      }
      const rnd = mulberry32(((x0 * 73856093) ^ (z0 * 19349663)) >>> 0);
      for (let i = records.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        const t = records[i];
        records[i] = records[j];
        records[j] = t;
      }
      for (const rec of records) grass.push(...rec);

      // wildflower scatter in valley/jungle clearings (procedural)
      const FS = 5.5;
      for (let ix = Math.floor(x0 / FS); ix <= Math.floor((x0 + size) / FS); ix++) {
        for (let iz = Math.floor(z0 / FS); iz <= Math.floor((z0 + size) / FS); iz++) {
          const x = (ix + hash2(ix, iz, 71)) * FS;
          const z = (iz + hash2(ix, iz, 72)) * FS;
          if (!inTile(x, z)) continue;
          const { h, slope, k } = sample(x, z);
          if (h < 0.7 || slope > 0.45) continue;
          if (BV[k] < 0.45 && BJ[k] < 0.45) continue;
          if (noise2(x / 26, z / 26) < 0.1) continue;
          if (hash2(ix, iz, 74) > 0.42) continue;
          if (blocked(x, z)) continue;
          flowers.push(x - x0, h - 0.05, z - z0, 0.7 + hash2(ix, iz, 76) * 0.6, hash2(ix, iz, 77) * 6.28, Math.floor(hash2(ix, iz, 75) * 5));
        }
      }
    }
  }

  // Quantise positions to uint16 (tile-local xz, absolute y): halves the
  // streamed payload and transient memory. Shared edges quantise identically
  // on both neighbouring tiles, so seams stay crack-free.
  const qpos = new Uint16Array(positions.length);
  const qxz = 65535 / size;
  for (let i = 0; i < vcount; i++) {
    qpos[i * 3] = clamp(Math.round(positions[i * 3] * qxz), 0, 65535);
    qpos[i * 3 + 1] = clamp(Math.round(((positions[i * 3 + 1] - POS_Y0) / POS_YRANGE) * 65535), 0, 65535);
    qpos[i * 3 + 2] = clamp(Math.round(positions[i * 3 + 2] * qxz), 0, 65535);
  }

  return {
    type: "tile",
    key: req.key,
    level,
    x0,
    z0,
    size,
    res,
    positions: qpos,
    normals,
    biome,
    biome2,
    light,
    maple: new Float32Array(maple),
    broadleaf: new Float32Array(broadleaf),
    pine: new Float32Array(pine),
    snowPine: new Float32Array(snowPine),
    bush: new Float32Array(bush),
    rock: new Float32Array(rock),
    palm: new Float32Array(palm),
    cactus: new Float32Array(cactus),
    deadTree: new Float32Array(deadTree),
    iceShard: new Float32Array(iceShard),
    grass: new Float32Array(grass),
    flowers: new Float32Array(flowers),
    structures,
  };
}
