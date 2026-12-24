// Custom HDR pipeline: scene → volumetric clouds → depth-aware composite →
// bloom + god rays → painterly grade.
import * as THREE from "three";

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

function pass(fragment: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: fragment, uniforms, depthTest: false, depthWrite: false, ...extra });
}

const COMPOSITE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tCloud;
uniform sampler2D tDepth;
uniform vec2 uCloudTexel;
uniform float uNear;
uniform float uFar;
uniform float uFast;
varying vec2 vUv;
float linDepth(float d) { return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
void main() {
  vec3 scene = texture2D(tScene, vUv).rgb;
  float rawD = texture2D(tDepth, vUv).x;
  float d0 = (rawD > 0.0 && rawD == rawD) ? linDepth(rawD) : uFar;
  if (uFast > 0.5) {
    vec2 h = uCloudTexel * 0.65;
    vec4 cloud = (
      texture2D(tCloud, vUv + vec2(-h.x, -h.y)) +
      texture2D(tCloud, vUv + vec2(h.x, -h.y)) +
      texture2D(tCloud, vUv + vec2(-h.x, h.y)) +
      texture2D(tCloud, vUv + vec2(h.x, h.y))
    ) * 0.25;
    gl_FragColor = vec4(scene * cloud.a + cloud.rgb, d0);
    return;
  }
  vec2 pos = vUv / uCloudTexel - 0.5;
  vec2 base = floor(pos + 0.5);
  vec4 acc = vec4(0.0);
  float ws = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 tc = base + vec2(float(x), float(y));
      vec2 uv = (tc + 0.5) * uCloudTexel;
      vec2 delta = tc - pos;
      float w = exp(-dot(delta, delta) * 1.1);
      float rd = texture2D(tDepth, uv).x;
      float d = (rd > 0.0 && rd == rd) ? linDepth(rd) : uFar;
      w *= exp(-abs(d - d0) / (d0 * 0.05 + 1.5));
      acc += texture2D(tCloud, uv) * w;
      ws += w;
    }
  }
  vec4 cloud = ws > 0.002 ? acc / ws : (d0 < 150.0 ? vec4(0.0, 0.0, 0.0, 1.0) : texture2D(tCloud, vUv));
  gl_FragColor = vec4(scene * cloud.a + cloud.rgb, d0);
}`;

const PREFILTER = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - 1.05 + 0.45, 0.0, 0.9);
  soft = soft * soft / 1.8;
  float k = max(soft, br - 1.05) / max(br, 1e-4);
  gl_FragColor = vec4(min(c * k, vec3(12.0)), 1.0);
}`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tSrc, vUv + uTexel * vec2(x, y)).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 0.125;
  c += (s(-2.0, -2.0) + s(2.0, -2.0) + s(-2.0, 2.0) + s(2.0, 2.0)) * 0.03125;
  c += (s(0.0, -2.0) + s(-2.0, 0.0) + s(2.0, 0.0) + s(0.0, 2.0)) * 0.0625;
  c += (s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0)) * 0.125;
  gl_FragColor = vec4(c, 1.0);
}`;

const UPS = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tSrc, vUv + uTexel * vec2(x, y)).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 4.0;
  c += (s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, -1.0) + s(0.0, 1.0)) * 2.0;
  c += s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0);
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;

const RAYS = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uSun;
varying vec2 vUv;
void main() {
  vec2 delta = (vUv - uSun) * (0.9 / 36.0);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 uv = vUv - delta * jitter;
  float decay = 1.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 36; i++) {
    uv -= delta;
    acc += min(texture2D(tSrc, uv).rgb, vec3(2.5)) * decay;
    decay *= 0.945;
  }
  gl_FragColor = vec4(acc * 0.05, 1.0);
}`;

const FINAL = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tBloom;
uniform sampler2D tRays;
uniform vec2 uTexel;
uniform float uRayStrength;
uniform float uBloom;
uniform float uTime;
uniform float uSpeed;
uniform float uPaint;
uniform float uFade;
varying vec2 vUv;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 neutralTonemap(vec3 color) {
  const float startCompression = 0.76;
  const float desaturation = 0.12;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

// 4-sector Kuwahara: flattens far scenery into brush-like patches
vec3 kuwahara(vec2 uv, float radius) {
  vec3 m0 = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), m3 = vec3(0.0);
  vec4 s2 = vec4(0.0), l = vec4(0.0);
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec3 c = texture2D(tColor, uv + vec2(float(i), float(j)) * uTexel * radius).rgb;
      float y = luma(c);
      y = y / (1.0 + y);
      if (i <= 0 && j <= 0) { m0 += c; l.x += y; s2.x += y * y; }
      if (i >= 0 && j <= 0) { m1 += c; l.y += y; s2.y += y * y; }
      if (i <= 0 && j >= 0) { m2 += c; l.z += y; s2.z += y * y; }
      if (i >= 0 && j >= 0) { m3 += c; l.w += y; s2.w += y * y; }
    }
  }
  vec4 spread = s2 / 9.0 - (l / 9.0) * (l / 9.0);
  float best = spread.x;
  vec3 col = m0;
  if (spread.y < best) { best = spread.y; col = m1; }
  if (spread.z < best) { best = spread.z; col = m2; }
  if (spread.w < best) { best = spread.w; col = m3; }
  return col / 9.0;
}

void main() {
  vec4 src = texture2D(tColor, vUv);
  vec3 col = src.rgb;
  float farK = smoothstep(140.0, 650.0, clamp(src.a, 0.0, 9000.0)) * uPaint;
  if (farK > 0.01) col = mix(col, kuwahara(vUv, 1.0), farK * 0.85);
  vec2 q = vUv - 0.5;
  if (uSpeed > 0.02) {
    float edge = smoothstep(0.18, 0.7, length(q));
    vec3 blur = col;
    for (int i = 1; i <= 5; i++) blur += texture2D(tColor, vUv - q * float(i) * 0.012 * uSpeed).rgb;
    col = mix(col, blur / 6.0, edge * uSpeed);
  }
  if (uBloom > 0.01) col += texture2D(tBloom, vUv).rgb * uBloom;
  if (uRayStrength > 0.01) col += texture2D(tRays, vUv).rgb * vec3(1.0, 0.78, 0.5) * uRayStrength;
  col *= 1.08;
  col = neutralTonemap(col);
  float y = luma(col);
  col = mix(vec3(y), col, 1.12);
  col = mix(col, col * vec3(0.90, 0.98, 1.14), (1.0 - smoothstep(0.0, 0.4, y)) * 0.5);
  col = mix(col, col * vec3(1.07, 1.0, 0.9), smoothstep(0.35, 0.95, y) * 0.55);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.12);
  col *= 1.0 - dot(q, q) * 0.36;
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453);
  col += (grain - 0.5) / 160.0;
  gl_FragColor = vec4(col * uFade, 1.0);
}`;

export class PostFX {
  sceneRT: THREE.WebGLRenderTarget;
  private cloudRT: THREE.WebGLRenderTarget;
  private compRT: THREE.WebGLRenderTarget;
  private raysRT: THREE.WebGLRenderTarget;
  private bloom: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private tri: THREE.Mesh;
  private composite: THREE.ShaderMaterial;
  private prefilter: THREE.ShaderMaterial;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private rays: THREE.ShaderMaterial;
  private final: THREE.ShaderMaterial;
  cloudScale = 0.5;
  bloomEnabled = true;
  private width = 4;
  private height = 4;

  constructor(private renderer: THREE.WebGLRenderer, private cloud: THREE.ShaderMaterial, samples: number) {
    const rt = (opts: THREE.RenderTargetOptions = {}) =>
      new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...opts });
    this.sceneRT = rt({ depthBuffer: true, samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.cloudRT = rt();
    this.compRT = rt();
    this.raysRT = rt();
    for (let i = 0; i < 5; i++) this.bloom.push(rt());

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.tri = new THREE.Mesh(geo, cloud);
    this.tri.frustumCulled = false;
    this.scene.add(this.tri);

    this.composite = pass(COMPOSITE, {
      tScene: { value: this.sceneRT.texture },
      tCloud: { value: this.cloudRT.texture },
      tDepth: { value: this.sceneRT.depthTexture },
      uCloudTexel: { value: new THREE.Vector2() },
      uNear: { value: 1 },
      uFar: { value: 9000 },
      uFast: { value: 0 },
    });
    this.prefilter = pass(PREFILTER, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.down = pass(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.up = pass(UPS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.rays = pass(RAYS, { tSrc: { value: this.bloom[0].texture }, uSun: { value: new THREE.Vector2() } });
    this.final = pass(FINAL, {
      tColor: { value: this.compRT.texture },
      tBloom: { value: this.bloom[0].texture },
      tRays: { value: this.raysRT.texture },
      uTexel: { value: new THREE.Vector2() },
      uRayStrength: { value: 0 },
      uBloom: { value: 0.34 },
      uTime: { value: 0 },
      uSpeed: { value: 0 },
      uPaint: { value: 1 },
      uFade: { value: 0 },
    });
  }

  setSamples(samples: number) {
    if (this.sceneRT.samples === samples) return;
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    const w = Math.max(4, this.width);
    const h = Math.max(4, this.height);
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      samples,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    });
    this.composite.uniforms.tScene.value = this.sceneRT.texture;
    this.composite.uniforms.tDepth.value = this.sceneRT.depthTexture;
  }

  setFastComposite(fast: boolean) {
    this.composite.uniforms.uFast.value = fast ? 1 : 0;
  }

  setSize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.sceneRT.setSize(w, h);
    this.compRT.setSize(w, h);
    const cw = Math.max(16, Math.floor(w * this.cloudScale));
    const ch = Math.max(16, Math.floor(h * this.cloudScale));
    this.cloudRT.setSize(cw, ch);
    this.composite.uniforms.uCloudTexel.value.set(1 / cw, 1 / ch);
    let bw = Math.max(2, w >> 1);
    let bh = Math.max(2, h >> 1);
    for (const b of this.bloom) {
      b.setSize(bw, bh);
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
    this.raysRT.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.final.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  setPainterly(on: boolean) {
    this.final.uniforms.uPaint.value = on ? 1 : 0;
  }

  private draw(mat: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    this.tri.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  render(camera: THREE.PerspectiveCamera, o: { time: number; frame: number; sun: THREE.Vector2; rays: number; speed: number; fade: number }) {
    const cu = this.cloud.uniforms;
    cu.tDepth.value = this.sceneRT.depthTexture;
    cu.uInvProj.value.copy(camera.projectionMatrixInverse);
    cu.uInvView.value.copy(camera.matrixWorld);
    cu.uCamPos.value.copy(camera.position);
    cu.uNear.value = camera.near;
    cu.uFar.value = camera.far;
    cu.uTime.value = o.time;
    cu.uFrame.value = o.frame % 16;
    this.draw(this.cloud, this.cloudRT);

    this.composite.uniforms.uNear.value = camera.near;
    this.composite.uniforms.uFar.value = camera.far;
    this.draw(this.composite, this.compRT);

    const doBloom = this.bloomEnabled;
    if (doBloom) {
      this.prefilter.uniforms.tSrc.value = this.compRT.texture;
      this.prefilter.uniforms.uTexel.value.set(0.5 / this.width, 0.5 / this.height);
      this.draw(this.prefilter, this.bloom[0]);
      for (let i = 1; i < this.bloom.length; i++) {
        this.down.uniforms.tSrc.value = this.bloom[i - 1].texture;
        this.down.uniforms.uTexel.value.set(1 / this.bloom[i - 1].width, 1 / this.bloom[i - 1].height);
        this.draw(this.down, this.bloom[i]);
      }
      // god rays use the raw bright pass before bloom accumulation
      if (o.rays > 0.01) {
        this.rays.uniforms.uSun.value.copy(o.sun);
        this.draw(this.rays, this.raysRT);
      }
      this.renderer.autoClear = false;
      for (let i = this.bloom.length - 1; i > 0; i--) {
        this.up.uniforms.tSrc.value = this.bloom[i].texture;
        this.up.uniforms.uTexel.value.set(1 / this.bloom[i].width, 1 / this.bloom[i].height);
        this.draw(this.up, this.bloom[i - 1]);
      }
      this.renderer.autoClear = true;
    }

    const f = this.final.uniforms;
    f.uBloom.value = doBloom ? 0.34 : 0;
    f.uRayStrength.value = doBloom ? o.rays : 0;
    f.uTime.value = o.time;
    f.uSpeed.value = o.speed;
    f.uFade.value = o.fade;
    this.draw(this.final, null);
  }

  dispose() {
    this.sceneRT.dispose();
    this.cloudRT.dispose();
    this.compRT.dispose();
    this.raysRT.dispose();
    this.bloom.forEach((b) => b.dispose());
    this.tri.geometry.dispose();
  }
}
