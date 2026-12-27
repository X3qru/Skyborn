// Reflective water plane with a real planar reflection pass.
import * as THREE from "three";
import { SUN_UNIFORM } from "./atmosphere";

export class Water {
  readonly mesh: THREE.Mesh;
  readonly target: THREE.WebGLRenderTarget;
  private mirror = new THREE.PerspectiveCamera();
  private textureMatrix = new THREE.Matrix4();
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private q = new THREE.Vector4();
  private tmpDir = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private planeNormal = new THREE.Vector3(0, 1, 0);
  private planePoint = new THREE.Vector3(0, -0.15, 0);
  enabled = true;
  readonly uniforms: Record<string, THREE.IUniform>;

  constructor(normals: THREE.Texture, noise: THREE.Texture) {
    this.target = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType });
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(this.uniforms, {
      textureMatrix: { value: this.textureMatrix },
      tRefl: { value: this.target.texture },
      tNormal: { value: normals },
      uNoise: { value: noise },
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color("#0c4a55") },
      uShallow: { value: new THREE.Color("#1d7d78") },
      uSky: { value: new THREE.Color("#a8bfd8") },
      uRefl: { value: 1 },
      uSunDir: SUN_UNIFORM,
    });
    const mat = new THREE.ShaderMaterial({
      fog: true,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vRefl;
        varying vec3 vWorld;
        #include <fog_pars_vertex>
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vRefl = textureMatrix * world;
          vec4 mvPosition = viewMatrix * world;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tRefl;
        uniform sampler2D tNormal;
        uniform sampler2D uNoise;
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uSky;
        uniform float uRefl;
        varying vec4 vRefl;
        varying vec3 vWorld;
        #include <fog_pars_fragment>
        void main() {
          vec2 p = vWorld.xz;
          vec3 n1 = texture2D(tNormal, p / 47.0 + vec2(uTime * 0.012, uTime * 0.007)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(tNormal, p / 19.0 - vec2(uTime * 0.022, -uTime * 0.013)).xyz * 2.0 - 1.0;
          vec3 n3 = texture2D(tNormal, p / 163.0 + vec2(-uTime * 0.004, uTime * 0.003)).xyz * 2.0 - 1.0;
          vec3 toCam = cameraPosition - vWorld;
          float dist = length(toCam);
          vec3 V = toCam / dist;
          float flatten = 1.0 / (1.0 + dist * 0.0022);
          vec2 nxz = (n1.xy * 0.22 + n2.xy * 0.14 + n3.xy * 0.2) * flatten;
          vec3 N = normalize(vec3(nxz.x, 1.0, nxz.y));
          float ndv = clamp(dot(V, N), 0.0, 1.0);
          float fres = 0.03 + 0.97 * pow(1.0 - ndv, 4.0);
          vec4 uvw = vRefl;
          uvw.xy += nxz * vRefl.w * 0.09;
          vec3 refl = mix(uSky, texture2DProj(tRefl, uvw).rgb, uRefl);
          float body = texture2D(uNoise, p * 0.0042 + uTime * 0.002).r;
          vec3 water = mix(uDeep, uShallow, clamp(body * 0.7 + (1.0 - ndv) * 0.2, 0.0, 1.0));
          vec3 col = mix(water, refl * vec3(0.92, 0.96, 1.0), clamp(fres * 1.2 + 0.3, 0.0, 0.94));
          vec3 R = reflect(-V, N);
          float s = max(dot(R, uSunDir), 0.0);
          float sparkle = smoothstep(0.55, 0.85, texture2D(uNoise, p * 0.11 + uTime * 0.03).a);
          col += vec3(1.0, 0.72, 0.4) * (pow(s, 700.0) * 10.0 + pow(s, 90.0) * sparkle * 2.2 + pow(s, 24.0) * 0.08);
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
    const geo = new THREE.PlaneGeometry(14000, 14000);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  setSize(w: number, h: number) {
    this.target.setSize(Math.max(64, Math.floor(w)), Math.max(64, Math.floor(h)));
  }

  renderReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, skipRender = false) {
    this.mesh.position.set(camera.position.x, 0, camera.position.z);
    const active = this.enabled && camera.position.y > 0.3 && camera.position.y < 330;
    this.uniforms.uRefl.value = active ? Math.min(1, (330 - camera.position.y) / 60) : 0;
    if (!active || skipRender) return;

    const m = this.mirror;
    const dir = camera.getWorldDirection(this.tmpDir);
    dir.y *= -1;
    m.position.set(camera.position.x, -camera.position.y, camera.position.z);
    m.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    m.up.y *= -1;
    m.lookAt(this.tmpLook.copy(m.position).add(dir));
    m.near = camera.near;
    m.far = Math.min(camera.far, 2800);
    m.updateMatrixWorld();
    m.projectionMatrix.copy(camera.projectionMatrix);

    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.textureMatrix.multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);

    // oblique near plane so nothing below the surface leaks into the mirror
    this.plane.setFromNormalAndCoplanarPoint(this.planeNormal, this.planePoint);
    this.plane.applyMatrix4(m.matrixWorldInverse);
    const c = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = m.projectionMatrix.elements;
    const q = this.q.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x;
    e[6] = c.y;
    e[10] = c.z + 1 - 0.003;
    e[14] = c.w;

    this.mesh.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, m);
    this.mesh.visible = true;
  }

  dispose() {
    this.target.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
