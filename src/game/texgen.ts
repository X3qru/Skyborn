// Tileable procedural textures (generated in a worker at start-up).
import { clamp, mulberry32 } from "./noise";

function permTable(seed: number) {
  const rnd = mulberry32(seed);
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  for (let i = 0; i < 256; i++) p[256 + i] = p[i];
  return p;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = (i: number, n: number) => ((i % n) + n) % n;

function grad3(h: number, x: number, y: number, z: number) {
  const u = (h & 15) < 8 ? x : y;
  const v = (h & 15) < 4 ? y : (h & 15) === 12 || (h & 15) === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

function perlin3(p: Uint8Array, x: number, y: number, z: number, per: number) {
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const Z = Math.floor(z);
  const xf = x - X;
  const yf = y - Y;
  const zf = z - Z;
  const x0 = wrap(X, per);
  const x1 = wrap(X + 1, per);
  const y0 = wrap(Y, per);
  const y1 = wrap(Y + 1, per);
  const z0 = wrap(Z, per);
  const z1 = wrap(Z + 1, per);
  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);
  const H = (i: number, j: number, k: number) => p[p[p[i] + j] + k];
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(grad3(H(x0, y0, z0), xf, yf, zf), grad3(H(x1, y0, z0), xf - 1, yf, zf), u), l(grad3(H(x0, y1, z0), xf, yf - 1, zf), grad3(H(x1, y1, z0), xf - 1, yf - 1, zf), u), v),
    l(l(grad3(H(x0, y0, z1), xf, yf, zf - 1), grad3(H(x1, y0, z1), xf - 1, yf, zf - 1), u), l(grad3(H(x0, y1, z1), xf, yf - 1, zf - 1), grad3(H(x1, y1, z1), xf - 1, yf - 1, zf - 1), u), v),
    w,
  );
}

function worleyPoints(cells: number, seed: number) {
  const rnd = mulberry32(seed);
  const pts = new Float32Array(cells * cells * cells * 3);
  for (let i = 0; i < pts.length; i++) pts[i] = rnd();
  return pts;
}

function worley(pts: Float32Array, cells: number, x: number, y: number, z: number) {
  const cx = x * cells;
  const cy = y * cells;
  const cz = z * cells;
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const iz = Math.floor(cz);
  let best = 9;
  for (let dx = -1; dx <= 1; dx++) {
    const wx = wrap(ix + dx, cells);
    for (let dy = -1; dy <= 1; dy++) {
      const wy = wrap(iy + dy, cells);
      for (let dz = -1; dz <= 1; dz++) {
        const k = (wx + cells * (wy + cells * wrap(iz + dz, cells))) * 3;
        const px = ix + dx + pts[k] - cx;
        const py = iy + dy + pts[k + 1] - cy;
        const pz = iz + dz + pts[k + 2] - cz;
        const d = px * px + py * py + pz * pz;
        if (d < best) best = d;
      }
    }
  }
  return 1 - Math.min(1, Math.sqrt(best));
}

function stretch(src: Float32Array, out: Uint8Array, channel: number, lo: number, hi: number) {
  const sorted = Float32Array.from(src.filter((_, i) => i % 7 === 0)).sort();
  const a = sorted[Math.floor(sorted.length * lo)];
  const b = sorted[Math.floor(sorted.length * hi)];
  for (let i = 0; i < src.length; i++) out[i * 4 + channel] = clamp((src[i] - a) / (b - a), 0, 1) * 255;
}

export function makeCloudNoise(size = 64) {
  const p = permTable(1337);
  const w4 = worleyPoints(4, 11);
  const w8 = worleyPoints(8, 12);
  const w16 = worleyPoints(16, 13);
  const w2 = worleyPoints(2, 14);
  const total = size * size * size;
  const shape = new Float32Array(total);
  const low = new Float32Array(total);
  const detail = new Float32Array(total);
  let i = 0;
  for (let z = 0; z < size; z++) {
    const fz = (z + 0.5) / size;
    for (let y = 0; y < size; y++) {
      const fy = (y + 0.5) / size;
      for (let x = 0; x < size; x++) {
        const fx = (x + 0.5) / size;
        const pf =
          perlin3(p, fx * 4, fy * 4, fz * 4, 4) + 0.5 * perlin3(p, fx * 8, fy * 8, fz * 8, 8) + 0.25 * perlin3(p, fx * 16, fy * 16, fz * 16, 16);
        const a = worley(w4, 4, fx, fy, fz);
        const b = worley(w8, 8, fx, fy, fz);
        const c = worley(w16, 16, fx, fy, fz);
        const wf = a * 0.625 + b * 0.25 + c * 0.125;
        const perl = clamp(pf * 0.6 + 0.5, 0, 1);
        shape[i] = wf + perl * (1 - wf);
        low[i] = worley(w2, 2, fx, fy, fz) * 0.6 + a * 0.4;
        detail[i] = b * 0.55 + c * 0.45;
        i++;
      }
    }
  }
  const data = new Uint8Array(total * 4);
  stretch(shape, data, 0, 0.02, 0.985);
  stretch(low, data, 1, 0.02, 0.98);
  stretch(detail, data, 2, 0.02, 0.98);
  for (let k = 0; k < total; k++) data[k * 4 + 3] = 255;
  return data;
}

function valueFbm(size: number, basePeriod: number, octaves: number, seed: number, ridged = false) {
  const out = new Float32Array(size * size);
  let amp = 1;
  let per = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const rnd = mulberry32(seed + o * 101);
    const lat = new Float32Array(per * per);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * per;
      const iy = Math.floor(fy);
      const ty = fade(fy - iy);
      const r0 = iy * per;
      const r1 = ((iy + 1) % per) * per;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * per;
        const ix = Math.floor(fx);
        const tx = fade(fx - ix);
        const ix1 = (ix + 1) % per;
        const a = lat[r0 + ix] + (lat[r0 + ix1] - lat[r0 + ix]) * tx;
        const b = lat[r1 + ix] + (lat[r1 + ix1] - lat[r1 + ix]) * tx;
        let v = a + (b - a) * ty;
        if (ridged) v = 1 - Math.abs(v * 2 - 1);
        out[y * size + x] += v * amp;
      }
    }
    amp *= 0.55;
    per *= 2;
  }
  return out;
}

/** RGBA: two soft fbm layers, a ridged layer and a fine grain layer. */
export function makeNoise2D(size = 512) {
  const data = new Uint8Array(size * size * 4);
  stretch(valueFbm(size, 4, 6, 5), data, 0, 0.01, 0.99);
  stretch(valueFbm(size, 6, 6, 77), data, 1, 0.01, 0.99);
  stretch(valueFbm(size, 10, 5, 191, true), data, 2, 0.01, 0.99);
  stretch(valueFbm(size, 64, 3, 313), data, 3, 0.01, 0.99);
  return data;
}

export function makeWaterNormals(size = 256) {
  const h = valueFbm(size, 8, 5, 4242);
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[wrap(y, size) * size + wrap(x, size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 9;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 9;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = (-dx / l) * 127.5 + 127.5;
      data[i + 1] = (-dy / l) * 127.5 + 127.5;
      data[i + 2] = (1 / l) * 127.5 + 127.5;
      data[i + 3] = 255;
    }
  }
  return data;
}
