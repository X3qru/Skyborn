// Instanced vegetation: geometry + materials shared by every streamed tile.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SUN_UNIFORM } from "./atmosphere";
import type { PropAtlas } from "./textures";
import { mulberry32 } from "./noise";

export function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, shade?: (y: number, x: number, z: number) => number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const pos = g.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = shade ? shade(pos.getY(i), pos.getX(i), pos.getZ(i)) : 1;
    arr[i * 3] = c.r * k;
    arr[i * 3 + 1] = c.g * k;
    arr[i * 3 + 2] = c.b * k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Remap a geometry's 0..1 UVs into a trim-sheet rect [u0, v0, u1, v1]. */
function remapUVs(geo: THREE.BufferGeometry, rect: [number, number, number, number]) {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return geo;
  const [u0, v0, u1, v1] = rect;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  uv.needsUpdate = true;
  return geo;
}

/** Cluster of alpha-tested leaf cards with soft "spherical" normals. */
function crown(cards: number, rx: number, ry: number, cy: number, size: number, seed: number, uvRect?: [number, number, number, number]) {
  const rnd = mulberry32(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < cards; i++) {
    const dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.42, rnd() - 0.5).normalize();
    const r = 0.45 + Math.pow(rnd(), 0.5) * 0.55;
    const p = new THREE.Vector3(dir.x * rx * r, cy + dir.y * ry * r, dir.z * rx * r);
    const n = dir.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).multiplyScalar(1.1)).normalize();
    const t = new THREE.Vector3().crossVectors(n, up);
    if (t.lengthSq() < 0.01) t.set(1, 0, 0);
    t.normalize();
    const b = new THREE.Vector3().crossVectors(n, t);
    const spin = rnd() * Math.PI * 2;
    const tt = t.clone().multiplyScalar(Math.cos(spin)).addScaledVector(b, Math.sin(spin));
    const bb = t.clone().multiplyScalar(-Math.sin(spin)).addScaledVector(b, Math.cos(spin));
    const s = (size * (0.75 + rnd() * 0.5)) / 2;
    const base = pos.length / 3;
    const corners = [
      [-1, -1, 0, 0],
      [1, -1, 1, 0],
      [1, 1, 1, 1],
      [-1, 1, 0, 1],
    ];
    for (const [a, c, u, v] of corners) {
      const q = p.clone().addScaledVector(tt, a * s).addScaledVector(bb, c * s);
      pos.push(q.x, q.y, q.z);
      const nn = new THREE.Vector3(q.x / rx, (q.y - cy) / ry + 0.35, q.z / rx).normalize();
      nor.push(nn.x, nn.y, nn.z);
      uv.push(uvRect ? uvRect[0] + u * (uvRect[2] - uvRect[0]) : u, uvRect ? uvRect[1] + v * (uvRect[3] - uvRect[1]) : v);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number) {
  const d = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), 6, 1, true);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(from.x, from.y, from.z);
  return g;
}

function mapleTrunk(barkRect?: [number, number, number, number]) {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const parts = [
    limb(V(0, -0.5, 0), V(0.2, 3.6, 0), 0.62, 0.36),
    limb(V(0.2, 3.4, 0), V(1.9, 6.4, 0.6), 0.3, 0.1),
    limb(V(0.2, 3.2, 0), V(-1.8, 6.1, -0.4), 0.3, 0.1),
    limb(V(0.2, 3.6, 0), V(0, 7.6, -1.1), 0.28, 0.08),
    limb(V(0.1, 2.6, 0), V(-0.4, 5.2, 1.9), 0.2, 0.07),
  ].map((g) => paint(g, 0x4a2f22));
  const merged = mergeGeometries(parts)!;
  return barkRect ? remapUVs(merged, barkRect) : merged;
}

function blob(x: number, y: number, z: number, r: number, seed: number) {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.attributes.position;
  const rnd = mulberry32(seed);
  const jitter = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
    if (!jitter.has(key)) jitter.set(key, 0.72 + rnd() * 0.56);
    const k = jitter.get(key)!;
    p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.82 + y, p.getZ(i) * k + z);
  }
  g.computeVertexNormals();
  return g;
}

function mapleLow() {
  const parts = [blob(0, 7, 0, 3.6, 3), blob(1.9, 6, 0.8, 2.5, 4), blob(-1.7, 6.2, -0.9, 2.4, 5)].map((g) =>
    paint(g, 0xffffff, (y) => THREE.MathUtils.clamp(0.45 + (y - 4) * 0.11, 0.4, 1.05)),
  );
  const trunk = paint(limb(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(0, 5, 0), 0.55, 0.25), 0x3c241a);
  trunk.deleteAttribute("uv");
  for (const p of parts) p.deleteAttribute("uv");
  return mergeGeometries([...parts, trunk])!;
}

function pine(snowy: boolean, tiers = 4, segs = 9) {
  const rnd = mulberry32(snowy ? 21 : 20);
  const parts: THREE.BufferGeometry[] = [];
  const green = new THREE.Color(0x24553a);
  const tip = new THREE.Color(0x3d7a4c);
  const snow = new THREE.Color(0xeef3ff);
  for (let t = 0; t < tiers; t++) {
    const r = 3.3 - t * (1.9 / Math.max(1, tiers - 1));
    const h = 3.8 - t * (0.9 / Math.max(1, tiers - 1));
    const y0 = 2.2 + t * (5.7 / Math.max(1, tiers - 1));
    let g: THREE.BufferGeometry = new THREE.ConeGeometry(r, h, segs, 3, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < -h / 2 + 0.01) {
        const k = 0.8 + rnd() * 0.45;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) - rnd() * 0.6, p.getZ(i) * k);
      }
    }
    g.computeVertexNormals();
    g = g.toNonIndexed();
    const pp = g.attributes.position;
    const col = new Float32Array(pp.count * 3);
    for (let i = 0; i < pp.count; i++) {
      const rel = (pp.getY(i) + h / 2) / h;
      const c = snowy && rel > 0.45 ? snow : green.clone().lerp(tip, rel);
      const k = snowy && rel > 0.45 ? 1 : 0.75 + rel * 0.4;
      col[i * 3] = c.r * k;
      col[i * 3 + 1] = c.g * k;
      col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.translate(0, y0 + h / 2, 0);
    parts.push(g);
  }
  parts.push(paint(limb(new THREE.Vector3(0, -0.6, 0), new THREE.Vector3(0, 3.5, 0), 0.5, 0.3), 0x3a261c));
  for (const p of parts) p.deleteAttribute("uv");
  return mergeGeometries(parts)!;
}

function rockGeo(detail = 1) {
  const g = new THREE.IcosahedronGeometry(1.7, detail);
  const p = g.attributes.position;
  const rnd = mulberry32(88);
  const jitter = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
    if (!jitter.has(key)) jitter.set(key, 0.72 + rnd() * 0.56);
    const k = jitter.get(key)!;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.82 + 0.7, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return paint(g, 0xffffff, (y) => THREE.MathUtils.clamp(0.65 + y * 0.18, 0.55, 1.05));
}

/** Tiny crossed-quad wildflowers; instance colour picks the petal tint. */
function flowerGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 2; k++) {
    const g = new THREE.PlaneGeometry(0.66, 0.58);
    g.translate(0, 0.27, 0);
    g.rotateY((k * Math.PI) / 2);
    parts.push(paint(g, 0xffffff));
  }
  const merged = mergeGeometries(parts)!;
  merged.deleteAttribute("uv");
  return merged;
}

/** Curved-trunk palm with drooping fronds; vertex colours take the instance tint. */
function palmTree() {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const parts: THREE.BufferGeometry[] = [
    paint(limb(V(0, -0.5, 0), V(0.3, 3, 0), 0.34, 0.26), 0x8a6f52, (y) => 0.75 + y * 0.05),
    paint(limb(V(0.3, 3, 0), V(0.9, 5.5, 0.2), 0.26, 0.2), 0x8a6f52, (y) => 0.75 + y * 0.05),
    paint(limb(V(0.9, 5.5, 0.2), V(1.6, 7.2, 0.3), 0.2, 0.15), 0x8a6f52, (y) => 0.75 + y * 0.05),
  ];
  const top = V(1.6, 7.3, 0.3);
  for (let ring = 0; ring < 2; ring++) {
    const nF = ring === 0 ? 9 : 6;
    const len = ring === 0 ? 4.6 : 3.4;
    const tilt = ring === 0 ? 2.05 : 1.45;
    for (let i = 0; i < nF; i++) {
      const g = new THREE.ConeGeometry(0.62, len, 5);
      g.translate(0, len / 2, 0);
      const painted = paint(g, 0xffffff, (y) => 0.55 + (y / len) * 0.5);
      painted.scale(1, 1, 0.28);
      painted.rotateZ(tilt);
      painted.rotateY((i / nF) * Math.PI * 2 + ring * 0.4);
      painted.translate(top.x, top.y, top.z);
      parts.push(painted);
    }
  }
  return mergeGeometries(parts)!;
}

/** Saguaro cactus: ribbed column with two upturned arms. */
function cactusPlant() {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.52, 0.62, 3.6, 10);
  main.translate(0, 1.8, 0);
  parts.push(paint(main, 0xffffff, (_y, x, z) => 0.82 + 0.18 * Math.sin(Math.atan2(z, x) * 9)));
  const cap = new THREE.SphereGeometry(0.52, 10, 8);
  cap.translate(0, 3.6, 0);
  parts.push(paint(cap, 0xffffff));
  for (const s of [-1, 1]) {
    const horiz = new THREE.CylinderGeometry(0.3, 0.3, 1.1, 8);
    horiz.rotateZ(Math.PI / 2);
    horiz.translate(s * 0.85, 2.1, 0);
    parts.push(paint(horiz, 0xffffff, (_y, x, z) => 0.8 + 0.2 * Math.sin(Math.atan2(z, x) * 9)));
    const vert = new THREE.CylinderGeometry(0.3, 0.36, 1.7, 8);
    vert.translate(s * 1.38, 2.9, 0);
    parts.push(paint(vert, 0xffffff, (_y, x, z) => 0.82 + 0.18 * Math.sin(Math.atan2(z, x - s * 1.38) * 9)));
    const acap = new THREE.SphereGeometry(0.3, 8, 6);
    acap.translate(s * 1.38, 3.75, 0);
    parts.push(paint(acap, 0xffffff));
  }
  return mergeGeometries(parts)!;
}

/** Bleached skeletal tree for dunes and tundra. */
function deadTreeGeo() {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const parts = [
    limb(V(0, -0.5, 0), V(0.25, 3.4, 0.1), 0.42, 0.16),
    limb(V(0.25, 3.4, 0.1), V(0.7, 5.6, 0.3), 0.13, 0.04),
    limb(V(0.2, 2.9, 0), V(-1.9, 4.6, -0.6), 0.14, 0.04),
    limb(V(0.22, 3.1, 0.05), V(2.1, 4.9, 0.9), 0.13, 0.04),
    limb(V(0.15, 2.3, 0), V(-1.4, 3.1, 1.5), 0.11, 0.03),
    limb(V(0.1, 2.0, -0.1), V(1.2, 2.8, -1.6), 0.1, 0.03),
  ].map((g) => paint(g, 0xffffff, (_y, x, z) => 0.7 + Math.min(0.3, (Math.abs(x) + Math.abs(z)) * 0.06)));
  for (const p of parts) p.deleteAttribute("uv");
  return mergeGeometries(parts)!;
}

/** Cluster of tilted ice crystals. */
function iceShardGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.ConeGeometry(0.75, 3.8, 5);
  main.translate(0, 1.9, 0);
  const m = paint(main, 0xffffff, (y) => 0.62 + y * 0.11);
  m.rotateZ(0.1);
  parts.push(m);
  const side = new THREE.ConeGeometry(0.45, 2.4, 5);
  side.translate(0, 1.2, 0);
  const s2 = paint(side, 0xffffff, (y) => 0.6 + y * 0.14);
  s2.rotateZ(-0.42);
  s2.translate(0.7, 0, 0.3);
  parts.push(s2);
  const back = new THREE.ConeGeometry(0.38, 1.9, 5);
  back.translate(0, 0.95, 0);
  const b2 = paint(back, 0xffffff, (y) => 0.6 + y * 0.15);
  b2.rotateX(0.4);
  b2.translate(-0.5, 0, -0.4);
  parts.push(b2);
  return mergeGeometries(parts)!;
}

function grassTuft(uvRect?: [number, number, number, number]) {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const g = new THREE.PlaneGeometry(3.0, 1.7);
    g.translate(0, 0.83, 0);
    g.rotateY((k * Math.PI) / 3 + 0.2);
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  return uvRect ? remapUVs(merged, uvRect) : merged;
}

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

export function createVegetation(
  atlas: PropAtlas,
  time: { value: number },
  msaa: boolean,
  occlude: { value: number },
) {
  const grassFade = { value: 240 };

  const foliagePatch = (wind: number) => (shader: Shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uSunDir = SUN_UNIFORM;
    shader.uniforms.uWind = { value: wind };
    shader.uniforms.uOcclude = occlude;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uWind;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 io = instanceMatrix[3].xyz;
        #else
          vec3 io = vec3(0.0);
        #endif
        float ph = uTime * 1.6 + io.x * 0.071 + io.z * 0.053;
        float w = uWind * max(position.y - 2.0, 0.0) * 0.055;
        transformed.x += sin(ph + position.y * 0.45) * w;
        transformed.z += cos(ph * 0.8 + position.x * 0.5) * w;
        transformed.y += sin(ph * 2.3 + position.x * 1.7 + position.z) * uWind * 0.05;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uOcclude;")
      .replace(
        "#include <alphatest_fragment>",
        `#include <alphatest_fragment>
        // foliage right in front of the lens dissolves instead of blocking it
        // and so does anything standing between the camera and the rider
        float vd = length(vViewPosition);
        float axis = length(vViewPosition.xy) / max(vViewPosition.z, 0.1);
        float clear = max(smoothstep(uOcclude * 0.8, uOcclude * 0.98, vd), smoothstep(0.24, 0.42, axis));
        if (min(smoothstep(8.0, 20.0, vd), clear) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`,
      )
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n normal = normalize(vNormal);")
      .replace(
        "#include <opaque_fragment>",
        `vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float back = pow(max(dot(-normalize(vViewPosition), sunV), 0.0), 3.0);
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.72, 0.42) * (back * 0.8 + 0.08);
        #include <opaque_fragment>`,
      );
  };

  const foliageMat = new THREE.MeshLambertMaterial({
    map: atlas.map,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    alphaToCoverage: msaa,
  });
  foliageMat.onBeforeCompile = foliagePatch(1);
  foliageMat.customProgramCacheKey = () => "foliage";

  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  solidMat.onBeforeCompile = (shader) => {
    foliagePatch(0.45)(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFP = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFP;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float needle = sin(vFP.x * 9.0 + vFP.y * 5.0) * cos(vFP.z * 9.0 - vFP.y * 4.0);
        diffuseColor.rgb *= 0.90 + needle * 0.14;`,
      );
  };
  solidMat.customProgramCacheKey = () => "solidFoliage";

  const woodMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: atlas.map,
    normalMap: atlas.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.9,
    metalness: 0.02,
  });

  const rockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: atlas.map,
    normalMap: atlas.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughness: 0.88,
    metalness: 0.04,
  });

  const grassMat = new THREE.MeshLambertMaterial({
    map: atlas.map,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    alphaToCoverage: msaa,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uSunDir = SUN_UNIFORM;
    shader.uniforms.uFade = grassFade;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uFade;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec3 wp = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
        float gd = distance(wp, cameraPosition);
        transformed *= 1.0 - smoothstep(uFade * 0.65, uFade, gd);
        float ph = uTime * 2.2 + wp.x * 0.11 + wp.z * 0.09;
        float gust = sin(uTime * 0.8 + wp.x * 0.021 + wp.z * 0.017) * 0.5 + 0.5;
        float bend = uv.y * uv.y;
        transformed.x += sin(ph) * bend * (0.18 + gust * 0.42);
        transformed.z += cos(ph * 0.9) * bend * 0.18;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n normal = normalize(vNormal);")
      .replace(
        "#include <opaque_fragment>",
        `vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float back = pow(max(dot(-normalize(vViewPosition), sunV), 0.0), 3.0);
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.75, 0.4) * (back * 0.7);
        #include <opaque_fragment>`,
      );
  };
  grassMat.customProgramCacheKey = () => "grass";

  return {
    grassFade,
    mapleFoliage: crown(34, 4.6, 3.5, 7.2, 3.6, 7, atlas.rects.leaves),
    mapleTrunk: mapleTrunk(atlas.rects.bark),
    mapleLow: mapleLow(),
    pine: pine(false),
    pineLow: pine(false, 2, 7),
    snowPine: pine(true),
    snowPineLow: pine(true, 2, 7),
    bush: crown(16, 1.9, 1.3, 1.0, 2.2, 12, atlas.rects.leaves),
    palm: palmTree(),
    cactus: cactusPlant(),
    deadTree: deadTreeGeo(),
    iceShard: iceShardGeo(),
    rock: remapUVs(rockGeo(1), atlas.rects.rock),
    rockLow: remapUVs(rockGeo(0), atlas.rects.rock),
    flower: flowerGeo(),
    grass: grassTuft(atlas.rects.grass),
    foliageMat,
    solidMat,
    woodMat,
    rockMat,
    grassMat,
  };
}

export type Vegetation = ReturnType<typeof createVegetation>;
