// Seamless quadtree streaming of terrain tiles generated in web workers.
import * as THREE from "three";
import TerrainWorker from "./worker?worker&inline";
import { buildStructures, type StructureMaterials } from "./structures";
import type { TileData, TileRequest } from "./tileGen";
import type { Vegetation } from "./vegetation";

const SIZES = [256, 512, 1024, 2048, 4096, 8192];
const RES = [56, 48, 48, 48, 48, 40];
const TOP = SIZES.length - 1;
const VIEW = 6400;

export interface NoiseTextures {
  noise2d: Uint8Array;
  water: Uint8Array;
  cloud: Uint8Array;
}

interface Tile {
  key: string;
  level: number;
  x0: number;
  z0: number;
  group: THREE.Group | null;
  geometries: THREE.BufferGeometry[];
  instanced: THREE.InstancedMesh[];
  grass: THREE.InstancedMesh | null;
  grassTotal: number;
  falls: THREE.Vector3[];
  lastUsed: number;
}

function buildIndex(res: number) {
  const n = res + 1;
  const idx: number[] = [];
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const edge = (e: number, t: number) => (e === 0 ? t : e === 1 ? res * n + t : e === 2 ? t * n : t * n + res);
  for (let e = 0; e < 4; e++) {
    for (let t = 0; t < res; t++) {
      const a = edge(e, t);
      const b = edge(e, t + 1);
      const a2 = n * n + e * n + t;
      const b2 = a2 + 1;
      idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2);
    }
  }
  return new Uint16Array(idx);
}

const COLORS = {
  maple: [0xd2301c, 0xf26a12, 0xf9a81c, 0xb11a26].map((c) => new THREE.Color(c)),
  broadleaf: [0x2e7d32, 0x43a047, 0x1b5e20, 0x66bb3a].map((c) => new THREE.Color(c)),
  bush: [0xc56a1c, 0x5e7f26, 0x2f7a26, 0x8a6a7a].map((c) => new THREE.Color(c)),
  rock: [0x9a8670, 0x6e7a68, 0x7d7880, 0xc9ceda, 0x4a5a48, 0xb06a42, 0xa8bccb].map((c) => new THREE.Color(c)),
  grass: [0xf4bd34, 0x86a83a, 0xe08a22, 0xb9a24e, 0x3f9e2e, 0xd9b96a, 0xd8dcd2].map((c) => new THREE.Color(c)),
  pine: [0xd9e8d0, 0xffffff].map((c) => new THREE.Color(c)),
  palm: [0x4caf50, 0x9ccc65].map((c) => new THREE.Color(c)),
  cactus: [0x2e8b57].map((c) => new THREE.Color(c)),
  deadTree: [0x9a8d7a, 0xa8b0b8].map((c) => new THREE.Color(c)),
  iceShard: [0xbfe3ff].map((c) => new THREE.Color(c)),
};

export class TerrainStreamer {
  readonly group = new THREE.Group();
  private tiles = new Map<string, Tile>();
  private inFlight = new Map<string, number>(); // key -> worker
  private workers: { w: Worker; load: number }[] = [];
  private queue: TileData[] = [];
  private visible: Tile[] = [];
  private wanted = new Map<string, { req: TileRequest; pri: number }>();
  private indexCache = new Map<number, Uint16Array>();
  private frame = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private col = new THREE.Color();
  private texturesResolve: ((t: NoiseTextures) => void) | null = null;
  splitFactor = 1.15;
  grassDensity = 1;
  viewDistance = VIEW;
  missing = 0;
  total = 1;
  ready = 0;

  private terrainMat!: THREE.Material;
  private veg!: Vegetation;
  private structMats!: StructureMaterials;

  constructor() {
    const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < count; i++) {
      const w = new TerrainWorker();
      const entry = { w, load: 0 };
      w.onmessage = (e) => this.onMessage(entry, e.data);
      w.onerror = (e) => console.error("Terrain worker error", e.message);
      this.workers.push(entry);
    }
  }

  requestTextures() {
    return new Promise<NoiseTextures>((resolve) => {
      this.texturesResolve = resolve;
      this.workers[this.workers.length - 1].w.postMessage({ type: "textures" });
    });
  }

  init(terrainMat: THREE.Material, veg: Vegetation, structMats: StructureMaterials) {
    this.terrainMat = terrainMat;
    this.veg = veg;
    this.structMats = structMats;
  }

  private onMessage(entry: { w: Worker; load: number }, data: TileData | ({ type: "textures" } & NoiseTextures)) {
    if (data.type === "textures") {
      this.texturesResolve?.(data);
      return;
    }
    entry.load--;
    this.queue.push(data);
  }

  private key(level: number, ix: number, iz: number) {
    return `${level}:${ix}:${iz}`;
  }

  private covered(level: number, ix: number, iz: number): boolean {
    if (this.tiles.has(this.key(level, ix, iz))) return true;
    if (level === 0) return false;
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) if (!this.covered(level - 1, ix * 2 + a, iz * 2 + b)) return false;
    return true;
  }

  private show(t: Tile) {
    t.group!.visible = true;
    t.lastUsed = this.frame;
    this.visible.push(t);
  }

  private showCovered(level: number, ix: number, iz: number) {
    const t = this.tiles.get(this.key(level, ix, iz));
    if (t) {
      this.show(t);
      return;
    }
    if (level === 0) return;
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) this.showCovered(level - 1, ix * 2 + a, iz * 2 + b);
  }

  private request(level: number, ix: number, iz: number, pri: number) {
    const key = this.key(level, ix, iz);
    if (this.tiles.has(key) || this.inFlight.has(key)) return;
    const size = SIZES[level];
    this.wanted.set(key, { req: { type: "tile", key, level, x0: ix * size, z0: iz * size, size, res: RES[level] }, pri });
  }

  private visit(level: number, ix: number, iz: number, cam: THREE.Vector3) {
    const size = SIZES[level];
    const x0 = ix * size;
    const z0 = iz * size;
    const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + size));
    const dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + size));
    const dy = Math.max(0, cam.y - 180);
    const d = Math.sqrt(dx * dx + dz * dz + dy * dy);
    const key = this.key(level, ix, iz);
    const self = this.tiles.get(key);
    const split = level > 0 && d < size * this.splitFactor;
    this.total++;

    if (split) {
      let all = true;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) if (!this.covered(level - 1, ix * 2 + a, iz * 2 + b)) all = false;
      if (all) {
        this.ready++;
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) this.visit(level - 1, ix * 2 + a, iz * 2 + b, cam);
        return;
      }
      for (let a = 0; a < 2; a++) {
        for (let b = 0; b < 2; b++) {
          const cx = (ix * 2 + a) * SIZES[level - 1];
          const cz = (iz * 2 + b) * SIZES[level - 1];
          const cs = SIZES[level - 1];
          const cd = Math.hypot(Math.max(cx - cam.x, 0, cam.x - cx - cs), Math.max(cz - cam.z, 0, cam.z - cz - cs));
          if (!this.covered(level - 1, ix * 2 + a, iz * 2 + b)) this.request(level - 1, ix * 2 + a, iz * 2 + b, cd + 200);
        }
      }
      if (self) {
        this.ready++;
        this.show(self);
      } else {
        this.request(level, ix, iz, d - 400);
        this.showCovered(level, ix, iz);
      }
      return;
    }

    if (self) {
      this.ready++;
      this.show(self);
    } else {
      const cov = this.covered(level, ix, iz);
      if (cov) this.ready++;
      this.request(level, ix, iz, cov ? d + 1500 : d - 600);
      if (cov) this.showCovered(level, ix, iz);
    }
  }

  update(cam: THREE.Vector3) {
    this.frame++;
    for (const t of this.visible) if (t.group) t.group.visible = false;
    this.visible.length = 0;
    this.wanted.clear();
    this.total = 0;
    this.ready = 0;

    const R = this.viewDistance;
    const S = SIZES[TOP];
    for (let ix = Math.floor((cam.x - R) / S); ix <= Math.floor((cam.x + R) / S); ix++) {
      for (let iz = Math.floor((cam.z - R) / S); iz <= Math.floor((cam.z + R) / S); iz++) this.visit(TOP, ix, iz, cam);
    }
    this.missing = this.wanted.size;

    // dispatch the most urgent tiles to idle workers
    if (this.wanted.size) {
      const order = [...this.wanted.values()].sort((a, b) => a.pri - b.pri);
      let k = 0;
      for (let round = 1; round <= 2 && k < order.length; round++) {
        for (const worker of this.workers) {
          if (worker.load >= round || k >= order.length) continue;
          const { req } = order[k++];
          this.inFlight.set(req.key, 1);
          worker.load++;
          worker.w.postMessage(req);
        }
      }
    }

    // integrate finished tiles with a small per-frame budget
    const start = performance.now();
    while (this.queue.length && performance.now() - start < 7) {
      const data = this.queue.shift()!;
      this.inFlight.delete(data.key);
      if (!this.tiles.has(data.key)) this.build(data);
    }

    if (this.frame % 60 === 0) this.evict();

    for (const t of this.visible) {
      if (t.grass) {
        const size = SIZES[t.level];
        const dx = Math.max(t.x0 - cam.x, 0, cam.x - t.x0 - size);
        const dz = Math.max(t.z0 - cam.z, 0, cam.z - t.z0 - size);
        t.grass.visible = dx * dx + dz * dz < 250 * 250 && cam.y < 260;
        t.grass.count = Math.floor(t.grassTotal * this.grassDensity);
      }
    }
  }

  /** Fraction of the tiles around the camera that exist at their final detail. */
  loadProgress(cam: THREE.Vector3) {
    let have = 0;
    let want = 0;
    const walk = (level: number, ix: number, iz: number) => {
      const size = SIZES[level];
      const dx = Math.max(ix * size - cam.x, 0, cam.x - (ix + 1) * size);
      const dz = Math.max(iz * size - cam.z, 0, cam.z - (iz + 1) * size);
      const d = Math.hypot(dx, dz);
      if (d > 1200) return;
      if (level > 0 && d < size * this.splitFactor) {
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) walk(level - 1, ix * 2 + a, iz * 2 + b);
        return;
      }
      want++;
      if (this.tiles.has(this.key(level, ix, iz))) have++;
    };
    const S = SIZES[TOP];
    for (let ix = Math.floor((cam.x - 1200) / S); ix <= Math.floor((cam.x + 1200) / S); ix++)
      for (let iz = Math.floor((cam.z - 1200) / S); iz <= Math.floor((cam.z + 1200) / S); iz++) walk(TOP, ix, iz);
    return want ? have / want : 0;
  }

  /** Positions of visible waterfall bases (for ambient audio). */
  nearestWaterfall(p: THREE.Vector3) {
    let best = Infinity;
    for (const t of this.visible) for (const f of t.falls) best = Math.min(best, f.distanceTo(p));
    return best;
  }

  private instanced(
    t: Tile,
    data: Float32Array,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    color: (type: number, i: number) => THREE.Color | null,
    castShadow: boolean,
    scaleY = 1,
  ) {
    const count = data.length / 6;
    if (!count) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      this.p.set(data[o], data[o + 1], data[o + 2]);
      this.q.setFromAxisAngle(this.up, data[o + 4]);
      const sc = data[o + 3];
      this.s.set(sc, sc * scaleY * (0.9 + ((i * 37) % 11) / 50), sc);
      this.m.compose(this.p, this.q, this.s);
      mesh.setMatrixAt(i, this.m);
      const c = color(data[o + 5], i);
      if (c) mesh.setColorAt(i, c);
    }
    mesh.castShadow = castShadow;
    mesh.receiveShadow = false;
    mesh.computeBoundingSphere();
    t.group!.add(mesh);
    t.instanced.push(mesh);
    return mesh;
  }

  private build(d: TileData) {
    let index = this.indexCache.get(d.res);
    if (!index) {
      index = buildIndex(d.res);
      this.indexCache.set(d.res, index);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(d.positions, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(d.normals, 3));
    geo.setAttribute("aBiome", new THREE.BufferAttribute(d.biome, 4));
    geo.setAttribute("aBiome2", new THREE.BufferAttribute(d.biome2, 4));
    geo.setAttribute("aLight", new THREE.BufferAttribute(d.light, 3));
    geo.setIndex(new THREE.BufferAttribute(index.slice(), 1));
    geo.computeBoundingSphere();

    const t: Tile = {
      key: d.key,
      level: d.level,
      x0: d.x0,
      z0: d.z0,
      group: new THREE.Group(),
      geometries: [geo],
      instanced: [],
      grass: null,
      grassTotal: 0,
      falls: [],
      lastUsed: this.frame,
    };
    const group = t.group!;
    group.position.set(d.x0, 0, d.z0);
    group.visible = false;
    const terrain = new THREE.Mesh(geo, this.terrainMat);
    terrain.receiveShadow = d.level <= 1;
    group.add(terrain);

    const v = this.veg;
    const near = d.level === 0;
    const jitter = (c: THREE.Color, i: number) => this.col.copy(c).multiplyScalar(0.86 + ((i * 7919) % 100) / 350);
    if (near) {
      this.instanced(t, d.maple, v.mapleFoliage, v.foliageMat, (type, i) => jitter(COLORS.maple[type], i), true);
      this.instanced(t, d.maple, v.mapleTrunk, v.woodMat, () => null, true);
    } else {
      this.instanced(t, d.maple, v.mapleLow, v.solidMat, (type, i) => jitter(COLORS.maple[type], i), false);
    }
    this.instanced(t, d.pine, v.pine, v.solidMat, (type, i) => jitter(COLORS.pine[type], i), near, 1.1);
    this.instanced(t, d.snowPine, v.snowPine, v.solidMat, (_t, i) => jitter(COLORS.pine[1], i), near, 1.1);
    if (near) {
      this.instanced(t, d.broadleaf, v.mapleFoliage, v.foliageMat, (type, i) => jitter(COLORS.broadleaf[type & 3], i), true);
      this.instanced(t, d.broadleaf, v.mapleTrunk, v.woodMat, () => null, true);
    } else {
      this.instanced(t, d.broadleaf, v.mapleLow, v.solidMat, (type, i) => jitter(COLORS.broadleaf[type & 3], i), false);
    }
    this.instanced(t, d.palm, v.palm, v.solidMat, (type, i) => jitter(COLORS.palm[type & 1], i), near);
    this.instanced(t, d.cactus, v.cactus, v.solidMat, (type, i) => jitter(COLORS.cactus[type & 1], i), near);
    this.instanced(t, d.deadTree, v.deadTree, v.solidMat, (type, i) => jitter(COLORS.deadTree[type & 1], i), near);
    this.instanced(t, d.iceShard, v.iceShard, v.solidMat, (type, i) => jitter(COLORS.iceShard[type & 1], i), near);
    const bushes = this.instanced(t, d.bush, v.bush, v.foliageMat, (type, i) => jitter(COLORS.bush[type & 3], i), false);
    bushes?.layers.set(1);
    this.instanced(t, d.rock, v.rock, v.rockMat, (type, i) => jitter(COLORS.rock[type & 6], i), near);
    const grass = this.instanced(t, d.grass, v.grass, v.grassMat, (type, i) => jitter(COLORS.grass[type & 6], i), false);
    if (grass) {
      grass.layers.set(1);
      grass.receiveShadow = true;
      t.grass = grass;
      t.grassTotal = grass.count;
    }

    if (d.structures.length) {
      const built = buildStructures(d.structures, d.x0, d.z0, this.structMats);
      for (const o of built.objects) group.add(o);
      t.geometries.push(...built.geometries);
      t.falls = built.fallSounds;
    }

    group.updateMatrixWorld(true);
    this.group.add(group);
    this.tiles.set(d.key, t);
  }

  private dispose(t: Tile) {
    this.group.remove(t.group!);
    for (const g of t.geometries) g.dispose();
    for (const m of t.instanced) m.dispose();
    t.group = null;
    this.tiles.delete(t.key);
  }

  private evict() {
    const LIMIT = 330;
    if (this.tiles.size <= LIMIT) return;
    const old = [...this.tiles.values()].filter((t) => !t.group!.visible).sort((a, b) => a.lastUsed - b.lastUsed);
    for (let i = 0; i < old.length && this.tiles.size > LIMIT; i++) this.dispose(old[i]);
  }

  destroy() {
    for (const w of this.workers) w.w.terminate();
    for (const t of [...this.tiles.values()]) this.dispose(t);
  }
}
