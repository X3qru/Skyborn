// Procedural landmarks, merged per tile into as few draw calls as possible.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paint } from "./vegetation";
import type { Structure } from "./tileGen";
import { heightAt } from "./world";

export interface LanternDef {
  x: number;
  y: number;
  z: number; // attach point (world)
  s: number;
}
export interface GateDef {
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  yMin: number;
  yMax: number;
  first: number; // index range into the tile's lantern list
  count: number;
}

const RED = 0xc4321c;
const DARK_RED = 0x7d1f14;
const BLACK = 0x1d1512;
const GOLD = 0xf2b53a;
const STONE = 0x6e6a66;
const WOOD = 0x6b4128;
const PLASTER = 0xf1e3c6;
const ROOF_TEAL = 0x23474a;
const THATCH = 0xb98a35;
const TILE_RED = 0x8a2f1f;

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

class Batch {
  solid: THREE.BufferGeometry[] = [];
  glow: THREE.BufferGeometry[] = [];
  base = new THREE.Matrix4();

  at(x: number, y: number, z: number, yaw = 0, s = 1) {
    this.base.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(s, s, s));
  }

  add(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, ry = 0, rz = 0, rx = 0, glow = false, shade?: (y: number) => number) {
    const g = paint(geo, color, shade);
    Q.setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ"));
    M.compose(new THREE.Vector3(x, y, z), Q, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(M);
    g.applyMatrix4(this.base);
    (glow ? this.glow : this.solid).push(g);
  }
}

const box = (w: number, h: number, d: number, sw = 1) => new THREE.BoxGeometry(w, h, d, sw, 1, 1);
const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);

function curvedBeam(w: number, h: number, d: number, lift: number) {
  const g = box(w, h, d, 24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = Math.abs(p.getX(i)) / (w / 2);
    p.setY(i, p.getY(i) + lift * k * k * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Square pagoda roof with concave slopes and upturned corners. */
function roof(size: number, height: number, lift: number) {
  const g = new THREE.PlaneGeometry(size, size, 14, 14);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const half = size / 2;
  for (let i = 0; i < p.count; i++) {
    const u = Math.abs(p.getX(i)) / half;
    const v = Math.abs(p.getZ(i)) / half;
    const m = Math.max(u, v);
    const k = m > 1e-4 ? Math.min(u, v) / m : 0;
    p.setY(i, height * Math.pow(Math.max(0, 1 - m), 1.7) + lift * Math.pow(m, 5) * (0.2 + Math.pow(k, 4)));
  }
  g.computeVertexNormals();
  return g;
}

/** Curved gable roof spanning x, sloping along z. */
function gable(w: number, d: number, rise: number) {
  const cols = 2;
  const rows = 10;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = (j / rows) * 2 - 1;
    const z = (t * d) / 2;
    const y = rise * Math.pow(Math.max(0, 1 - Math.abs(t)), 1.3) + 0.35 * Math.pow(Math.abs(t), 6);
    for (let i = 0; i <= cols; i++) {
      pos.push((i / cols - 0.5) * w, y, z);
      uv.push(i / cols, j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + cols + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  const g = new THREE.BufferGeometry().setFromPoints([a, b, c]);
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  g.computeVertexNormals();
  return g;
}

/** Sagging rope between two points; returns the sample points too. */
function rope(batch: Batch, a: THREE.Vector3, b: THREE.Vector3, sag: number, radius: number) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  batch.add(new THREE.TubeGeometry(curve, 24, radius, 5), 0x2a1a10);
  return curve;
}

function torii(b: Batch, s: Extract<Structure, { t: "gate" }>, ox: number, oz: number, lanterns: LanternDef[], gates: GateDef[]) {
  const W = s.width;
  const top = s.top;
  const h = top - s.base;
  const k = W / 36;
  b.at(s.x - ox, 0, s.z - oz, s.yaw);
  for (const side of [-1, 1]) {
    const x = (side * W) / 2;
    b.add(cyl(1.05 * k, 1.35 * k, h, 14), RED, x, s.base + h / 2, 0);
    b.add(cyl(1.75 * k, 2.0 * k, 2.6, 12), STONE, x, s.base + 1.3, 0);
    b.add(cyl(1.45 * k, 1.45 * k, 1.1, 12), BLACK, x, s.base + 3.1, 0);
    b.add(box(0.7, 1.3, 3.2 * k), DARK_RED, x * 1.02, top - 6.2 * k, 0);
  }
  b.add(curvedBeam(W * 1.4, 1.5 * k, 2.6 * k, 2.6 * k), RED, 0, top + 0.6 * k, 0);
  b.add(curvedBeam(W * 1.46, 0.7 * k, 3.1 * k, 2.9 * k), BLACK, 0, top + 1.7 * k, 0);
  b.add(curvedBeam(W * 1.26, 1.1 * k, 2.0 * k, 1.8 * k), RED, 0, top - 1.0 * k, 0);
  b.add(box(W * 1.14, 1.25 * k, 1.4 * k), RED, 0, top - 6.2 * k, 0);
  b.add(box(1.2 * k, 4.0 * k, 1.1), RED, 0, top - 3.6 * k, 0);
  b.add(box(4.2 * k, 3.4 * k, 1.5), BLACK, 0, top - 3.6 * k, 0);
  b.add(box(3.6 * k, 2.8 * k, 1.66), GOLD, 0, top - 3.6 * k, 0);
  b.add(box(3.0 * k, 2.2 * k, 1.76), DARK_RED, 0, top - 3.6 * k, 0);

  const sy = top - 8.2 * k;
  const curve = rope(b, new THREE.Vector3(-W / 2 + 1, sy, 0), new THREE.Vector3(W / 2 - 1, sy, 0), 2.4 * k, 0.1);
  const first = lanterns.length;
  const c = Math.cos(s.yaw);
  const sn = Math.sin(s.yaw);
  const n = s.lanterns;
  for (let i = 0; i < n; i++) {
    const p = curve.getPoint((i + 1) / (n + 1));
    lanterns.push({ x: s.x + p.x * c, y: p.y, z: s.z - p.x * sn, s: k * (i === (n - 1) / 2 ? 1.35 : 1) });
  }
  gates.push({ x: s.x, z: s.z, yaw: s.yaw, halfW: W / 2, yMin: s.base, yMax: top + 2, first, count: lanterns.length - first });
}

function pagoda(b: Batch, s: Extract<Structure, { t: "pagoda" }>, ox: number, oz: number) {
  b.at(s.x - ox, s.y, s.z - oz, s.yaw, s.s);
  b.add(box(27, 5, 27), STONE, 0, -0.5, 0, 0, 0, 0, false, (y) => (y > 0 ? 1.05 : 0.8));
  b.add(box(22, 1.6, 22), 0x88827a, 0, 2.8, 0);
  b.add(box(7, 1, 5), STONE, 0, 1.6, 14);
  let y = 3.6;
  for (let i = 0; i < 5; i++) {
    const w = 14.5 - i * 1.9;
    const h = 5.6 - i * 0.3;
    b.add(box(w, h, w), PLASTER, 0, y + h / 2, 0);
    for (const px of [-1, -0.34, 0.34, 1]) {
      for (const pz of [-1, 1]) {
        b.add(cyl(0.34, 0.34, h, 8), RED, (px * w) / 2, y + h / 2, (pz * w) / 2);
        if (Math.abs(px) < 1) b.add(cyl(0.34, 0.34, h, 8), RED, (pz * w) / 2, y + h / 2, (px * w) / 2);
      }
    }
    b.add(box(w + 1, 0.55, w + 1), RED, 0, y + h - 0.3, 0);
    b.add(box(w + 1, 0.45, w + 1), DARK_RED, 0, y + 0.25, 0);
    for (let f = 0; f < 4; f++) {
      const a = (f * Math.PI) / 2;
      const dx = Math.sin(a) * (w / 2 + 0.08);
      const dz = Math.cos(a) * (w / 2 + 0.08);
      b.add(box(w * 0.22, h * 0.52, 0.12), 0xffc46b, dx, y + h * 0.46, dz, a, 0, 0, true);
      b.add(box(w * 0.22 + 0.5, 0.3, 0.3), DARK_RED, dx, y + h * 0.75, dz, a);
      b.add(box(0.14, h * 0.52, 0.2), DARK_RED, dx * 1.01, y + h * 0.46, dz * 1.01, a);
      if (i > 0) b.add(box(w + 2.6, 0.22, 0.22), RED, Math.sin(a) * (w / 2 + 1.2), y + 1.5, Math.cos(a) * (w / 2 + 1.2), a);
    }
    if (i > 0) b.add(box(w + 2.6, 0.3, w + 2.6), WOOD, 0, y + 0.1, 0);
    const rs = w + 8.5;
    b.add(roof(rs, 3.4, 2.0), ROOF_TEAL, 0, y + h, 0);
    b.add(roof(rs - 0.4, 3.0, 1.95), DARK_RED, 0, y + h - 0.12, 0);
    for (const cx of [-1, 1])
      for (const cz of [-1, 1]) {
        b.add(new THREE.ConeGeometry(0.35, 1.3, 6), GOLD, (cx * rs) / 2, y + h + 2.75, (cz * rs) / 2);
        b.add(box(0.5, 0.9, 0.5), 0xffb347, (cx * rs) / 2.08, y + h + 1.3, (cz * rs) / 2.08, 0, 0, 0, true);
      }
    y += h + 2.3;
  }
  b.add(box(2.4, 1.4, 2.4), GOLD, 0, y + 1, 0);
  b.add(cyl(0.22, 0.32, 9, 8), GOLD, 0, y + 6, 0);
  for (let r = 0; r < 6; r++) {
    const ring = new THREE.TorusGeometry(1.3 - r * 0.14, 0.18, 6, 16);
    ring.rotateX(Math.PI / 2);
    b.add(ring, GOLD, 0, y + 3.4 + r * 0.9, 0);
  }
  b.add(new THREE.SphereGeometry(0.6, 10, 8), GOLD, 0, y + 10.8, 0);
}

function hut(b: Batch, s: Extract<Structure, { t: "hut" }>, ox: number, oz: number) {
  b.at(s.x - ox, s.y, s.z - oz, s.yaw, s.s);
  b.add(box(10, 2.4, 8.2), STONE, 0, 0, 0);
  b.add(box(8.4, 4.2, 6.6), WOOD, 0, 3.3, 0, 0, 0, 0, false, (y) => (y > 0 ? 1.12 : 0.85));
  for (const x of [-4.2, -1.4, 1.4, 4.2]) for (const z of [-3.3, 3.3]) b.add(box(0.36, 4.3, 0.36), 0x3b2417, x, 3.3, z);
  b.add(box(1.8, 3, 0.2), 0x2c1a10, 0, 2.7, 3.36);
  b.add(box(1.5, 1.2, 0.2), 0xffbe5c, -2.8, 3.6, 3.36, 0, 0, 0, true);
  b.add(box(1.5, 1.2, 0.2), 0xffbe5c, 2.8, 3.6, 3.36, 0, 0, 0, true);
  b.add(box(0.2, 1.2, 1.5), 0xffbe5c, 4.26, 3.6, 0, 0, 0, 0, true);
  const rc = s.roof ? TILE_RED : THATCH;
  b.add(gable(11, 10.4, 4.4), rc, 0, 5.1, 0);
  b.add(gable(10.6, 10, 4.1), s.roof ? 0x5a1e14 : 0x80602a, 0, 4.9, 0);
  b.add(box(11.3, 0.35, 0.6), 0x3b2417, 0, 9.55, 0);
  for (const x of [-4.2, 4.2]) {
    b.add(triangle(new THREE.Vector3(x, 5.35, -3.4), new THREE.Vector3(x, 9.0, 0), new THREE.Vector3(x, 5.35, 3.4)), 0x8a5a36);
  }
  b.add(box(9, 0.3, 2), WOOD, 0, 1.3, 4.4);
}

function lamp(b: Batch, x: number, y: number, z: number) {
  b.at(x, y - 0.2, z);
  b.add(cyl(0.9, 1.15, 0.6, 8), STONE, 0, 0.3, 0);
  b.add(cyl(0.34, 0.46, 2.4, 8), STONE, 0, 1.8, 0);
  b.add(box(1.8, 0.35, 1.8), STONE, 0, 3.1, 0);
  b.add(box(1.0, 1.0, 1.0), 0xffc061, 0, 3.75, 0, 0, 0, 0, true);
  for (const cx of [-0.55, 0.55]) for (const cz of [-0.55, 0.55]) b.add(box(0.16, 1.1, 0.16), STONE, cx, 3.75, cz);
  b.add(new THREE.ConeGeometry(1.6, 1.0, 4), 0x55524f, 0, 4.75, 0, Math.PI / 4);
  b.add(new THREE.SphereGeometry(0.24, 8, 6), STONE, 0, 5.4, 0);
}

function lanternString(b: Batch, s: Extract<Structure, { t: "string" }>, ox: number, oz: number, lanterns: LanternDef[]) {
  b.at(0, 0, 0);
  const a = new THREE.Vector3(s.ax - ox, s.ay, s.az - oz);
  const c = new THREE.Vector3(s.bx - ox, s.by, s.bz - oz);
  if (s.posts) {
    for (const p of [a, c]) {
      const g = heightAt(p.x + ox, p.z + oz);
      const hh = p.y - g + 1.2;
      b.add(cyl(0.28, 0.4, hh, 8), DARK_RED, p.x, g - 0.6 + hh / 2, p.z);
      b.add(box(0.9, 0.4, 0.9), BLACK, p.x, p.y + 0.6, p.z);
    }
  } else {
    for (const p of [a, c]) b.add(box(1.4, 1.4, 1.4), DARK_RED, p.x, p.y, p.z, 0.7);
  }
  const curve = rope(b, a, c, s.sag, s.posts ? 0.08 : 0.14);
  const len = curve.getLength();
  const n = Math.max(2, Math.floor(len / (s.posts ? 6.5 : 9.5)));
  for (let i = 0; i < n; i++) {
    const p = curve.getPoint((i + 0.5) / n);
    lanterns.push({ x: p.x + ox, y: p.y, z: p.z + oz, s: s.posts ? 0.8 : 1.15 });
  }
}

function waterfall(pts: number[], width: number, ox: number, oz: number) {
  const n = pts.length / 3;
  const cols = 5;
  const P = (i: number) => new THREE.Vector3(pts[i * 3] - ox, pts[i * 3 + 1], pts[i * 3 + 2] - oz);
  const dir = P(n - 1).sub(P(0));
  dir.y = 0;
  dir.normalize();
  const side = new THREE.Vector3(dir.z, 0, -dir.x);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const mist: number[] = [];
  let dist = 0;
  let rimIndex = 0;
  for (let i = 1; i < n; i++) if (P(i - 1).y - P(i).y > 1.5) { rimIndex = i - 1; break; }
  for (let i = 0; i < n; i++) {
    const p = P(i);
    if (i > 0) dist += p.distanceTo(P(i - 1));
    const t = i < rimIndex ? 0 : (i - rimIndex) / Math.max(1, n - 1 - rimIndex);
    const w = width * (i < rimIndex ? 0.55 : 0.75 + t * 0.6);
    for (let k = 0; k <= cols; k++) {
      const u = k / cols;
      const c = u * 2 - 1;
      const q = p.clone().addScaledVector(side, (u - 0.5) * w).addScaledVector(dir, (1 - c * c) * (i < rimIndex ? 0 : 2.2));
      pos.push(q.x, q.y, q.z);
      uv.push(u, dist);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < cols; k++) {
      const a = i * (cols + 1) + k;
      const b = a + cols + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const end = P(n - 1);
  for (let m = 0; m < 34; m++) mist.push(end.x + (Math.random() - 0.5) * width, end.y, end.z + (Math.random() - 0.5) * width);
  const rim = P(rimIndex);
  for (let m = 0; m < 5; m++) mist.push(rim.x + (Math.random() - 0.5) * width * 0.6, rim.y - 3, rim.z + (Math.random() - 0.5) * width * 0.6);
  return { geo: g, mist, base: end };
}

export function createStructureMaterials(
  noise: THREE.Texture,
  detail: THREE.Texture,
  time: { value: number },
  pointScale: { value: number },
  occlude: { value: number },
) {
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  solid.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noise };
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uOcclude = occlude;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSW;\nvarying vec3 vSN;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSN = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uNoise;\nuniform sampler2D uDetail;\nuniform float uOcclude;\nvarying vec3 vSW;\nvarying vec3 vSN;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // dissolve anything that comes between the camera and the rider
        float keep = smoothstep(uOcclude * 0.5, uOcclude * 0.86, length(vViewPosition));
        if (keep < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
        vec3 swn = abs(normalize(vSN));
        vec2 wallUv = swn.x > swn.z ? vSW.zy : vSW.xy;
        vec3 detW = texture2D(uDetail, wallUv * 0.17).rgb;
        vec3 detT = texture2D(uDetail, vSW.xz * 0.24).rgb;
        float mxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float mnC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float sat = (mxC - mnC) / max(mxC, 0.001);
        float isRoof = smoothstep(0.35, 0.72, swn.y) * smoothstep(0.14, 0.34, sat);
        float isStone = (1.0 - smoothstep(0.06, 0.20, sat)) * smoothstep(0.12, 0.28, mxC);
        float pat = mix(mix(detW.r, detW.g, isStone), detT.b, isRoof);
        float stain = texture2D(uNoise, vec2(vSW.x - vSW.z, vSW.y) * 0.015).r;
        float micro = texture2D(uNoise, wallUv * 0.11).a;
        diffuseColor.rgb *= (0.64 + pat * 0.44) * (0.86 + stain * 0.20 + (micro - 0.5) * 0.12);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          float viewDist = length(vViewPosition);
          float bFade = 1.0 - smoothstep(60.0, 260.0, viewDist);
          vec3 dBump = vec3(detW.r - 0.5, detT.b - 0.5, detW.g - 0.5) * 0.48 * bFade;
          normal = normalize(normal + mat3(viewMatrix) * dBump);
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        "outgoingLight += diffuseColor.rgb * 0.07;\n#include <opaque_fragment>",
      );
  };
  solid.customProgramCacheKey = () => "structureTextured";

  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.4, 2.1, 1.7), side: THREE.DoubleSide });

  const waterfallMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      void main() {
        float v = vUv.y;
        float n1 = texture2D(uNoise, vec2(vUv.x * 0.9, v * 0.011 - uTime * 0.32)).r;
        float n2 = texture2D(uNoise, vec2(vUv.x * 2.3 + 0.3, v * 0.028 - uTime * 0.65)).g;
        float n3 = texture2D(uNoise, vec2(vUv.x * 4.0, v * 0.075 - uTime * 1.25)).a;
        float streak = smoothstep(0.32, 0.72, n1 * 0.55 + n2 * 0.45);
        float foam = clamp(streak + (n3 - 0.45) * 0.8, 0.0, 1.0);
        vec3 col = mix(vec3(0.07, 0.27, 0.33), vec3(0.80, 0.93, 1.0), foam);
        float ragged = (texture2D(uNoise, vec2(vUv.x * 0.5, v * 0.018 - uTime * 0.5)).g - 0.5) * 0.3;
        float edge = smoothstep(0.02, 0.3, vUv.x + ragged) * (1.0 - smoothstep(0.7, 0.98, vUv.x + ragged));
        float a = edge * clamp(0.32 + foam * 0.72, 0.0, 0.96);
        a *= smoothstep(0.0, 8.0, v);
        gl_FragColor = vec4(col * 1.1, a);
        #include <fog_fragment>
      }`,
  });
  waterfallMat.uniforms.uNoise = { value: noise };
  waterfallMat.uniforms.uTime = time;

  const mistMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uScale;
      attribute vec4 aSeed;
      varying float vA;
      #include <fog_pars_vertex>
      void main() {
        float t = fract(uTime * (0.1 + aSeed.x * 0.12) + aSeed.y);
        float a = aSeed.z * 6.2831;
        float r = aSeed.w * 4.0 + t * 11.0;
        vec3 p = position + vec3(cos(a) * r, t * 18.0 * (0.3 + aSeed.x) - 1.0, sin(a) * r);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = min((7.0 + t * 17.0) * uScale / -mvPosition.z, 420.0);
        vA = sin(t * 3.14159) * 0.3 * smoothstep(8.0, 40.0, -mvPosition.z);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      #include <fog_pars_fragment>
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = max(0.0, 1.0 - d);
        gl_FragColor = vec4(vec3(0.82, 0.9, 0.95), a * a * vA * 1.6);
        #include <fog_fragment>
      }`,
  });
  mistMat.uniforms.uTime = time;
  mistMat.uniforms.uScale = pointScale;

  return { solid, glow, waterfall: waterfallMat, mist: mistMat };
}

export type StructureMaterials = ReturnType<typeof createStructureMaterials>;

export function buildStructures(structures: Structure[], ox: number, oz: number, mats: StructureMaterials) {
  const b = new Batch();
  const lanterns: LanternDef[] = [];
  const gates: GateDef[] = [];
  const falls: THREE.BufferGeometry[] = [];
  const mist: number[] = [];
  const fallSounds: THREE.Vector3[] = [];

  for (const s of structures) {
    if (s.t === "gate") torii(b, s, ox, oz, lanterns, gates);
    else if (s.t === "pagoda") pagoda(b, s, ox, oz);
    else if (s.t === "hut") hut(b, s, ox, oz);
    else if (s.t === "lamp") lamp(b, s.x - ox, s.y, s.z - oz);
    else if (s.t === "string") lanternString(b, s, ox, oz, lanterns);
    else if (s.t === "fall") {
      const w = waterfall(s.pts, s.w, ox, oz);
      falls.push(w.geo);
      mist.push(...w.mist);
      fallSounds.push(new THREE.Vector3(w.base.x + ox, w.base.y, w.base.z + oz));
    }
  }

  const objects: THREE.Object3D[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const addMerged = (list: THREE.BufferGeometry[], material: THREE.Material, shadows: boolean) => {
    if (!list.length) return;
    const g = mergeGeometries(list);
    list.forEach((x) => x.dispose());
    if (!g) return;
    g.computeBoundingSphere();
    geometries.push(g);
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    objects.push(mesh);
  };
  addMerged(b.solid, mats.solid, true);
  addMerged(b.glow, mats.glow, false);

  if (falls.length) {
    const g = mergeGeometries(falls)!;
    falls.forEach((x) => x.dispose());
    g.computeBoundingSphere();
    geometries.push(g);
    const mesh = new THREE.Mesh(g, mats.waterfall);
    mesh.renderOrder = 2;
    objects.push(mesh);

    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.Float32BufferAttribute(mist, 3));
    const seeds = new Float32Array((mist.length / 3) * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    mg.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    mg.computeBoundingSphere();
    mg.boundingSphere!.radius += 40;
    geometries.push(mg);
    const points = new THREE.Points(mg, mats.mist);
    points.renderOrder = 3;
    points.layers.set(1);
    objects.push(points);
  }

  return { objects, geometries, lanterns, gates, fallSounds };
}
