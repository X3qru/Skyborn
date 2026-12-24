// Runs inside the terrain worker: builds one streamed terrain tile including
// baked lighting, vegetation instances and procedural landmarks.
import { clamp, hash2, mulberry32, noise2 } from "./noise";
import {
  biomesAt,
  canyonGorge,
  forestDensity,
  heightAt,
  newBiomes,
  SPAWN_GATES,
  SPAWN_HUTS,
  SPAWN_PAGODA,
  SUN_DIR,
} from "./world";

export type Structure =
  | { t: "gate"; x: number; z: number; yaw: number; base: number; top: number; width: number; lanterns: number }
  | { t: "hut"; x: number; y: number; z: number; yaw: number; roof: number; s: number }
  | { t: "pagoda"; x: number; y: number; z: number; yaw: number; s: number }
  | { t: "string"; ax: number; ay: number; az: number; bx: number; by: number; bz: number; sag: number; posts: boolean }
  | { t: "fall"; pts: number[]; w: number }
  | { t: "lamp"; x: number; y: number; z: number };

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
  positions: Float32Array;
  normals: Float32Array;
  biome: Float32Array;
  light: Float32Array;
  maple: Float32Array;
  pine: Float32Array;
  snowPine: Float32Array;
  bush: Float32Array;
  rock: Float32Array;
  grass: Float32Array;
  structures: Structure[];
}

const B = newBiomes();

function slopeAt(x: number, z: number, h: number) {
  const hx = heightAt(x + 3, z) - h;
  const hz = heightAt(x, z + 3) - h;
  return Math.sqrt(hx * hx + hz * hz) / 3;
}

const spawnDist = (x: number, z: number) => Math.sqrt(x * x + (z - 230) * (z - 230));

type Feature = { ax: number; az: number; s: Structure };

// ---------------------------------------------------------------- features

function gateCell(ix: number, iz: number, out: Feature[]) {
  const S = 330;
  if (hash2(ix, iz, 41) > 0.5) return;
  const x = (ix + 0.2 + 0.6 * hash2(ix, iz, 42)) * S;
  const z = (iz + 0.2 + 0.6 * hash2(ix, iz, 43)) * S;
  if (spawnDist(x, z) < 620) return;
  const h = heightAt(x, z, B);
  if (B.v < 0.9 || h > 34 || slopeAt(x, z, h) > 0.35) return;
  const yaw = hash2(ix, iz, 44) * Math.PI;
  const width = 36;
  const dx = (Math.cos(yaw) * width) / 2;
  const dz = (-Math.sin(yaw) * width) / 2;
  const base = Math.min(h, heightAt(x + dx, z + dz), heightAt(x - dx, z - dz)) - 1.5;
  const top = Math.max(h, 0) + 30 + hash2(ix, iz, 45) * 12;
  out.push({ ax: x, az: z, s: { t: "gate", x, z, yaw, base, top, width, lanterns: 7 } });
}

function villageCell(ix: number, iz: number, out: Feature[]) {
  const S = 500;
  if (hash2(ix, iz, 31) > 0.62) return;
  const cx = (ix + 0.25 + 0.5 * hash2(ix, iz, 32)) * S;
  const cz = (iz + 0.25 + 0.5 * hash2(ix, iz, 33)) * S;
  if (spawnDist(cx, cz) < 600) return;
  const ch = heightAt(cx, cz, B);
  if (B.v < 0.9 || ch < 3.5 || ch > 32 || slopeAt(cx, cz, ch) > 0.25) return;
  const n = 4 + Math.floor(hash2(ix, iz, 34) * 4);
  const huts: { x: number; y: number; z: number }[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + hash2(ix, iz, 35 + k) * 0.7;
    const r = 18 + hash2(ix, iz, 45 + k) * 24;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < 2.2 || h > 40 || slopeAt(x, z, h) > 0.35) continue;
    const yaw = Math.atan2(cx - x, cz - z);
    const roof = hash2(ix, iz, 55 + k) > 0.6 ? 1 : 0;
    huts.push({ x, y: h, z });
    out.push({ ax: cx, az: cz, s: { t: "hut", x, y: h - 0.6, z, yaw, roof, s: 0.9 + hash2(ix, iz, 65 + k) * 0.35 } });
  }
  if (huts.length >= 2) {
    const a = huts[0];
    const b2 = huts[1];
    const span = Math.hypot(a.x - b2.x, a.z - b2.z);
    if (span > 16 && span < 80) {
      out.push({
        ax: cx,
        az: cz,
        s: { t: "string", ax: a.x, ay: a.y + 12, az: a.z, bx: b2.x, by: b2.y + 12, bz: b2.z, sag: 2.5, posts: true },
      });
    }
  }
  out.push({ ax: cx, az: cz, s: { t: "lamp", x: cx + 4, y: ch, z: cz } });
  out.push({ ax: cx, az: cz, s: { t: "lamp", x: cx - 4, y: heightAt(cx - 4, cz), z: cz } });
}

function pagodaCell(ix: number, iz: number, out: Feature[]) {
  const S = 950;
  if (hash2(ix, iz, 71) > 0.75) return;
  let best: { x: number; z: number; h: number } | null = null;
  for (let k = 0; k < 7; k++) {
    const x = (ix + 0.1 + 0.8 * hash2(ix, iz, 72 + k)) * S;
    const z = (iz + 0.1 + 0.8 * hash2(ix, iz, 82 + k)) * S;
    if (spawnDist(x, z) < 750) continue;
    const h = heightAt(x, z, B);
    if (B.v < 0.9 || h < 5 || h > 80) continue;
    if (slopeAt(x, z, h) > 0.3) continue;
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

function stringCell(ix: number, iz: number, out: Feature[]) {
  const S = 200;
  if (hash2(ix, iz, 101) > 0.62) return;
  const cx = (ix + 0.2 + 0.6 * hash2(ix, iz, 102)) * S;
  const cz = (iz + 0.2 + 0.6 * hash2(ix, iz, 103)) * S;
  biomesAt(cx, cz, B);
  if (B.c < 0.8) return;
  const g = toGorge(cx, cz);
  if (!g) return;
  const floor = Math.max(heightAt(g.x, g.z, B), 0);
  if (B.c < 0.85 || floor > 40) return;
  const y = floor + 24 + hash2(ix, iz, 104) * 62;
  const wall = (dir: number) => {
    for (let s = 8; s <= 170; s += 4) {
      const x = g.x + dir * g.ax * s;
      const z = g.z + dir * g.az * s;
      if (heightAt(x, z) > y + 2) return { x, z, s };
    }
    return null;
  };
  const a = wall(1);
  const bb = wall(-1);
  if (!a || !bb) return;
  const span = a.s + bb.s;
  if (span < 28 || span > 270) return;
  out.push({ ax: cx, az: cz, s: { t: "string", ax: a.x, ay: y, az: a.z, bx: bb.x, by: y, bz: bb.z, sag: span * 0.055, posts: false } });
}

function fallCell(ix: number, iz: number, out: Feature[]) {
  const S = 140;
  if (hash2(ix, iz, 111) > 0.62) return;
  const cx = (ix + 0.2 + 0.6 * hash2(ix, iz, 112)) * S;
  const cz = (iz + 0.2 + 0.6 * hash2(ix, iz, 113)) * S;
  biomesAt(cx, cz, B);
  if (B.c < 0.72) return;
  const g = toGorge(cx, cz);
  if (!g) return;
  const side = hash2(ix, iz, 114) > 0.5 ? 1 : -1;
  const ax = g.ax * side;
  const az = g.az * side;
  let rim = -1;
  for (let s = 12; s <= 210; s += 3) {
    if (heightAt(g.x + ax * s, g.z + az * s) > 88) {
      rim = s;
      break;
    }
  }
  if (rim < 0) return;
  const rx = g.x + ax * (rim + 4);
  const rz = g.z + az * (rim + 4);
  const topH = heightAt(rx, rz);
  const pts: number[] = [];
  // feeder stream across the plateau
  for (let k = 7; k >= 1; k--) {
    const x = rx + ax * k * 4 + noise2(k * 0.7, ix) * 3 * az;
    const z = rz + az * k * 4 - noise2(k * 0.7, iz) * 3 * ax;
    const h = heightAt(x, z);
    if (h > topH + 14) continue;
    pts.push(x, Math.max(h, topH - 4) + 0.8, z);
  }
  pts.push(rx, topH + 0.8, rz);
  // the drop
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
  if (topH - lastY < 40) return;
  out.push({ ax: rx, az: rz, s: { t: "fall", pts, w: 7 + hash2(ix, iz, 115) * 12 } });
}

function shrineCell(ix: number, iz: number, out: Feature[]) {
  const S = 640;
  if (hash2(ix, iz, 121) > 0.6) return;
  let x = (ix + 0.3 + 0.4 * hash2(ix, iz, 122)) * S;
  let z = (iz + 0.3 + 0.4 * hash2(ix, iz, 123)) * S;
  biomesAt(x, z, B);
  if (B.p < 0.8) return;
  let h = heightAt(x, z);
  for (let k = 0; k < 14; k++) {
    let moved = false;
    for (let a = 0; a < 8; a++) {
      const nx = x + Math.cos((a * Math.PI) / 4) * 14;
      const nz = z + Math.sin((a * Math.PI) / 4) * 14;
      const nh = heightAt(nx, nz);
      if (nh > h) {
        x = nx;
        z = nz;
        h = nh;
        moved = true;
      }
    }
    if (!moved) break;
  }
  if (h < 270) return;
  const yaw = hash2(ix, iz, 124) * Math.PI;
  out.push({ ax: x, az: z, s: { t: "gate", x, z, yaw, base: h - 14, top: h + 20, width: 24, lanterns: 5 } });
}

function spawnFeatures(out: Feature[]) {
  for (const g of SPAWN_GATES) {
    const base = heightAt(g.x, g.z) - 2;
    out.push({ ax: g.x, az: g.z, s: { t: "gate", x: g.x, z: g.z, yaw: g.yaw, base, top: g.top, width: g.width, lanterns: 9 } });
  }
  const p = SPAWN_PAGODA;
  out.push({ ax: p.x, az: p.z, s: { t: "pagoda", x: p.x, y: heightAt(p.x, p.z) - 1, z: p.z, yaw: p.yaw, s: p.s } });
  SPAWN_HUTS.forEach(([x, z, yaw], i) => {
    const h = heightAt(x, z);
    if (h < 1) return;
    out.push({ ax: x, az: z, s: { t: "hut", x, y: h - 0.6, z, yaw, roof: i % 3 === 1 ? 1 : 0, s: 1 + (i % 4) * 0.08 } });
    if (i % 2 === 0) out.push({ ax: x, az: z, s: { t: "lamp", x: x + Math.sin(yaw) * 8, y: heightAt(x + Math.sin(yaw) * 8, z + Math.cos(yaw) * 8), z: z + Math.cos(yaw) * 8 } });
  });
  const str = (ax: number, az: number, bx: number, bz: number) =>
    out.push({ ax, az, s: { t: "string", ax, ay: heightAt(ax, az) + 13, az, bx, by: heightAt(bx, bz) + 13, bz, sag: 2.6, posts: true } });
  str(92, 58, 134, 148);
  str(-134, 222, -150, 312);
}

const CELL_FNS: [number, (ix: number, iz: number, out: Feature[]) => void, number][] = [
  // cell size, generator, minimum detail level that shows it
  [330, gateCell, 1],
  [500, villageCell, 1],
  [950, pagodaCell, 2],
  [200, stringCell, 1],
  [140, fallCell, 2],
  [640, shrineCell, 2],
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
    if (s.t === "gate") {
      for (let k = -2; k <= 2; k++) ex.push(s.x + Math.cos(s.yaw) * k * s.width * 0.25, s.z - Math.sin(s.yaw) * k * s.width * 0.25, 9);
      for (let k = -3; k <= 3; k++) ex.push(s.x + Math.sin(s.yaw) * k * 9, s.z + Math.cos(s.yaw) * k * 9, 11);
    } else if (s.t === "hut") ex.push(s.x, s.z, 9);
    else if (s.t === "pagoda") ex.push(s.x, s.z, 24 * s.s);
    else if (s.t === "lamp") ex.push(s.x, s.z, 4);
    else if (s.t === "string" && s.posts) ex.push(s.ax, s.az, 6, s.bx, s.bz, 6);
    else if (s.t === "fall") for (let i = 0; i < s.pts.length; i += 6) ex.push(s.pts[i], s.pts[i + 2], s.w);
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
  for (let j = 0; j < G; j++) {
    const z = z0 + (j - M) * step;
    for (let i = 0; i < G; i++) {
      const x = x0 + (i - M) * step;
      const k = j * G + i;
      H[k] = heightAt(x, z, B);
      BV[k] = B.v;
      BC[k] = B.c;
      BP[k] = B.p;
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

  const skirtCount = 4 * n;
  const vcount = n * n + skirtCount;
  const positions = new Float32Array(vcount * 3);
  const normals = new Float32Array(vcount * 3);
  const biome = new Float32Array(vcount * 3);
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
      biome[v * 3] = BV[k];
      biome[v * 3 + 1] = BC[k];
      biome[v * 3 + 2] = BP[k];
      const avg = (H[k - 2] + H[k + 2] + H[k - 2 * G] + H[k + 2 * G]) / 4;
      const occ = Math.max(0, (avg - h) / (2 * step));
      const hi = Math.min(half - 1, i >> 1);
      const hj = Math.min(half - 1, j >> 1);
      const hi2 = Math.min(half - 1, hi + (i & 1));
      const hj2 = Math.min(half - 1, hj + (j & 1));
      light[v * 3] = (vis[hj * half + hi] + vis[hj * half + hi2] + vis[hj2 * half + hi] + vis[hj2 * half + hi2]) / 4;
      light[v * 3 + 1] = clamp(1 - occ * 1.2, 0.3, 1);
      light[v * 3 + 2] = BV[k] > 0.05 ? forestDensity(x0 + i * step, z0 + j * step) * BV[k] : 0;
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
        biome[s * 3 + c] = biome[src * 3 + c];
        light[s * 3 + c] = light[src * 3 + c];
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
    // match the triangle split used by the index buffer
    let h: number;
    if (tx + tz <= 1) h = h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    else h = h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    const slope = Math.hypot(h10 - h00 + h11 - h01, h01 - h00 + h11 - h10) / (2 * step);
    return { h, slope, k };
  };

  const maple: number[] = [];
  const pine: number[] = [];
  const snowPine: number[] = [];
  const bush: number[] = [];
  const rock: number[] = [];
  const grass: number[] = [];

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
        const { h, slope, k } = sample(x, z);
        if (h < 1.6) continue;
        if (blocked(x, z)) continue;
        const r = hash2(ix, iz, 53);
        const roll = hash2(ix, iz, 54);
        const rot = hash2(ix, iz, 55) * Math.PI * 2;
        const sc = 0.75 + hash2(ix, iz, 56) * 0.6;
        const lx = x - x0;
        const lz = z - z0;
        if (r < BV[k]) {
          const forest = forestDensity(x, z);
          if (slope < 0.85 && roll < forest * 0.82 + 0.03) {
            let col = Math.floor((noise2(x / 95, z / 95) * 0.5 + 0.5) * 3.2 + hash2(ix, iz, 57) * 1.3);
            col = ((col % 4) + 4) % 4;
            maple.push(lx, h - 0.4, lz, sc * (1 + forest * 0.2), rot, col);
          } else if (roll > 0.982) rock.push(lx, h - 0.8, lz, 0.6 + sc, rot, 0);
          else if (roll > 0.955 && slope < 0.6) bush.push(lx, h - 0.2, lz, sc * 0.9, rot, 0);
        } else if (r < BV[k] + BC[k]) {
          if (h > 60 && slope < 0.7) {
            if (roll < 0.4) pine.push(lx, h - 0.6, lz, sc * 0.95, rot, 1);
            else if (roll < 0.68) bush.push(lx, h - 0.5, lz, sc * 1.4, rot, 1);
            else if (roll > 0.95) rock.push(lx, h - 0.9, lz, 0.8 + sc, rot, 1);
          } else if (h < 40 && slope < 0.9) {
            if (roll < 0.4) bush.push(lx, h - 0.4, lz, sc * 1.2, rot, 2);
            else if (roll < 0.48) pine.push(lx, h - 0.6, lz, sc * 0.7, rot, 1);
            else if (roll > 0.9) rock.push(lx, h - 1, lz, 0.7 + sc * 1.3, rot, 1);
          } else if (slope < 1.8 && roll < 0.14) bush.push(lx, h - 1, lz, sc * 1.1, rot, 1);
        } else {
          if (h < 165 && slope < 0.8 && roll < 0.42 * (noise2(x / 130, z / 130) + 0.8)) pine.push(lx, h - 0.6, lz, sc, rot, 0);
          else if (h >= 165 && h < 265 && slope < 0.8 && roll < 0.24) snowPine.push(lx, h - 0.8, lz, sc * 0.9, rot, 0);
          else if (roll > 0.972 && slope < 0.75) rock.push(lx, h - 1.6, lz, 0.9 + sc * 1.3, rot, h > 190 ? 3 : 2);
        }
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
          } else if (h < 150 && patch > 0.2 && slope < 0.5) col = 3;
          if (col < 0 || blocked(x, z)) continue;
          records.push([x - x0, h - 0.15, z - z0, 0.7 + hash2(ix, iz, 64) * 0.7 + Math.max(0, patch) * 0.4, hash2(ix, iz, 65) * 6.28, col]);
        }
      }
      // shuffle so lower quality settings can simply draw fewer instances
      const rnd = mulberry32(((x0 * 73856093) ^ (z0 * 19349663)) >>> 0);
      for (let i = records.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        const t = records[i];
        records[i] = records[j];
        records[j] = t;
      }
      for (const rec of records) grass.push(...rec);
    }
  }

  return {
    type: "tile",
    key: req.key,
    level,
    x0,
    z0,
    size,
    res,
    positions,
    normals,
    biome,
    light,
    maple: new Float32Array(maple),
    pine: new Float32Array(pine),
    snowPine: new Float32Array(snowPine),
    bush: new Float32Array(bush),
    rock: new Float32Array(rock),
    grass: new Float32Array(grass),
    structures,
  };
}
