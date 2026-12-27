// Fully procedural, animated Eastern dragon with rider.
// Local space: +Z forward, +Y up, +X is the dragon's left.
import * as THREE from "three";
import { SUN_UNIFORM } from "./atmosphere";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Flight, Spring } from "./flight";
import type { DragonSkin } from "./dragonSkins";
import { getGriffinSkin, type GriffinSkin } from "./griffinSkins";
import { clamp, lerp, mulberry32, smoothstep } from "./noise";
import { paint } from "./vegetation";
import { heightAt } from "./world";
import { featherDetailTexture } from "./textures";

type V3 = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);
const AXIS_Y = v3(0, 1, 0);
const AXIS_Z = v3(0, 0, 1);
const AXIS_X = v3(1, 0, 0);

let _featherDetail: THREE.Texture | null = null;
/** Shared neutral feather micro-detail (tints by material colour). */
function featherDetailTex(): THREE.Texture {
  if (!_featherDetail) _featherDetail = featherDetailTexture();
  return _featherDetail;
}

export interface DragonInput {
  time: number;
  dt: number;
  flight: Flight;
}

export interface DragonTextures {
  scales: THREE.Texture;
  scaleNormal: THREE.Texture;
  wing: THREE.Texture;
  wingNormal: THREE.Texture;
  feather: THREE.Texture;
  griffinBody: THREE.Texture;
  griffinBodyNormal: THREE.Texture;
  griffinWing: THREE.Texture;
  griffinWingNormal: THREE.Texture;
  griffinFeather: THREE.Texture;
}

export type Species = "dragon" | "griffin" | "owl";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

function rim<T extends THREE.Material>(mat: T, color: string, strength: number, key: string): T {
  // Keep a handle on the uniform so a skin swap can retint the rim glow live.
  const rimUniform = { value: new THREE.Color(color).multiplyScalar(strength) };
  mat.userData.uRim = rimUniform;
  mat.userData.uRimStrength = strength;
  mat.onBeforeCompile = (shader: Shader) => {
    shader.uniforms.uRim = rimUniform;
    shader.uniforms.uSunDir = SUN_UNIFORM;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
      .replace(
        "#include <opaque_fragment>",
        `float rimK = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.6);
        outgoingLight += uRim * rimK + diffuseColor.rgb * 0.07;
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** Retint a rim()-wrapped material's glow (no-op for materials without one). */
function setRim(mat: THREE.Material | undefined, color: string) {
  const u = mat?.userData.uRim as { value: THREE.Color } | undefined;
  const strength = (mat?.userData.uRimStrength as number | undefined) ?? 1;
  u?.value.set(color).multiplyScalar(strength);
}

/** A tube whose centre line can be re-posed every frame. */
class DynamicTube {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private nor: Float32Array;
  private t = v3();
  private a = v3();
  private b = v3();

  constructor(
    private n: number,
    private k: number,
    private radius: (t: number) => number,
    material: THREE.Material,
    color?: (t: number) => THREE.Color,
  ) {
    const count = n * (k + 1);
    this.pos = new Float32Array(count * 3);
    this.nor = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const col = color ? new Float32Array(count * 3) : null;
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= k; j++) {
        const o = i * (k + 1) + j;
        uv[o * 2] = j / k;
        uv[o * 2 + 1] = i / (n - 1);
        if (col && color) {
          const c = color(i / (n - 1));
          col.set([c.r, c.g, c.b], o * 3);
        }
        if (i < n - 1 && j < k) {
          const a = o;
          const b = o + k + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  set(points: V3[]) {
    const { n, k } = this;
    for (let i = 0; i < n; i++) {
      this.t.copy(points[Math.min(n - 1, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize();
      this.a.crossVectors(Math.abs(this.t.y) > 0.95 ? AXIS_Z : UP, this.t).normalize();
      this.b.crossVectors(this.t, this.a);
      const r = this.radius(i / (n - 1));
      for (let j = 0; j <= k; j++) {
        const th = (j / k) * Math.PI * 2;
        const s = Math.sin(th);
        const c = Math.cos(th);
        const nx = this.a.x * s + this.b.x * c;
        const ny = this.a.y * s + this.b.y * c;
        const nz = this.a.z * s + this.b.z * c;
        const o = (i * (k + 1) + j) * 3;
        this.pos[o] = points[i].x + nx * r;
        this.pos[o + 1] = points[i].y + ny * r;
        this.pos[o + 2] = points[i].z + nz * r;
        this.nor[o] = nx;
        this.nor[o + 1] = ny;
        this.nor[o + 2] = nz;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
}

const curvePoints = (ctrl: V3[], n: number) => new THREE.CatmullRomCurve3(ctrl).getSpacedPoints(n - 1);

/**
 * Lofted anatomical cross-sections along +Z: [z, centreY, radiusX, radiusY, flatBottom?, crownSharpness?].
 * flatBottom flattens the underside (reptilian jaw/snout or avian crown) instead of producing a toy cylinder.
 */
function loft(sections: [number, number, number, number, number?, number?][], k = 16) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = sections.length;
  for (let i = 0; i < n; i++) {
    const [z, cy, rx, ry, flat = 1, ridge = 0] = sections[i];
    for (let j = 0; j <= k; j++) {
      const th = (j / k) * Math.PI * 2;
      const s = Math.sin(th);
      const c = Math.cos(th);
      // subtle angularity: flatter jaw underside + sculpted dorsal ridge/brow crest
      const yMul = c < 0 ? flat : 1 + ridge * Math.pow(c, 4);
      const xMul = 1 + (c > 0 ? -ridge * 0.14 * c : 0.08 * Math.abs(s));
      pos.push(s * rx * xMul, cy + c * ry * yMul, z);
      uv.push(j / k, z / 4);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < k; j++) {
      const a = i * (k + 1) + j;
      const b = a + k + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  for (const [end, dir] of [[0, -1], [n - 1, 1]]) {
    const c = pos.length / 3;
    pos.push(0, sections[end][1], sections[end][0] + dir * 0.08);
    uv.push(0.5, sections[end][0] / 4);
    for (let j = 0; j < k; j++) {
      const a = end * (k + 1) + j;
      if (dir > 0) idx.push(c, a + 1, a);
      else idx.push(c, a, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function gradientCone(radius: number, length: number, flatten: number, base: string, tip: string, position: V3, dir: V3) {
  const g = new THREE.ConeGeometry(radius, length, 9, 3);
  g.scale(flatten, 1, 1);
  const n = paint(g, 0xffffff);
  const c0 = new THREE.Color(base);
  const c1 = new THREE.Color(tip);
  const col = n.attributes.color as THREE.BufferAttribute;
  const p = n.attributes.position;
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.copy(c0).lerp(c1, p.getY(i) / length + 0.5);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  n.translate(0, length / 2, 0);
  n.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()));
  n.translate(position.x, position.y, position.z);
  return n;
}

// ------------------------------------------------------------------ wings

const FINGERS = [
  { len: 6.6, ang: 0.0 },
  { len: 6.4, ang: 0.5 },
  { len: 5.9, ang: 0.98 },
  { len: 5.2, ang: 1.45 },
];

interface WingPose {
  t1: number;
  t2: number;
  t3: number;
  t4: number;
  sw1: number;
  sw2: number;
  sw3: number;
  spread: number;
  billow: number;
}

class Wing {
  readonly group = new THREE.Group();
  readonly tip = v3();
  readonly elbow = v3();
  private bones: THREE.Mesh[] = [];
  private claws: THREE.Mesh[] = [];
  private tipClaws: THREE.Mesh[] = [];
  private primaries: THREE.Mesh[] = [];
  private primMats: THREE.MeshStandardMaterial[] = [];
  private armRecolor: ((skin: GriffinSkin) => void)[] = [];
  private geo = new THREE.BufferGeometry();
  private pos: Float32Array;
  private patches: { nu: number; nv: number; start: number; f: (u: number, v: number, out: V3) => void }[] = [];
  private J = { root: v3(), E: v3(), W: v3(), B: v3(), mid: [v3(), v3(), v3(), v3()], tip: [v3(), v3(), v3(), v3()] };
  private q1 = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private q3 = new THREE.Quaternion();
  private q4 = new THREE.Quaternion();
  private qa = new THREE.Quaternion();
  private tmpA = v3();
  private tmpB = v3();
  private tmpC = v3();
  private tmpOut = v3();
  private billow = 0;

  constructor(
    private side: number,
    private feathered: boolean,
    membrane: THREE.Material,
    bone: THREE.Material,
    finger: THREE.Material,
    claw: THREE.Material,
    covertMat?: THREE.Material,
  ) {
    const cyl = (r0: number, r1: number) => {
      const g = new THREE.CylinderGeometry(r1, r0, 1, 7, 1);
      g.translate(0, 0.5, 0);
      return g;
    };
    const mk = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    if (feathered) {
      // Feathered wing arms with recolorable vertex gradients for instant skin swapping
      const initSkin = getGriffinSkin("original");
      const armGeo = (r0: number, r1: number, tufts: number, wristFade: boolean) => {
        const core = paint(cyl(r0, r1), initSkin.wingLeadBone);
        const parts: THREE.BufferGeometry[] = [core];
        const meta: { start: number; count: number; warm: boolean; tArr: Float32Array }[] = [];
        let cursor = core.attributes.position.count;
        const rnd = mulberry32(tufts * 13 + (side > 0 ? 1 : 2));
        for (let i = 0; i < tufts; i++) {
          const t = (i + 0.2) / tufts;
          const base = v3((rnd() - 0.5) * r0 * 0.85, t, -0.05);
          const dir = v3(side * (0.08 + rnd() * 0.24), 0.36, -1);
          const warm = wristFade && t > 0.52;
          const cg = gradientCone(0.27, 1.02 + rnd() * 0.52, 0.3, "#ffffff", "#ffffff", base, dir);
          const pos = cg.attributes.position;
          const tArr = new Float32Array(pos.count);
          for (let v = 0; v < pos.count; v++) tArr[v] = clamp(pos.getY(v) / 1.5, 0, 1);
          meta.push({ start: cursor, count: pos.count, warm, tArr });
          cursor += pos.count;
          parts.push(cg);
        }
        const merged = mergeGeometries(parts)!;
        const coreCount = core.attributes.position.count;
        const recolor = (skin: GriffinSkin) => {
          const col = merged.attributes.color as THREE.BufferAttribute;
          const cBone = new THREE.Color(skin.wingLeadBone);
          const c0 = new THREE.Color();
          const c1 = new THREE.Color();
          const c = new THREE.Color();
          for (let v = 0; v < coreCount; v++) col.setXYZ(v, cBone.r, cBone.g, cBone.b);
          for (const m of meta) {
            c0.set(m.warm && skin.wingTuftDarkBase ? skin.wingTuftDarkBase : skin.wingTuftBase);
            c1.set(m.warm && skin.wingTuftDarkTip ? skin.wingTuftDarkTip : skin.wingTuftTip);
            for (let v = 0; v < m.count; v++) {
              c.copy(c0).lerp(c1, m.tArr[v]);
              col.setXYZ(m.start + v, c.r, c.g, c.b);
            }
          }
          col.needsUpdate = true;
        };
        recolor(initSkin);
        this.armRecolor.push(recolor);
        return merged;
      };
      this.bones.push(mk(armGeo(0.54, 0.4, 16, false), covertMat ?? bone), mk(armGeo(0.4, 0.25, 16, true), covertMat ?? bone));
      const knobGeo = paint(new THREE.SphereGeometry(0.36, 10, 8), initSkin.wingLeadBone);
      this.armRecolor.push((skin) => {
        const col = knobGeo.attributes.color as THREE.BufferAttribute;
        const c = new THREE.Color(skin.wingLeadBone);
        for (let v = 0; v < col.count; v++) col.setXYZ(v, c.r, c.g, c.b);
        col.needsUpdate = true;
      });
      this.claws.push(mk(knobGeo, covertMat ?? bone), mk(knobGeo, covertMat ?? bone));
      // 8 fanned primary wingtip feathers with skin-swappable colors
      for (let i = 0; i < 3; i++) {
        this.primMats.push(
          new THREE.MeshStandardMaterial({
            color: initSkin.wingPrimaryColors[i],
            roughness: 0.74,
            side: THREE.DoubleSide,
          }),
        );
      }
      for (let i = 0; i < 8; i++) {
        const len = 3.65 - i * 0.26;
        const fg = new THREE.PlaneGeometry(0.62 - i * 0.025, len, 2, 5);
        const fp = fg.attributes.position;
        for (let k = 0; k < fp.count; k++) {
          const v = fp.getY(k) / len + 0.5;
          const taper = Math.sin(Math.pow(clamp(v, 0.01, 0.99), 0.72) * Math.PI);
          fp.setXYZ(k, fp.getX(k) * (0.24 + taper * 0.92), fp.getY(k) + len * 0.5, Math.sin(v * Math.PI) * 0.14);
        }
        fg.computeVertexNormals();
        this.primaries.push(mk(fg, this.primMats[i % 3]));
      }
    } else {
      this.bones.push(mk(cyl(0.66, 0.44), bone), mk(cyl(0.46, 0.28), bone));
      for (let i = 0; i < 4; i++) {
        this.bones.push(mk(cyl(i === 0 ? 0.27 : 0.19, i === 0 ? 0.17 : 0.12), finger), mk(cyl(i === 0 ? 0.17 : 0.12, 0.05), finger));
        const tc = new THREE.ConeGeometry(0.09, 0.72, 5);
        tc.translate(0, 0.36, 0);
        this.tipClaws.push(mk(tc, claw));
      }
      const knob = new THREE.SphereGeometry(0.36, 8, 6);
      this.claws.push(mk(knob, bone), mk(knob, bone));
      // Curved ivory-gold wrist thumb-spike (as in Above the Forgotten Kingdom)
      const hornPts = curvePoints([v3(0, 0, 0), v3(side * 0.25, 0.55, 0.55), v3(side * 0.36, 1.15, 0.95), v3(side * 0.32, 1.62, 1.12)], 9);
      const hornPos: number[] = [];
      const hornIdx: number[] = [];
      for (let i = 0; i < 9; i++) {
        const r = 0.21 * (1 - i / 8.5) + 0.015;
        for (let j = 0; j <= 6; j++) {
          const th = (j / 6) * Math.PI * 2;
          hornPos.push(hornPts[i].x + Math.cos(th) * r, hornPts[i].y + Math.sin(th) * r * 0.5, hornPts[i].z + Math.sin(th) * r);
          if (i < 8 && j < 6) {
            const a = i * 7 + j;
            hornIdx.push(a, a + 7, a + 1, a + 7, a + 8, a + 1);
          }
        }
      }
      const hg = new THREE.BufferGeometry();
      hg.setAttribute("position", new THREE.Float32BufferAttribute(hornPos, 3));
      hg.setIndex(hornIdx);
      hg.computeVertexNormals();
      this.claws.push(mk(hg, claw));
    }

    // Wing surface patches: scalloped bat-dragon membrane vs full convex eagle plumage
    const J = this.J;
    const finPoint = (i: number, u: number, out: V3) => {
      if (u < 0.5) out.copy(J.W).lerp(J.mid[i], u * 2);
      else out.copy(J.mid[i]).lerp(J.tip[i], u * 2 - 1);
    };
    const notch = feathered ? -0.06 : 0.34;
    for (let i = 0; i < 3; i++) {
      this.patches.push({
        nu: 14,
        nv: 8,
        start: 0,
        f: (u, v, out) => {
          const k = u * (1 - notch * Math.sin(Math.PI * v) * u * u);
          finPoint(i, k, this.tmpA);
          finPoint(i + 1, k, this.tmpB);
          out.copy(this.tmpA).lerp(this.tmpB, v);
          out.y += Math.sin(Math.PI * v) * Math.sin(Math.PI * u * 0.85) * this.billow + (feathered ? Math.sin(Math.PI * (1 - u)) * 0.18 : 0);
        },
      });
    }
    this.patches.push({
      nu: 16,
      nv: 9,
      start: 0,
      f: (u, v, out) => {
        finPoint(3, u, this.tmpA);
        const b = this.tmpB;
        if (u < 0.35) b.copy(J.W).lerp(J.E, u / 0.35);
        else if (u < 0.6) b.copy(J.E).lerp(J.root, (u - 0.35) / 0.25);
        else b.copy(J.root).lerp(J.B, (u - 0.6) / 0.4);
        out.copy(this.tmpA).lerp(b, v);
        if (!feathered) {
          const scallop = 0.34 * Math.sin(Math.PI * v) * u * u * u;
          out.lerp(J.W, scallop * 0.75);
        }
        out.y += Math.sin(Math.PI * v) * Math.sin(Math.PI * u * 0.9) * this.billow * 1.15;
      },
    });
    this.patches.push({
      nu: 8,
      nv: 3,
      start: 0,
      f: (u, v, out) => {
        this.tmpA.copy(J.root).lerp(J.W, u);
        this.tmpA.z += Math.sin(Math.PI * u) * (feathered ? 0.85 : 0.5);
        const b = this.tmpB;
        if (u < 0.5) b.copy(J.root).lerp(J.E, u * 2);
        else b.copy(J.E).lerp(J.W, u * 2 - 1);
        out.copy(this.tmpA).lerp(b, v);
      },
    });

    let count = 0;
    const uv: number[] = [];
    const idx: number[] = [];
    this.patches.forEach((p, pi) => {
      p.start = count;
      for (let j = 0; j <= p.nv; j++) {
        for (let i = 0; i <= p.nu; i++) {
          const u = i / p.nu;
          const v = j / p.nv;
          if (pi < 3) uv.push(u, 1 - (pi + v) / 4);
          else if (pi === 3) {
            // Map true leading-to-trailing chord so arm bones stay in the leading zone
            const armU = u <= 0.6 ? 0.04 : 0.04 + ((u - 0.6) / 0.4) * 0.94;
            uv.push(lerp(u, armU, v * v), 1 - (3 + v) / 4);
          } else uv.push(u * 0.09, 0.65 + v * 0.25);
          if (i < p.nu && j < p.nv) {
            const a = count + j * (p.nu + 1) + i;
            const c = a + p.nu + 1;
            idx.push(a, c, a + 1, c, c + 1, a + 1);
          }
        }
      }
      count += (p.nu + 1) * (p.nv + 1);
    });
    this.pos = new Float32Array(count * 3);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    const mesh = new THREE.Mesh(this.geo, membrane);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  private setBone(mesh: THREE.Mesh, a: V3, b: V3) {
    this.tmpC.copy(b).sub(a);
    const len = this.tmpC.length();
    mesh.position.copy(a);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(UP, this.tmpC.divideScalar(len || 1));
  }

  update(root: V3, hip: V3, p: WingPose, fresh = true) {
    const J = this.J;
    const s = this.side;
    // solve as a left wing around the origin, then mirror
    const q = (out: THREE.Quaternion, lift: number, sweep: number) =>
      out.setFromAxisAngle(AXIS_Z, lift).multiply(this.qa.setFromAxisAngle(AXIS_Y, sweep));
    const wingScale = this.feathered ? 1.06 : 1.26; // bigger, broader dragon wingspan & mighty eagle wings
    q(this.q1, p.t1, p.sw1);
    J.E.set((this.feathered ? 3.3 : 3.55), 0, 0.95).applyQuaternion(this.q1);
    q(this.q2, p.t2, p.sw2);
    this.q2.premultiply(this.q1);
    J.W.set((this.feathered ? 4.1 : 4.25), 0, -0.42).applyQuaternion(this.q2).add(J.E);
    q(this.q3, p.t3, p.sw3);
    this.q3.premultiply(this.q2);
    this.q4.setFromAxisAngle(AXIS_Z, p.t4).premultiply(this.q3);
    for (let i = 0; i < 4; i++) {
      const f = FINGERS[i];
      const a = f.ang * p.spread * (this.feathered ? 0.86 : 1.12);
      const half = (f.len * wingScale) / 2;
      J.mid[i].set(Math.cos(a) * half, 0, -Math.sin(a) * half).applyQuaternion(this.q3).add(J.W);
      J.tip[i].set(Math.cos(a + 0.08) * half, 0, -Math.sin(a + 0.08) * half).applyQuaternion(this.q4).add(J.mid[i]);
    }
    J.root.set(0, 0, 0);
    J.B.set(s * (hip.x - root.x), hip.y - root.y, hip.z - root.z);
    const place = (v: V3) => v.set(root.x + s * v.x, root.y + v.y, root.z + v.z);
    place(J.E);
    place(J.W);
    place(J.B);
    place(J.root);
    for (let i = 0; i < 4; i++) {
      place(J.mid[i]);
      place(J.tip[i]);
    }
    this.billow = p.billow;

    const out = this.tmpOut;
    for (const patch of this.patches) {
      let o = patch.start * 3;
      for (let j = 0; j <= patch.nv; j++) {
        for (let i = 0; i <= patch.nu; i++) {
          patch.f(i / patch.nu, j / patch.nv, out);
          this.pos[o++] = out.x;
          this.pos[o++] = out.y;
          this.pos[o++] = out.z;
        }
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    if (fresh) this.geo.computeVertexNormals();

    this.setBone(this.bones[0], J.root, J.E);
    this.setBone(this.bones[1], J.E, J.W);
    if (!this.feathered) {
      for (let i = 0; i < 4; i++) {
        this.setBone(this.bones[2 + i * 2], J.W, J.mid[i]);
        this.setBone(this.bones[3 + i * 2], J.mid[i], J.tip[i]);
        this.tmpC.copy(J.tip[i]).sub(J.mid[i]).normalize();
        this.tipClaws[i].position.copy(J.tip[i]);
        this.tipClaws[i].quaternion.setFromUnitVectors(UP, this.tmpC);
      }
      this.claws[2].position.copy(J.W);
      this.claws[2].quaternion.copy(this.q2);
    } else {
      // Fan 8 long sweeping icy-blue & white primary feathers smoothly across the outer wing
      for (let i = 0; i < this.primaries.length; i++) {
        const u = i / (this.primaries.length - 1);
        if (u < 0.55) {
          const k = u / 0.55;
          this.tmpA.copy(J.tip[0]).lerp(J.tip[1], k);
          this.tmpB.copy(J.mid[0]).lerp(J.mid[1], k);
        } else {
          const k = (u - 0.55) / 0.45;
          this.tmpA.copy(J.tip[1]).lerp(J.tip[2], k);
          this.tmpB.copy(J.mid[1]).lerp(J.mid[2], k);
        }
        this.tmpC.copy(this.tmpA).sub(this.tmpB).normalize();
        this.tmpC.y += (1 - u) * 0.14;
        this.tmpC.normalize();
        const pm = this.primaries[i];
        pm.position.copy(this.tmpA).addScaledVector(this.tmpC, -0.9);
        pm.quaternion.setFromUnitVectors(UP, this.tmpC);
      }
    }
    this.claws[0].position.copy(J.E);
    this.claws[1].position.copy(J.W);
    this.claws[1].scale.setScalar(0.85);
    this.tip.copy(J.tip[0]);
    this.elbow.copy(J.W);
  }

  applySkin(skin: GriffinSkin) {
    for (const fn of this.armRecolor) fn(skin);
    for (let i = 0; i < this.primMats.length; i++) {
      this.primMats[i].color.set(skin.wingPrimaryColors[i]);
    }
  }
}

// ------------------------------------------------------------------ dragon

// Dragon: bigger, wider, lower-slung and sleek (NOT tall!) with a long muscular armored tail.
const DRAGON_CTRL = [
  v3(0, 1.45, 8.9), v3(0, 0.95, 7.1), v3(0, 0.35, 4.9), v3(0, -0.05, 2.3), v3(0, -0.18, -0.4),
  v3(0, -0.2, -3.3), v3(0, -0.1, -6.3), v3(0, 0.02, -9.4), v3(0, 0.15, -12.6), v3(0, 0.28, -15.6), v3(0, 0.44, -18.6),
];
// ARK Griffin: compact muscular eagle-lion torso + long graceful whip tail (matches reference 4-views).
const GRIFFIN_CTRL = [
  v3(0, 2.05, 5.6), v3(0, 1.38, 4.4), v3(0, 0.52, 2.8), v3(0, 0.05, 1.1), v3(0, -0.12, -0.7),
  v3(0, 0.02, -2.5), v3(0, 0.04, -4.4), v3(0, -0.22, -6.6), v3(0, -0.28, -9.1), v3(0, -0.06, -11.7), v3(0, 0.22, -14.2),
];
// Owl Griffin: short, stocky, big-headed — a plump snow-owl body on a short spine
// with a brief tail (owls wear a short fan, never the griffin's long whip).
const OWL_CTRL = [
  v3(0, 1.95, 4.7), v3(0, 1.35, 3.9), v3(0, 0.55, 2.9), v3(0, 0.08, 1.8), v3(0, -0.08, -0.2),
  v3(0, 0.02, -2.0), v3(0, 0.1, -3.6), v3(0, 0.22, -5.2), v3(0, 0.34, -6.8), v3(0, 0.46, -8.2), v3(0, 0.58, -9.4),
];

/** Anatomical cross-section stations along spine s in [0..1]: [s, halfWidth rx, halfHeight ry, bottomKeel]. */
type ShapeStation = [number, number, number, number];
// Dragon: massive wide armored shoulders & chest (rx up to 2.25) while low/sleek vertically (ry ~1.18)
const DRAGON_SHAPE: ShapeStation[] = [
  [0.0, 0.92, 0.72, 0.0],
  [0.08, 1.06, 0.8, 0.0],
  [0.16, 1.5, 1.0, 0.0],
  [0.24, 2.14, 1.22, 0.0],
  [0.31, 2.32, 1.24, 0.0],
  [0.39, 2.08, 1.15, 0.0],
  [0.49, 1.72, 1.02, 0.0],
  [0.58, 1.24, 0.84, 0.0],
  [0.7, 0.82, 0.62, 0.0],
  [0.84, 0.48, 0.4, 0.0],
  [0.95, 0.24, 0.21, 0.0],
  [1.0, 0.12, 0.1, 0.0],
];
// ARK Griffin: broad deep-keeled avian breast -> sleek tucked feline waist -> muscular lion haunches -> thin lion tail
const GRIFFIN_SHAPE: ShapeStation[] = [
  [0.0, 0.76, 0.72, 0.0],
  [0.09, 1.04, 0.96, 0.08],
  [0.18, 1.48, 1.32, 0.28],
  [0.28, 1.8, 1.5, 0.42],
  [0.36, 1.62, 1.38, 0.26],
  [0.45, 1.22, 1.06, 0.02],
  [0.54, 1.5, 1.3, 0.04],
  [0.61, 1.14, 1.04, 0.0],
  [0.66, 0.26, 0.25, 0.0],
  [0.8, 0.2, 0.2, 0.0],
  [0.93, 0.15, 0.15, 0.0],
  [1.0, 0.12, 0.12, 0.0],
];

// Owl Griffin: huge round head station, plump deep breast, gentle waist (never the
// griffin's pinched middle), then a short thick tail base for the fan.
const OWL_SHAPE: ShapeStation[] = [
  [0.0, 1.02, 0.98, 0.0],
  [0.09, 1.18, 1.1, 0.1],
  [0.18, 1.55, 1.42, 0.3],
  [0.28, 1.85, 1.58, 0.4],
  [0.38, 1.7, 1.45, 0.28],
  [0.48, 1.35, 1.18, 0.1],
  [0.58, 1.5, 1.32, 0.06],
  [0.66, 1.15, 1.0, 0.0],
  [0.75, 0.62, 0.55, 0.0],
  [0.86, 0.42, 0.38, 0.0],
  [0.94, 0.3, 0.27, 0.0],
  [1.0, 0.2, 0.18, 0.0],
];

const _shape = { rx: 1, ry: 1, keel: 0 };
function shapeAt(s: number, stations: ShapeStation[], out = _shape) {
  for (let i = 1; i < stations.length; i++) {
    if (s <= stations[i][0]) {
      const [a, rxa, rya, ka] = stations[i - 1];
      const [b, rxb, ryb, kb] = stations[i];
      const t = (s - a) / (b - a);
      out.rx = rxa + (rxb - rxa) * t;
      out.ry = rya + (ryb - rya) * t;
      out.keel = ka + (kb - ka) * t;
      return out;
    }
  }
  const last = stations[stations.length - 1];
  out.rx = last[1];
  out.ry = last[2];
  out.keel = last[3];
  return out;
}

interface Feather {
  s: number; // attach point along spine
  side: number;
  yaw: number;
  pitch: number;
  len: number;
  width: number;
  wave: number;
}

const N = 58;
const K = 24;

interface Leg {
  i: number;
  rx: number;
  ry: number;
  side: number;
  front: boolean;
  upperLen: number;
  lowerLen: number;
  shoulderCap: THREE.Mesh;
  upper: THREE.Mesh;
  lower: THREE.Mesh;
  knee: THREE.Mesh;
  paw: THREE.Group;
  weight: Spring; // 0 = foot carried by the body, 1 = foot planted in the world
  on: boolean;
  swing: number; // -1 while planted
  planted: V3;
  from: V3;
  foot: V3;
}
const ANKLE = 0.32;

const boneDir = v3();
function placeBone(mesh: THREE.Mesh, a: V3, b: V3) {
  boneDir.copy(b).sub(a);
  const len = boneDir.length() || 1e-4;
  mesh.position.copy(a);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(UP, boneDir.divideScalar(len));
}

export class Dragon {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  readonly hitPoints: V3[] = Array.from({ length: 8 }, () => v3());
  readonly wingTipsWorld: [V3, V3] = [v3(), v3()];
  onFlap: ((strength: number) => void) | null = null;

  private rest: V3[];
  private shape: ShapeStation[];
  private paddle = 0;
  private spine = Array.from({ length: N }, () => v3());
  private frames = Array.from({ length: N }, () => ({ t: v3(), s: v3(), u: v3() }));
  private bodyPos = new Float32Array(N * (K + 1) * 3);
  private bodyNor = new Float32Array(N * (K + 1) * 3);
  private bodyGeo = new THREE.BufferGeometry();
  private ridgeGeo = new THREE.BufferGeometry();
  private ridgePos: Float32Array;
  private ridgeSegs: number[] = [];
  private head = new THREE.Group();
  private jaw = new THREE.Group();
  private mane: THREE.Mesh[] = [];
  private whiskers: DynamicTube[] = [];
  private legs: Leg[] = [];
  private wings: Wing[] = [];
  private feathers: Feather[] = [];
  private featherGeo = new THREE.BufferGeometry();
  private featherPos: Float32Array;
  private rider = new THREE.Group();
  private capeGeo = new THREE.BufferGeometry();
  private capePos: Float32Array;
  private reins: DynamicTube[] = [];

  private phase = 0;
  private phaseRate = new Spring(4);
  private amp = 0.7;
  private beatGain = new Spring(1);
  private beatTarget = 1;
  private fold = 0;
  private groundFold = new Spring();
  private footing = new Spring(); // 0 = flying, 1 = standing; blends posture between the two
  private heave = new Spring();
  private rock = new Spring();
  private neckTurn = new Spring();
  private neckLift = new Spring();
  private turnS = 0;
  private climbS = 0;
  private speedS = 0;
  // Integrated phases: a changing rate must never make a wave jump.
  private wave = 0;
  private wind = 0;
  private gait = 0;
  private wingSprings = [0, 1].map(() => Array.from({ length: 9 }, () => new Spring()));
  private wingsPosed = false;
  private trail: { t: number; yaw: number; pitch: number }[] = [];
  // Scratch temporaries to avoid per-frame GC allocations
  private tmpMat = new THREE.Matrix4();
  private tmpInv = new THREE.Matrix4();
  private tmpQ1 = new THREE.Quaternion();
  private tmpQ2 = new THREE.Quaternion();
  private tmpQ3 = new THREE.Quaternion();
  private tmpQ4 = new THREE.Quaternion();
  private tmpQ5 = new THREE.Quaternion();
  private tmpV1 = v3();
  private tmpV2 = v3();
  private tmpV3 = v3();
  private tmpV4 = v3();
  private tmpV5 = v3();
  private tmpV6 = v3();
  private tmpRein = new THREE.QuadraticBezierCurve3(v3(), v3(), v3());
  private whiskerCtrl = [v3(), v3(), v3(), v3(), v3()];
  private whiskerCurve = new THREE.CatmullRomCurve3(this.whiskerCtrl);
  private wingOpen = new Float64Array(9);
  private wingPose: WingPose = { t1: 0, t2: 0, t3: 0, t4: 0, sw1: 0, sw2: 0, sw3: 0, spread: 1, billow: 0 };
  private skinMats: {
    body?: THREE.MeshStandardMaterial;
    wing?: THREE.MeshStandardMaterial;
    feather?: THREE.MeshStandardMaterial;
    head?: THREE.MeshStandardMaterial;
    finger?: THREE.MeshStandardMaterial;
    claw?: THREE.MeshStandardMaterial;
    eye?: THREE.MeshStandardMaterial;
    crown?: THREE.MeshStandardMaterial;
    cheek?: THREE.MeshStandardMaterial;
    cere?: THREE.MeshStandardMaterial;
    beak?: THREE.MeshStandardMaterial;
    beakTip?: THREE.MeshStandardMaterial;
    eagleScale?: THREE.MeshStandardMaterial;
    eagleFeather?: THREE.MeshStandardMaterial;
    lionFur?: THREE.MeshStandardMaterial;
    elbowFlag?: THREE.MeshStandardMaterial;
    gapeMeshes?: THREE.Object3D[];
    wingBacklight?: { value: THREE.Color };
    crestRecolor?: (skin: GriffinSkin) => void;
    ridgeRecolor?: (skin: GriffinSkin) => void;
    featherRecolor?: (skin: GriffinSkin) => void;
    // Dragon-only materials recoloured by applyDragonSkin()
    dragonArmor?: THREE.MeshStandardMaterial;
    dragonBelly?: THREE.MeshStandardMaterial;
    dragonWhisker?: THREE.MeshStandardMaterial;
    dragonMane?: THREE.MeshStandardMaterial;
    dragonScute?: THREE.MeshStandardMaterial;
    dragonRidgeRecolor?: (skin: DragonSkin) => void;
    dragonFeatherRecolor?: (skin: DragonSkin) => void;
  } = {};
  /** 0..1 push of the current downstroke, fed back into the flight model. */
  stroke = 0;
  private tick = 0;

  constructor(tex: DragonTextures, readonly species: Species = "dragon") {
    this.rest = curvePoints(species === "dragon" ? DRAGON_CTRL : species === "owl" ? OWL_CTRL : GRIFFIN_CTRL, N);
    this.shape = species === "dragon" ? DRAGON_SHAPE : species === "owl" ? OWL_SHAPE : GRIFFIN_SHAPE;
    this.group.add(this.body);
    this.group.rotation.order = "YXZ";

    const griffin = this.species !== "dragon";
    const initG = getGriffinSkin("original");
    const skin = griffin
      ? rim(
          new THREE.MeshPhysicalMaterial({
            map: tex.griffinBody,
            normalMap: tex.griffinBodyNormal,
            normalScale: new THREE.Vector2(0.65, 0.65),
            roughness: 0.84,
            metalness: 0.0,
            sheen: 0.22,
            sheenRoughness: 0.55,
            sheenColor: new THREE.Color(initG.rimFur),
          }),
          initG.rimFur,
          0.1,
          "rimFur",
        )
      : rim(
          new THREE.MeshStandardMaterial({
            map: tex.scales,
            normalMap: tex.scaleNormal,
            normalScale: new THREE.Vector2(1.45, 1.45),
            roughness: 0.44,
            metalness: 0.12,
          }),
          "#a8ecff",
          0.22,
          "rimSkin",
        );
    this.skinMats.body = skin;
    const headNormal = tex.scaleNormal.clone();
    headNormal.repeat.set(2, 1.4);
    headNormal.needsUpdate = true;
    const headMat = griffin
      ? rim(
          new THREE.MeshPhysicalMaterial({
            color: initG.headCrown,
            roughness: 0.82,
            sheen: 0.5,
            sheenRoughness: 0.6,
            sheenColor: new THREE.Color(initG.rimHead),
            map: featherDetailTex(),
            bumpMap: featherDetailTex(),
            bumpScale: 0.18,
          }),
          initG.rimHead,
          0.14,
          "rimFurHead",
        )
      : rim(
          new THREE.MeshStandardMaterial({ color: "#1d88ad", normalMap: headNormal, normalScale: new THREE.Vector2(1.15, 1.15), roughness: 0.4, metalness: 0.14 }),
          "#a8ecff",
          0.26,
          "rimHead",
        );
    const darkTeal = rim(new THREE.MeshStandardMaterial({ color: "#135674", roughness: 0.46, metalness: 0.16 }), "#8de2f5", 0.24, "rimDark");
    const belly = new THREE.MeshStandardMaterial({ color: griffin ? initG.faceCheek : "#dcf0f0", roughness: griffin ? 0.78 : 0.52 });
    const mouth = new THREE.MeshStandardMaterial({ color: "#982b2e", roughness: 0.6 });
    const ivory = new THREE.MeshStandardMaterial({ color: griffin ? initG.claw : "#ede4cb", roughness: griffin ? 0.28 : 0.34, metalness: griffin ? 0.22 : 0.08 });
    const hornMat = rim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.22 }), "#f7ebd0", 0.26, "rimHorn");
    const maneMat = rim(
      griffin
        ? new THREE.MeshPhysicalMaterial({
            vertexColors: true,
            roughness: 0.82,
            side: THREE.DoubleSide,
            emissive: "#100e08",
            sheen: 0.35,
            sheenRoughness: 0.6,
            sheenColor: new THREE.Color(initG.rimFur),
            map: featherDetailTex(),
            bumpMap: featherDetailTex(),
            bumpScale: 0.18,
          })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, side: THREE.DoubleSide, emissive: "#0e1d24" }),
      griffin ? initG.rimFur : "#e8f6ff",
      griffin ? 0.16 : 0.38,
      griffin ? "rimManeGriffin" : "rimManeDragon",
    );
    const scuteMat = rim(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.16, side: THREE.DoubleSide }),
      "#ccf4ff",
      0.32,
      "rimScute",
    );
    const eyeMat = new THREE.MeshStandardMaterial({ color: griffin ? initG.eyeColor : "#ffbe2e", emissive: griffin ? initG.eyeEmissive : "#d97a00", emissiveIntensity: this.species === "griffin" ? 0.45 : 1.55, roughness: this.species === "griffin" ? 0.12 : 0.18 });
    const black = new THREE.MeshStandardMaterial({ color: "#090a0e", roughness: 0.24 });
    this.skinMats.head = headMat;
    this.skinMats.claw = ivory;
    this.skinMats.eye = eyeMat;
    if (!griffin) {
      this.skinMats.dragonArmor = darkTeal;
      this.skinMats.dragonBelly = belly;
      this.skinMats.dragonMane = maneMat;
      this.skinMats.dragonScute = scuteMat;
    }

    this.buildBody(skin);

    for (let i = 1; i < N - 3; i++) {
      const s = i / (N - 1);
      if (griffin) {
        if (s < 0.24) this.ridgeSegs.push(i);
      } else if (s < 0.21 || s > 0.4) {
        this.ridgeSegs.push(i);
      }
    }
    this.ridgePos = new Float32Array(this.ridgeSegs.length * 18);
    const ridgeCol = new Float32Array(this.ridgeSegs.length * 18);
    const paintRidge = (baseHex: string, tipHex: string, sideHex: string) => {
      const b = new THREE.Color(baseHex);
      const t = new THREE.Color(tipHex);
      const sd = new THREE.Color(sideHex);
      this.ridgeSegs.forEach((_, k) => {
        ridgeCol.set([b.r, b.g, b.b, t.r, t.g, t.b, sd.r, sd.g, sd.b, sd.r, sd.g, sd.b, t.r, t.g, t.b, b.r, b.g, b.b], k * 18);
      });
      const attr = this.ridgeGeo.attributes.color as THREE.BufferAttribute | undefined;
      if (attr) attr.needsUpdate = true;
    };
    paintRidge(griffin ? initG.ridgeColors[0] : "#166b8e", griffin ? initG.ridgeColors[1] : "#d8f6fc", griffin ? initG.ridgeColors[2] : "#49b8d8");
    this.ridgeGeo.setAttribute("position", new THREE.BufferAttribute(this.ridgePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.ridgeGeo.setAttribute("color", new THREE.BufferAttribute(ridgeCol, 3));
    if (griffin) this.skinMats.ridgeRecolor = (sk) => paintRidge(sk.ridgeColors[0], sk.ridgeColors[1], sk.ridgeColors[2]);
    else this.skinMats.dragonRidgeRecolor = (sk) => paintRidge(sk.ridge[0], sk.ridge[1], sk.ridge[2]);
    const ridge = new THREE.Mesh(this.ridgeGeo, griffin ? maneMat : scuteMat);
    ridge.frustumCulled = false;
    ridge.castShadow = true;
    this.body.add(ridge);

    if (this.species === "dragon") this.buildHead({ skin, headMat, darkTeal, belly, mouth, ivory, hornMat, maneMat, eyeMat, black });
    else if (this.species === "owl") this.buildOwlHead({ skin, headMat, darkTeal, belly, mouth, ivory, hornMat, maneMat, eyeMat, black });
    else this.buildGriffinHead({ skin, headMat, darkTeal, belly, mouth, ivory, hornMat, maneMat, eyeMat, black });
    this.buildLegs(skin, ivory);

    // wings with real leather-vein / feather-barb normal maps!
    const wingMat = griffin
      ? new THREE.MeshPhysicalMaterial({
          map: tex.griffinWing,
          normalMap: tex.griffinWingNormal,
          normalScale: new THREE.Vector2(1.0, 1.0),
          alphaTest: 0.35,
          side: THREE.DoubleSide,
          roughness: 0.8,
          sheen: 0.22,
          sheenRoughness: 0.5,
          sheenColor: new THREE.Color(initG.rimFur),
          emissive: initG.wingEmissive,
        })
      : new THREE.MeshStandardMaterial({
          map: tex.wing,
          normalMap: tex.wingNormal,
          normalScale: new THREE.Vector2(1.15, 1.15),
          side: THREE.DoubleSide,
          roughness: 0.48,
          metalness: 0.06,
          emissive: "#ffffff",
          emissiveMap: tex.wing,
          emissiveIntensity: 0.12,
        });
    const wingBacklight = { value: new THREE.Color(...(griffin ? initG.wingBacklight : [1.0, 0.78, 0.45])) };
    wingMat.onBeforeCompile = (shader) => {
      shader.uniforms.uBack = wingBacklight;
      shader.uniforms.uSunDir = SUN_UNIFORM;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uBack;")
        .replace(
          "#include <opaque_fragment>",
          `#if NUM_DIR_LIGHTS > 0
            float thru = pow(max(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0), 2.0);
            outgoingLight += diffuseColor.rgb * uBack * thru * ${griffin ? "0.42" : "0.85"};
          #endif
          #include <opaque_fragment>`,
        );
    };
    wingMat.customProgramCacheKey = () => (griffin ? "wingGriffin" : "wingDragon");
    const fingerMat = griffin
      ? rim(new THREE.MeshStandardMaterial({ color: initG.wingLeadBone, roughness: 0.76 }), initG.rimHead, 0.14, "rimFeatherBone")
      : rim(new THREE.MeshStandardMaterial({ color: "#b7dce4", roughness: 0.42, metalness: 0.14 }), "#e6faff", 0.3, "rimFinger");
    this.skinMats.wing = wingMat;
    this.skinMats.finger = fingerMat;
    this.skinMats.wingBacklight = wingBacklight;
    for (const side of [1, -1]) {
      const wing = new Wing(side, griffin, wingMat, griffin ? fingerMat : headMat, fingerMat, ivory, maneMat);
      this.wings.push(wing);
      this.body.add(wing.group);
    }

    // Tail plumage: elongated spade-shaped burnt-orange feather fan at tip of whip tail (matches top/bottom/side views!)
    if (griffin) {
      const fanCount = 15;
      for (let k = 0; k < fanCount; k++) {
        const u = k / (fanCount - 1) - 0.5;
        const owlFan = this.species === "owl";
        const a = u * 1.45;
        // Stagger attachment along tail tip (s = 0.88..0.99) so the fan forms an elongated leaf/spade silhouette!
        // The owl's fan is short and broad by comparison — no long whip tail.
        const attachS = owlFan ? 0.85 + (1 - Math.abs(u) * 2) * 0.12 : 0.88 + (1 - Math.abs(u) * 2) * 0.11;
        this.feathers.push({
          s: attachS,
          side: u < -0.05 ? -1 : u > 0.05 ? 1 : 0,
          yaw: a * (owlFan ? 0.62 : 0.55),
          pitch: 0.04,
          len: owlFan ? 3.1 - Math.abs(u) * 1.1 : 4.9 - Math.abs(u) * 2.4,
          width: owlFan ? 1.3 : 1.15,
          wave: 0.16,
        });
      }
      // Vibrant lime-green neck/chest plumage tufts flanking the shoulders
      for (let k = 0; k < 5; k++) {
        const s = 0.09 + k * 0.042;
        for (const side of [-1, 1]) {
          this.feathers.push({ s, side, yaw: side * 0.28, pitch: 0.1, len: 2.2 - k * 0.12, width: 0.9, wave: 0.14 });
        }
      }
    } else {
      for (let k = 0; k < 13; k++) {
        const a = (k / 12 - 0.5) * 1.65;
        this.feathers.push({ s: 1, side: 0, yaw: a, pitch: k % 2 ? 0.16 : -0.03, len: 5.8 - Math.abs(a) * 1.9 + (k % 2) * 0.7, width: 1.35, wave: 0.4 });
      }
      for (const a of [-0.16, 0.16]) this.feathers.push({ s: 1, side: 0, yaw: a, pitch: 0.06, len: 11.2, width: 0.82, wave: 0.95 });
      for (let k = 0; k < 6; k++) {
        const s = 0.62 + k * 0.065;
        for (const side of [-1, 1]) this.feathers.push({ s, side, yaw: side * 0.36, pitch: 0.12, len: 2.2 - k * 0.12, width: 0.62, wave: 0.18 });
      }
    }
    const SEG = 9;
    this.featherPos = new Float32Array(this.feathers.length * (SEG + 1) * 6);
    const fuv: number[] = [];
    const fcol = new Float32Array(this.feathers.length * (SEG + 1) * 6);
    const fidx: number[] = [];
    const paintFeathers = (aHex: string, bHex: string, cHex: string, shoulderHex?: string) => {
      const c0 = new THREE.Color(aHex);
      const c1 = new THREE.Color(bHex);
      const c2 = new THREE.Color(cHex);
      const sh = shoulderHex ? new THREE.Color(shoulderHex) : null;
      const tmp = new THREE.Color();
      let o = 0;
      this.feathers.forEach((ft) => {
        const isNeckTuft = griffin && ft.s < 0.5 && sh !== null;
        for (let j = 0; j <= SEG; j++) {
          const t = j / SEG;
          if (isNeckTuft) tmp.copy(sh!).lerp(c2, t * 0.45);
          else if (t < 0.55) tmp.copy(c0).lerp(c1, t / 0.55);
          else tmp.copy(c1).lerp(c2, (t - 0.55) / 0.45);
          fcol[o++] = tmp.r;
          fcol[o++] = tmp.g;
          fcol[o++] = tmp.b;
          fcol[o++] = tmp.r;
          fcol[o++] = tmp.g;
          fcol[o++] = tmp.b;
        }
      });
      const attr = this.featherGeo.attributes.color as THREE.BufferAttribute | undefined;
      if (attr) attr.needsUpdate = true;
    };
    this.feathers.forEach((_f, fi) => {
      for (let j = 0; j <= SEG; j++) {
        const t = j / SEG;
        fuv.push(0, t, 1, t);
        if (j < SEG) {
          const a = fi * (SEG + 1) * 2 + j * 2;
          fidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    });
    paintFeathers(
      griffin ? initG.tailVertColors[0] : "#228fb4",
      griffin ? initG.tailVertColors[1] : "#9ae0ec",
      griffin ? initG.tailVertColors[2] : "#f7eed6",
      griffin ? initG.eagleFeather : undefined,
    );
    this.featherGeo.setAttribute("position", new THREE.BufferAttribute(this.featherPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.featherGeo.setAttribute("uv", new THREE.Float32BufferAttribute(fuv, 2));
    this.featherGeo.setAttribute("color", new THREE.BufferAttribute(fcol, 3));
    this.featherGeo.setIndex(fidx);
    const featherMat = griffin
      ? new THREE.MeshPhysicalMaterial({
          map: tex.griffinFeather,
          vertexColors: true,
          alphaTest: 0.3,
          side: THREE.DoubleSide,
          roughness: 0.82,
          sheen: 0.6,
          sheenRoughness: 0.55,
          sheenColor: new THREE.Color(initG.rimFur),
          emissive: "#100c06",
        })
      : new THREE.MeshStandardMaterial({
          map: tex.feather,
          vertexColors: true,
          alphaTest: 0.3,
          side: THREE.DoubleSide,
          roughness: 0.6,
          emissive: "#0c1a1c",
        });
    if (griffin) {
      this.skinMats.feather = featherMat;
      this.skinMats.featherRecolor = (sk) => paintFeathers(sk.tailVertColors[0], sk.tailVertColors[1], sk.tailVertColors[2], sk.eagleFeather);
    } else {
      this.skinMats.dragonFeatherRecolor = (sk) => paintFeathers(sk.feather[0], sk.feather[1], sk.feather[2]);
    }
    const featherMesh = new THREE.Mesh(this.featherGeo, featherMat);
    featherMesh.frustumCulled = false;
    featherMesh.castShadow = true;
    this.body.add(featherMesh);

    this.capePos = this.buildRider();
    this.body.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;
      }
    });
    this.update({ time: 0, dt: 0.016, flight: new Flight() });
  }

  private buildBody(mat: THREE.Material) {
    const griffin = this.species !== "dragon";
    const uv = new Float32Array(N * (K + 1) * 2);
    const idx: number[] = [];
    let len = 0;
    for (let i = 0; i < N; i++) {
      if (i > 0) len += this.rest[i].distanceTo(this.rest[i - 1]);
      for (let k = 0; k <= K; k++) {
        const o = i * (K + 1) + k;
        uv[o * 2] = k / K;
        uv[o * 2 + 1] = griffin ? 1 - i / (N - 1) : len / 5.4;
        if (i < N - 1 && k < K) {
          const a = o;
          const b = o + K + 1;
          idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
    this.bodyGeo.setAttribute("position", new THREE.BufferAttribute(this.bodyPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.bodyGeo.setAttribute("normal", new THREE.BufferAttribute(this.bodyNor, 3).setUsage(THREE.DynamicDrawUsage));
    this.bodyGeo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    this.bodyGeo.setIndex(idx);
    const mesh = new THREE.Mesh(this.bodyGeo, mat);
    this.body.add(mesh);
  }

  /** Sculpted angular reptilian dragon head (NO toy sphere skull or bug eyes). */
  private buildHead(m: Record<string, THREE.Material>) {
    const h = this.head;
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = h) => {
      const mesh = new THREE.Mesh(g, mat);
      parent.add(mesh);
      return mesh;
    };

    // Single seamless sculpted reptilian cranium -> orbital brow -> tapered armored snout
    add(
      loft(
        [
          [-0.25, 0.16, 1.02, 0.72, 0.84, 0.12],
          [0.45, 0.22, 1.16, 0.76, 0.78, 0.18],
          [1.15, 0.24, 0.96, 0.64, 0.68, 0.22],
          [1.9, 0.16, 0.72, 0.44, 0.56, 0.2],
          [2.75, 0.12, 0.58, 0.35, 0.52, 0.16],
          [3.42, 0.14, 0.6, 0.36, 0.55, 0.12],
          [3.88, 0.08, 0.36, 0.24, 0.58, 0.06],
        ],
        16,
      ),
      m.headMat,
    );
    // Armored nasal crest along top of snout
    add(
      loft(
        [
          [0.7, 0.72, 0.28, 0.16, 0.4, 0.35],
          [1.75, 0.56, 0.22, 0.14, 0.4, 0.35],
          [2.75, 0.46, 0.19, 0.12, 0.4, 0.3],
          [3.55, 0.44, 0.22, 0.13, 0.4, 0.2],
        ],
        10,
      ),
      m.darkTeal,
    );

    // Sharp overhanging bony brow shelves, cheek horn-plates, recessed slit-pupil eyes & flared nostrils
    for (const s of [-1, 1]) {
      // Sweeping supraorbital brow crest overhanging the eye socket
      const brow = add(
        loft(
          [
            [0.45, 0.62, 0.2, 0.13, 0.4, 0.3],
            [1.15, 0.68, 0.26, 0.15, 0.35, 0.4],
            [1.82, 0.52, 0.18, 0.11, 0.4, 0.3],
          ],
          8,
        ),
        m.darkTeal,
      );
      brow.position.set(s * 0.64, 0.02, 0);
      brow.rotation.set(-0.08, s * 0.14, s * 0.26);

      // Angular cheekbone armor ridge + swept-back jugal horn spikes
      const cheek = add(
        loft(
          [
            [0.1, -0.05, 0.28, 0.24, 0.6],
            [0.85, -0.02, 0.24, 0.2, 0.6],
            [1.65, -0.04, 0.16, 0.13, 0.6],
          ],
          8,
        ),
        m.darkTeal,
      );
      cheek.position.set(s * 0.84, 0, 0);

      for (const [yOff, zOff, len] of [
        [0.18, 0.12, 1.05],
        [-0.08, 0.22, 0.85],
        [-0.28, 0.42, 0.65],
      ]) {
        const sp = new THREE.ConeGeometry(0.11, len, 5);
        sp.translate(0, len / 2, 0);
        const sm = add(sp, m.hornMat);
        sm.position.set(s * 0.94, yOff, zOff);
        sm.quaternion.setFromUnitVectors(UP, v3(s * 0.52, 0.14, -0.84).normalize());
      }

      // Recessed fierce reptilian eye tucked UNDER the brow shelf (no bulging bug eyes!)
      const eyeG = new THREE.SphereGeometry(0.19, 14, 10);
      eyeG.scale(0.65, 0.78, 1.18);
      const eye = add(eyeG, m.eyeMat);
      eye.position.set(s * 0.72, 0.42, 1.38);
      const pupilG = new THREE.SphereGeometry(0.085, 10, 8);
      pupilG.scale(0.4, 1.45, 0.45);
      const pupil = add(pupilG, m.black);
      pupil.position.set(s * 0.84, 0.42, 1.44);

      // Slit nostrils at flared snout tip
      const nosG = new THREE.SphereGeometry(0.1, 8, 6);
      nosG.scale(0.75, 0.55, 1.45);
      const nos = add(nosG, m.black);
      nos.position.set(s * 0.28, 0.36, 3.55);

      // Interlocking upper fangs & teeth
      for (let k = 0; k < 6; k++) {
        const len = k === 1 ? 0.62 : k === 0 ? 0.44 : 0.26;
        const t = new THREE.ConeGeometry(k === 1 ? 0.082 : 0.062, len, 5);
        t.rotateX(Math.PI);
        const tooth = add(t, m.ivory);
        tooth.position.set(s * (0.42 - k * 0.015), -0.1 - (k === 1 ? 0.12 : 0), 3.38 - k * 0.36);
      }
    }
    add(loft([[0.65, -0.06, 0.6, 0.14], [2.2, -0.08, 0.42, 0.07], [3.35, -0.05, 0.3, 0.05]], 10), m.mouth);

    // Heavy angular articulated lower jaw with chin spur
    this.jaw.position.set(0, -0.22, 0.78);
    h.add(this.jaw);
    add(
      loft(
        [
          [-0.1, -0.06, 0.8, 0.34, 0.68],
          [0.95, -0.16, 0.58, 0.24, 0.62],
          [1.95, -0.16, 0.42, 0.18, 0.6],
          [2.75, -0.09, 0.3, 0.14, 0.68],
        ],
        12,
      ),
      m.belly,
      this.jaw,
    );
    add(loft([[0.1, 0.09, 0.5, 0.06], [2.3, 0.02, 0.24, 0.04]], 8), m.mouth, this.jaw);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        const t = add(new THREE.ConeGeometry(0.06, k === 0 ? 0.4 : 0.22, 5), m.ivory, this.jaw);
        t.position.set(s * (0.28 + k * 0.032), 0.08 + (k === 0 ? 0.08 : 0), 2.52 - k * 0.38);
      }
    }

    // Swept-back branching bone-gold stag horns (matching Above the Forgotten Kingdom)
    const baseHornC = new THREE.Color("#6e5e3f");
    const tipHornC = new THREE.Color("#f3e9cf");
    for (const s of [-1, 1]) {
      const horn = curvePoints(
        [v3(s * 0.45, 0.68, 0.32), v3(s * 0.88, 1.18, -0.45), v3(s * 1.38, 1.58, -1.65), v3(s * 1.82, 1.88, -2.95), v3(s * 2.08, 2.12, -4.05)],
        28,
      );
      const tube = new DynamicTube(28, 8, (t) => (0.31 * (1 - t) + 0.028) * (1 + 0.08 * Math.sin(t * 65)), m.hornMat, (t) => baseHornC.clone().lerp(tipHornC, t));
      tube.set(horn);
      h.add(tube.mesh);
      const tine1 = curvePoints([v3(s * 1.08, 1.35, -0.95), v3(s * 1.46, 2.05, -1.35), v3(s * 1.66, 2.68, -1.85)], 10);
      const tt = new DynamicTube(10, 6, (t) => 0.145 * (1 - t) + 0.018, m.hornMat, (t) => baseHornC.clone().lerp(tipHornC, 0.35 + t * 0.65));
      tt.set(tine1);
      h.add(tt.mesh);
      const tine2 = curvePoints([v3(s * 1.56, 1.72, -2.18), v3(s * 2.08, 2.12, -2.7), v3(s * 2.42, 2.45, -3.35)], 10);
      const t2 = new DynamicTube(10, 6, (t) => 0.115 * (1 - t) + 0.015, m.hornMat, (t) => baseHornC.clone().lerp(tipHornC, 0.5 + t * 0.5));
      t2.set(tine2);
      h.add(t2.mesh);
    }

    // Silky pearl-white & icy-aqua flowing neck mane & chin locks
    const rnd = mulberry32(44);
    for (const s of [-1, 1]) {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 28; i++) {
        const a = s * (0.22 + rnd() * 2.1);
        const z = 0.25 - rnd() * 2.6;
        const base = v3(Math.sin(a) * 0.88, 0.08 + Math.cos(a) * 0.55, z);
        const dir = v3(Math.sin(a) * 0.68, Math.cos(a) * 0.18 - 0.06, -1.2);
        parts.push(gradientCone(0.28, 2.1 + rnd() * 2.4, 0.34, "#a6ced9", "#fbf8ef", base, dir));
      }
      for (let i = 0; i < 5; i++) {
        parts.push(gradientCone(0.13, 1.1 + rnd() * 0.8, 0.38, "#cfe4ea", "#ffffff", v3(s * 0.24 * rnd(), -0.46, 1.9 - i * 0.38), v3(s * 0.22, -0.58, -1)));
      }
      const g = mergeGeometries(parts)!;
      const mesh = add(g, m.maneMat);
      this.mane.push(mesh);
    }

    // Long flowing pearl-white tendrils / whiskers (2 per side)
    const whiskerMat = rim(new THREE.MeshStandardMaterial({ color: "#f5f1e6", roughness: 0.42, metalness: 0.1, emissive: "#1c2226" }), "#ffffff", 0.38, "rimWhisker");
    this.skinMats.dragonWhisker = whiskerMat;
    for (let k = 0; k < 4; k++) {
      const tube = new DynamicTube(26, 5, (t) => 0.082 * (1 - t) + 0.014, whiskerMat);
      this.whiskers.push(tube);
      h.add(tube.mesh);
    }
    this.head.scale.setScalar(1.16);
    this.body.add(h);
  }

  /** Sculpted realistic ARK Griffin Eagle Head (aerodynamic raptor skull loft, zero toy spheres). */
  private buildGriffinHead(m: Record<string, THREE.Material>) {
    const h = this.head;
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = h) => {
      const mesh = new THREE.Mesh(g, mat);
      parent.add(mesh);
      return mesh;
    };
    const initG = getGriffinSkin("original");
    const crownFur = new THREE.MeshPhysicalMaterial({ color: initG.headCrown, roughness: 0.85, sheen: 0.55, sheenRoughness: 0.6, sheenColor: new THREE.Color(initG.rimHead), map: featherDetailTex(), bumpMap: featherDetailTex(), bumpScale: 0.18 });
    const creamFace = new THREE.MeshPhysicalMaterial({ color: initG.faceCheek, roughness: 0.88, sheen: 0.5, sheenRoughness: 0.65, sheenColor: new THREE.Color(initG.rimHead), map: featherDetailTex(), bumpMap: featherDetailTex(), bumpScale: 0.18 });
    const cereMat = new THREE.MeshStandardMaterial({ color: initG.cere, roughness: 0.38 });
    const beakSlate = new THREE.MeshPhysicalMaterial({ color: initG.beak, roughness: 0.3, metalness: 0.08, clearcoat: 0.45, clearcoatRoughness: 0.4 });
    const beakTip = new THREE.MeshPhysicalMaterial({ color: initG.beakTip, roughness: 0.26, metalness: 0.1, clearcoat: 0.5, clearcoatRoughness: 0.35 });
    const gapeMeshes: THREE.Object3D[] = [];
    this.skinMats.crown = crownFur;
    this.skinMats.cheek = creamFace;
    this.skinMats.cere = cereMat;
    this.skinMats.beak = beakSlate;
    this.skinMats.beakTip = beakTip;
    this.skinMats.gapeMeshes = gapeMeshes;

    // Sculpted aerodynamic eagle cranium (flat fierce crown, wide muscular cheeks, tapered face)
    add(
      loft(
        [
          [-0.45, 0.18, 0.96, 0.82, 0.88, 0.06],
          [0.2, 0.24, 1.04, 0.84, 0.82, 0.1],
          [0.85, 0.22, 0.84, 0.68, 0.72, 0.12],
          [1.35, 0.16, 0.56, 0.48, 0.68, 0.08],
        ],
        16,
      ),
      crownFur,
    );
    // Creamy-white feathered lower cheeks, chin & upper throat sculpted cleanly underneath the crown
    add(
      loft(
        [
          [-0.35, -0.14, 0.94, 0.62, 0.95],
          [0.35, -0.16, 0.98, 0.6, 0.92],
          [0.95, -0.14, 0.72, 0.44, 0.88],
          [1.18, -0.1, 0.5, 0.3, 0.84],
        ],
        14,
      ),
      creamFace,
    );

    // Sculpted golden-yellow raptor cere bridging skull to beak
    add(
      loft(
        [
          [1.18, 0.18, 0.48, 0.37, 0.55, 0.16],
          [1.56, 0.2, 0.44, 0.35, 0.55, 0.18],
          [1.82, 0.18, 0.39, 0.31, 0.55, 0.18],
        ],
        12,
      ),
      cereMat,
    );
    for (const s of [-1, 1]) {
      const nos = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), m.black);
      nos.scale.set(0.8, 0.65, 1.35);
      nos.position.set(s * 0.19, 0.32, 1.66);
      h.add(nos);
    }

    // Compact, deep, curved slate-blue eagle beak with razor-sharp downward hook
    const upper = add(
      loft(
        [
          [1.68, 0.18, 0.39, 0.33, 0.42, 0.28],
          [2.08, 0.14, 0.31, 0.29, 0.4, 0.3],
          [2.42, 0.03, 0.22, 0.24, 0.42, 0.32],
          [2.55, -0.06, 0.1, 0.13, 0.5, 0.3],
          [2.65, -0.16, 0.14, 0.17, 0.48, 0.28],
          [2.76, -0.38, 0.075, 0.09, 0.6, 0.18],
        ],
        14,
      ),
      beakSlate,
    );
    void upper;
    const hookGeo = new THREE.ConeGeometry(0.07, 0.36, 10);
    hookGeo.translate(0, 0.24, 0);
    const hook = add(hookGeo, beakTip);
    hook.position.set(0, -0.34, 2.75);
    hook.rotation.set(Math.PI * 0.9, 0, 0);

    this.jaw.position.set(0, -0.1, 1.15);
    h.add(this.jaw);
    add(
      loft(
        [
          [0.05, 0.02, 0.35, 0.15, 0.72],
          [0.52, -0.02, 0.26, 0.12, 0.72],
          [0.95, -0.06, 0.16, 0.09, 0.75],
          [1.22, -0.1, 0.085, 0.055, 0.8],
        ],
        10,
      ),
      beakTip,
      this.jaw,
    );
    add(loft([[0.1, 0.11, 0.28, 0.05], [0.95, 0.07, 0.14, 0.04]], 8), m.mouth, this.jaw);

    const crestParts: THREE.BufferGeometry[] = [];
    const crestMeta: { start: number; count: number; kind: "crest" | "cheek" | "nape" | "napeAlt"; tArr: Float32Array }[] = [];
    let cCursor = 0;
    const pushFeather = (g: THREE.BufferGeometry, kind: "crest" | "cheek" | "nape" | "napeAlt", len: number, origin: V3) => {
      const pos = g.attributes.position;
      const tArr = new Float32Array(pos.count);
      for (let v = 0; v < pos.count; v++) {
        const dx = pos.getX(v) - origin.x;
        const dy = pos.getY(v) - origin.y;
        const dz = pos.getZ(v) - origin.z;
        tArr[v] = clamp(Math.sqrt(dx * dx + dy * dy + dz * dz) / Math.max(0.2, len), 0, 1);
      }
      crestMeta.push({ start: cCursor, count: pos.count, kind, tArr });
      cCursor += pos.count;
      crestParts.push(g);
    };

    const rnd = mulberry32(77);
    for (const s of [-1, 1]) {
      const brow = add(
        loft(
          [
            [0.35, 0.56, 0.22, 0.11, 0.3],
            [0.92, 0.58, 0.25, 0.12, 0.28],
            [1.42, 0.46, 0.16, 0.09, 0.32],
          ],
          8,
        ),
        crownFur,
      );
      brow.position.set(s * 0.52, 0.04, 0);
      brow.rotation.set(-0.14, s * 0.22, s * 0.34);

      const ring = new THREE.Mesh(new THREE.SphereGeometry(0.175, 12, 10), beakTip);
      ring.scale.set(0.55, 0.86, 1.05);
      ring.position.set(s * 0.64, 0.36, 1.06);
      h.add(ring);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), m.eyeMat);
      eye.scale.set(0.58, 0.82, 0.98);
      eye.position.set(s * 0.68, 0.36, 1.09);
      h.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), m.black);
      pupil.scale.set(0.5, 1.05, 0.72);
      pupil.position.set(s * 0.75, 0.36, 1.13);
      h.add(pupil);

      const gape = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.55), cereMat);
      gape.position.set(s * 0.38, -0.04, 1.18);
      gape.rotation.set(-0.08, s * 0.16, 0);
      gape.visible = initG.gapeLine;
      h.add(gape);
      gapeMeshes.push(gape);

      for (let k = 0; k < 8; k++) {
        const t = k / 7;
        const len = 1.0 + (1 - t) * 0.3;
        const base = v3(s * (0.12 + t * 0.56), 0.82 - t * 0.32, 0.25 - t * 0.58);
        const dir = v3(s * (0.2 + t * 0.3), 0.3 - t * 0.12, -1.25);
        pushFeather(gradientCone(0.26, len, 0.32, "#ffffff", "#ffffff", base, dir), "crest", len, base);
      }
      for (let k = 0; k < 9; k++) {
        const t = k / 8;
        const len = 0.85 + rnd() * 0.35;
        const base = v3(s * (0.72 - t * 0.18), 0.12 - t * 0.44, 0.48 - t * 0.58);
        const dir = v3(s * (0.4 - t * 0.15), -0.06 - t * 0.18, -1.2);
        pushFeather(gradientCone(0.22, len, 0.34, "#ffffff", "#ffffff", base, dir), "cheek", len, base);
      }
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 22; i++) {
        const a = s * (0.06 + rnd() * 1.75);
        const len = 1.15 + rnd() * 0.7;
        const base = v3(Math.sin(a) * 0.78, 0.18 + Math.cos(a) * 0.62, -0.05 - rnd() * 1.45);
        const dir = v3(Math.sin(a) * 0.42, Math.cos(a) * 0.16, -1.15);
        pushFeather(gradientCone(0.29, len, 0.34, "#ffffff", "#ffffff", base, dir), i % 3 === 0 ? "napeAlt" : "nape", len, base);
      }
    }
    const mergedCrest = mergeGeometries(crestParts)!;
    const recolorCrest = (sk: GriffinSkin) => {
      const col = mergedCrest.attributes.color as THREE.BufferAttribute;
      const c0 = new THREE.Color();
      const c1 = new THREE.Color();
      const c = new THREE.Color();
      for (const meta of crestMeta) {
        if (meta.kind === "crest") {
          c0.set(sk.crestBase);
          c1.set(sk.crestTip);
        } else if (meta.kind === "cheek") {
          c0.set(sk.cheekRuffBase);
          c1.set(sk.cheekRuffTip);
        } else if (meta.kind === "napeAlt") {
          c0.set(sk.napeAlt);
          c1.set(sk.napeTip);
        } else {
          c0.set(sk.napeBase);
          c1.set(sk.napeTip);
        }
        for (let v = 0; v < meta.count; v++) {
          c.copy(c0).lerp(c1, meta.tArr[v]);
          col.setXYZ(meta.start + v, c.r, c.g, c.b);
        }
      }
      col.needsUpdate = true;
    };
    recolorCrest(initG);
    this.skinMats.crestRecolor = recolorCrest;
    const crestMesh = add(mergedCrest, m.maneMat);
    this.mane.push(crestMesh);

    this.head.scale.setScalar(1.14);
    this.body.add(h);
  }

  /**
   * Owl Griffin head: a big round feathered facial disc holding huge forward
   * eyes and a tiny hooked beak set deep between them — unmistakably an owl,
   * never an eagle. The disc recolours through the cheek slot, its rim
   * through the crown slot, so every owl plumage dresses the face correctly.
   */
  private buildOwlHead(m: Record<string, THREE.Material>) {
    const h = this.head;
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = h) => {
      const mesh = new THREE.Mesh(g, mat);
      parent.add(mesh);
      return mesh;
    };
    const initG = getGriffinSkin("original");
    const crownFur = new THREE.MeshPhysicalMaterial({ color: initG.headCrown, roughness: 0.88, sheen: 0.55, sheenRoughness: 0.6, sheenColor: new THREE.Color(initG.rimHead), map: featherDetailTex(), bumpMap: featherDetailTex(), bumpScale: 0.18 });
    const creamFace = new THREE.MeshPhysicalMaterial({ color: initG.faceCheek, roughness: 0.9, sheen: 0.5, sheenRoughness: 0.65, sheenColor: new THREE.Color(initG.rimHead), map: featherDetailTex(), bumpMap: featherDetailTex(), bumpScale: 0.18 });
    const cereMat = new THREE.MeshStandardMaterial({ color: initG.cere, roughness: 0.42 });
    const beakSlate = new THREE.MeshPhysicalMaterial({ color: initG.beak, roughness: 0.32, metalness: 0.08, clearcoat: 0.45, clearcoatRoughness: 0.4 });
    const beakTip = new THREE.MeshPhysicalMaterial({ color: initG.beakTip, roughness: 0.28, metalness: 0.1, clearcoat: 0.5, clearcoatRoughness: 0.35 });
    this.skinMats.crown = crownFur;
    this.skinMats.cheek = creamFace;
    this.skinMats.cere = cereMat;
    this.skinMats.beak = beakSlate;
    this.skinMats.beakTip = beakTip;
    this.skinMats.gapeMeshes = [];

    // Big round owl cranium — wider and shorter than the eagle's tapered skull
    add(
      loft(
        [
          [-0.55, 0.22, 1.02, 0.94, 0.9, 0.08],
          [0.15, 0.26, 1.12, 1.0, 0.84, 0.12],
          [0.8, 0.2, 0.98, 0.86, 0.78, 0.1],
          [1.25, 0.08, 0.78, 0.66, 0.8, 0.06],
        ],
        16,
      ),
      crownFur,
    );
    // Feathered lower head / throat underneath the crown
    add(
      loft(
        [
          [-0.45, -0.18, 1.0, 0.66, 0.92],
          [0.3, -0.2, 1.02, 0.64, 0.9],
          [0.95, -0.14, 0.86, 0.52, 0.88],
          [1.35, -0.06, 0.6, 0.4, 0.84],
        ],
        14,
      ),
      creamFace,
    );

    // The facial disc: a flattened oval plate facing forward...
    const discGeo = new THREE.CylinderGeometry(0.8, 0.86, 0.24, 24);
    discGeo.rotateX(Math.PI / 2);
    const disc = add(discGeo, creamFace);
    disc.position.set(0, 0.24, 1.06);
    disc.scale.set(0.94, 1.08, 1);
    disc.rotation.x = -0.05;
    // ...ringed by a darker feather rim, with soft heart-shaped lobes up top
    const discRim = new THREE.Mesh(new THREE.TorusGeometry(0.79, 0.1, 10, 28), crownFur);
    discRim.position.set(0, 0.24, 1.14);
    discRim.scale.set(0.94, 1.08, 1);
    h.add(discRim);
    for (const sd of [-1, 1]) {
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), crownFur);
      lobe.position.set(sd * 0.2, 1.0, 1.08);
      lobe.scale.set(1, 0.85, 0.55);
      h.add(lobe);
    }

    // Small cere patch at the disc's centre, mostly hidden behind the beak
    const cere = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), cereMat);
    cere.position.set(0, 0.2, 1.16);
    cere.scale.set(0.85, 0.6, 0.45);
    h.add(cere);

    // Tiny hooked owl beak, set deep in the disc between and below the eyes
    add(
      loft(
        [
          [1.12, 0.12, 0.17, 0.2, 0.45, 0.3],
          [1.34, 0.06, 0.13, 0.16, 0.48, 0.3],
          [1.5, -0.08, 0.09, 0.12, 0.5, 0.28],
          [1.6, -0.22, 0.05, 0.07, 0.55, 0.2],
        ],
        12,
      ),
      beakSlate,
    );
    const hookGeo = new THREE.ConeGeometry(0.055, 0.3, 8);
    hookGeo.translate(0, 0.15, 0);
    const hook = add(hookGeo, beakTip);
    hook.position.set(0, -0.18, 1.56);
    hook.rotation.set(Math.PI * 0.85, 0, 0);

    this.jaw.position.set(0, -0.16, 0.85);
    h.add(this.jaw);
    add(
      loft(
        [
          [0.05, 0.0, 0.2, 0.1, 0.72],
          [0.45, -0.02, 0.14, 0.08, 0.72],
          [0.78, -0.05, 0.08, 0.05, 0.75],
        ],
        10,
      ),
      beakTip,
      this.jaw,
    );

    // Huge forward-facing turquoise eyes, ringed dark, close-set in the disc
    for (const sd of [-1, 1]) {
      const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.05, 8, 20), beakTip);
      eyeRing.position.set(sd * 0.36, 0.44, 1.21);
      h.add(eyeRing);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), m.eyeMat);
      eye.scale.set(1, 1.08, 0.55);
      eye.position.set(sd * 0.36, 0.44, 1.19);
      h.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 8), m.black);
      pupil.scale.set(0.8, 1.15, 0.5);
      pupil.position.set(sd * 0.37, 0.44, 1.3);
      h.add(pupil);
    }

    // Feather fringe around the disc + a short smooth nape (no eagle crest!)
    const crestParts: THREE.BufferGeometry[] = [];
    const crestMeta: { start: number; count: number; kind: "crest" | "cheek" | "nape" | "napeAlt"; tArr: Float32Array }[] = [];
    let cCursor = 0;
    const pushFeather = (g: THREE.BufferGeometry, kind: "crest" | "cheek" | "nape" | "napeAlt", len: number, origin: V3) => {
      const pos = g.attributes.position;
      const tArr = new Float32Array(pos.count);
      for (let v = 0; v < pos.count; v++) {
        const dx = pos.getX(v) - origin.x;
        const dy = pos.getY(v) - origin.y;
        const dz = pos.getZ(v) - origin.z;
        tArr[v] = clamp(Math.sqrt(dx * dx + dy * dy + dz * dz) / Math.max(0.2, len), 0, 1);
      }
      crestMeta.push({ start: cCursor, count: pos.count, kind, tArr });
      cCursor += pos.count;
      crestParts.push(g);
    };
    const rnd = mulberry32(131);
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      const len = 0.8 + rnd() * 0.3;
      const base = v3(Math.cos(a) * 0.7, 0.24 + Math.sin(a) * 0.8, 0.92);
      const dir = v3(Math.cos(a) * 0.5, Math.sin(a) * 0.5, -0.9);
      pushFeather(gradientCone(0.22, len, 0.34, "#ffffff", "#ffffff", base, dir), "cheek", len, base);
    }
    for (let k = 0; k < 10; k++) {
      const len = 0.75 + rnd() * 0.4;
      const base = v3((rnd() - 0.5) * 1.2, 0.85, 0.3 - rnd() * 1.1);
      const dir = v3((rnd() - 0.5) * 0.5, 0.25, -1);
      pushFeather(gradientCone(0.24, len, 0.32, "#ffffff", "#ffffff", base, dir), "crest", len, base);
    }
    for (const sd of [-1, 1]) {
      for (let i = 0; i < 14; i++) {
        const a = sd * (0.06 + rnd() * 1.75);
        const len = 1.1 + rnd() * 0.7;
        const base = v3(Math.sin(a) * 0.85, 0.18 + Math.cos(a) * 0.68, -0.05 - rnd() * 1.15);
        const dir = v3(Math.sin(a) * 0.42, Math.cos(a) * 0.26 + 0.05, -1.15);
        pushFeather(gradientCone(0.27, len, 0.34, "#ffffff", "#ffffff", base, dir), i % 3 === 0 ? "napeAlt" : "nape", len, base);
      }
    }
    const mergedCrest = mergeGeometries(crestParts)!;
    const recolorCrest = (sk: GriffinSkin) => {
      const col = mergedCrest.attributes.color as THREE.BufferAttribute;
      const c0 = new THREE.Color();
      const c1 = new THREE.Color();
      const c = new THREE.Color();
      for (const meta of crestMeta) {
        if (meta.kind === "crest") {
          c0.set(sk.crestBase);
          c1.set(sk.crestTip);
        } else if (meta.kind === "cheek") {
          c0.set(sk.cheekRuffBase);
          c1.set(sk.cheekRuffTip);
        } else if (meta.kind === "napeAlt") {
          c0.set(sk.napeAlt);
          c1.set(sk.napeTip);
        } else {
          c0.set(sk.napeBase);
          c1.set(sk.napeTip);
        }
        for (let v = 0; v < meta.count; v++) {
          c.copy(c0).lerp(c1, meta.tArr[v]);
          col.setXYZ(meta.start + v, c.r, c.g, c.b);
        }
      }
      col.needsUpdate = true;
    };
    recolorCrest(initG);
    this.skinMats.crestRecolor = recolorCrest;
    const crestMesh = add(mergedCrest, m.maneMat);
    this.mane.push(crestMesh);

    this.head.scale.setScalar(1.3);
    this.body.add(h);
  }

  private buildLegs(skin: THREE.Material, claw: THREE.Material) {
    const griffin = this.species !== "dragon";
    const owl = this.species === "owl";
    const initG = getGriffinSkin("original");
    const eagleScale = griffin ? new THREE.MeshPhysicalMaterial({ color: initG.eagleScale, roughness: 0.48, metalness: 0.05, clearcoat: 0.3, clearcoatRoughness: 0.5, bumpMap: featherDetailTex(), bumpScale: 0.25 }) : null;
    const eagleFeather = griffin ? new THREE.MeshPhysicalMaterial({ color: initG.eagleFeather, roughness: 0.85, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(initG.rimFur), map: featherDetailTex(), bumpMap: featherDetailTex(), bumpScale: 0.18 }) : null;
    const lionFur = griffin ? new THREE.MeshPhysicalMaterial({ color: initG.lionFur, roughness: 0.88, sheen: 0.45, sheenRoughness: 0.7, sheenColor: new THREE.Color(initG.rimFur), bumpMap: featherDetailTex(), bumpScale: 0.18 }) : null;
    const elbowFlagMat = griffin ? new THREE.MeshStandardMaterial({ color: initG.elbowFlag, roughness: 0.78 }) : null;
    if (griffin) {
      this.skinMats.eagleScale = eagleScale!;
      this.skinMats.eagleFeather = eagleFeather!;
      this.skinMats.lionFur = lionFur!;
      this.skinMats.elbowFlag = elbowFlagMat!;
    }

    const segment = (r0: number, r1: number, mat: THREE.Material, bulge = 0.26, withElbowFlag = false) => {
      const g = new THREE.CylinderGeometry(r1, r0, 1, 10, 4);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const v = 0.5 + p.getY(i);
        const k = 1 + bulge * Math.sin(Math.PI * Math.min(1, v * 1.45));
        p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k * 1.12);
      }
      g.translate(0, 0.5, 0);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      if (withElbowFlag) {
        // Distinct burnt-orange elbow feather flags projecting backward off the front forelegs (seen in images 1, 2, 5, 6!)
        const parts: THREE.BufferGeometry[] = [];
        for (let k = 0; k < 4; k++) {
          const base = v3(0, 0.65 + k * 0.09, -r1 * 0.6);
          const dir = v3(0, 0.12 - k * 0.18, -1);
          parts.push(gradientCone(0.18, 0.9 - k * 0.08, 0.3, "#c63402", "#f2500a", base, dir));
        }
        const flagMesh = new THREE.Mesh(mergeGeometries(parts)!, elbowFlagMat ?? skin);
        m.add(flagMesh);
      }
      this.body.add(m);
      return m;
    };

    // Distinct anatomical hip/shoulder placements per species!
    const anchors: [number, boolean][] = griffin
      ? [
          [0.25, true], // eagle forelegs under broad keeled chest
          [0.56, false], // lion hindlegs on muscular haunches
        ]
      : [
          [0.27, true], // wide armored dragon shoulders
          [0.51, false], // wide armored dragon hips
        ];

    for (const [s, front] of anchors) {
      const talons = griffin && front;
      const sh = shapeAt(s, this.shape);
      const upperMat: THREE.Material = griffin ? (front ? eagleFeather! : lionFur!) : skin;
      const lowerMat: THREE.Material = griffin ? (front ? (owl ? eagleFeather! : eagleScale!) : lionFur!) : skin;
      const footMat: THREE.Material = griffin ? (front ? (owl ? eagleFeather! : eagleScale!) : lionFur!) : skin;
      const upperLen = griffin ? (front ? 1.85 : 2.05) : 1.92;
      const lowerLen = griffin ? (front ? 1.65 : 1.85) : 1.82;

      for (const side of [-1, 1]) {
        // Sculpted muscular shoulder/thigh haunch cap blending leg seamlessly into body
        const capGeo = new THREE.SphereGeometry(griffin ? (front ? 0.86 : 0.96) : 0.88, 12, 10);
        capGeo.scale(0.68, 0.92, front ? 1.05 : 1.24);
        const shoulderCap = new THREE.Mesh(capGeo, upperMat);
        this.body.add(shoulderCap);

        const knee = new THREE.Mesh(new THREE.SphereGeometry(griffin ? (talons ? 0.36 : 0.38) : 0.4, 10, 8), upperMat);
        this.body.add(knee);

        const paw = new THREE.Group();
        const pad = new THREE.SphereGeometry(talons ? 0.3 : 0.38, 12, 8);
        pad.scale(talons ? 0.95 : 1.15, 0.68, talons ? 1.15 : 1.38);
        const palm = new THREE.Mesh(pad, footMat);
        palm.position.z = 0.12;
        paw.add(palm);

        for (let k = -1; k <= 1; k++) {
          const toe = new THREE.Mesh(new THREE.CapsuleGeometry(talons ? 0.1 : 0.13, talons ? 0.48 : 0.42, 3, 7), footMat);
          toe.position.set(k * (talons ? 0.25 : 0.26), -0.07, talons ? 0.52 : 0.56);
          toe.rotation.set(Math.PI / 2 + 0.22, 0, -k * (talons ? 0.36 : 0.3));
          paw.add(toe);
          const clen = talons ? 0.88 : griffin ? 0.34 : 0.62;
          const c = new THREE.ConeGeometry(talons ? 0.11 : 0.095, clen, 6);
          c.translate(0, clen / 2, 0);
          const nail = new THREE.Mesh(c, claw);
          nail.position.set(k * (talons ? 0.33 : 0.33), -0.1, talons ? 0.78 : 0.8);
          nail.quaternion.setFromUnitVectors(UP, v3(k * 0.26, talons ? -0.82 : -0.38, 0.84).normalize());
          paw.add(nail);
        }
        if (talons) {
          const backToe = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.32, 3, 6), footMat);
          backToe.position.set(0, -0.04, -0.25);
          backToe.rotation.x = -Math.PI / 2 - 0.2;
          paw.add(backToe);
          const backGeo = new THREE.ConeGeometry(0.1, 0.7, 6);
          backGeo.translate(0, 0.35, 0);
          const back = new THREE.Mesh(backGeo, claw);
          back.position.set(0, -0.06, -0.4);
          back.quaternion.setFromUnitVectors(UP, v3(0, -0.68, -0.74).normalize());
          paw.add(back);
        }
        this.body.add(paw);
        this.legs.push({
          i: Math.round(s * (N - 1)),
          rx: sh.rx,
          ry: sh.ry,
          side,
          front,
          upperLen,
          lowerLen,
          shoulderCap,
          upper: segment(griffin ? (front ? 0.76 : 0.78) : 0.74, talons ? 0.38 : 0.4, upperMat, griffin && !front ? 0.34 : 0.26, talons && !owl),
          lower: segment(talons ? 0.3 : 0.4, talons ? 0.18 : 0.24, lowerMat, 0.18),
          knee,
          paw,
          weight: new Spring(),
          on: false,
          swing: -1,
          planted: v3(),
          from: v3(),
          foot: v3(),
        });
      }
    }
  }

  private buildRider() {
    const r = this.rider;
    const std = (color: string, rough = 0.7, extra: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
    const tunic = std("#283457");
    const leather = std("#6b231a", 0.55);
    const goldM = std("#f0b33c", 0.3, { metalness: 0.6, emissive: "#2a1800" });
    const skinM = std("#e3a67c", 0.7);
    const hair = std("#23150f", 0.6);
    const boot = std("#2b1b12", 0.6);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      r.add(mesh);
      return mesh;
    };
    const capsule = (a: V3, b: V3, rad: number, m: THREE.Material) => {
      const d = b.clone().sub(a);
      const mesh = add(new THREE.CapsuleGeometry(rad, d.length(), 4, 10), m);
      mesh.position.copy(a).addScaledVector(d, 0.5);
      mesh.quaternion.setFromUnitVectors(UP, d.normalize());
    };
    const saddle = new THREE.SphereGeometry(1, 20, 12);
    saddle.scale(1.05, 0.34, 1.45);
    add(saddle, leather, 0, 0.02, 0);
    const trim = new THREE.TorusGeometry(1.06, 0.085, 6, 32);
    trim.rotateX(Math.PI / 2);
    trim.scale(1, 1, 1.36);
    add(trim, goldM, 0, 0.03, 0);
    add(new THREE.SphereGeometry(0.22, 10, 8), goldM, 0, 0.36, 1.12);
    for (const s of [-1, 1]) {
      capsule(v3(s * 0.28, 0.5, -0.1), v3(s * 1.12, 0.3, 0.55), 0.24, tunic);
      capsule(v3(s * 1.12, 0.3, 0.55), v3(s * 1.42, -0.62, 0.3), 0.18, boot);
      capsule(v3(s * 1.42, -0.62, 0.3), v3(s * 1.43, -0.7, 0.62), 0.17, boot);
      capsule(v3(s * 0.46, 1.68, 0.12), v3(s * 0.66, 1.18, 0.46), 0.16, tunic);
      capsule(v3(s * 0.66, 1.18, 0.46), v3(s * 0.34, 1.08, 1.08), 0.13, tunic);
      add(new THREE.SphereGeometry(0.13, 8, 6), skinM, s * 0.32, 1.08, 1.14);
      add(new THREE.SphereGeometry(0.25, 10, 8), goldM, s * 0.47, 1.72, 0.1);
    }
    capsule(v3(0, 0.55, -0.12), v3(0, 1.55, 0.12), 0.43, tunic);
    const belt = new THREE.TorusGeometry(0.44, 0.09, 8, 20);
    belt.rotateX(Math.PI / 2 + 0.22);
    add(belt, goldM, 0, 0.78, -0.07);
    add(new THREE.SphereGeometry(0.34, 16, 12), skinM, 0, 2.18, 0.24);
    const hg = new THREE.SphereGeometry(0.38, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
    hg.rotateX(-0.6);
    add(hg, hair, 0, 2.22, 0.2);
    add(new THREE.SphereGeometry(0.16, 10, 8), hair, 0, 2.6, 0.04);
    const band = new THREE.TorusGeometry(0.36, 0.05, 6, 20);
    band.rotateX(Math.PI / 2 - 0.25);
    add(band, std("#d8201a", 0.6, { emissive: "#300000" }), 0, 2.33, 0.22);
    // collar of the cape
    const collar = new THREE.TorusGeometry(0.42, 0.14, 8, 18);
    collar.rotateX(Math.PI / 2 + 0.3);
    add(collar, std("#d61a1a", 0.6, { emissive: "#330000" }), 0, 1.77, 0.1);

    // flowing red cape
    const rows = 14;
    const cols = 10;
    const pos = new Float32Array((rows + 1) * (cols + 1) * 3);
    const col: number[] = [];
    const idx: number[] = [];
    const red = new THREE.Color("#e8141b");
    const deep = new THREE.Color("#b30d18");
    const gold = new THREE.Color("#ffb52e");
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const c = i === 0 || i === cols || j === rows ? gold : (i + j) % 7 === 0 ? deep : red;
        col.push(c.r, c.g, c.b);
        if (i < cols && j < rows) {
          const a = j * (cols + 1) + i;
          const b = a + cols + 1;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    this.capeGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.capeGeo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    this.capeGeo.setIndex(idx);
    const cape = new THREE.Mesh(this.capeGeo, std("#ffffff", 0.65, { vertexColors: true, side: THREE.DoubleSide, emissive: "#2a0002" }));
    r.add(cape);
    this.body.add(r);

    const reinMat = std("#5a2a14", 0.5, { metalness: 0.2 });
    for (let k = 0; k < 2; k++) {
      const tube = new DynamicTube(16, 4, () => 0.055, reinMat);
      this.reins.push(tube);
      this.body.add(tube.mesh);
    }
    return pos;
  }

  update({ time, dt, flight: f }: DragonInput) {
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const speed = f.speed;
    this.turnS += (clamp(f.yawRate, -1, 1) - this.turnS) * ease(5);
    this.climbS += (clamp(f.vel.y / 24, -1, 1) - this.climbS) * ease(4);
    this.speedS += (speed - this.speedS) * ease(4);
    const k = smoothstep(0, 70, this.speedS);
    this.wave += dt * (2.1 + k * 1.7);
    this.wind += dt * (1 + k * 1.35);

    this.beat(time, dt, f);
    const w = this.strokeAngle();

    // the body is hung from the wings: it lifts on the downstroke, sinks on the upstroke
    const absSpeed = Math.abs(speed);
    const hang = (1 - smoothstep(12, 60, absSpeed) * 0.62) * (1 - f.swim);
    // chest lifts hard at the bottom of each downstroke, then sinks through the recovery
    this.heave.to(-Math.sin(w - 0.34) * 0.78 * this.amp * hang, 15, dt, 0.5);
    this.rock.to((this.stroke - 0.34 * this.amp) * 0.105 * hang, 13, dt, 0.55);
    const stand = clamp(this.footing.to(f.grounded || f.launchIn >= 0 ? 1 : 0, 4.5, dt), 0, 1);
    const run = stand * smoothstep(0.3, 20, absSpeed);
    const step = Math.sin(this.gait * Math.PI * 4);
    const paddleRate = 1.6 + smoothstep(0.5, 19, absSpeed) * 2.6 + Math.min(0.6, Math.abs(f.yawRate) * 0.5);
    if (f.swim > 0.05) this.paddle += dt * paddleRate * Math.PI * 2;
    this.body.position.y = this.heave.x - f.crouch * 1.15 + step * 0.16 * Math.min(1, run * 2.2);
    this.body.rotation.x = -this.rock.x + Math.sin(this.gait * Math.PI * 2) * 0.05 * run;
    this.body.rotation.z = Math.sin(this.gait * Math.PI * 2) * 0.03 * Math.min(1, run * 3) + Math.sin(this.paddle * 0.5) * 0.025 * f.swim;

    // Update parent transform BEFORE animateSpine so spine terrain-conformance uses exact current world matrix
    // Continuous smooth normals every frame for silky organic shading with zero strobing
    this.tick++;
    const freshNormals = true;
    this.group.updateMatrixWorld(true);
    this.animateSpine(time, dt, f, freshNormals);
    this.animateRidge(freshNormals);
    this.animateHead(time, f);
    this.group.updateMatrixWorld(true);
    this.animateLegs(dt, f);
    this.animateWings(time, dt, f, freshNormals);
    this.animateFeathers(freshNormals);
    this.animateRider(time, f);

    this.group.updateMatrixWorld(true);
    this.updateHitPoints();
  }

  /** Instantly swap the Griffin's skin palette & textures without rebuilding geometry. */
  applyGriffinSkin(skin: GriffinSkin, bodyTex: THREE.Texture, wingTex: THREE.Texture, featherTex: THREE.Texture) {
    if (this.species === "dragon") return;
    const m = this.skinMats;
    if (m.body) {
      m.body.map = bodyTex;
      m.body.needsUpdate = true;
    }
    if (m.wing) {
      m.wing.map = wingTex;
      m.wing.emissive.set(skin.wingEmissive);
      m.wing.needsUpdate = true;
    }
    if (m.feather) {
      m.feather.map = featherTex;
      m.feather.needsUpdate = true;
    }
    m.head?.color.set(skin.headCrown);
    m.crown?.color.set(skin.headCrown);
    m.cheek?.color.set(skin.faceCheek);
    m.cere?.color.set(skin.cere);
    m.beak?.color.set(skin.beak);
    m.beakTip?.color.set(skin.beakTip);
    m.eye?.color.set(skin.eyeColor);
    m.eye?.emissive.set(skin.eyeEmissive);
    m.eagleScale?.color.set(skin.eagleScale);
    m.eagleFeather?.color.set(skin.eagleFeather);
    m.lionFur?.color.set(skin.lionFur);
    m.elbowFlag?.color.set(skin.elbowFlag);
    m.claw?.color.set(skin.claw);
    m.finger?.color.set(skin.wingLeadBone);
    m.wingBacklight?.value.setRGB(skin.wingBacklight[0], skin.wingBacklight[1], skin.wingBacklight[2]);
    if (m.gapeMeshes) for (const gm of m.gapeMeshes) gm.visible = skin.gapeLine;
    m.crestRecolor?.(skin);
    m.ridgeRecolor?.(skin);
    m.featherRecolor?.(skin);
    for (const w of this.wings) w.applySkin(skin);
  }

  /**
   * Instantly swap the Dragon's skin palette & textures without rebuilding geometry.
   * The scale normal map is shared across skins (same painted height pattern),
   * so only the colour maps change. Horns/teeth keep their bone ivory on every skin.
   */
  applyDragonSkin(skin: DragonSkin, scaleTex: THREE.Texture, wingTex: THREE.Texture) {
    if (this.species !== "dragon") return;
    const m = this.skinMats;
    if (m.body) {
      m.body.map = scaleTex;
      m.body.needsUpdate = true;
    }
    if (m.wing) {
      m.wing.map = wingTex;
      m.wing.emissiveMap = wingTex;
      m.wing.needsUpdate = true;
    }
    m.head?.color.set(skin.head);
    m.dragonArmor?.color.set(skin.armor);
    m.dragonBelly?.color.set(skin.belly);
    m.dragonWhisker?.color.set(skin.whisker);
    m.dragonMane?.color.set(skin.maneTint);
    m.eye?.color.set(skin.eye);
    m.eye?.emissive.set(skin.eyeEmissive);
    m.finger?.color.set(skin.finger);
    m.wingBacklight?.value.setRGB(skin.wingBacklight[0], skin.wingBacklight[1], skin.wingBacklight[2]);
    // Rim-light glow follows the new palette.
    setRim(m.body, skin.rim);
    setRim(m.head, skin.rim);
    setRim(m.dragonArmor, skin.rim);
    setRim(m.dragonMane, skin.rim);
    setRim(m.dragonScute, skin.rim);
    setRim(m.dragonWhisker, skin.whisker);
    setRim(m.finger, skin.rim);
    m.dragonRidgeRecolor?.(skin);
    m.dragonFeatherRecolor?.(skin);
  }

  /** Copy another creature's animation state so swapping mounts does not pop. */
  syncFrom(o: Dragon) {
    this.phase = o.phase;
    this.phaseRate.x = o.phaseRate.x;
    this.phaseRate.v = o.phaseRate.v;
    this.amp = o.amp;
    this.beatGain.x = o.beatGain.x;
    this.beatGain.v = o.beatGain.v;
    this.beatTarget = o.beatTarget;
    this.fold = o.fold;
    this.groundFold.x = o.groundFold.x;
    this.groundFold.v = o.groundFold.v;
    this.footing.x = o.footing.x;
    this.footing.v = o.footing.v;
    this.heave.x = o.heave.x;
    this.heave.v = o.heave.v;
    this.rock.x = o.rock.x;
    this.rock.v = o.rock.v;
    this.neckTurn.x = o.neckTurn.x;
    this.neckTurn.v = o.neckTurn.v;
    this.neckLift.x = o.neckLift.x;
    this.neckLift.v = o.neckLift.v;
    this.turnS = o.turnS;
    this.climbS = o.climbS;
    this.speedS = o.speedS;
    this.wave = o.wave;
    this.wind = o.wind;
    this.gait = o.gait;
    this.stroke = o.stroke;
    this.trail = o.trail.map((t) => ({ ...t }));
    for (let k = 0; k < 2; k++) {
      for (let j = 0; j < 9; j++) {
        this.wingSprings[k][j].x = o.wingSprings[k][j].x;
        this.wingSprings[k][j].v = o.wingSprings[k][j].v;
      }
    }
    this.wingsPosed = false; // pose straight to the new target instead of easing
  }

  /** Down- and upstroke are not symmetrical: the downstroke is held longer. */
  private strokeAngle() {
    return this.phase + 0.45 * Math.sin(this.phase);
  }

  private beat(time: number, dt: number, f: Flight) {
    const TAU = Math.PI * 2;
    // cruising alternates between a few beats and a glide, never on a fixed loop
    const drift = Math.sin(time * 0.53) + 0.7 * Math.sin(time * 0.317 + 1.7) + 0.4 * Math.sin(time * 0.91 + 0.6);
    const cruising = smoothstep(34, 52, f.speed) * (1 - smoothstep(0.35, 0.75, f.effort));
    const rest = cruising * 0.82 * smoothstep(-0.35, 0.6, drift);
    this.beatGain.to(this.beatTarget, 4, dt);
    this.amp = f.effort * (1 - rest) * this.beatGain.x;

    // the downstroke is fast and powerful, the upstroke lighter and slower
    const w0 = this.strokeAngle();
    const downstroke = Math.sin(w0) > 0;
    const asym = downstroke ? 1.32 : 0.68;
    let rate = (0.44 + 0.4 * this.amp + 0.03 * drift) * TAU * asym;
    if (f.launchIn >= 0) {
      // raise the wings during the crouch so the launch begins on a full downstroke
      const left = (((1.15 - this.phase) % TAU) + TAU) % TAU;
      rate = left > 5.7 ? 0 : Math.min(15, left / Math.max(0.05, f.launchIn));
      this.phaseRate.to(rate, 22, dt);
    } else this.phaseRate.to(rate, downstroke ? 14 : 7, dt);

    const mark = (p: number) => Math.floor((p - Math.PI * 0.45) / TAU);
    const before = mark(this.phase);
    this.phase += Math.max(0, this.phaseRate.x) * dt;
    if (mark(this.phase) !== before) {
      this.beatTarget = 0.9 + Math.random() * 0.2;
      if (this.amp > 0.3) this.onFlap?.(Math.min(1.1, this.amp));
    }
    this.stroke = clamp(-Math.cos(this.strokeAngle()), 0, 1) * Math.min(1, this.amp);
  }

  private animateSpine(time: number, dt: number, f: Flight, freshNormals: boolean) {
    const speedK = smoothstep(0, 60, this.speedS);
    const stand = clamp(this.footing.x, 0, 1);
    const ground = Math.max(stand, f.gear * 0.4);
    const turn = this.neckTurn.to(f.steer, 11, dt, 0.82);
    const climb = this.neckLift.to(clamp(f.vel.y / 26, -1, 1), 9, dt, 0.82);
    const calm = (1 - 0.55 * f.dive) * (1 - 0.68 * ground);
    const breath = Math.sin(time * 1.45) * 0.5 + 0.5; // calm living chest breathing cycle

    // where the body was pointing a moment ago: the tail follows that arc
    const last = this.trail.length ? this.trail[0].t : 0;
    const now = last + dt;
    // reuse the oldest sample instead of allocating a new object every frame
    if (this.trail.length >= 96) {
      const recycled = this.trail.pop()!;
      recycled.t = now;
      recycled.yaw = f.yaw;
      recycled.pitch = f.bodyPitch;
      this.trail.unshift(recycled);
    } else {
      this.trail.unshift({ t: now, yaw: f.yaw, pitch: f.bodyPitch });
    }
    while (this.trail.length > 2 && now - this.trail[this.trail.length - 1].t > 1.3) this.trail.pop();
    let h = 0;
    let tx = 0;
    let ty = 0;
    let tz = 0;

    const heave = this.heave.x;
    const sway = Math.sin(this.gait * Math.PI * 2) * 0.35 * smoothstep(0.3, 6, this.speedS) * stand;
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1);
      const p = this.spine[i].copy(this.rest[i]);
      const w = smoothstep(0.32, 1, s);
      p.y += Math.sin(s * 9.5 - this.wave) * (w * w * 0.95 + 0.03) * calm;
      p.x += Math.sin(s * 7.2 - this.wave * 0.72) * w * 0.8 * calm + sway * Math.sin(s * 6 - 1) * (0.3 + w);
      if (s < 0.28) {
        const k = (0.28 - s) / 0.28;
        // the neck leads every turn, arches proudly when swimming, and lifts slightly when skimming/climbing
        p.x += turn * k * k * 2.5;
        p.y += climb * k * 1.05 - speedK * k * 0.65 - f.dive * k * 0.55 + (f.flare * 0.7 + ground * 0.45 + f.swim * 1.05) * k;
        p.y -= heave * k * 0.75;
        p.z += f.dive * k * k * 0.5 - (f.flare * 0.5 + f.crouch * 0.25 + f.swim * 0.45) * k;
      }
      if (s > 0.36) {
        const lag = ((s - 0.36) / 0.64) * (this.species !== "dragon" ? 0.52 : 0.72);
        while (h < this.trail.length - 2 && now - this.trail[h + 1].t < lag) h++;
        const a = this.trail[h];
        const b = this.trail[Math.min(h + 1, this.trail.length - 1)];
        const m = a.t > b.t ? clamp((a.t - (now - lag)) / (a.t - b.t), 0, 1) : 0;
        const dy = clamp(f.yaw - lerp(a.yaw, b.yaw, m), -1.1, 1.1);
        const dp = clamp(f.bodyPitch - lerp(a.pitch, b.pitch, m), -0.7, 0.7);
        const len = this.rest[i].distanceTo(this.rest[i - 1]);
        tx += Math.sin(dy) * len;
        ty += Math.sin(dp) * len;
        tz += (2 - Math.cos(dy) - Math.cos(dp)) * len;
        p.x += tx;
        p.y += ty;
        p.z += tz;
        // tail drops when flaring or resting on land, and trails gently on water while swimming
        p.y -= w * w * (f.flare * 1.9 + stand * 0.75) + heave * w * 0.75;
        if (f.swim > 0.05) p.y += w * w * f.swim * 0.45;
      }
    }

    // Terrain & water conformance: keep head, neck & tail cleanly above hills/slopes/ground at ALL times!
    if (f.groundClearance < 12 || f.onSurface) {
      const world = this.body.matrixWorld;
      const inv = this.tmpInv.copy(world).invert();
      const wp = this.tmpV1;
      for (let i = 0; i < N; i++) {
        const s = i / (N - 1);
        const sh = shapeAt(s, this.shape);
        wp.copy(this.spine[i]).applyMatrix4(world);
        const gh = heightAt(wp.x, wp.z);
        // When swimming, tail & belly float gracefully at water surface while head stays high above water
        const waterFloor = f.swim > 0.4 ? (s < 0.22 ? 1.5 : 0.15) : 0.55;
        const minW = Math.max(gh + sh.ry * 0.85 + 0.12, waterFloor);
        if (wp.y < minW) {
          wp.y = minW;
          this.spine[i].copy(wp.applyMatrix4(inv));
        }
      }
    }

    const griffin = this.species !== "dragon";
    for (let i = 0; i < N; i++) {
      const fr = this.frames[i];
      fr.t.copy(this.spine[Math.max(0, i - 1)]).sub(this.spine[Math.min(N - 1, i + 1)]).normalize();
      fr.s.crossVectors(UP, fr.t).normalize();
      fr.u.crossVectors(fr.t, fr.s);
      const s = i / (N - 1);
      const sh = shapeAt(s, this.shape);
      const p = this.spine[i];
      for (let k = 0; k <= K; k++) {
        const th = (k / K) * Math.PI * 2;
        const a = Math.sin(th);
        const b = Math.cos(th);
        // Subtle living ribcage breathing expansion around the chest/shoulders
        const chestBand = Math.exp(-Math.pow((s - 0.31) / 0.14, 2));
        const lung = 1 + chestBand * (breath - 0.5) * 0.055 * (1 - f.dive * 0.6);
        let rx = sh.rx * lung;
        let ry = sh.ry * (1 + chestBand * (breath - 0.5) * 0.042 * (1 - f.dive * 0.6));
        if (griffin) {
          if (b < 0) ry += sh.keel * (-b) * (-b);
          else rx *= 1 - 0.08 * b;
        } else {
          if (b < 0) ry *= 0.78;
          else if (b > 0.75) ry *= 1.04;
          rx *= 1 + 0.08 * a * a;
        }
        const ox = (fr.s.x * a) * rx + (fr.u.x * b) * ry;
        const oy = (fr.s.y * a) * rx + (fr.u.y * b) * ry;
        const oz = (fr.s.z * a) * rx + (fr.u.z * b) * ry;
        const o = (i * (K + 1) + k) * 3;
        this.bodyPos[o] = p.x + ox;
        this.bodyPos[o + 1] = p.y + oy;
        this.bodyPos[o + 2] = p.z + oz;
        // True ellipsoidal normal (a / rx, b / ry)
        let nx = (fr.s.x * a) / rx + (fr.u.x * b) / ry;
        let ny = (fr.s.y * a) / rx + (fr.u.y * b) / ry;
        let nz = (fr.s.z * a) / rx + (fr.u.z * b) / ry;
        const nl = Math.hypot(nx, ny, nz) || 1;
        this.bodyNor[o] = nx / nl;
        this.bodyNor[o + 1] = ny / nl;
        this.bodyNor[o + 2] = nz / nl;
      }
    }
    this.bodyGeo.attributes.position.needsUpdate = true;
    if (freshNormals) this.bodyGeo.attributes.normal.needsUpdate = true;
  }

  private surface(i: number, side: number, up: number, out = v3()) {
    const f = this.frames[i];
    return out.copy(this.spine[i]).addScaledVector(f.s, side).addScaledVector(f.u, up);
  }

  private animateRidge(fresh = true) {
    const a = this.tmpV1;
    const b = this.tmpV2;
    const tip = this.tmpV3;
    const griffin = this.species !== "dragon";
    this.ridgeSegs.forEach((i, k) => {
      const s = i / (N - 1);
      const sh0 = shapeAt(s, this.shape);
      const ry0 = sh0.ry;
      const rx0 = sh0.rx;
      const ry1 = shapeAt(s + 1 / (N - 1), this.shape).ry;
      const fr = this.frames[i];
      this.surface(i, 0, ry0 * 0.9, a);
      this.surface(i + 1, 0, ry1 * 0.9, b);
      const h = griffin
        ? 0.45 * (1 - s * 2.2)
        : (s < 0.2 ? 0.74 : 1.14 * (1 - smoothstep(0.42, 1, s) * 0.48)) * (k % 2 ? 0.8 : 1.06);
      const hw = rx0 * (griffin ? 0.24 : 0.21);
      const lx = (a.x + b.x) * 0.5 + fr.s.x * hw;
      const ly = (a.y + b.y) * 0.5 + fr.s.y * hw;
      const lz = (a.z + b.z) * 0.5 + fr.s.z * hw;
      const rx = (a.x + b.x) * 0.5 - fr.s.x * hw;
      const ry = (a.y + b.y) * 0.5 - fr.s.y * hw;
      const rz = (a.z + b.z) * 0.5 - fr.s.z * hw;
      tip.copy(a).add(b).multiplyScalar(0.5).addScaledVector(fr.u, h).addScaledVector(fr.t, -h * 1.15);
      this.ridgePos.set(
        [a.x, a.y, a.z, tip.x, tip.y, tip.z, lx, ly, lz, rx, ry, rz, tip.x, tip.y, tip.z, a.x, a.y, a.z],
        k * 18,
      );
    });
    this.ridgeGeo.attributes.position.needsUpdate = true;
    if (fresh) this.ridgeGeo.computeVertexNormals();
  }

  private animateHead(time: number, f: Flight) {
    // Organic idle curiosity glance when hovering, standing, or swimming calmly
    const relaxed = 1 - smoothstep(4, 34, Math.abs(f.speed));
    const glanceX = (Math.sin(time * 0.47) * 0.6 + Math.sin(time * 0.19 + 1.3) * 0.4) * 0.14 * relaxed;
    const glanceY = Math.sin(time * 0.62 + 0.8) * 0.055 * relaxed;
    const look = this.neckTurn.x * 0.46 + this.neckTurn.v * 0.03 + glanceX;
    const dir = this.tmpV1
      .copy(this.frames[0].t)
      .multiplyScalar(0.42)
      .add(this.tmpV2.set(look, this.neckLift.x * 0.22 - f.flare * 0.22 + glanceY + Math.sin(time * 0.95) * 0.025, 0.62))
      .normalize();
    this.head.quaternion.setFromUnitVectors(AXIS_Z, dir);
    // Keep gaze closer to the horizon than the banking body (like a real eagle or dragon!)
    this.head.quaternion.premultiply(this.tmpQ1.setFromAxisAngle(dir, -f.roll * 0.55));
    const beatBob = Math.sin(this.strokeAngle() - 0.55) * 0.08 * this.amp * (1 - smoothstep(20, 70, this.speedS));
    this.head.position.copy(this.spine[0]).addScaledVector(dir, -0.15);
    this.head.position.y += beatBob;
    const breathJaw = Math.max(0, Math.sin(time * 1.45 - 0.3)) * 0.045;
    this.jaw.rotation.x = 0.07 + f.dive * 0.14 + breathJaw;
    this.mane.forEach((m, i) => {
      const s = i ? 1 : -1;
      m.rotation.y = s * Math.sin(time * 3.1 + i) * 0.04 - this.turnS * 0.07;
      m.rotation.x = Math.sin(this.wind * 4 + i * 2) * 0.04;
    });
    const k = smoothstep(0, 70, this.speedS);
    const ctrl = this.whiskerCtrl;
    this.whiskers.forEach((w, i) => {
      const s = i % 2 ? 1 : -1;
      const second = i >= 2;
      const lift = second ? -0.18 : 0.18;
      const z0 = second ? 2.15 : 2.88;
      const wav = (amount: number, ph: number) => Math.sin(this.wind * 3 + ph + i * 1.7) * amount;
      ctrl[0].set(s * 0.44, 0.22 + lift, z0);
      ctrl[1].set(s * 1.42, 0.58 + lift + wav(0.1, 0), z0 - 0.35);
      ctrl[2].set(s * 2.25, 0.32 + lift + wav(0.28, 1), z0 - 2.1 - k);
      ctrl[3].set(s * 2.4 - this.turnS, -0.08 + lift + wav(0.5, 2.2) + k * 0.5, z0 - 4.3 - k * 1.5);
      ctrl[4].set(s * 2.6 - this.turnS * 1.8, -0.22 + lift + wav(0.75, 3.5) + k * 0.7, z0 - 6.6 - k * 1.9);
      w.set(this.whiskerCurve.getSpacedPoints(25));
    });
  }

  private animateLegs(dt: number, f: Flight) {
    const world = this.body.matrixWorld;
    const inv = this.tmpInv.copy(world).invert();
    const bodyQ = this.tmpQ1;
    world.decompose(this.tmpV1, bodyQ, this.tmpV2);
    const bodyInv = this.tmpQ2.copy(bodyQ).invert();
    const yawQ = this.tmpQ3.setFromAxisAngle(AXIS_Y, f.yaw);
    const flat = this.tmpQ4;
    const carried = this.tmpQ5;

    const absSpeed = Math.abs(f.speed);
    const run = smoothstep(7, 19, absSpeed);
    const duty = lerp(0.64, 0.42, run);
    const cadence = lerp(0.85, 2.35, smoothstep(0, 20, absSpeed)) + Math.min(0.35, Math.abs(f.yawRate) * 0.3);
    const standing = f.grounded || f.launchIn >= 0;
    const moving = standing && (absSpeed > 0.25 || Math.abs(f.yawRate) > 0.08);
    if (moving || this.legs.some((l) => l.swing >= 0)) this.gait += dt * cadence;

    const hip = this.tmpV1;
    const foot = this.tmpV2;
    const target = this.tmpV3;
    const dir = this.tmpV4;
    const bend = this.tmpV5;
    const knee = this.tmpV6;
    const griffin = this.species !== "dragon";
    for (const leg of this.legs) {
      const splay = griffin ? 0.68 : 0.76;
      this.surface(leg.i, leg.side * leg.rx * splay, -leg.ry * 0.42, hip);
      leg.shoulderCap.position.copy(hip);

      // --- foot carried by the body: trailing in flight, duck-paddling in water, reaching when landing
      const trailZ = leg.front ? (griffin ? -1.45 : -2.05) : -2.35;
      foot.set(hip.x + leg.side * (griffin ? 0.24 : 0.42), hip.y - (griffin ? 1.1 : 0.9), hip.z + trailZ);
      foot.y += Math.sin(this.wind * 1.9 + leg.i + leg.side) * 0.07 + this.heave.x * 0.18;
      foot.x += clamp(f.rollRate * 0.16, -0.35, 0.35);
      foot.z -= clamp(f.accel * 0.015, -0.3, 0.4);

      if (f.swim > 0.02) {
        // Duck-style alternating underwater paddling stroke!
        const phase = this.paddle + (leg.front ? 0 : Math.PI) + (leg.side > 0 ? Math.PI : 0);
        const drive = smoothstep(0.2, 16, absSpeed) + Math.min(0.45, Math.abs(f.yawRate) * 0.4);
        const kick = 0.28 + drive * 1.1;
        target.set(
          hip.x + leg.side * 0.38,
          hip.y - 1.95 + Math.max(0, Math.sin(phase)) * 0.55 * kick,
          hip.z + (leg.front ? 0.25 : -0.35) + Math.cos(phase) * 0.95 * kick * (f.speed < -0.3 ? -1 : 1),
        );
        foot.lerp(target, f.swim);
      } else {
        target.set(hip.x + leg.side * (griffin ? 0.38 : 0.58), hip.y - 2.65, hip.z + (leg.front ? 0.85 : 0.45));
        foot.lerp(target, f.launchIn >= 0 || f.grounded ? 1 : f.gear);
      }
      foot.applyMatrix4(world);

      // --- foot planted in the world (solid land & steep hill climbing), stepping when body moves on
      const maxReach = leg.upperLen + leg.lowerLen - 0.03;
      const reach = target.copy(hip).applyMatrix4(world).distanceTo(leg.planted);
      const pushing = leg.on && f.state === "takeoff" && f.feetDown && reach < maxReach;
      const hold = (standing && !f.swimming) || pushing;
      if (hold && !leg.on) {
        leg.on = true;
        leg.swing = -1;
        leg.planted.copy(foot);
        leg.planted.y = heightAt(foot.x, foot.z) + ANKLE;
      } else if (!hold) leg.on = false;
      if (leg.on) {
        const stanceOut = griffin ? 0.36 : 0.62;
        const stanceFwd = leg.front ? 0.38 + f.climbing * 0.35 : -0.08 + f.climbing * 0.2;
        target.set(hip.x + leg.side * stanceOut, 0, hip.z + stanceFwd).applyMatrix4(world);
        const lead = (duty / cadence) * 0.48;
        target.x += f.vel.x * lead;
        target.z += f.vel.z * lead;
        target.y = heightAt(target.x, target.z) + ANKLE;
        const walkOff = (leg.front ? 0.25 : 0) + (leg.side > 0 ? 0.5 : 0);
        const runOff = (leg.front ? 0.5 : 0) + (leg.side > 0 ? 0.12 : 0);
        const ph = (this.gait + lerp(walkOff, runOff, run)) % 1;
        const off = Math.hypot(target.x - leg.planted.x, target.z - leg.planted.z);
        if (standing && ph > duty && leg.swing < 0 && (moving || off > 0.55)) {
          leg.swing = 0;
          leg.from.copy(leg.planted);
        }
        if (leg.swing >= 0) {
          leg.swing = ph > duty ? Math.max(leg.swing, (ph - duty) / (1 - duty)) : 1;
          const e = leg.swing * leg.swing * (3 - 2 * leg.swing);
          leg.planted.copy(leg.from).lerp(target, e);
          leg.planted.y += Math.sin(Math.PI * leg.swing) * (0.52 + run * 0.45 + f.climbing * 0.38);
          if (leg.swing >= 1) leg.swing = -1;
        }
      }
      const w = clamp(leg.weight.to(hold ? 1 : 0, hold ? 16 : 9, dt), 0, 1);
      foot.lerp(leg.planted, w).applyMatrix4(inv);

      // --- two-bone IK with species-accurate knee/elbow bend
      const uLen = leg.upperLen;
      const lLen = leg.lowerLen;
      dir.copy(foot).sub(hip);
      const d = clamp(dir.length(), 0.55, uLen + lLen - 0.02);
      dir.normalize();
      foot.copy(hip).addScaledVector(dir, d);
      // Dragon knees splay slightly wider like a massive reptile; Griffin hind hock bends like a lion!
      bend.set(leg.side * (griffin ? 0.24 : 0.48), 0, leg.front ? -1 : 1);
      if (dir.z < -0.5) bend.lerp(knee.set(leg.side * 0.35, -1, 0), smoothstep(0.5, 0.9, -dir.z));
      bend.addScaledVector(dir, -bend.dot(dir)).normalize();
      const along = (uLen * uLen - lLen * lLen + d * d) / (2 * d);
      knee.copy(hip).addScaledVector(dir, along).addScaledVector(bend, Math.sqrt(Math.max(0, uLen * uLen - along * along)));
      placeBone(leg.upper, hip, knee);
      placeBone(leg.lower, knee, foot);
      leg.knee.position.copy(knee);
      leg.paw.position.copy(foot);
      leg.foot.copy(foot);
      // paw: flat on ground/slope, paddling in water, curled back in flight, spread to land
      const lifted = leg.swing >= 0 ? Math.sin(Math.PI * leg.swing) * 0.7 : 0;
      flat.setFromAxisAngle(AXIS_X, lifted).premultiply(yawQ).premultiply(bodyInv);
      carried.setFromAxisAngle(AXIS_X, f.swim > 0.3 ? 1.05 : lerp(2.0, 0.15, f.gear));
      leg.paw.quaternion.copy(carried).slerp(flat, w);
    }
  }

  private animateWings(time: number, dt: number, f: Flight, fresh = true) {
    const w = this.strokeAngle();
    const a = this.amp;
    const rising = Math.max(0, Math.cos(w)) * a;
    const speedK = smoothstep(0, 90, this.speedS);
    // Fold wings cleanly while standing, walking, climbing, OR swimming like a duck!
    const resting = (f.grounded || f.swimming) && f.crouch < 0.35;
    const g = clamp(this.groundFold.to(resting ? 1 : 0, resting ? 3.8 : 9, dt), 0, 1);
    this.fold = f.dive * 0.66 + smoothstep(75, 140, this.speedS) * 0.1;

    // Ground-effect wing safety: when skimming very close to ground/water, never beat wings down into terrain!
    const groundEffect = f.onSurface ? 0 : 1 - smoothstep(2.6, 10.5, f.groundClearance);

    const griffin = this.species !== "dragon";
    const sRoot = griffin ? 0.25 : 0.29;
    const sHip = griffin ? 0.48 : 0.51;
    const i = Math.round(sRoot * (N - 1));
    const hipI = Math.round(sHip * (N - 1));
    const shRoot = shapeAt(sRoot, this.shape);
    const shHip = shapeAt(sHip, this.shape);

    this.wings.forEach((wing, k) => {
      const side = k === 0 ? 1 : -1;
      const inner = clamp(f.steer * side, -1, 1) * (1 - g); // + on the inside of the turn
      const fold = clamp(this.fold + Math.max(0, inner) * 0.16, 0, 0.9);
      const flex = (Math.sin(time * 4.7 + k * 2.1) + Math.sin(time * 7.9 + k * 4.4) * 0.6) * 0.011 * (0.4 + speedK) * (1 - g);
      const own = a * (1 - inner * 0.14);
      const glide = lerp(0.08, 0.18, 1 - Math.min(1, a)) + groundEffect * 0.18;

      const downClamp = (ang: number) => (groundEffect > 0.02 && ang < 0.04 ? lerp(ang, 0.06, groundEffect * 0.85) : ang);

      // True figure-8 wingtip stroke: scoop gently forward on downstroke, tuck wrist gracefully on upstroke
      const fig8 = -Math.sin(w) * 0.1 * own;
      const o = this.wingOpen;
      o[0] = downClamp(glide + own * 0.76 * Math.sin(w) + flex - f.rollRate * side * 0.11 - inner * 0.06 + f.flare * 0.14);
      o[1] = downClamp(own * 0.36 * Math.sin(w - 0.68) - fold * 0.08 + flex * 1.35);
      o[2] = downClamp(own * 0.39 * Math.sin(w - 1.32) - 0.02 - f.rollRate * side * 0.08 - f.flare * 0.14);
      o[3] = own * 0.36 * Math.sin(w - 1.98) + (1 - Math.min(1, a)) * (0.1 + speedK * 0.1) + flex * 1.9;
      o[4] = 0.02 + fig8 + fold * 0.64 + rising * 0.12 - f.flare * 0.22 - Math.max(0, -inner) * 0.08;
      o[5] = -fold * 0.38 + rising * 0.18;
      o[6] = fold * 1.06 + rising * 0.48 + f.flare * 0.1;
      o[7] = 1 - fold * 0.52 - rising * 0.17;
      o[8] = 0.24 - Math.cos(w) * own * 0.58 + speedK * 0.22 + f.flare * 0.44;

      // Anatomical, proudly visible folded resting wings flanking the body & rider (NEVER inverted inside the torso!)
      // Raised slightly higher when swimming so wings stay dry above the water like a swan/duck!
      const swimLift = f.swim * 0.14;
      const runSpread = smoothstep(2, 20, Math.abs(f.speed)) * 0.08 + f.climbing * 0.12;
      const closed = griffin
        ? [0.21 + swimLift + f.crouch * 0.06, -0.36, -0.24, -0.1, 1.36 - runSpread, -2.6, 2.65, 0.38 + runSpread * 0.5, 0.14]
        : [-0.55 + swimLift + f.crouch * 0.06, -0.35, -0.85, -0.3, 1.35 - runSpread, -2.4, 2.6, 0.55 + runSpread * 0.5, 0.1];
      const omega = [24, 19, 16, 13, 17, 15, 13, 13, 15];
      const wp = this.wingPose;
      const val = (j: number) => {
        const t = lerp(o[j], closed[j], g);
        const sp = this.wingSprings[k][j];
        if (!this.wingsPosed) sp.x = t;
        return sp.to(t, omega[j], dt, 0.78);
      };
      wp.t1 = val(0);
      wp.t2 = val(1);
      wp.t3 = val(2);
      wp.t4 = val(3);
      wp.sw1 = val(4);
      wp.sw2 = val(5);
      wp.sw3 = val(6);
      wp.spread = val(7);
      wp.billow = val(8);

      const root = this.surface(i, side * shRoot.rx * 0.72, shRoot.ry * 0.55 + this.stroke * 0.06, this.tmpV1);
      const hip = this.surface(hipI, side * shHip.rx * 0.86, 0.08, this.tmpV2);
      wing.update(root, hip, wp, fresh);
    });
    this.wingsPosed = true;
  }

  private animateFeathers(fresh = true) {
    const SEG = 9;
    const base = this.tmpV1;
    const dir = this.tmpV2;
    const width = this.tmpV3;
    const p = this.tmpV4;
    const k = smoothstep(0, 80, this.speedS);
    const griffin = this.species !== "dragon";
    this.feathers.forEach((f, fi) => {
      const i = Math.min(N - 2, Math.round(f.s * (N - 1)));
      const fr = this.frames[i];
      const sh = shapeAt(f.s, this.shape);
      if (f.side === 0) base.copy(this.spine[N - 1]).addScaledVector(fr.t, 0.45);
      else if (f.s > 0.85) this.surface(i, f.side * sh.rx * 0.55, 0, base); // tail spade feathers fan horizontally from tail tip
      else this.surface(i, f.side * sh.rx * 0.82, sh.ry * 0.22, base);
      const yaw = f.yaw * (griffin ? 1 - k * 0.12 : 1 - k * 0.3);
      dir.copy(fr.t).multiplyScalar(-Math.cos(yaw)).addScaledVector(fr.s, Math.sin(yaw)).addScaledVector(fr.u, f.pitch).normalize();
      width.crossVectors(dir, fr.u).normalize();
      for (let j = 0; j <= SEG; j++) {
        const t = j / SEG;
        const wv = Math.sin(this.wind * 3.2 - t * 4.5 + fi * 0.55) * f.wave * t;
        p.copy(base).addScaledVector(dir, f.len * t).addScaledVector(fr.u, wv - (1 - k) * t * t * (f.len > 8 ? 1.5 : 0.25));
        p.x -= this.turnS * t * t * f.len * 0.12;
        const half = (f.width * (0.32 + Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.06)) * 0.78)) / 2;
        const o = (fi * (SEG + 1) + j) * 6;
        this.featherPos[o] = p.x - width.x * half;
        this.featherPos[o + 1] = p.y - width.y * half;
        this.featherPos[o + 2] = p.z - width.z * half;
        this.featherPos[o + 3] = p.x + width.x * half;
        this.featherPos[o + 4] = p.y + width.y * half;
        this.featherPos[o + 5] = p.z + width.z * half;
      }
    });
    this.featherGeo.attributes.position.needsUpdate = true;
    if (fresh) this.featherGeo.computeVertexNormals();
  }

  private animateRider(time: number, f: Flight) {
    const sSeat = this.species !== "dragon" ? 0.34 : 0.31;
    const i = Math.round(sSeat * (N - 1));
    const fr = this.frames[i];
    this.tmpMat.makeBasis(fr.s, fr.u, fr.t);
    this.rider.quaternion.setFromRotationMatrix(this.tmpMat);
    // Rider leans smoothly into dives, climbs, turns, accelerations, and settles with gentle breathing
    const breathLean = Math.sin(time * 1.45 - 0.4) * 0.02;
    this.rider.rotateX(clamp(f.dive * 0.32 - f.accel * 0.006 + f.crouch * 0.12 - f.climbing * 0.18 + breathLean, -0.3, 0.45));
    this.rider.rotateZ(clamp(f.roll * 0.16, -0.18, 0.18));
    this.surface(i, 0, shapeAt(sSeat, this.shape).ry * 0.96, this.rider.position);

    const rows = 14;
    const cols = 10;
    const lift = smoothstep(2, 55, this.speedS);
    const downwash = this.stroke * 0.24;
    const gust = this.wind * 5.8;
    let o = 0;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const L = v * 4.65;
      const dy = -0.5 * (1 - lift) + 0.05 * lift - this.climbS * 0.2 - downwash * v;
      const dz = -0.84 * (1 - lift) - 1.02 * lift;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols - 0.5;
        // Multi-harmonic silk traveling wave for realistic billowing cloth
        const w1 = Math.sin(v * 8.2 - gust + u * 3.8);
        const w2 = Math.sin(v * 14.5 - gust * 1.65 - u * 5.1) * 0.35;
        const flutter = (w1 + w2) * (0.09 + 0.34 * lift) * v;
        let x = u * (1.1 + v * 1.6) + Math.sin(v * 5.2 - this.wind * 4.2 + u * 2.1) * 0.15 * v - this.turnS * v * v * 1.75;
        let y = 1.78 + dy * L + flutter - Math.abs(u) * 0.25 * (1 - v);
        const z = -0.28 + dz * L + Math.cos(v * 7.2 - gust) * 0.085 * v;
        const floor = 0.42 - v * 0.2 + Math.max(0, 1 - Math.abs(u) * 2) * 0.1;
        if (y < floor) {
          y = floor + flutter * 0.22;
          x *= 1.04;
        }
        this.capePos[o++] = x;
        this.capePos[o++] = y;
        this.capePos[o++] = z;
      }
    }
    this.capeGeo.attributes.position.needsUpdate = true;
    this.capeGeo.computeVertexNormals();

    this.rider.updateMatrix();
    this.head.updateMatrix();
    this.reins.forEach((rein, k) => {
      const s = k ? 1 : -1;
      const hand = this.tmpRein.v0.set(s * 0.32, 1.06, 1.18).applyMatrix4(this.rider.matrix);
      const mouth = this.tmpRein.v2.set(s * 0.62, -0.02, 2.1).applyMatrix4(this.head.matrix);
      const mid = this.tmpRein.v1.copy(hand).lerp(mouth, 0.5);
      mid.y -= 0.5 + Math.sin(this.wind * 4 + k) * 0.08;
      mid.x += s * 0.75;
      rein.set(this.tmpRein.getPoints(15));
    });
  }

  private updateHitPoints() {
    const m = this.body.matrixWorld;
    this.hitPoints[0].copy(this.head.position).applyMatrix4(m);
    this.hitPoints[1].set(0, 2, 0).applyMatrix4(this.rider.matrix).applyMatrix4(m);
    this.hitPoints[2].copy(this.spine[Math.round(0.55 * (N - 1))]).applyMatrix4(m);
    this.hitPoints[3].copy(this.spine[N - 1]).applyMatrix4(m);
    this.hitPoints[4].copy(this.wings[0].tip).applyMatrix4(m);
    this.hitPoints[5].copy(this.wings[1].tip).applyMatrix4(m);
    this.hitPoints[6].copy(this.wings[0].elbow).applyMatrix4(m);
    this.hitPoints[7].copy(this.wings[1].elbow).applyMatrix4(m);
    this.wingTipsWorld[0].copy(this.hitPoints[4]);
    this.wingTipsWorld[1].copy(this.hitPoints[5]);
  }
}
