// Painterly terrain shading: six soft-blended biome palettes (Golden Autumn
// Valley, Mossy Canyon, High Peaks, Emerald Jungle, Crimson Dunes, Frozen
// Tundra), strata cliffs, snow, wet shores, baked sun shadows, cloud shadows.
import * as THREE from "three";
import { SUN_UNIFORM } from "./atmosphere";

export function createTerrainMaterial(noise: THREE.Texture, time: { value: number }) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noise };
    shader.uniforms.uTime = time;
    shader.uniforms.uSunDir = SUN_UNIFORM;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aBiome;
        attribute vec4 aBiome2;
        attribute vec3 aLight;
        varying vec4 vBiome;
        varying vec4 vBiome2;
        varying vec3 vLight;
        varying vec3 vTWorld;
        varying vec3 vTNormal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vBiome = aBiome;
        vBiome2 = aBiome2;
        vLight = aLight;
        vTWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTNormal = objectNormal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        #define SRGB(r, g, b) pow(vec3(r, g, b), vec3(2.2))
        uniform sampler2D uNoise;
        uniform float uTime;
        varying vec4 vBiome;
        varying vec4 vBiome2;
        varying vec3 vLight;
        varying vec3 vTWorld;
        varying vec3 vTNormal;`,
      )
      .replace(
        "#include <color_fragment>",
        `
        vec3 wp = vTWorld;
        vec3 wn = normalize(vTNormal);
        float slope = 1.0 - clamp(wn.y, 0.0, 1.0);
        float viewDist = length(vViewPosition);
        vec4 nA = texture2D(uNoise, wp.xz * 0.0023);
        vec4 nB = texture2D(uNoise, wp.xz * 0.0161);
        vec4 nC = texture2D(uNoise, wp.xz * 0.093);
        // True triplanar rock sampling so steep cliffs & canyon walls never stretch
        vec2 triW = wn.xz * wn.xz;
        triW /= max(triW.x + triW.y, 1e-4);
        vec4 nW = texture2D(uNoise, vec2(wp.z * 0.011, wp.y * 0.024)) * triW.x
                + texture2D(uNoise, vec2(wp.x * 0.011, wp.y * 0.024)) * triW.y;
        vec4 nFine = texture2D(uNoise, wp.xz * 0.31);
        float rockCrack = smoothstep(0.66, 0.90, nW.b) * smoothstep(0.18, 0.55, slope);

        vec3 col = vec3(0.0);
        // --- Golden Autumn Valley -------------------------------------------
        if (vBiome.x > 0.001) {
          vec3 grass = mix(SRGB(0.62, 0.72, 0.30), SRGB(0.85, 0.70, 0.28), smoothstep(0.3, 0.7, nB.r));
          grass = mix(grass, SRGB(0.96, 0.74, 0.20), smoothstep(0.55, 0.8, nA.g));
          grass = mix(grass, SRGB(0.80, 0.36, 0.09), smoothstep(0.62, 0.84, nA.r * 0.6 + nB.g * 0.4));
          grass *= 0.82 + nC.a * 0.24 + nFine.a * 0.16;
          vec3 earth = mix(SRGB(0.38, 0.27, 0.18), SRGB(0.60, 0.45, 0.29), nW.r);
          earth = mix(earth, SRGB(0.24, 0.18, 0.13), rockCrack * 0.55);
          vec3 v = mix(grass, earth, smoothstep(0.2, 0.42, slope + (nB.b - 0.5) * 0.2));
          float litter = smoothstep(0.45, 0.8, nC.r * 0.5 + nB.g * 0.5) * vLight.z;
          v = mix(v, mix(SRGB(0.72, 0.20, 0.07), SRGB(0.93, 0.52, 0.09), nC.g), litter * 0.75);
          float canopy = smoothstep(0.25, 0.7, vLight.z) * smoothstep(650.0, 1100.0, viewDist);
          vec3 leaves = mix(SRGB(0.66, 0.14, 0.07), SRGB(0.93, 0.50, 0.08), smoothstep(0.35, 0.65, nB.r));
          leaves *= 0.65 + 0.7 * texture2D(uNoise, wp.xz * 0.045).b;
          v = mix(v, leaves, canopy * 0.85);
          col += v * vBiome.x;
        }
        // --- Mossy Waterfall Canyon ------------------------------------------
        if (vBiome.y > 0.001) {
          float strata = sin(wp.y * 0.21 + nA.g * 9.0 + nW.g * 2.0) * 0.5 + 0.5;
          vec3 stone = mix(SRGB(0.52, 0.32, 0.20), SRGB(0.68, 0.47, 0.30), smoothstep(0.2, 0.8, strata));
          stone = mix(stone, SRGB(0.42, 0.48, 0.46), smoothstep(0.62, 0.92, nW.b) * 0.55);
          stone = mix(stone, SRGB(0.28, 0.22, 0.18), smoothstep(0.55, 0.85, nW.a) * 0.45);
          vec3 moss = mix(SRGB(0.16, 0.36, 0.15), SRGB(0.48, 0.60, 0.18), smoothstep(0.3, 0.75, nB.g));
          moss *= 0.82 + nC.a * 0.36;
          float mossMask = 1.0 - smoothstep(0.2, 0.42, slope + (nB.r - 0.5) * 0.4);
          mossMask = max(mossMask, smoothstep(0.55, 0.72, nC.r * 0.4 + nB.b * 0.6) * 0.85 * (1.0 - smoothstep(0.45, 0.92, slope)));
          col += mix(stone, moss, mossMask) * vBiome.y;
        }
        // --- High Cloud Peaks -------------------------------------------------
        if (vBiome.z > 0.001) {
          vec3 rock = mix(SRGB(0.30, 0.27, 0.30), SRGB(0.56, 0.49, 0.46), smoothstep(0.25, 0.75, nW.r));
          rock = mix(rock, SRGB(0.22, 0.20, 0.26), smoothstep(0.55, 0.8, nW.b) * 0.6);
          vec3 meadow = mix(SRGB(0.35, 0.40, 0.18), SRGB(0.60, 0.50, 0.22), nB.r);
          vec3 pk = mix(meadow, rock, smoothstep(75.0, 150.0, wp.y + (nA.r - 0.5) * 70.0));
          pk = mix(pk, rock, smoothstep(0.18, 0.36, slope));
          float snowLine = 185.0 + (nB.r - 0.5) * 60.0 + (nA.g - 0.5) * 60.0;
          float snow = smoothstep(snowLine, snowLine + 40.0, wp.y) * (1.0 - smoothstep(0.46, 0.7, slope + (nC.r - 0.5) * 0.25));
          snow = max(snow, smoothstep(270.0, 400.0, wp.y) * (1.0 - smoothstep(0.6, 0.86, slope + (nW.g - 0.5) * 0.3)));
          float gully = texture2D(uNoise, vec2((wp.x + wp.z) * 0.021, wp.y * 0.0031)).g;
          snow = max(snow, smoothstep(0.56, 0.7, gully) * smoothstep(snowLine + 30.0, snowLine + 110.0, wp.y));
          vec3 snowCol = mix(SRGB(0.86, 0.90, 0.99), SRGB(1.0, 0.98, 0.95), nB.g);
          col += mix(pk * (0.85 + nC.a * 0.3), snowCol, snow) * vBiome.z;
        }
        // --- Emerald Jungle ---------------------------------------------------
        if (vBiome.w > 0.001) {
          vec3 under = mix(SRGB(0.10, 0.28, 0.12), SRGB(0.20, 0.46, 0.16), smoothstep(0.3, 0.75, nB.g));
          under = mix(under, SRGB(0.36, 0.56, 0.18), smoothstep(0.6, 0.85, nA.b));
          under *= 0.78 + nC.b * 0.34 + nFine.r * 0.12;
          // dappled clearings of warm light-green
          float clearing = smoothstep(0.62, 0.82, nA.r * 0.55 + nB.a * 0.45) * (1.0 - smoothstep(0.35, 0.6, slope));
          under = mix(under, SRGB(0.55, 0.72, 0.30), clearing * 0.7);
          vec3 wetRock = mix(SRGB(0.22, 0.28, 0.22), SRGB(0.38, 0.46, 0.36), smoothstep(0.3, 0.8, nW.g));
          wetRock = mix(wetRock, SRGB(0.14, 0.20, 0.14), rockCrack * 0.6);
          vec3 mud = mix(SRGB(0.30, 0.22, 0.14), SRGB(0.42, 0.32, 0.20), nC.r);
          vec3 jcol = mix(under, wetRock, smoothstep(0.18, 0.45, slope + (nB.r - 0.5) * 0.25));
          jcol = mix(jcol, mud, smoothstep(0.55, 0.8, nC.a) * (1.0 - smoothstep(0.2, 0.4, slope)) * 0.6);
          // broad leaf-canopy mottling seen from altitude
          float canopyM = smoothstep(500.0, 1000.0, viewDist) * 0.55;
          jcol = mix(jcol, jcol * (0.7 + 0.65 * texture2D(uNoise, wp.xz * 0.03).r), canopyM * (1.0 - smoothstep(0.3, 0.6, slope)));
          col += jcol * vBiome.w;
        }
        // --- Crimson Dunes -----------------------------------------------------
        if (vBiome2.x > 0.001) {
          float ripple = sin((wp.x * 0.8 + wp.z * 0.35) * 0.55 + nA.r * 6.0) * 0.5 + 0.5;
          vec3 sand = mix(SRGB(0.86, 0.62, 0.34), SRGB(0.93, 0.74, 0.44), smoothstep(0.25, 0.75, nB.r));
          sand *= 0.92 + ripple * 0.10 + nFine.g * 0.08;
          // crimson rock outcrops on the steeper ground
          vec3 redRock = mix(SRGB(0.55, 0.26, 0.16), SRGB(0.70, 0.38, 0.22), smoothstep(0.3, 0.8, nW.r));
          redRock *= 0.85 + nC.a * 0.3;
          vec3 dcol = mix(sand, redRock, smoothstep(0.22, 0.48, slope + (nB.b - 0.5) * 0.3));
          // pale dry pans
          float pan = smoothstep(0.62, 0.85, nA.g * 0.5 + nB.b * 0.5) * (1.0 - smoothstep(0.15, 0.35, slope));
          dcol = mix(dcol, SRGB(0.92, 0.85, 0.68) * (0.9 + nC.r * 0.15), pan * 0.8);
          col += dcol * vBiome2.x;
        }
        // --- Frozen Tundra -----------------------------------------------------
        if (vBiome2.y > 0.001) {
          vec3 snowF = mix(SRGB(0.88, 0.92, 0.99), SRGB(1.0, 0.99, 0.98), nB.g);
          snowF *= 0.9 + nC.b * 0.14;
          // wind-scoured drifts with a faint blue shadow tint
          snowF = mix(snowF, SRGB(0.72, 0.80, 0.94), smoothstep(0.5, 0.78, nA.b * 0.6 + nB.r * 0.4) * 0.55);
          vec3 iceRock = mix(SRGB(0.48, 0.56, 0.66), SRGB(0.62, 0.68, 0.76), smoothstep(0.3, 0.8, nW.r));
          iceRock = mix(iceRock, SRGB(0.38, 0.42, 0.50), rockCrack * 0.5);
          vec3 gravel = mix(SRGB(0.45, 0.42, 0.38), SRGB(0.58, 0.54, 0.46), nC.g);
          vec3 tcol = mix(snowF, iceRock, smoothstep(0.16, 0.4, slope + (nB.b - 0.5) * 0.22));
          float gravelMask = smoothstep(0.62, 0.85, nA.r * 0.5 + nC.a * 0.5) * (1.0 - smoothstep(0.2, 0.45, slope));
          tcol = mix(tcol, gravel, gravelMask * 0.75);
          col += tcol * vBiome2.y;
        }
        // shore pebbles, wet rocks and lapping foam
        float shore = 1.0 - smoothstep(0.2, 3.6, wp.y);
        vec3 pebbles = mix(SRGB(0.32, 0.28, 0.23), SRGB(0.55, 0.49, 0.40), smoothstep(0.3, 0.7, nC.b));
        col = mix(col, mix(col * 0.55, pebbles, 0.55), shore * 0.85);
        float wave = sin(uTime * 1.4 + nB.r * 14.0) * 0.22;
        float foam = (1.0 - smoothstep(0.1, 0.55, abs(wp.y - 0.25 - wave))) * smoothstep(0.35, 0.7, nC.g);
        col = mix(col, vec3(0.75, 0.82, 0.85), foam * 0.7);
        diffuseColor.rgb = col;
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          vec3 bump = vec3(nC.r - 0.5, 0.0, nC.g - 0.5) * (0.42 + slope * 1.15)
                    + vec3(nFine.r - 0.5, 0.0, nFine.g - 0.5) * 0.28 * (1.0 - smoothstep(25.0, 140.0, viewDist))
                    + vec3(nW.g - 0.5, (nW.r - 0.5) * 0.75, nW.b - 0.5) * slope * 2.0;
          normal = normalize(normal + mat3(viewMatrix) * bump * (1.0 - smoothstep(80.0, 900.0, viewDist)));
        }`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        float cloudN = texture2D(uNoise, wp.xz * 0.00062 + vec2(uTime * 0.0032, uTime * 0.0011)).r;
        float cloudShade = 1.0 - smoothstep(0.54, 0.74, cloudN) * 0.42 * step(wp.y, 300.0);
        float sunVis = vLight.x * cloudShade;
        reflectedLight.directDiffuse *= sunVis;
        reflectedLight.indirectDiffuse *= mix(0.55, 1.0, vLight.y);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.035, 0.055, 0.12) * (1.0 - sunVis);`,
      );
  };
  mat.customProgramCacheKey = () => "terrain";
  return mat;
}
