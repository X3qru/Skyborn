// Glowing paper lanterns: swaying, halos, fly-through bursts and gate detection.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GateDef, LanternDef } from "./structures";
import { paint } from "./vegetation";

export interface LanternSet {
  mesh: THREE.InstancedMesh;
  glow: THREE.Points;
  defs: LanternDef[];
  gates: GateDef[];
  keys: string[];
  ox: number;
  oz: number;
  center: THREE.Vector3;
  radius: number;
}

export interface LanternEvents {
  bursts: { pos: THREE.Vector3; strength: number }[];
  gates: GateDef[];
}

const DROP = 2.0;

function lanternGeometry() {
  const prof = [
    [0.38, -1.05], [0.78, -0.92], [1.04, -0.5], [1.14, 0], [1.04, 0.5], [0.78, 0.92], [0.38, 1.05],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const body = paint(new THREE.LatheGeometry(prof, 14), 0xffffff);
  const c = body.attributes.color as THREE.BufferAttribute;
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = 1 - Math.abs(p.getY(i)) / 1.1;
    c.setXYZ(i, 0.55 + t * 0.45, 0.1 + t * 0.34, 0.03 + t * 0.09);
  }
  const part = (g: THREE.BufferGeometry, y: number, r: number, gg: number, b: number) => {
    g.translate(0, y, 0);
    const n = paint(g, 0xffffff);
    const col = n.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) col.setXYZ(i, r, gg, b);
    return n;
  };
  const geo = mergeGeometries([
    body,
    part(new THREE.CylinderGeometry(0.46, 0.46, 0.24, 12), 1.14, 0.03, 0.012, 0.008),
    part(new THREE.CylinderGeometry(0.46, 0.46, 0.24, 12), -1.14, 0.03, 0.012, 0.008),
    part(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 5), 1.6, 0.03, 0.012, 0.008),
    part(new THREE.ConeGeometry(0.22, 0.95, 7), -1.72, 0.45, 0.04, 0.02),
  ])!;
  return geo;
}

export class LanternSystem {
  private sets = new Set<LanternSet>();
  private bursts = new Map<string, number>();
  private gateCooldown = new Map<string, number>();
  private geometry = lanternGeometry();
  private material: THREE.MeshBasicMaterial;
  private glowMaterial: THREE.ShaderMaterial;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();
  private zAxis = new THREE.Vector3(0.6, 0, 0.8).normalize();
  private prev = new THREE.Vector3();
  private hasPrev = false;
  lit = 0;
  gatesPassed = 0;

  constructor(texture: THREE.Texture, pointScale: { value: number }) {
    this.material = new THREE.MeshBasicMaterial({ vertexColors: true, map: texture });
    this.glowMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: pointScale },
      vertexShader: /* glsl */ `
        uniform float uScale;
        attribute float aK;
        attribute float aS;
        varying float vK;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = min(aS * 8.0 * uScale / d, 320.0);
          vK = aK * exp(-d * 0.0012) * smoothstep(3.0, 18.0, d);
        }`,
      fragmentShader: /* glsl */ `
        varying float vK;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = max(0.0, 1.0 - r);
          gl_FragColor = vec4(vec3(1.0, 0.40, 0.10) * a * a * a * vK * 0.85, 1.0);
        }`,
    });
  }

  private intensity(key: string, time: number) {
    const t = time - (this.bursts.get(key) ?? -1e6);
    if (t < 0.2) return 1 + t * 22;
    if (t < 1.5) return Math.max(0.12, 5.4 - (t - 0.2) * 4.1);
    if (t < 9) return 0.12;
    if (t < 11) return 0.12 + (t - 9) * 0.44;
    return 1;
  }

  createSet(defs: LanternDef[], gates: GateDef[], ox: number, oz: number): LanternSet {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, defs.length);
    const gpos = new Float32Array(defs.length * 3);
    const gk = new Float32Array(defs.length);
    const gs = new Float32Array(defs.length);
    const center = new THREE.Vector3();
    const keys = defs.map((d) => `${Math.round(d.x)}_${Math.round(d.y)}_${Math.round(d.z)}`);
    defs.forEach((d, i) => {
      this.m.makeScale(d.s, d.s, d.s).setPosition(d.x - ox, d.y - DROP * d.s, d.z - oz);
      mesh.setMatrixAt(i, this.m);
      mesh.setColorAt(i, this.col.setRGB(2.0, 1.55, 1.2));
      gpos.set([d.x - ox, d.y - DROP * d.s, d.z - oz], i * 3);
      gk[i] = 1;
      gs[i] = d.s;
      center.x += d.x;
      center.y += d.y;
      center.z += d.z;
    });
    center.divideScalar(Math.max(1, defs.length));
    let radius = 0;
    for (const d of defs) radius = Math.max(radius, center.distanceTo(this.v.set(d.x, d.y, d.z)));
    mesh.computeBoundingSphere();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(gpos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aK", new THREE.BufferAttribute(gk, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aS", new THREE.BufferAttribute(gs, 1));
    g.computeBoundingSphere();
    const glow = new THREE.Points(g, this.glowMaterial);
    glow.renderOrder = 4;
    const set = { mesh, glow, defs, gates, keys, ox, oz, center, radius };
    this.sets.add(set);
    return set;
  }

  removeSet(set: LanternSet) {
    this.sets.delete(set);
    set.mesh.dispose();
    set.glow.geometry.dispose();
  }

  private burst(set: LanternSet, i: number, time: number, strength: number, events: LanternEvents) {
    const key = set.keys[i];
    if (time - (this.bursts.get(key) ?? -1e6) < 9) return;
    this.bursts.set(key, time);
    this.lit++;
    const d = set.defs[i];
    events.bursts.push({ pos: new THREE.Vector3(d.x, d.y - DROP * d.s, d.z), strength });
  }

  private step = 0;

  update(time: number, dragon: THREE.Vector3, hitPoints: THREE.Vector3[]): LanternEvents {
    this.step++;
    const events: LanternEvents = { bursts: [], gates: [] };
    let idx = 0;
    for (const set of this.sets) {
      idx++;
      if (!set.mesh.parent?.visible) continue;
      const dist = set.center.distanceTo(dragon);
      if (dist > set.radius + 420) continue;
      if (dist > set.radius + 155 && (this.step + idx) % 3 !== 0) continue;

      if (this.hasPrev && dist < set.radius + 40) {
        for (const g of set.gates) {
          const c = Math.cos(g.yaw);
          const s = Math.sin(g.yaw);
          const lz = (p: THREE.Vector3) => (p.x - g.x) * s + (p.z - g.z) * c;
          const a = lz(this.prev);
          const b = lz(dragon);
          const lx = (dragon.x - g.x) * c - (dragon.z - g.z) * s;
          if (a * b <= 0 && a !== b && Math.abs(lx) < g.halfW + 1 && dragon.y > g.yMin - 2 && dragon.y < g.yMax + 1) {
            const key = `${Math.round(g.x)}_${Math.round(g.z)}`;
            if (time - (this.gateCooldown.get(key) ?? -1e6) > 4) {
              this.gateCooldown.set(key, time);
              this.gatesPassed++;
              for (let i = g.first; i < g.first + g.count; i++) this.burst(set, i, time + (i - g.first) * 0.035, 1.3, events);
              events.gates.push(g);
            }
          }
        }
      }

      const gp = set.glow.geometry.attributes.position as THREE.BufferAttribute;
      const gk = set.glow.geometry.attributes.aK as THREE.BufferAttribute;
      for (let i = 0; i < set.defs.length; i++) {
        const d = set.defs[i];
        const key = set.keys[i];
        const phase = i * 2.17 + d.x * 0.1;
        const t = time - (this.bursts.get(key) ?? -1e6);
        const swing = Math.sin(time * 1.6 + phase) * 0.07 + (t > 0 && t < 4 ? Math.sin(t * 8) * 0.6 * Math.exp(-t * 1.1) : 0);
        this.q.setFromAxisAngle(this.zAxis, swing);
        this.v.set(0, -DROP * d.s, 0).applyQuaternion(this.q);
        const wx = d.x + this.v.x;
        const wy = d.y + this.v.y;
        const wz = d.z + this.v.z;
        this.m.compose(this.v.set(wx - set.ox, wy, wz - set.oz), this.q, this.s.setScalar(d.s));
        set.mesh.setMatrixAt(i, this.m);
        const flicker = 1 + Math.sin(time * 9 + phase * 3) * 0.05 + Math.sin(time * 23 + phase) * 0.03;
        const k = this.intensity(key, time) * flicker;
        set.mesh.setColorAt(i, this.col.setRGB(2.0 * k, 1.55 * k, 1.2 * k));
        gp.setXYZ(i, wx - set.ox, wy, wz - set.oz);
        gk.setX(i, k);

        if (dist < set.radius + 40 && t > 9) {
          const r = 3.2 * d.s + 2.4;
          for (const h of hitPoints) {
            const dx = h.x - wx;
            const dy = h.y - wy;
            const dz = h.z - wz;
            if (dx * dx + dy * dy + dz * dz < r * r) {
              this.burst(set, i, time, 1, events);
              break;
            }
          }
        }
      }
      set.mesh.instanceMatrix.needsUpdate = true;
      set.mesh.instanceColor!.needsUpdate = true;
      gp.needsUpdate = true;
      gk.needsUpdate = true;
    }
    this.prev.copy(dragon);
    this.hasPrev = true;
    return events;
  }
}
