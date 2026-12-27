// Floating sky isles — grassy discs on craggy rock cones, drifting above
// the island at reachable heights. Their flat tops are registered as
// landing ground (see islandGroundAt, consumed by the flight model), and
// a thermal column beneath each one carries riders up to reach them.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32 } from "./noise";
import { heightAt } from "./world";

export interface IslandDef {
  x: number;
  z: number;
  r: number;
  y: number; // top (landing) height
  seed: number;
}

export const ISLANDS: IslandDef[] = [
  { x: 300, z: -2600, r: 68, y: 255, seed: 67 },
  { x: 1900, z: -900, r: 95, y: 335, seed: 23 },
  { x: -1500, z: -2100, r: 150, y: 435, seed: 11 },
  { x: 2600, z: 1700, r: 92, y: 525, seed: 53 },
  { x: -2300, z: 1200, r: 180, y: 615, seed: 7 },
  { x: 800, z: 2300, r: 115, y: 765, seed: 31 },
  { x: -500, z: 200, r: 78, y: 905, seed: 41 },
];

/** Landing height of the floating isles at (x,z), or -Infinity over none. */
export function islandGroundAt(x: number, z: number): number {
  let best = -Infinity;
  for (const isl of ISLANDS) {
    const dx = x - isl.x;
    const dz = z - isl.z;
    const rr = isl.r * 0.98;
    if (dx * dx + dz * dz < rr * rr && isl.y > best) best = isl.y;
  }
  return best;
}

/** If (x,y,z) is inside an isle's rock cone, returns the pushed-out
 *  position just outside the cone surface; otherwise null. */
export function islandConePush(x: number, y: number, z: number): { x: number; z: number } | null {
  for (const isl of ISLANDS) {
    const dx = x - isl.x;
    const dz = z - isl.z;
    if (dx * dx + dz * dz > isl.r * isl.r * 1.21) continue;
    const depth = Math.max(55, Math.min(280, (isl.y - Math.max(heightAt(isl.x, isl.z), 0)) * 0.82));
    const tipY = isl.y - depth + 1.5;
    if (y < tipY + 2 || y > isl.y - 2) continue;
    const rim = isl.r * 0.98 * Math.min(1, Math.max(0, (y - tipY) / depth));
    const d = Math.hypot(dx, dz);
    if (rim < 0.5 || d >= rim * 0.97) continue;
    const ang = d > 0.01 ? Math.atan2(dz, dx) : 0;
    const out = rim * 1.03 + 0.5;
    return { x: isl.x + Math.cos(ang) * out, z: isl.z + Math.sin(ang) * out };
  }
  return null;
}

export interface UpdraftDef {
  x: number;
  z: number;
  r: number;
  baseY: number;
  topY: number;
}

export const UPDRAFTS: UpdraftDef[] = ISLANDS.map((isl) => ({
  x: isl.x,
  z: isl.z,
  r: Math.max(36, isl.r * 0.42),
  baseY: Math.max(heightAt(isl.x, isl.z), 0) + 8,
  topY: isl.y + 55,
}));

/** Upward lift (m/s) from a thermal column at (x,y,z); 0 outside them all. */
export function updraftLiftAt(x: number, y: number, z: number): number {
  let best = 0;
  for (const u of UPDRAFTS) {
    if (y < u.baseY - 14 || y > u.topY) continue;
    const dx = x - u.x;
    const dz = z - u.z;
    const d = Math.hypot(dx, dz);
    if (d >= u.r) continue;
    const core = 1 - (d / u.r) * 0.55;
    const fadeTop = Math.min(1, Math.max(0, (u.topY - y) / 130));
    const fadeBase = Math.min(1, Math.max(0, (y - (u.baseY - 14)) / 40));
    const lift = 17 * core * Math.min(fadeTop, fadeBase);
    if (lift > best) best = lift;
  }
  return best;
}

// --------------------------------------------------------------------- meshes

function paint(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return geo;
}

function pineGeometry(): THREE.BufferGeometry {
  const trunk = paint(new THREE.CylinderGeometry(0.32, 0.52, 2.6, 6).translate(0, 1.3, 0), "#6b4a2f");
  const c1 = paint(new THREE.ConeGeometry(2.1, 3.8, 8).translate(0, 4.1, 0), "#35673c");
  const c2 = paint(new THREE.ConeGeometry(1.4, 2.9, 8).translate(0, 6.3, 0), "#3e7a45");
  return mergeGeometries([trunk, c1, c2])!;
}

export interface IslandWorld {
  group: THREE.Group;
  update: (t: number) => void;
}

export function createIslandWorld(): IslandWorld {
  const group = new THREE.Group();
  const grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  const pineMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const rockScatterMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: "#7dd3fc",
    emissive: "#1d5f9e",
    emissiveIntensity: 0.5,
    roughness: 0.25,
    flatShading: true,
  });

  const pineMats: THREE.Matrix4[] = [];
  const pineTints: THREE.Color[] = [];
  const rockMats: THREE.Matrix4[] = [];
  const rockTints: THREE.Color[] = [];
  const crystalMats: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (const isl of ISLANDS) {
    const rnd = mulberry32(isl.seed * 7919 + 13);
    const groundBelow = Math.max(heightAt(isl.x, isl.z), 0);
    const depth = Math.max(55, Math.min(280, (isl.y - groundBelow) * 0.82));

    // grassy top disc (jittered rim, flat-ish middle)
    const discGeo = new THREE.CircleGeometry(isl.r, 44);
    {
      const pos = discGeo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const cA = new THREE.Color("#5d8a3c");
      const cB = new THREE.Color("#87a84b");
      const cC = new THREE.Color("#b3a35e");
      const tmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const rr = Math.hypot(vx, vy);
        if (i > 0) {
          const j = 1 + (rnd() - 0.5) * 0.045;
          pos.setX(i, vx * j);
          pos.setY(i, vy * j);
          pos.setZ(i, (rnd() - 0.5) * 2.6 * Math.min(1, rr / isl.r));
        }
        tmp.copy(cA).lerp(cB, rnd());
        if (rnd() < 0.12) tmp.lerp(cC, 0.5);
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }
      discGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    discGeo.rotateX(-Math.PI / 2);
    discGeo.computeVertexNormals();
    const disc = new THREE.Mesh(discGeo, grassMat);
    disc.position.set(isl.x, isl.y, isl.z);
    disc.receiveShadow = true;
    group.add(disc);

    // craggy rock cone underneath, darker toward the tip
    const coneGeo = new THREE.ConeGeometry(isl.r * 0.98, depth, 30, 2, true); // openEnded: no cap over the grass
    {
      const pos = coneGeo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const top = new THREE.Color("#8a7a68");
      const tip = new THREE.Color("#574b3f");
      const tmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const k = 1 + (rnd() - 0.5) * 0.13;
        pos.setX(i, vx * k);
        pos.setZ(i, vz * k);
        const f = THREE.MathUtils.clamp((vy + depth / 2) / depth, 0, 1);
        tmp.copy(tip).lerp(top, f * f);
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }
      coneGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    coneGeo.rotateX(Math.PI); // wide rim up, point down
    const cone = new THREE.Mesh(coneGeo, rockMat);
    cone.position.set(isl.x, isl.y - depth / 2 + 1.5, isl.z);
    cone.castShadow = true;
    group.add(cone);

    // scatter decor transforms (instanced below)
    const treeCount = Math.round(isl.r / 16);
    for (let i = 0; i < treeCount; i++) {
      const a = rnd() * Math.PI * 2;
      const rad = isl.r * (0.2 + rnd() * 0.55);
      dummy.position.set(isl.x + Math.cos(a) * rad, isl.y - 0.7, isl.z + Math.sin(a) * rad);
      dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
      const s = 0.85 + rnd() * 0.9;
      dummy.scale.set(s, s * (0.9 + rnd() * 0.35), s);
      dummy.updateMatrix();
      pineMats.push(dummy.matrix.clone());
      pineTints.push(new THREE.Color().setHSL(0.32 + rnd() * 0.05, 0.4, 0.42 + rnd() * 0.22));
    }
    const rockCount = 3 + Math.floor(rnd() * 4);
    for (let i = 0; i < rockCount; i++) {
      const a = rnd() * Math.PI * 2;
      const rad = isl.r * (0.72 + rnd() * 0.26);
      dummy.position.set(isl.x + Math.cos(a) * rad, isl.y + 0.4, isl.z + Math.sin(a) * rad);
      dummy.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      const s = 1.6 + rnd() * 3.4;
      dummy.scale.set(s, s * 0.7, s * (0.7 + rnd() * 0.5));
      dummy.updateMatrix();
      rockMats.push(dummy.matrix.clone());
      rockTints.push(new THREE.Color().setHSL(0.08, 0.12 + rnd() * 0.1, 0.32 + rnd() * 0.2));
    }
    const crystals = isl.r > 130 ? 2 : 1;
    for (let i = 0; i < crystals; i++) {
      const a = rnd() * Math.PI * 2;
      const rad = isl.r * (0.25 + rnd() * 0.4);
      dummy.position.set(isl.x + Math.cos(a) * rad, isl.y + 1.2, isl.z + Math.sin(a) * rad);
      dummy.rotation.set((rnd() - 0.5) * 0.35, rnd() * Math.PI, (rnd() - 0.5) * 0.35);
      dummy.scale.set(0.9, 2.2 + rnd() * 1.8, 0.9);
      dummy.updateMatrix();
      crystalMats.push(dummy.matrix.clone());
    }
  }

  const pines = new THREE.InstancedMesh(pineGeometry(), pineMat, pineMats.length);
  pineMats.forEach((m, i) => {
    pines.setMatrixAt(i, m);
    pines.setColorAt(i, pineTints[i]);
  });
  pines.castShadow = true;
  group.add(pines);

  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), rockScatterMat, rockMats.length);
  rockMats.forEach((m, i) => {
    rocks.setMatrixAt(i, m);
    rocks.setColorAt(i, rockTints[i]);
  });
  rocks.castShadow = true;
  group.add(rocks);

  const crystalsMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), crystalMat, crystalMats.length);
  crystalMats.forEach((m, i) => crystalsMesh.setMatrixAt(i, m));
  crystalsMesh.castShadow = true;
  group.add(crystalsMesh);

  // thermal columns: translucent shafts + rising sparkles
  interface ColumnFx {
    def: UpdraftDef;
    geo: THREE.BufferGeometry;
    seeds: Float32Array; // angle, radFrac, yFrac per point
    count: number;
  }
  const columns: ColumnFx[] = [];
  const shaftMatOuter = new THREE.MeshBasicMaterial({
    color: "#bfe3ff",
    transparent: true,
    opacity: 0.05,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shaftMatInner = new THREE.MeshBasicMaterial({
    color: "#e6f5ff",
    transparent: true,
    opacity: 0.085,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const sparkMat = new THREE.PointsMaterial({
    color: "#dff2ff",
    size: 2.4,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
  for (const u of UPDRAFTS) {
    const h = u.topY - u.baseY;
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(u.r, u.r * 1.25, h, 18, 1, true), shaftMatOuter);
    outer.position.set(u.x, u.baseY + h / 2, u.z);
    outer.renderOrder = 8;
    group.add(outer);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(u.r * 0.55, u.r * 0.7, h, 14, 1, true), shaftMatInner);
    inner.position.copy(outer.position);
    inner.renderOrder = 8;
    group.add(inner);

    const count = 150;
    const seeds = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);
    const rnd = mulberry32(Math.round(u.x * 3 + u.z * 7) >>> 0);
    for (let i = 0; i < count; i++) {
      seeds[i * 3] = rnd() * Math.PI * 2;
      seeds[i * 3 + 1] = Math.sqrt(rnd()) * 0.85;
      seeds[i * 3 + 2] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    const pts = new THREE.Points(geo, sparkMat);
    pts.frustumCulled = false;
    pts.renderOrder = 9;
    group.add(pts);
    columns.push({ def: u, geo, seeds, count });
  }

  const update = (t: number) => {
    for (const c of columns) {
      const pos = c.geo.attributes.position as THREE.BufferAttribute;
      const h = c.def.topY - c.def.baseY;
      for (let i = 0; i < c.count; i++) {
        const ang = c.seeds[i * 3] + t * (0.55 - c.seeds[i * 3 + 1] * 0.2);
        const rad = c.seeds[i * 3 + 1] * c.def.r;
        const y = c.def.baseY + ((c.seeds[i * 3 + 2] * h + t * 10) % h);
        pos.setXYZ(i, c.def.x + Math.cos(ang) * rad, y, c.def.z + Math.sin(ang) * rad);
      }
      pos.needsUpdate = true;
    }
  };
  update(0);

  return { group, update };
}
