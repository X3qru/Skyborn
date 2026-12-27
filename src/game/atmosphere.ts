// Aerial perspective (height fog + sun in-scattering) injected into every
// three.js material, plus the painted sky dome.
import * as THREE from "three";
import { SUN_DIR } from "./world";

export const SUN_GLSL = `vec3(${SUN_DIR[0].toFixed(5)}, ${SUN_DIR[1].toFixed(5)}, ${SUN_DIR[2].toFixed(5)})`;

/** Shared sun-direction uniform — one object read by the sky dome, the
 *  atmosphere fog, water, clouds and every patched material, so the sun
 *  can arc across the sky by updating a single .value per frame. */
export const SUN_UNIFORM = { value: new THREE.Vector3(...SUN_DIR) };

export const ATMOSPHERE_GLSL = /* glsl */ `
vec3 applyAtmosphere(vec3 color, vec3 offset, vec3 haze) {
  float dist = length(offset);
  vec3 dir = offset / max(dist, 1e-4);
  float camY = max(cameraPosition.y, -5.0);
  float y = max(cameraPosition.y + offset.y, -5.0);
  float dy = y - camY;
  float e0 = exp(-camY / 85.0);
  float integral = abs(dy) > 0.5 ? 85.0 * (e0 - exp(-y / 85.0)) / dy : e0;
  float od = dist * (0.00007 + 0.00040 * max(integral, 0.0));
  float f = 1.0 - exp(-od);
  f = max(f, smoothstep(3500.0, 4900.0, dist));
  float sunAmt = pow(max(dot(dir, uSunDir), 0.0), 4.0);
  vec3 fogCol = mix(haze, vec3(1.25, 0.78, 0.40), sunAmt * 0.65);
  return mix(color, fogCol, clamp(f, 0.0, 1.0));
}
`;

let installed = false;

export function installAtmosphere() {
  if (installed) return;
  installed = true;
  THREE.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec3 vFogOffset;
#endif
`;
  THREE.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vFogOffset = mvPosition.xyz * mat3(viewMatrix);
#endif
`;
  THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform vec3 uSunDir;
  varying vec3 vFogOffset;
  ${ATMOSPHERE_GLSL}
#endif
`;
  THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  gl_FragColor.rgb = applyAtmosphere(gl_FragColor.rgb, vFogOffset, fogColor);
#endif
`;
  // Feed the shared sun uniform into every built-in material that goes
  // through the fog chunks. Materials with their own onBeforeCompile
  // hook register it themselves (terrain/vegetation/structures/etc.).
  const proto = THREE.Material.prototype as unknown as {
    onBeforeCompile: (shader: { uniforms: Record<string, unknown> }) => void;
  };
  const prev = proto.onBeforeCompile;
  proto.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = SUN_UNIFORM;
    prev?.(shader);
  };
}

export function createSky(noise: THREE.Texture, haze: THREE.Color) {
  const uniforms = {
    uNoise: { value: noise },
    uTime: { value: 0 },
    uHaze: { value: haze },
    uAlt: { value: 0 },
    uDay: { value: 1 },
    uNight: { value: 0 },
    uSunDir: SUN_UNIFORM,
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
      }`,
    fragmentShader: /* glsl */ `
      #define SRGB(r, g, b) pow(vec3(r, g, b), vec3(2.2))
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform vec3 uHaze;
      uniform float uAlt;
      uniform float uDay;
      uniform float uNight;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        float s = max(dot(d, uSunDir), 0.0);
        vec3 zenith = mix(SRGB(0.24, 0.45, 0.76), SRGB(0.26, 0.47, 0.82), uAlt);
        vec3 mid = mix(SRGB(0.55, 0.71, 0.89), SRGB(0.70, 0.76, 0.88), uAlt);
        vec3 horizon = mix(uHaze, SRGB(1.0, 0.82, 0.54) * 1.08, uAlt * 0.75);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.17, y));
        col = mix(col, zenith, smoothstep(0.12, 0.62, y));
        col += SRGB(1.0, 0.76, 0.45) * (pow(s, 5.0) * 0.38 + pow(s, 40.0) * 0.45);
        col += vec3(1.0, 0.84, 0.58) * (pow(s, 700.0) * 2.2 + smoothstep(0.99950, 0.99972, s) * 16.0);
        if (y > 0.0) {
          vec2 uv = d.xz / (y + 0.11);
          float n1 = texture2D(uNoise, uv * 0.055 + vec2(uTime * 0.0006, 0.0)).r;
          float n2 = texture2D(uNoise, uv * vec2(0.16, 0.09) + vec2(uTime * 0.001, 0.31)).g;
          float n3 = texture2D(uNoise, uv * 0.42 + vec2(0.13, uTime * 0.0012)).b;
          float c = smoothstep(0.56, 0.92, n1 * 0.62 + n2 * 0.42 + n3 * 0.14 - 0.06);
          vec3 lit = mix(SRGB(1.0, 0.80, 0.66), SRGB(1.0, 0.97, 0.90), smoothstep(0.4, 0.85, n2)) * (1.05 + pow(s, 4.0) * 0.8);
          col = mix(col, lit, c * smoothstep(0.015, 0.22, y) * 0.8);
        }
        // Night: deep blue gradient, the sun disc fades and a pale moon takes its place.
        vec3 nightCol = mix(vec3(0.010, 0.018, 0.045), vec3(0.018, 0.042, 0.105), smoothstep(-0.05, 0.55, y));
        float m = max(dot(d, -uSunDir), 0.0);
        nightCol += vec3(0.72, 0.80, 1.0) * (pow(m, 800.0) * 1.1 + pow(m, 48.0) * 0.10);
        col = mix(col, nightCol, uNight * 0.94);
        col *= mix(0.55, 1.0, uDay);
        col = mix(col, uHaze, 1.0 - smoothstep(-0.1, 0.015, y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return { mesh, uniforms };
}
