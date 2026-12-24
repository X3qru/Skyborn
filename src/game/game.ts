// Orchestrates rendering, simulation and streaming.
import * as THREE from "three";
import { createSky, installAtmosphere } from "./atmosphere";
import { AudioEngine } from "./audio";
import { createCloudMaterial, WeatherMap } from "./clouds";
import { Dragon, type Species } from "./dragon";
import { getDragonSkin, type DragonSkinId } from "./dragonSkins";
import { ChaseCamera, Flight } from "./flight";
import { getGriffinSkin, type GriffinSkinId } from "./griffinSkins";
import { Input, type Controls } from "./input";
import { LanternSystem } from "./lanterns";
import { Minimap } from "./minimap";
import { clamp, smoothstep } from "./noise";
import { Birds, createDrift, createLeaves, Sparks, Trail, WindStreaks } from "./particles";
import { PostFX } from "./postfx";
import { TerrainStreamer } from "./streamer";
import { createStructureMaterials } from "./structures";
import { createTerrainMaterial } from "./terrainMaterial";
import {
  barkTextures,
  featherTexture,
  grassTexture,
  griffinBodyNormalTexture,
  griffinBodyTexture,
  griffinFeatherTexture,
  griffinWingNormalTexture,
  griffinWingTexture,
  lanternTexture,
  leafClusterTexture,
  rockTextures,
  scaleTextures,
  singleLeafTexture,
  structureDetailTexture,
  wingNormalTexture,
  wingTexture,
} from "./textures";
import { createVegetation } from "./vegetation";
import { Water } from "./water";
import { biomesAt, CLOUD_BASE, CLOUD_TOP, heightAt, newBiomes, SUN_DIR } from "./world";

export type Quality = "very_low" | "low" | "medium" | "high";

const QUALITY = {
  very_low: {
    dpr: 0.65,
    maxPixels: 0.92e6,
    samples: 0,
    shadows: false,
    shadow: 512,
    shadowEvery: 4,
    reflect: 0,
    reflectEvery: 4,
    bloom: false,
    fastComp: true,
    cloudScale: 0.22,
    steps: 14,
    lightSteps: 1,
    grow: 0.16,
    view: 3400,
    split: 0.8,
    grass: 0,
    leaves: 0.25,
    painterly: false,
  },
  low: {
    dpr: 0.85,
    maxPixels: 1.5e6,
    samples: 0,
    shadows: true,
    shadow: 1024,
    shadowEvery: 3,
    reflect: 0.25,
    reflectEvery: 2,
    bloom: true,
    fastComp: true,
    cloudScale: 0.34,
    steps: 26,
    lightSteps: 2,
    grow: 0.105,
    view: 4700,
    split: 0.95,
    grass: 0.4,
    leaves: 0.5,
    painterly: false,
  },
  medium: {
    dpr: 1.1,
    maxPixels: 2.1e6,
    samples: 4,
    shadows: true,
    shadow: 1536,
    shadowEvery: 2,
    reflect: 0.38,
    reflectEvery: 2,
    bloom: true,
    fastComp: false,
    cloudScale: 0.44,
    steps: 40,
    lightSteps: 3,
    grow: 0.078,
    view: 5800,
    split: 1.1,
    grass: 0.75,
    leaves: 0.8,
    painterly: true,
  },
  high: {
    dpr: 1.55,
    maxPixels: 3.1e6,
    samples: 4,
    shadows: true,
    shadow: 2048,
    shadowEvery: 1,
    reflect: 0.5,
    reflectEvery: 1,
    bloom: true,
    fastComp: false,
    cloudScale: 0.5,
    steps: 56,
    lightSteps: 4,
    grow: 0.06,
    view: 6400,
    split: 1.28,
    grass: 1,
    leaves: 1,
    painterly: true,
  },
} as const;

export interface HudStats {
  speed: number;
  altitude: number;
  heading: number;
  lanterns: number;
  gates: number;
  mode: "Hovering" | "Flying" | "Sprinting" | "Gliding" | "Diving" | "Climbing" | "Descending" | "Landing" | "Taking off" | "Standing" | "Walking" | "Running" | "Swimming";
  aboveClouds: boolean;
  fps: number;
}

export interface GameCallbacks {
  onProgress(p: number, label: string): void;
  onReady(): void;
  onStats(s: HudStats): void;
  onRegion(r: number): void;
  onGate(total: number): void;
  onNotice(text: string): void;
  onSpecies(sp: Species): void;
  onGriffinSkin(id: GriffinSkinId): void;
  onDragonSkin(id: DragonSkinId): void;
  /** The browser released the mouse (Esc). */
  onMouseReleased(): void;
}

const IDLE: Controls = { pitch: 0, turn: 0, forward: false, sprint: false, lookPitch: 0 };
const SUN = new THREE.Vector3(...SUN_DIR);
const HAZE = [new THREE.Color("#ecc59a"), new THREE.Color("#a9c8cc"), new THREE.Color("#c4d0ee"), new THREE.Color("#f4cd9e")];
const DEEP = [new THREE.Color("#10404c"), new THREE.Color("#07463f"), new THREE.Color("#163a58")];
const SHALLOW = [new THREE.Color("#2a7470"), new THREE.Color("#1b8c72"), new THREE.Color("#2f6c8e")];

export class Game {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(56, 1, 1, 9000);
  readonly flight = new Flight();
  private chase = new ChaseCamera();
  input!: Input;
  private streamer!: TerrainStreamer;
  private lanterns!: LanternSystem;
  private dragon!: Dragon;
  private griffin!: Dragon;
  /** The mount currently on screen. Never reassigned to the other species. */
  private active!: Dragon;
  private lastRescale = 0;
  species: Species = "dragon";
  griffinSkin: GriffinSkinId = "original";
  private griffinTexCache = new Map<GriffinSkinId, { body: THREE.Texture; wing: THREE.Texture; feather: THREE.Texture }>();
  dragonSkin: DragonSkinId = "original";
  private dragonTexCache = new Map<DragonSkinId, { scales: THREE.Texture; wing: THREE.Texture }>();
  private water!: Water;
  private sky!: ReturnType<typeof createSky>;
  private post!: PostFX;
  private weather!: WeatherMap;
  private cloudMat!: THREE.ShaderMaterial;
  private sun!: THREE.DirectionalLight;
  private burstLight!: THREE.PointLight;
  private sparks!: Sparks;
  private leaves!: ReturnType<typeof createLeaves>;
  private snow!: ReturnType<typeof createDrift>;
  private motes!: ReturnType<typeof createDrift>;
  private streaks = new WindStreaks();
  private trails = [new Trail(), new Trail()];
  private birds = new Birds();
  readonly audio = new AudioEngine();
  private minimap = new Minimap();
  private minimapCanvas: HTMLCanvasElement | null = null;

  private time = 0;
  private frame = 0;
  private last = performance.now();
  private raf = 0;
  private started = false;
  private paused = false;
  private resetClock = true;
  private pausedTick = 0;
  private ready = false;
  private disposed = false;
  private needsRender = false;
  private loadStart = performance.now();
  private resScale = 1;
  private perfTime = 0;
  private perfFrames = 0;
  private fps = 60;
  private statsT = 0;
  private region = -1;
  private fade = 0;
  private flash = 0;
  private haze = HAZE[0].clone();
  private hazeTarget = new THREE.Color();
  private deepTarget = new THREE.Color();
  private shallowTarget = new THREE.Color();
  private pointScale = { value: 500 };
  private timeU = { value: 0 };
  private occludeU = { value: 34 };
  private biomes = newBiomes();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector2();
  private sunUv = new THREE.Vector2();
  private controls: Controls = { ...IDLE };
  private override: Controls | null = null;
  invertPitch = false;

  constructor(private container: HTMLDivElement, private cb: GameCallbacks, private quality: Quality) {}

  async init() {
    installAtmosphere();
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer = renderer;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    this.container.appendChild(renderer.domElement);
    this.input = new Input(renderer.domElement);

    this.cb.onProgress(0.05, "Mixing pigments…");
    this.streamer = new TerrainStreamer();
    const data = await this.streamer.requestTextures();
    if (this.disposed) return;
    this.cb.onProgress(0.18, "Gathering clouds…");

    const dataTex = (d: Uint8Array, size: number) => {
      const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      t.needsUpdate = true;
      return t;
    };
    const noise2d = dataTex(data.noise2d, 512);
    const waterN = dataTex(data.water, 256);
    const cloud3d = new THREE.Data3DTexture(data.cloud, 64, 64, 64);
    cloud3d.format = THREE.RGBAFormat;
    cloud3d.minFilter = cloud3d.magFilter = THREE.LinearFilter;
    cloud3d.wrapS = cloud3d.wrapT = cloud3d.wrapR = THREE.RepeatWrapping;
    cloud3d.unpackAlignment = 1;
    cloud3d.needsUpdate = true;

    const q = QUALITY[this.quality];
    const initialDragonSkin = getDragonSkin(this.dragonSkin);
    const scales = scaleTextures(initialDragonSkin);
    const bark = barkTextures();
    const rocks = rockTextures();
    const veg = createVegetation(
      {
        leaves: leafClusterTexture(),
        grass: grassTexture(),
        bark: bark.map,
        barkNormal: bark.normal,
        rock: rocks.map,
        rockNormal: rocks.normal,
      },
      this.timeU,
      true,
      this.occludeU,
    );
    const structMats = createStructureMaterials(noise2d, structureDetailTexture(), this.timeU, this.pointScale, this.occludeU);
    const terrainMat = createTerrainMaterial(noise2d, this.timeU);
    this.lanterns = new LanternSystem(lanternTexture(), this.pointScale);
    this.streamer.init(terrainMat, veg, structMats, this.lanterns);
    this.streamer.viewDistance = q.view;
    this.streamer.splitFactor = q.split;
    this.streamer.grassDensity = q.grass;

    const scene = this.scene;
    scene.fog = new THREE.Fog(this.haze, 1, 5000);
    (scene.fog as THREE.Fog).color = this.haze;
    this.camera.layers.enable(1);

    renderer.shadowMap.enabled = q.shadows;
    this.sun = new THREE.DirectionalLight("#ffd19a", 3.4);
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadow, q.shadow);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -95;
    sc.right = sc.top = 95;
    sc.near = 20;
    sc.far = 620;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.7;
    const hemi = new THREE.HemisphereLight("#b9d2ff", "#9a7050", 1.45);
    const fill = new THREE.DirectionalLight("#ffc7a2", 0.55);
    fill.position.set(0.4, 0.35, -1);
    this.burstLight = new THREE.PointLight("#ffae3c", 0, 110, 1.5);
    scene.add(this.sun, this.sun.target, hemi, fill, this.burstLight);

    this.sky = createSky(noise2d, this.haze);
    this.water = new Water(waterN, noise2d);
    this.water.enabled = q.reflect > 0;
    const initialSkin = getGriffinSkin(this.griffinSkin);
    const initialGTex = {
      body: griffinBodyTexture(initialSkin),
      wing: griffinWingTexture(initialSkin),
      feather: griffinFeatherTexture(initialSkin),
    };
    this.griffinTexCache.set(this.griffinSkin, initialGTex);
    const initialDragonWing = wingTexture(initialDragonSkin);
    this.dragonTexCache.set(this.dragonSkin, { scales: scales.map, wing: initialDragonWing });
    const tex = {
      scales: scales.map,
      scaleNormal: scales.normal,
      wing: initialDragonWing,
      wingNormal: wingNormalTexture(),
      feather: featherTexture(),
      griffinBody: initialGTex.body,
      griffinBodyNormal: griffinBodyNormalTexture(),
      griffinWing: initialGTex.wing,
      griffinWingNormal: griffinWingNormalTexture(),
      griffinFeather: initialGTex.feather,
    };
    this.dragon = new Dragon(tex, "dragon");
    this.griffin = new Dragon(tex, "griffin");
    if (this.griffinSkin !== "original") {
      this.griffin.applyGriffinSkin(initialSkin, initialGTex.body, initialGTex.wing, initialGTex.feather);
    }
    if (this.dragonSkin !== "original") {
      this.dragon.applyDragonSkin(initialDragonSkin, scales.map, initialDragonWing);
    }
    this.griffin.group.visible = false;
    this.dragon.onFlap = (s) => this.audio.flap(s);
    this.griffin.onFlap = (s) => this.audio.flap(s);
    this.active = this.dragon;

    this.sparks = new Sparks(this.pointScale);
    this.leaves = createLeaves(singleLeafTexture(), 1500);
    this.snow = createDrift("snow", 2600, this.pointScale);
    this.motes = createDrift("motes", 500, this.pointScale);
    scene.add(
      this.sky.mesh,
      this.streamer.group,
      this.water.mesh,
      this.dragon.group,
      this.griffin.group,
      this.sparks.points,
      this.sparks.lines,
      this.leaves.mesh,
      this.snow.mesh,
      this.motes.mesh,
      this.streaks.mesh,
      this.trails[0].mesh,
      this.trails[1].mesh,
      this.birds.mesh,
    );

    this.weather = new WeatherMap(this.flight.pos.x, this.flight.pos.z);
    this.cloudMat = createCloudMaterial(cloud3d, this.weather);
    this.cloudMat.defines.STEPS = q.steps;
    this.cloudMat.defines.LIGHT_STEPS = q.lightSteps;
    this.cloudMat.uniforms.uGrow.value = q.grow;
    this.post = new PostFX(renderer, this.cloudMat, q.samples);
    this.post.bloomEnabled = q.bloom;
    this.post.setFastComposite(q.fastComp);
    this.post.setPainterly(q.painterly);

    // build both mounts' shaders up front so the first swap cannot hitch
    this.griffin.group.visible = true;
    this.renderer.compile(this.scene, this.camera);
    this.griffin.group.visible = false;

    this.camera.position.copy(this.flight.pos).add(this.tmp.set(-20, 9, -30));
    window.addEventListener("resize", this.resize);
    document.addEventListener("pointerlockchange", this.onLock);
    this.resize();
    this.loadStart = performance.now();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    (window as unknown as { __game?: Game }).__game = this;
  }

  private onLock = () => {
    if (!document.pointerLockElement && this.started && !this.paused) this.cb.onMouseReleased();
  };

  private resize = () => {
    if (!this.post) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const q = QUALITY[this.quality];
    let dpr = Math.min(window.devicePixelRatio || 1, q.dpr) * this.resScale;
    dpr = Math.min(dpr, Math.sqrt(q.maxPixels / Math.max(1, w * h)));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    const size = this.renderer.getDrawingBufferSize(this.tmp2);
    this.post.cloudScale = q.cloudScale;
    this.post.setSize(size.x, size.y);
    if (q.reflect > 0) this.water.setSize(size.x * q.reflect, size.y * q.reflect);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  };

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    let raw = (now - this.last) / 1000;
    if (this.resetClock || !Number.isFinite(raw) || raw <= 0) {
      this.resetClock = false;
      raw = 1 / 60;
    }
    this.last = now;
    const dt = clamp(raw, 1 / 240, 0.09); // never 0 (avoids 0/0 NaN) and never a huge jump

    if (!this.ready) {
      this.streamer.update(this.camera.position);
      const p = this.streamer.loadProgress(this.camera.position);
      this.cb.onProgress(0.2 + p * 0.8, p < 0.5 ? "Raising mountains…" : "Planting maple groves…");
      if (p >= 0.999 || performance.now() - this.loadStart > 60000) {
        this.ready = true;
        this.fade = 1;
        this.update(0.016);
        this.render();
        this.cb.onReady();
      }
      return;
    }
    if (this.paused) {
      if (this.needsRender || ++this.pausedTick % 20 === 0) {
        this.render();
        this.needsRender = false;
      }
      return;
    }
    this.update(dt);
    this.render();
    this.adapt(raw);
  };

  private adapt(raw: number) {
    if (raw > 0.5) return;
    this.perfTime += raw;
    this.perfFrames++;
    if (this.perfTime < 4) return;
    const avg = this.perfTime / this.perfFrames;
    this.fps = Math.round(1 / avg);
    this.perfTime = 0;
    this.perfFrames = 0;
    // resizing disposes the render targets, so only ever do it on a clear signal
    const now = performance.now();
    if (now - this.lastRescale < 9000) return;
    if (avg > 0.034 && this.resScale > 0.6) {
      this.resScale = Math.max(0.6, this.resScale - 0.15);
      this.lastRescale = now;
      this.resize();
    } else if (avg < 0.0145 && this.resScale < 1) {
      this.resScale = Math.min(1, this.resScale + 0.15);
      this.lastRescale = now;
      this.resize();
    }
  }

  private update(dt: number) {
    this.time += dt;
    this.frame++;
    this.timeU.value = this.time;
    const t = this.time;
    this.controls = this.override ?? (this.started ? this.input.read(this.invertPitch) : IDLE);
    const c = this.controls;
    const f = this.flight;
    const prevState = f.state;
    const prevYaw = f.yaw;
    if (this.input.takeLanding() && this.started && !f.toggleLanding()) this.cb.onNotice("No place to land here");
    if (this.input.takeTakeoff() && this.started && f.onSurface) f.toggleLanding();
    f.update(dt, c, this.active.stroke);
    this.input.applyMountTurn(f.yaw - prevYaw);
    if (prevState !== "swim" && f.state === "swim") {
      this.sparks.splash(f.pos.x, f.pos.z, f.vel.x, f.vel.z, 26);
    } else if (prevState === "swim" && f.state === "takeoff") {
      this.sparks.splash(f.pos.x, f.pos.z, f.vel.x, f.vel.z, 22);
    }

    const d = this.active.group;
    d.position.copy(f.pos);
    d.rotation.set(-f.bodyPitch, f.yaw, f.roll);
    this.active.update({ time: t, dt, flight: f });
    this.chase.update(dt, t, this.camera, f, this.input, !this.started);
    this.camera.updateMatrixWorld();
    this.occludeU.value = this.camera.position.distanceTo(f.pos);
    this.streamer.update(this.camera.position);

    // lanterns & sparks
    const ev = this.lanterns.update(t, f.pos, this.active.hitPoints);
    for (const b of ev.bursts) {
      this.sparks.burst(b.pos, Math.round(55 * b.strength), b.strength);
      this.audio.chime(b.strength);
      this.flash = Math.min(1.4, this.flash + 0.6);
      this.burstLight.position.copy(b.pos);
    }
    for (const g of ev.gates) {
      const top = g.yMax - 3;
      for (const side of [-1, 1]) {
        this.tmp.set(g.x + Math.cos(g.yaw) * g.halfW * side, top, g.z - Math.sin(g.yaw) * g.halfW * side);
        this.sparks.fountain(this.tmp, 120);
      }
      // a burst just ahead of the rider so the ignition is always seen
      f.forward(this.tmp).multiplyScalar(26).add(f.pos).y += 5;
      this.sparks.burst(this.tmp, 150, 1.25);
      this.burstLight.position.copy(this.tmp);
      this.flash = 1.6;
      this.audio.gate();
      this.cb.onGate(this.lanterns.gatesPassed);
    }
    this.flash *= Math.exp(-2.6 * dt);
    this.burstLight.intensity = this.flash * 230;

    // atmosphere follows the biome under the dragon
    const b = biomesAt(f.pos.x, f.pos.z, this.biomes);
    const above = smoothstep(CLOUD_BASE + 40, CLOUD_TOP + 30, this.camera.position.y);
    const hazeTarget = this.hazeTarget.setRGB(0, 0, 0);
    const water = this.water.uniforms;
    const deep = this.deepTarget.setRGB(0, 0, 0);
    const shallow = this.shallowTarget.setRGB(0, 0, 0);
    const w0 = b.v, w1 = b.c, w2 = b.p;
    hazeTarget.setRGB(HAZE[0].r * w0 + HAZE[1].r * w1 + HAZE[2].r * w2, HAZE[0].g * w0 + HAZE[1].g * w1 + HAZE[2].g * w2, HAZE[0].b * w0 + HAZE[1].b * w1 + HAZE[2].b * w2);
    deep.setRGB(DEEP[0].r * w0 + DEEP[1].r * w1 + DEEP[2].r * w2, DEEP[0].g * w0 + DEEP[1].g * w1 + DEEP[2].g * w2, DEEP[0].b * w0 + DEEP[1].b * w1 + DEEP[2].b * w2);
    shallow.setRGB(SHALLOW[0].r * w0 + SHALLOW[1].r * w1 + SHALLOW[2].r * w2, SHALLOW[0].g * w0 + SHALLOW[1].g * w1 + SHALLOW[2].g * w2, SHALLOW[0].b * w0 + SHALLOW[1].b * w1 + SHALLOW[2].b * w2);
    hazeTarget.lerp(HAZE[3], above);
    const blend = 1 - Math.exp(-1.2 * dt);
    this.haze.lerp(hazeTarget, blend);
    (water.uDeep.value as THREE.Color).lerp(deep, blend);
    (water.uShallow.value as THREE.Color).lerp(shallow, blend);
    water.uTime.value = t;
    this.cloudMat.uniforms.uHaze.value.copy(this.haze);
    this.sky.uniforms.uTime.value = t;
    this.sky.uniforms.uAlt.value = above;
    this.weather.update(f.pos.x, f.pos.z);

    // sun shadow follows the dragon
    const snap = (v: number) => Math.round(v / 2) * 2;
    this.sun.target.position.set(snap(f.pos.x), snap(Math.max(heightAt(f.pos.x, f.pos.z), f.pos.y - 50)), snap(f.pos.z));
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 320);

    // particles
    const q = QUALITY[this.quality];
    const fwd = f.forward(this.tmp);
    this.leaves.uniforms.uTime.value = t;
    this.leaves.uniforms.uCenter.value.copy(this.camera.position).addScaledVector(fwd, 42);
    this.leaves.uniforms.uDensity.value = (b.v + b.c * 0.25 + b.p * 0.05) * q.leaves * (1 - smoothstep(130, 230, this.camera.position.y));
    this.snow.uniforms.uTime.value = t;
    this.snow.uniforms.uCenter.value.copy(this.camera.position).addScaledVector(fwd, 36);
    this.snow.uniforms.uDensity.value = b.p * smoothstep(50, 150, f.pos.y) * (1 - above) * 0.8;
    this.motes.uniforms.uTime.value = t;
    this.motes.uniforms.uCenter.value.copy(this.camera.position).addScaledVector(fwd, 30);
    this.motes.uniforms.uDensity.value = b.c * (1 - smoothstep(90, 170, f.pos.y));
    this.sparks.update(dt);
    this.streaks.update(dt, f.speed, this.camera);
    const trail = clamp(smoothstep(45, 110, f.speed) + Math.abs(f.yawRate) * smoothstep(12, 45, f.speed) * 0.7, 0, 1);
    this.trails.forEach((tr, i) => tr.update(dt, this.active.wingTipsWorld[i], trail, this.camera));
    if (f.swimming && (Math.abs(f.speed) > 1.2 || Math.abs(f.yawRate) > 0.2)) {
      if (this.frame % 2 === 0) {
        const wake = Math.max(1, Math.ceil(Math.abs(f.speed) / 6));
        this.sparks.splash(f.pos.x - fwd.x * 2.5, f.pos.z - fwd.z * 2.5, -fwd.x * f.speed * 0.4, -fwd.z * f.speed * 0.4, wake);
      }
    } else if (f.pos.y < 9.5 && f.speed > 24 && heightAt(f.pos.x, f.pos.z) < -0.5) {
      this.sparks.splash(f.pos.x, f.pos.z, fwd.x * f.speed, fwd.z * f.speed, Math.ceil(f.speed / 22));
    }
    this.birds.update(dt, t, f.pos, fwd);

    this.audio.update(dt, Math.abs(f.speed), this.streamer.nearestWaterfall(f.pos), f.pos.y, f.diveK, Math.max(0, -f.vel.y));

    // region + HUD
    const r = b.v >= b.c && b.v >= b.p ? 0 : b.c >= b.p ? 1 : 2;
    if (this.started && r !== this.region && [b.v, b.c, b.p][r] > 0.62) {
      this.region = r;
      this.cb.onRegion(r);
    }
    this.minimap.update(f.pos.x, f.pos.z);
    if (this.minimapCanvas && this.frame % 3 === 0) this.minimap.draw(this.minimapCanvas, f.pos.x, f.pos.z, f.yaw);
    this.statsT += dt;
    if (this.statsT > 0.1) {
      this.statsT = 0;
      const absV = Math.abs(f.speed);
      const mode: HudStats["mode"] =
        f.state === "takeoff" ? "Taking off"
        : f.state === "landing" ? "Landing"
        : f.state === "swim" ? "Swimming"
        : f.state === "ground" ? (f.climbing > 0.25 ? "Climbing" : absV > 11 ? "Running" : absV > 0.6 ? "Walking" : "Standing")
        : f.dive > 0.35 ? "Diving"
        : c.sprint && c.forward ? "Sprinting"
        : f.vel.y > 4 ? "Climbing"
        : f.vel.y < -5 ? "Descending"
        : c.forward ? "Flying"
        : absV > 4 ? "Gliding"
        : "Hovering";
      this.cb.onStats({
        speed: f.speed,
        altitude: f.pos.y,
        heading: ((((-f.yaw * 180) / Math.PI) % 360) + 360) % 360,
        lanterns: this.lanterns.lit,
        gates: this.lanterns.gatesPassed,
        mode,
        aboveClouds: f.pos.y > CLOUD_TOP,
        fps: this.fps,
      });
    }
    this.fade = Math.min(1, this.fade + dt * 2);
  }

  private render() {
    const renderer = this.renderer;
    const cam = this.camera;
    const q = QUALITY[this.quality];
    if (q.shadows && (this.frame % q.shadowEvery === 0 || this.needsRender)) {
      renderer.shadowMap.needsUpdate = true;
    }
    const k = 1 / (2 * Math.tan((cam.fov * Math.PI) / 360));
    const skipRefl = !this.needsRender && this.frame % q.reflectEvery !== 0;
    if (q.reflect > 0) this.pointScale.value = this.water.target.height * k;
    this.water.renderReflection(renderer, this.scene, cam, skipRefl);
    this.pointScale.value = renderer.getDrawingBufferSize(this.tmp2).y * k;
    renderer.setRenderTarget(this.post.sceneRT);
    renderer.clear();
    renderer.render(this.scene, cam);

    const view = cam.getWorldDirection(this.tmp);
    const facing = view.dot(SUN);
    const sp = this.tmp.copy(cam.position).addScaledVector(SUN, 1000).project(cam);
    this.sunUv.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    const rays = q.bloom ? smoothstep(0.25, 0.8, facing) * 0.6 : 0;
    this.post.render(cam, {
      time: this.time,
      frame: this.frame,
      sun: this.sunUv,
      rays,
      speed: smoothstep(65, 135, this.flight.speed) * 0.9,
      fade: this.fade,
    });
  }

  start() {
    this.started = true;
    this.fade = 1;
    this.resetClock = true;
    this.input.enabled = true;
    this.input.capture();
    this.audio.start();
    (document.activeElement as HTMLElement | null)?.blur();
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.fade = 1;
    this.resetClock = true;
    this.needsRender = true;
    // Wipe held keys/pads both when pausing and resuming: a key released while the
    // pause menu was open (or a lost touch capture) can never stay stuck afterward.
    this.input.reset();
    this.input.enabled = !p && this.started;
    if (p) this.input.release();
    else this.input.capture();
    this.audio.setPaused(p);
  }

  setMinimap(canvas: HTMLCanvasElement | null) {
    this.minimapCanvas = canvas;
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    if (!this.post) return;
    const q = QUALITY[quality];
    this.resScale = 1;
    this.streamer.viewDistance = q.view;
    this.streamer.splitFactor = q.split;
    this.streamer.grassDensity = q.grass;
    const shadowsChanged = this.renderer.shadowMap.enabled !== q.shadows;
    this.renderer.shadowMap.enabled = q.shadows;
    this.sun.castShadow = q.shadows;
    if (q.shadows) {
      this.sun.shadow.mapSize.set(q.shadow, q.shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (shadowsChanged) {
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mm) => (mm.needsUpdate = true));
        else if (m) m.needsUpdate = true;
      });
    }
    this.water.enabled = q.reflect > 0;
    this.cloudMat.defines.STEPS = q.steps;
    this.cloudMat.defines.LIGHT_STEPS = q.lightSteps;
    this.cloudMat.uniforms.uGrow.value = q.grow;
    this.cloudMat.needsUpdate = true;
    this.post.bloomEnabled = q.bloom;
    this.post.setFastComposite(q.fastComp);
    this.post.setSamples(q.samples);
    this.post.setPainterly(q.painterly);
    this.resize();
  }

  /** Switch between the dragon and the griffin. Same movement, different skin. */
  setSpecies(sp: Species) {
    if (sp === this.species) return;
    this.species = sp;
    const next = sp === "dragon" ? this.dragon : this.griffin;
    const prev = this.active;
    if (prev !== next) {
      next.group.position.copy(prev.group.position);
      next.group.rotation.copy(prev.group.rotation);
      next.syncFrom(prev);
      prev.group.visible = false;
      next.group.visible = true;
      this.active = next;
      next.update({ time: this.time, dt: 1 / 60, flight: this.flight });
    }
    this.cb.onSpecies(sp);
  }

  toggleSpecies() {
    this.setSpecies(this.species === "dragon" ? "griffin" : "dragon");
  }

  /** Apply a Griffin skin (cached textures -> instant swap with zero hitch). */
  setGriffinSkin(id: GriffinSkinId) {
    this.griffinSkin = id;
    if (!this.griffin) return;
    const skin = getGriffinSkin(id);
    let entry = this.griffinTexCache.get(id);
    if (!entry) {
      entry = {
        body: griffinBodyTexture(skin),
        wing: griffinWingTexture(skin),
        feather: griffinFeatherTexture(skin),
      };
      this.griffinTexCache.set(id, entry);
    }
    this.griffin.applyGriffinSkin(skin, entry.body, entry.wing, entry.feather);
    this.needsRender = true;
    this.cb.onGriffinSkin(id);
  }

  /** Apply a Dragon skin (cached textures -> instant swap with zero hitch). */
  setDragonSkin(id: DragonSkinId) {
    this.dragonSkin = id;
    if (!this.dragon) return;
    const skin = getDragonSkin(id);
    let entry = this.dragonTexCache.get(id);
    if (!entry) {
      entry = {
        scales: scaleTextures(skin).map,
        wing: wingTexture(skin),
      };
      this.dragonTexCache.set(id, entry);
    }
    this.dragon.applyDragonSkin(skin, entry.scales, entry.wing);
    this.needsRender = true;
    this.cb.onDragonSkin(id);
  }

  /** Toggle between Mouse Flight steering (aim with mouse) and regular Keyboard steering. */
  setMouseControls(enabled: boolean) {
    if (!this.input) return;
    this.input.mouseSteer = enabled;
  }

  /** Debug / testing helpers (also handy from the console). */
  teleport(x: number, y: number, z: number, yaw = 0) {
    this.flight.reset(x, y, z, yaw);
    this.chase.snap(yaw);
    this.camera.position.set(x - Math.sin(yaw) * 34, y + 11, z - Math.cos(yaw) * 34);
  }

  simulate(seconds: number, controls: Partial<Controls> = {}) {
    this.override = { ...IDLE, ...controls };
    for (let i = 0; i < seconds * 30; i++) this.update(1 / 30);
    this.override = null;
    this.render();
  }

  status() {
    return { ready: this.ready, missing: this.streamer?.missing, pos: this.flight.pos.toArray(), speed: this.flight.speed, fps: this.fps };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("pointerlockchange", this.onLock);
    this.input?.dispose();
    this.audio.dispose();
    this.streamer?.destroy();
    this.post?.dispose();
    this.water?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }
}
