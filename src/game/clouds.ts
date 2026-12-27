// Ray-marched volumetric cloud layer + the "weather map" that makes cloud
// cover follow the biomes (thick banks over the peaks, scattered elsewhere).
import * as THREE from "three";
import { SUN_UNIFORM } from "./atmosphere";
import { fbm2, smoothstep } from "./noise";
import { biomesAt, CLOUD_BASE, CLOUD_TOP, newBiomes } from "./world";

const RES = 96;
const SIZE = 9600;

export class WeatherMap {
  readonly texture: THREE.DataTexture;
  readonly rect = new THREE.Vector3(0, 0, SIZE);
  private back = new Uint8Array(RES * RES * 4);
  private row = -1;
  private cx = 0;
  private cz = 0;
  private biomes = newBiomes();

  constructor(x: number, z: number) {
    this.texture = new THREE.DataTexture(new Uint8Array(RES * RES * 4), RES, RES);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.cx = x;
    this.cz = z;
    for (let j = 0; j < RES; j++) this.computeRow(j);
    this.commit();
  }

  private computeRow(j: number) {
    const z = this.cz + ((j + 0.5) / RES - 0.5) * SIZE;
    for (let i = 0; i < RES; i++) {
      const x = this.cx + ((i + 0.5) / RES - 0.5) * SIZE;
      const b = biomesAt(x, z, this.biomes);
      let cov = 0.34 * b.v + 0.4 * b.c + 0.66 * b.p + fbm2(x / 950, z / 950, 3) * 0.3;
      cov *= 1 - 0.3 * (1 - smoothstep(350, 1100, Math.hypot(x, z)));
      const o = (j * RES + i) * 4;
      this.back[o] = Math.max(0, Math.min(1, cov)) * 255;
      this.back[o + 3] = 255;
    }
  }

  private commit() {
    (this.texture.image.data as Uint8Array).set(this.back);
    this.texture.needsUpdate = true;
    this.rect.set(this.cx, this.cz, SIZE);
  }

  update(x: number, z: number) {
    if (this.row < 0) {
      if (Math.abs(x - this.cx) > 700 || Math.abs(z - this.cz) > 700) {
        this.cx = x;
        this.cz = z;
        this.row = 0;
      }
      return;
    }
    for (let k = 0; k < 6 && this.row < RES; k++) this.computeRow(this.row++);
    if (this.row >= RES) {
      this.row = -1;
      this.commit();
    }
  }
}

export function createCloudMaterial(noise: THREE.Data3DTexture, weather: WeatherMap) {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    defines: { STEPS: 48, LIGHT_STEPS: 4 },
    uniforms: {
      tDepth: { value: null },
      tNoise: { value: noise },
      tWeather: { value: weather.texture },
      uWeather: { value: weather.rect },
      uInvProj: { value: new THREE.Matrix4() },
      uInvView: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() },
      uNear: { value: 1 },
      uFar: { value: 9000 },
      uTime: { value: 0 },
      uFrame: { value: 0 },
      uGrow: { value: 0.07 },
      uHaze: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color("#ffd9a8").multiplyScalar(1.25) },
      uSunDir: SUN_UNIFORM,
      uAmbTop: { value: new THREE.Color("#c9d8f2").multiplyScalar(0.78) },
      uAmbBottom: { value: new THREE.Color("#9d93a8").multiplyScalar(0.62) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #define BASE ${CLOUD_BASE.toFixed(1)}
      #define TOP ${CLOUD_TOP.toFixed(1)}
      #define SIGMA 0.042
      #define MAXD 5200.0
      uniform sampler2D tDepth;
      uniform highp sampler3D tNoise;
      uniform sampler2D tWeather;
      uniform vec3 uWeather;
      uniform mat4 uInvProj;
      uniform mat4 uInvView;
      uniform vec3 uCamPos;
      uniform float uNear;
      uniform float uFar;
      uniform float uTime;
      uniform float uFrame;
      uniform float uGrow;
      uniform vec3 uHaze;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uAmbTop;
      uniform vec3 uAmbBottom;
      varying vec2 vUv;

      float remap(float v, float a, float b) { return (v - a) / (b - a); }
      float hg(float c, float g) {
        float g2 = g * g;
        return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
      }
      float coverage(vec3 p) {
        vec2 uv = (p.xz - uWeather.xy) / uWeather.z + 0.5;
        return textureLod(tWeather, uv, 0.0).r;
      }
      float density(vec3 p, float cov, bool fine) {
        float h = (p.y - BASE) / (TOP - BASE);
        if (h <= 0.0 || h >= 1.0) return 0.0;
        vec3 q = p + vec3(uTime * 3.4, 0.0, uTime * 1.3);
        vec4 n = textureLod(tNoise, q * vec3(1.0 / 620.0, 1.0 / 330.0, 1.0 / 620.0), 0.0);
        float grad = smoothstep(0.0, 0.16, h) * (1.0 - smoothstep(0.3 + n.g * 0.6, 1.0, h));
        float d = remap(n.r * grad, 1.0 - cov, 1.0);
        if (d <= 0.0) return 0.0;
        if (fine) {
          float det = textureLod(tNoise, q / 143.0, 0.0).b;
          float det2 = textureLod(tNoise, q / 47.0, 0.0).b;
          d = remap(d, (1.0 - det) * 0.28 + (1.0 - det2) * 0.1, 1.0);
        }
        return clamp(d * 1.6, 0.0, 1.0);
      }

      void main() {
        float depth = texture2D(tDepth, vUv).x;
        vec4 view = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 dirView = normalize(view.xyz / view.w);
        vec3 rd = normalize((uInvView * vec4(dirView, 0.0)).xyz);
        vec3 ro = uCamPos;
        float sceneDist = 1e6;
        if (depth > 0.0001 && depth < 0.999999) {
          float viewZ = (uNear * uFar) / ((uFar - uNear) * depth - uFar);
          sceneDist = viewZ / dirView.z;
          // a depth buffer that is not ready yet must never occlude the scene
          if (sceneDist <= 0.0 || sceneDist != sceneDist) sceneDist = 1e6;
        }
        float t0 = 0.0;
        float t1 = 0.0;
        if (abs(rd.y) > 1e-4) {
          float a = (BASE - ro.y) / rd.y;
          float b = (TOP - ro.y) / rd.y;
          t0 = max(min(a, b), 0.0);
          t1 = max(a, b);
        } else if (ro.y > BASE && ro.y < TOP) {
          t1 = MAXD;
        }
        t1 = min(t1, min(sceneDist, MAXD));
        if (t1 <= t0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float jitter = fract(ign + uFrame * 0.61803398875);
        float cosT = dot(rd, uSunDir);
        float phase = min(mix(hg(cosT, 0.55), hg(cosT, -0.2), 0.4), 2.6);
        float T = 1.0;
        vec3 C = vec3(0.0);
        float maxStep = max(14.0, min(92.0, (t1 - t0) / 4.0));
        float firstStep = min(max(6.0, t0 * uGrow * 0.45), maxStep);
        float t = t0 + firstStep * jitter * 0.65;
        float wT = 0.0;
        float wS = 0.0;
        for (int i = 0; i < STEPS; i++) {
          if (t >= t1 || T < 0.025) break;
          float dt = min(max(7.0, t * uGrow), maxStep);
          vec3 p = ro + rd * t;
          float cov = coverage(p);
          float d = density(p, cov, t < 1450.0) * (0.22 + 0.78 * smoothstep(12.0, 110.0, t));
          if (d > 0.002) {
            float od = 0.0;
            float ls = 10.0;
            vec3 lp = p;
            for (int j = 0; j < LIGHT_STEPS; j++) {
              lp += uSunDir * ls;
              od += density(lp, cov, false) * ls;
              ls *= 1.6;
            }
            float sunT = max(exp(-od * SIGMA), exp(-od * SIGMA * 0.22) * 0.42);
            float h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
            float powder = 1.0 - exp(-d * 7.0) * 0.45;
            vec3 lum = uSunColor * sunT * phase * powder + mix(uAmbBottom, uAmbTop, h);
            float stepT = exp(-d * SIGMA * dt);
            float w = T * (1.0 - stepT);
            C += w * lum;
            wT += t * w;
            wS += w;
            T *= stepT;
            t += dt;
          } else {
            t += dt * 1.5;
          }
        }
        T = clamp((T - 0.025) / 0.975, 0.0, 1.0);
        if (wS > 0.001) {
          float td = wT / wS;
          float fog = max(1.0 - exp(-td * 0.00026), smoothstep(3600.0, MAXD, td));
          C = mix(C, uHaze * 1.08 * (1.0 - T), fog);
        }
        gl_FragColor = vec4(C, T);
      }`,
  });
}
