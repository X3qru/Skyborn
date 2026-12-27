// Drifting leaves, snow/fireflies, golden sparks, wind streaks, wingtip trails
// and distant bird flocks.
import * as THREE from "three";
import { SUN_UNIFORM } from "./atmosphere";
import { heightAt } from "./world";

const fogUniforms = (extra: Record<string, THREE.IUniform>) => Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), extra);

export function createLeaves(map: THREE.Texture, count: number) {
  const base = new THREE.PlaneGeometry(1.5, 1.5);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.attributes.position = base.attributes.position;
  geo.attributes.uv = base.attributes.uv;
  const seed = new Float32Array(count * 4);
  const color = new Float32Array(count * 3);
  const palette = ["#e0381a", "#ff7a12", "#ffb31c", "#c41f22", "#f4922a"].map((c) => new THREE.Color(c));
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 4; k++) seed[i * 4 + k] = Math.random();
    const c = palette[Math.floor(Math.random() * palette.length)];
    color.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4));
  geo.setAttribute("aColor", new THREE.InstancedBufferAttribute(color, 3));
  geo.instanceCount = count;
  const uniforms = fogUniforms({ uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uDensity: { value: 1 }, uMap: { value: map }, uSunDir: SUN_UNIFORM });
  const mat = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCenter;
      uniform float uDensity;
      uniform vec3 uSunDir;
      attribute vec4 aSeed;
      attribute vec3 aColor;
      varying vec2 vUv;
      varying vec3 vColor;
      #include <fog_pars_vertex>
      mat3 rot(vec3 a, float t) {
        float c = cos(t), s = sin(t), o = 1.0 - c;
        return mat3(o*a.x*a.x + c, o*a.x*a.y + a.z*s, o*a.z*a.x - a.y*s,
                    o*a.x*a.y - a.z*s, o*a.y*a.y + c, o*a.y*a.z + a.x*s,
                    o*a.z*a.x + a.y*s, o*a.y*a.z - a.x*s, o*a.z*a.z + c);
      }
      void main() {
        vec3 box = vec3(130.0, 62.0, 130.0);
        vec3 drift = vec3(uTime * 3.4 + sin(uTime * 0.8 + aSeed.w * 17.0) * 2.6,
                          -uTime * (1.2 + aSeed.w * 1.5),
                          uTime * 1.2 + cos(uTime * 0.6 + aSeed.x * 13.0) * 2.6);
        vec3 p = mod(aSeed.xyz * box + drift - uCenter + box * 0.5, box) + uCenter - box * 0.5;
        mat3 R = rot(normalize(aSeed.zxy - 0.5 + vec3(0.001)), uTime * (1.4 + aSeed.w * 2.6) + aSeed.x * 30.0);
        float keep = step(fract(aSeed.w * 7.31), uDensity) * step(0.6, p.y) * step(5.0, distance(p, cameraPosition));
        vec3 n = R * vec3(0.0, 0.0, 1.0);
        float lit = 0.55 + abs(dot(n, uSunDir)) * 0.95;
        vUv = uv;
        vColor = aColor * lit;
        vec4 mvPosition = viewMatrix * vec4(p + R * (position * (0.55 + aSeed.y * 0.6)) * keep, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vColor;
      #include <fog_pars_fragment>
      void main() {
        vec4 t = texture2D(uMap, vUv);
        if (t.a < 0.45) discard;
        gl_FragColor = vec4(t.rgb * vColor * 1.15, 1.0);
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.layers.set(1);
  return { mesh, uniforms };
}

/** Wrapping point cloud: snow over the peaks, glowing motes in the canyon. */
export function createDrift(kind: "snow" | "motes", count: number, pointScale: { value: number }) {
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  const snow = kind === "snow";
  const uniforms = {
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uDensity: { value: 0 },
    uScale: pointScale,
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: snow ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCenter;
      uniform float uDensity;
      uniform float uScale;
      attribute vec4 aSeed;
      varying float vA;
      void main() {
        vec3 box = vec3(110.0, 60.0, 110.0);
        vec3 drift = ${
          snow
            ? "vec3(uTime * 4.0 + sin(uTime + aSeed.w * 20.0) * 1.5, -uTime * (3.0 + aSeed.w * 2.0), uTime * 1.5)"
            : "vec3(sin(uTime * 0.4 + aSeed.w * 20.0) * 3.0, sin(uTime * 0.7 + aSeed.x * 9.0) * 2.0, cos(uTime * 0.5 + aSeed.y * 17.0) * 3.0)"
        };
        vec3 p = mod(aSeed.xyz * box + drift - uCenter + box * 0.5, box) + uCenter - box * 0.5;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float keep = step(aSeed.w, uDensity) * step(0.8, p.y);
        gl_PointSize = keep * min(${snow ? "0.26" : "0.55"} * uScale / -mv.z, 14.0);
        vA = keep * smoothstep(3.0, 12.0, -mv.z) * ${snow ? "0.85" : "max(0.0, 0.45 + 0.55 * sin(uTime * 2.5 + aSeed.x * 40.0))"};
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = max(0.0, 1.0 - d);
        gl_FragColor = vec4(${snow ? "vec3(0.95, 0.97, 1.05)" : "vec3(0.75, 1.6, 0.9)"}, a * vA);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.layers.set(1);
  return { mesh: points, uniforms };
}

export class Sparks {
  readonly points: THREE.Points;
  readonly lines: THREE.LineSegments;
  private n = 5200;
  private pos = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private life = new Float32Array(this.n);
  private max = new Float32Array(this.n);
  private kind = new Uint8Array(this.n);
  private col = new Float32Array(this.n * 4);
  private size = new Float32Array(this.n);
  private lpos = new Float32Array(this.n * 6);
  private lcol = new Float32Array(this.n * 8);
  private next = 0;
  private alive = 0;

  constructor(pointScale: { value: number }) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: pointScale },
      vertexShader: /* glsl */ `
        uniform float uScale;
        attribute vec4 aColor;
        attribute float aSize;
        varying vec4 vColor;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aColor.a > 0.0 ? clamp(aSize * uScale / -mv.z, 1.0, 40.0) : 0.0;
          vColor = aColor;
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = max(0.0, 1.0 - d);
          gl_FragColor = vec4(vColor.rgb * (a * a + smoothstep(0.35, 0.0, d)), vColor.a);
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(this.lpos, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute("color", new THREE.BufferAttribute(this.lcol, 4).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(
      lg,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 6;
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number) {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life;
    this.max[i] = life;
    this.size[i] = size;
    this.kind[i] = kind;
    this.alive = Math.max(this.alive, 1);
  }

  burst(p: THREE.Vector3, count: number, strength: number) {
    for (let k = 0; k < count; k++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const sp = (7 + Math.random() * 23) * strength;
      this.spawn(p.x, p.y, p.z, r * Math.cos(a) * sp, u * sp + 9, r * Math.sin(a) * sp, 1.0 + Math.random() * 1.7, 0.45 + Math.random() * 0.9, 0);
    }
    for (let k = 0; k < 5; k++) this.spawn(p.x, p.y, p.z, (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.45, 6 * strength, 0);
  }

  /** A tall golden shower, used when a torii gate ignites. */
  fountain(p: THREE.Vector3, count: number) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 9;
      this.spawn(p.x, p.y, p.z, Math.cos(a) * r, 14 + Math.random() * 26, Math.sin(a) * r, 1.6 + Math.random() * 1.6, 0.5 + Math.random() * 0.9, 0);
    }
  }

  splash(x: number, z: number, vx: number, vz: number, count: number) {
    for (let k = 0; k < count; k++) {
      this.spawn(
        x + (Math.random() - 0.5) * 3,
        0.3,
        z + (Math.random() - 0.5) * 3,
        vx * 0.25 + (Math.random() - 0.5) * 8,
        4 + Math.random() * 10,
        vz * 0.25 + (Math.random() - 0.5) * 8,
        0.5 + Math.random() * 0.6,
        0.3 + Math.random() * 0.6,
        1,
      );
    }
  }

  update(dt: number) {
    if (!this.alive) return;
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 3;
      if (this.life[i] <= 0) {
        this.col[i * 4 + 3] = 0;
        this.lcol[i * 8 + 3] = 0;
        this.lcol[i * 8 + 7] = 0;
        continue;
      }
      alive++;
      this.life[i] -= dt;
      const water = this.kind[i] === 1;
      const drag = Math.exp(-dt * (water ? 0.8 : 1.35));
      this.vel[o] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * drag - (water ? 24 : 9) * dt;
      this.vel[o + 2] *= drag;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      const t = Math.max(0, this.life[i] / this.max[i]);
      const tw = 0.75 + 0.25 * Math.sin((this.life[i] + i) * 31);
      let r: number, g: number, b: number;
      if (water) [r, g, b] = [0.8, 0.9, 1.0];
      else [r, g, b] = [3.4 * tw, (1.0 + 1.35 * t) * tw, 0.16 + 0.4 * t];
      const a = Math.min(1, t * 2.2) * (water ? 0.6 : 1);
      this.col.set([r, g, b, a], i * 4);
      const tail = water ? 0 : 0.05;
      this.lpos.set([this.pos[o], this.pos[o + 1], this.pos[o + 2], this.pos[o] - this.vel[o] * tail, this.pos[o + 1] - this.vel[o + 1] * tail, this.pos[o + 2] - this.vel[o + 2] * tail], i * 6);
      this.lcol.set([r, g * 0.8, b, a * 0.8, r * 0.6, g * 0.3, 0, 0], i * 8);
    }
    this.alive = alive;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
}

export class WindStreaks {
  readonly mesh: THREE.LineSegments;
  private items: { a: number; r: number; z: number; k: number }[] = [];
  private pos: Float32Array;
  private col: Float32Array;

  constructor(n = 110) {
    for (let i = 0; i < n; i++) this.items.push({ a: Math.random() * Math.PI * 2, r: 10 + Math.random() * 28, z: -Math.random() * 80, k: 0.5 + Math.random() });
    this.pos = new Float32Array(n * 6);
    this.col = new Float32Array(n * 8);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(1);
    this.mesh.renderOrder = 7;
  }

  update(dt: number, speed: number, camera: THREE.Camera) {
    const k = Math.min(1, Math.max(0, (speed - 48) / 75));
    this.mesh.visible = k > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(camera.position);
    this.mesh.quaternion.copy(camera.quaternion);
    this.items.forEach((s, i) => {
      s.z += speed * dt * (0.9 + s.k * 0.5);
      if (s.z > -6) {
        s.z -= 80;
        s.a = Math.random() * Math.PI * 2;
      }
      const x = Math.cos(s.a) * s.r;
      const y = Math.sin(s.a) * s.r * 0.65;
      const len = speed * 0.032 * s.k;
      this.pos.set([x, y, s.z, x, y, s.z - len], i * 6);
      const a = k * 0.2 * Math.min(1, (-s.z - 6) / 20) * Math.min(1, (s.z + 86) / 20);
      this.col.set([1.3, 1.25, 1.15, a, 1, 1, 1, 0], i * 8);
    });
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

export class Trail {
  readonly mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private strength: number[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private acc = 0;
  private side = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private view = new THREE.Vector3();

  constructor(private n = 40) {
    this.pos = new Float32Array(n * 6);
    this.col = new Float32Array(n * 8);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(1);
    this.mesh.renderOrder = 5;
  }

  update(dt: number, tip: THREE.Vector3, strength: number, camera: THREE.Camera) {
    this.acc += dt;
    if (!this.pts.length || this.acc > 1 / 60) {
      this.acc = 0;
      // pool: recycle the oldest trail point instead of cloning per sample
      const v = this.pts.length >= this.n ? this.pts.pop()! : new THREE.Vector3();
      v.copy(tip);
      this.pts.unshift(v);
      this.strength.unshift(strength);
      if (this.strength.length > this.n) this.strength.pop();
    } else this.pts[0].copy(tip);
    const side = this.side;
    const dir = this.dir;
    const view = this.view;
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      const q = this.pts[Math.min(i + 1, this.pts.length - 1)];
      dir.copy(p).sub(q);
      view.copy(camera.position).sub(p);
      side.crossVectors(dir, view).normalize();
      const age = i / (this.n - 1);
      const w = 0.22 * (1 - age);
      this.pos.set([p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w], i * 6);
      const a = (this.strength[Math.min(i, this.strength.length - 1)] ?? 0) * (1 - age) * Math.min(1, i / 3) * 0.55 * Math.min(1, Math.max(0, (view.length() - 14) / 26));
      this.col.set([0.8, 0.92, 1, a, 0.8, 0.92, 1, a], i * 8);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private flocks = [0, 1, 2].map((i) => ({ c: new THREE.Vector3(0, -999, 0), r: 40 + i * 18, a: i * 2 }));
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private time = { value: 0 };
  private up = new THREE.Vector3(0, 1, 0);
  private one = new THREE.Vector3(1, 1, 1);
  private pos = new THREE.Vector3();

  constructor(private per = 13) {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [0, 0, 0.8, 0.14, 0, -0.5, -0.14, 0, -0.5, 0.1, 0, 0.25, 1.9, 0, -0.35, 0.1, 0, -0.25, -0.1, 0, 0.25, -0.1, 0, -0.25, -1.9, 0, -0.35],
        3,
      ),
    );
    g.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ color: "#3a2a2c", side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.uniforms.uSunDir = SUN_UNIFORM;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float ph = uTime * 8.0 + float(gl_InstanceID) * 1.93;
          transformed.y += abs(position.x) * sin(ph) * 0.55;`,
        );
    };
    this.mesh = new THREE.InstancedMesh(g, mat, per * 3);
    this.mesh.frustumCulled = false;
  }

  update(dt: number, time: number, center: THREE.Vector3, forward: THREE.Vector3) {
    this.time.value = time;
    this.flocks.forEach((f, fi) => {
      if (f.c.y < -900 || Math.hypot(f.c.x - center.x, f.c.z - center.z) > 800) {
        const a = Math.atan2(forward.x, forward.z) + (Math.random() - 0.5) * 2.2;
        const d = 180 + Math.random() * 380;
        const x = center.x + Math.sin(a) * d;
        const z = center.z + Math.cos(a) * d;
        f.c.set(x, Math.max(heightAt(x, z), 0) + 35 + Math.random() * 50, z);
      }
      f.a += dt * (9 / f.r);
      for (let i = 0; i < this.per; i++) {
        const a = f.a - (i % 5) * 0.09 - Math.floor(i / 5) * 0.16;
        const r = f.r + ((i * 7) % 11) - 5 + Math.abs((i % 5) - 2) * 2.5;
        const x = f.c.x + Math.cos(a) * r;
        const z = f.c.z + Math.sin(a) * r;
        const y = f.c.y + Math.sin(time * 0.6 + i) * 2 + ((i * 5) % 7);
        this.q.setFromAxisAngle(this.up, -a);
        this.pos.set(x, y, z);
        this.m.compose(this.pos, this.q, this.one);
        this.mesh.setMatrixAt(fi * this.per + i, this.m);
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
