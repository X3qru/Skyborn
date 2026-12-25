// Day/night cycle and weather: pure time-of-day maths plus two cheap,
// camera-wrapping particle systems (stars and rain) shared by the renderer.
import * as THREE from "three";
import { clamp, smoothstep } from "./noise";

export type WeatherKind = "Clear" | "Golden mist" | "Rain" | "High winds" | "Snowfall";

export interface DayState {
  /** 0 = sunrise, 0.25 = noon, 0.5 = sunset, 0.75 = midnight. */
  t: number;
  /** Sun elevation proxy, -1 (midnight) .. 1 (noon). */
  elev: number;
  /** 0 at night, 1 in full day. */
  day: number;
  night: number;
  /** Peaks at sunrise/sunset. */
  dusk: number;
  label: string;
  /** e.g. "17:42" */
  clock: string;
}

export function dayState(t: number): DayState {
  const tt = ((t % 1) + 1) % 1;
  const elev = Math.sin(tt * Math.PI * 2);
  const day = smoothstep(-0.18, 0.34, elev);
  const dusk = clamp(1 - Math.abs(elev) / 0.38, 0, 1);
  const label =
    elev <= -0.12
      ? "Night"
      : elev < 0.14
        ? tt < 0.5
          ? "Sunrise"
          : "Golden hour"
        : tt < 0.25
          ? "Morning"
          : "Afternoon";
  const hours = (6 + tt * 24) % 24;
  const hh = Math.floor(hours);
  const mm = Math.floor((hours - hh) * 60);
  return {
    t: tt,
    elev,
    day,
    night: 1 - day,
    dusk,
    label,
    clock: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
  };
}

/** Seconds for one full day/night cycle (7 relaxed minutes). */
export const DAY_LENGTH = 420;

export interface BiomeWeights {
  v: number;
  c: number;
  p: number;
  j: number;
  d: number;
  t: number;
}

/** Weather tables per dominant biome (0 valley … 5 tundra): [kind, weight]. */
const BIOME_WEATHER: [WeatherKind, number][][] = [
  [["Clear", 55], ["Golden mist", 24], ["Rain", 7]], // valley — dawn/dusk mistier
  [["Rain", 42], ["Golden mist", 26], ["Clear", 22]], // canyon
  [["Clear", 30], ["High winds", 28], ["Snowfall", 26], ["Golden mist", 12]], // peaks
  [["Rain", 38], ["Golden mist", 30], ["Clear", 28]], // jungle
  [["Clear", 62], ["Golden mist", 16], ["High winds", 14]], // desert (heat haze reads as mist)
  [["Snowfall", 42], ["Clear", 24], ["Golden mist", 16], ["High winds", 14]], // tundra
];

export function pickWeather(
  rng: number,
  b: BiomeWeights,
  altitude: number,
  aboveClouds: boolean,
  elev: number,
): WeatherKind {
  if (aboveClouds) return rng < 0.82 ? "Clear" : "High winds";
  const weights = [b.v, b.c, b.p, b.j, b.d, b.t];
  let dom = 0;
  for (let i = 1; i < 6; i++) if (weights[i] > weights[dom]) dom = i;
  void altitude;
  // The valley's mornings and evenings love a low golden mist.
  if (dom === 0 && elev < 0.3 && rng < 0.18) return "Golden mist";
  const table = BIOME_WEATHER[dom];
  let total = 0;
  for (const [, w] of table) total += w;
  let roll = rng * total;
  for (const [kind, w] of table) {
    roll -= w;
    if (roll <= 0) return kind;
  }
  return "Clear";
}

export function createStars(count = 1400) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const y = 0.06 + Math.random() * 0.94;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y) * 3600;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = y * 3600;
    pos[i * 3 + 2] = Math.sin(a) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: "#dfeaff",
    size: 1.9,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Points(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -90;
  return { mesh, material: mat };
}

export function createRain(count = 1100) {
  const pos = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 120;
    pos[i * 3 + 1] = Math.random() * 60 - 6;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 120;
    speed[i] = 26 + Math.random() * 14;
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", attr);
  const mat = new THREE.PointsMaterial({
    color: "#b9d4f5",
    size: 0.52,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const mesh = new THREE.Points(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;

  const update = (dt: number, center: THREE.Vector3, amt: number) => {
    mesh.visible = amt > 0.03;
    if (!mesh.visible) return;
    mat.opacity = amt * 0.82;
    mesh.position.set(center.x, center.y - 8, center.z);
    const fall = dt * (0.55 + amt * 0.7);
    for (let i = 0; i < count; i++) {
      let y = pos[i * 3 + 1] - speed[i] * fall;
      if (y < -6) y += 62;
      let x = pos[i * 3] + dt * 4.5 * amt;
      if (x > 60) x -= 120;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
    }
    attr.needsUpdate = true;
  };
  return { mesh, update, material: mat };
}
