// Orchestrates rendering, simulation and streaming.
import * as THREE from "three";
import { createSky, installAtmosphere, SUN_UNIFORM } from "./atmosphere";
import { createIslandWorld, islandGroundAt, type IslandWorld } from "./islands";
import { AudioEngine } from "./audio";
import { createCloudMaterial, WeatherMap } from "./clouds";
import { Dragon, type Species } from "./dragon";
import { NetClient, lerpSnapshot, mpUrl } from "./net";
import { getDragonSkin, type DragonSkinId } from "./dragonSkins";
import { ChaseCamera, Flight, type FlightSnapshot } from "./flight";
import { getGriffinSkin, type GriffinSkin, type GriffinSkinId } from "./griffinSkins";
import { getOwlSkin, type OwlSkinId } from "./owlSkins";
import { Input, type Controls } from "./input";
import { clamp, smoothstep, fbm2 } from "./noise";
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
  leafClusterTexture,
  rockTextures,
  scaleTextures,
  singleLeafTexture,
  structureDetailTexture,
  wingNormalTexture,
  wingTexture,
} from "./textures";
import {
  createRain,
  createStars,
  DAY_LENGTH,
  dayState,
  pickWeather,
  type DayState,
  type WeatherKind,
} from "./daynight";
import {
  DISCOVERIES,
  loadJourneySave,
  saveJourneySave,
  type DiscoveryRecord,
  type JourneySave,
} from "./journey";
import { loadOwlUnlocked, saveOwlUnlocked, OWL_PASSWORD } from "./owlUnlock";
import { createVegetation } from "./vegetation";
import { Water } from "./water";
import { biomesAt, CLOUD_BASE, CLOUD_TOP, dominantBiome, heightAt, newBiomes, ravineDepthAt, SUN_DIR, WORLD_RADIUS, type Biomes } from "./world";

export type Quality = "potato" | "very_low" | "low" | "medium" | "high";

const QUALITY = {
  // 🥔 Potato: for ancient laptops, school Chromebooks and toasters. Half-res
  // rendering, no shadows/reflections/bloom, short view distance, coarse tiles.
  potato: {
    // Resolution is governed by the user's slider, not the preset.
    dpr: 99,
    maxPixels: 1e9,
    samples: 0,
    shadows: false,
    shadow: 256,
    shadowEvery: 8,
    reflect: 0,
    reflectEvery: 8,
    bloom: false,
    fastComp: true,
    cloudScale: 0.12,
    steps: 8,
    lightSteps: 1,
    grow: 0.22,
    view: 2000,
    split: 0.55,
    grass: 0,
    leaves: 0.12,
    painterly: false,
  },
  very_low: {
    dpr: 99,
    maxPixels: 1e9,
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
    dpr: 99,
    maxPixels: 1e9,
    samples: 0,
    shadows: true,
    shadow: 1024,
    shadowEvery: 4,
    reflect: 0.2,
    reflectEvery: 3,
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
    dpr: 99,
    maxPixels: 1e9,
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
    dpr: 99,
    maxPixels: 1e9,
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

/** A remote rider rendered from network snapshots (shadow flight + mount). */
interface RemoteRider {
  id: string;
  name: string;
  species: Species;
  dragon: Dragon;
  shadow: Flight;
  snaps: { t: number; s: FlightSnapshot }[];
  sprite: THREE.Sprite;
  lastSeen: number;
}

/** Another rider's live position, for plotting on the map. */
export interface MapFriend {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  sp: Species;
}

export interface HudStats {
  speed: number;
  altitude: number;
  heading: number;
  biome: number;
  mode: "Hovering" | "Flying" | "Sprinting" | "Gliding" | "Diving" | "Climbing" | "Descending" | "Landing" | "Taking off" | "Standing" | "Walking" | "Running" | "Swimming";
  aboveClouds: boolean;
  /** Relay round-trip latency in ms (-1 = offline/unknown). */
  ping: number;
  fps: number;
  timeLabel: string;
  clock: string;
  weather: WeatherKind;
  px: number;
  py: number;
  pz: number;
  canSwitch: boolean;
  /** 0..1 proximity to the world border. */
  edge: number;
  /** Riders online including you (0 = multiplayer off). */
  players: number;
}

export interface GameCallbacks {
  onProgress(p: number, label: string): void;
  onReady(): void;
  onStats(s: HudStats): void;
  onRegion(r: number): void;
  onNotice(text: string): void;
  onDiscovery(d: DiscoveryRecord): void;
  onSpecies(sp: Species): void;
  onOwlUnlock(unlocked: boolean): void;
  onGriffinSkin(id: GriffinSkinId): void;
  onDragonSkin(id: DragonSkinId): void;
  /** The browser released the mouse (Esc). */
  onMouseReleased(): void;
  /** The relay accepted our rider name (we are in the sky). */
  onNetAccepted(): void;
  /** The relay refused our name because it is already taken in this sky. */
  onNameTaken(): void;
  /** Login/sign-up/token accepted — we are flying as this account. */
  onAuthOk?(name: string): void;
  /** Login/sign-up refused with a human-readable reason. */
  onAuthError?(code: string, msg: string): void;
  /** Logged out — session token forgotten, back to the title screen. */
  onLoggedOut?(): void;
}

const IDLE: Controls = { pitch: 0, turn: 0, forward: false, sprint: false, lookPitch: 0 };
const HAZE = [new THREE.Color("#ecc59a"), new THREE.Color("#a9c8cc"), new THREE.Color("#c4d0ee"), new THREE.Color("#f4cd9e"), new THREE.Color("#a8cc9a"), new THREE.Color("#f0cd96"), new THREE.Color("#d3e2f2")];
const DEEP = [new THREE.Color("#10404c"), new THREE.Color("#07463f"), new THREE.Color("#163a58"), new THREE.Color("#0b3d33"), new THREE.Color("#175f6e"), new THREE.Color("#1c4a66")];
const SHALLOW = [new THREE.Color("#2a7470"), new THREE.Color("#1b8c72"), new THREE.Color("#2f6c8e"), new THREE.Color("#2f8f6a"), new THREE.Color("#3a9a94"), new THREE.Color("#5f9ec4")];
const DAY_SUN = new THREE.Color("#ffd19a");
const DUSK_SUN = new THREE.Color("#ff8438");
const MOON_SUN = new THREE.Color("#8fb0ff");
const FILL_DAY = new THREE.Color("#ffc7a2");
const FILL_NIGHT = new THREE.Color("#9db8ff");
const NIGHT_HAZE = new THREE.Color("#131e36");
const DUSK_HAZE = new THREE.Color("#f0a45e");
const MIST_HAZE = new THREE.Color("#ecd3a8");
const CLOUD_SUN_DAY = new THREE.Color("#ffd9a8").multiplyScalar(1.25);
const CLOUD_SUN_NIGHT = new THREE.Color("#1a2742");
const RAIN_HAZE = new THREE.Color("#8fa5b8");
/** Soft vertical gradient with drifting wind streaks for the world-border wall. */
function makeBorderTexture(): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 256;
  const g = cv.getContext("2d")!;
  const grad = g.createLinearGradient(0, 256, 0, 0);
  grad.addColorStop(0, "rgba(165,228,255,0)");
  grad.addColorStop(0.1, "rgba(175,232,255,0.6)");
  grad.addColorStop(0.42, "rgba(195,242,255,0.36)");
  grad.addColorStop(0.78, "rgba(205,248,255,0.13)");
  grad.addColorStop(1, "rgba(215,250,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 256;
    const w = 1 + Math.random() * 3;
    const h = 50 + Math.random() * 180;
    const y = Math.random() * 150;
    g.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.15})`;
    g.fillRect(x, 256 - y - h, w, h);
  }
  for (let i = 0; i < 170; i++) {
    g.fillStyle = `rgba(255,255,255,${0.12 + Math.random() * 0.4})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(72, 1);
  return tex;
}

const CLOUD_TOP_DAY = new THREE.Color("#c9d8f2").multiplyScalar(0.78);
const CLOUD_TOP_NIGHT = new THREE.Color("#101a30");
const CLOUD_BOT_DAY = new THREE.Color("#9d93a8").multiplyScalar(0.62);
const CLOUD_BOT_NIGHT = new THREE.Color("#0b1020");
const HEMI_DAY = new THREE.Color("#b9d2ff");
const HEMI_NIGHT = new THREE.Color("#2a3d66");
const HEMI_GND_DAY = new THREE.Color("#9a7050");
const HEMI_GND_NIGHT = new THREE.Color("#191722");

export class Game {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(56, 1, 1, 9000);
  readonly flight = new Flight();
  private chase = new ChaseCamera();
  input!: Input;
  private streamer!: TerrainStreamer;
  private dragon!: Dragon;
  private griffin!: Dragon;
  /** The Owl Griffin has its own body plan (stocky, big disc head, short fan tail). */
  private owl!: Dragon;
  /** The mount currently on screen. Never reassigned to the other species. */
  private active!: Dragon;
  private lastRescale = 0;
  species: Species = "dragon";
  griffinSkin: GriffinSkinId = "original";
  private griffinTexCache = new Map<GriffinSkinId, { body: THREE.Texture; wing: THREE.Texture; feather: THREE.Texture }>();
  dragonSkin: DragonSkinId = "original";
  owlSkin: OwlSkinId = "moonlit";
  private owlTexCache = new Map<OwlSkinId, { body: THREE.Texture; wing: THREE.Texture; feather: THREE.Texture }>();
  private dragonTexCache = new Map<DragonSkinId, { scales: THREE.Texture; wing: THREE.Texture }>();
  private water!: Water;
  private sky!: ReturnType<typeof createSky>;
  private post!: PostFX;
  private weather!: WeatherMap;
  private cloudMat!: THREE.ShaderMaterial;
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private fill!: THREE.DirectionalLight;
  private stars!: ReturnType<typeof createStars>;
  private rain!: ReturnType<typeof createRain>;
  private sparks!: Sparks;
  private leaves!: ReturnType<typeof createLeaves>;
  private snow!: ReturnType<typeof createDrift>;
  private islands!: IslandWorld;
  private motes!: ReturnType<typeof createDrift>;
  private streaks = new WindStreaks();
  private trails = [new Trail(), new Trail()];
  private birds = new Birds();
  readonly audio = new AudioEngine();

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
  private resScale = 1; // adaptive dip multiplier (0.4..1) driven by frame times
  private userScale = 1; // resolution slider (0.5..1) set from the menus
  private perfTime = 0;
  private perfFrames = 0;
  private fps = 60;
  private statsT = 0;
  private borderTex: THREE.Texture | null = null;
  private mountTex: ConstructorParameters<typeof Dragon>[0] | null = null;
  private net: NetClient | null = null;
  private netName = "Skyfarer";
  private netNameOk = "Skyfarer";
  private remotes = new Map<string, RemoteRider>();
  private region = -1;
  private dayT = 0.14;
  private day: DayState = dayState(this.dayT);
  private weatherKind: WeatherKind = "Clear";
  private weatherT = 9;
  private rainAmt = 0;
  private windAmt = 0;
  private journey: JourneySave = loadJourneySave();
  private discoveredIds = new Set(this.journey.discoveries.map((d) => d.id));
  private journeyT = 0;
  /** The secret Owl Griffin: locked until the whispered word opens it. */
  private owlUnlocked = loadOwlUnlocked();
  private switchT = 99;
  private savePending = false;
  private hasFlown = false;
  private fade = 0;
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
  private sunDirV = new THREE.Vector3(...SUN_DIR);
  private sunLightDir = new THREE.Vector3(...SUN_DIR);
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
    this.streamer.init(terrainMat, veg, structMats);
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
    this.hemi = new THREE.HemisphereLight("#b9d2ff", "#9a7050", 1.45);
    const hemi = this.hemi;
    this.fill = new THREE.DirectionalLight("#ffc7a2", 0.55);
    const fill = this.fill;
    fill.position.set(0.4, 0.35, -1);
    scene.add(this.sun, this.sun.target, hemi, fill);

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
    this.islands = createIslandWorld();
    this.scene.add(this.islands.group);
    this.mountTex = tex;
    this.dragon = new Dragon(tex, "dragon");
    this.griffin = new Dragon(tex, "griffin");
    this.owl = new Dragon(tex, "owl");
    if (this.griffinSkin !== "original") {
      this.griffin.applyGriffinSkin(initialSkin, initialGTex.body, initialGTex.wing, initialGTex.feather);
    }
    if (this.owlSkin !== "moonlit") {
      const os = getOwlSkin(this.owlSkin) as unknown as GriffinSkin;
      this.owl.applyGriffinSkin(os, griffinBodyTexture(os), griffinWingTexture(os), griffinFeatherTexture(os));
    }
    if (this.dragonSkin !== "original") {
      this.dragon.applyDragonSkin(initialDragonSkin, scales.map, initialDragonWing);
    }
    this.griffin.group.visible = false;
    this.owl.group.visible = false;
    this.dragon.onFlap = (s) => this.audio.flap(s);
    this.griffin.onFlap = (s) => this.audio.flap(s);
    this.owl.onFlap = (s) => this.audio.flap(s);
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
      this.owl.group,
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

    this.stars = createStars();
    this.rain = createRain();
    scene.add(this.stars.mesh, this.rain.mesh);

    // The shimmering wind-wall: the visible face of the world border.
    this.borderTex = makeBorderTexture();
    const borderWall = new THREE.Mesh(
      new THREE.CylinderGeometry(WORLD_RADIUS, WORLD_RADIUS, 4200, 160, 1, true),
      new THREE.MeshBasicMaterial({
        map: this.borderTex,
        color: 0xaadcf5,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: true,
      }),
    );
    borderWall.position.y = 1900;
    borderWall.renderOrder = 20;
    scene.add(borderWall);
    this.weather = new WeatherMap(this.flight.pos.x, this.flight.pos.z);
    this.cloudMat = createCloudMaterial(cloud3d, this.weather);
    this.cloudMat.defines.STEPS = q.steps;
    this.cloudMat.defines.LIGHT_STEPS = q.lightSteps;
    this.cloudMat.uniforms.uGrow.value = q.grow;
    this.post = new PostFX(renderer, this.cloudMat, q.samples);
    this.post.bloomEnabled = q.bloom;
    this.post.setFastComposite(q.fastComp);
    this.post.setPainterly(q.painterly);

    // build all mounts' shaders up front so the first swap cannot hitch
    this.griffin.group.visible = true;
    this.owl.group.visible = true;
    this.renderer.compile(this.scene, this.camera);
    this.griffin.group.visible = false;
    this.owl.group.visible = false;

    this.camera.position.copy(this.flight.pos).add(this.tmp.set(-20, 9, -30));
    window.addEventListener("resize", this.resize);
    window.visualViewport?.addEventListener("resize", this.resize);
    document.addEventListener("pointerlockchange", this.onLock);
    this.resize();
    this.loadStart = performance.now();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    (window as unknown as { __game?: Game }).__game = this;
    (window as unknown as { __sky?: unknown }).__sky = { heightAt, biomesAt, dominantBiome, ravineDepthAt, newBiomes, fbm2 };
    this.cb.onOwlUnlock(this.owlUnlocked);
  }

  private onLock = () => {
    if (!document.pointerLockElement && this.started && !this.paused) this.cb.onMouseReleased();
  };

  private resize = () => {
    if (!this.post) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const q = QUALITY[this.quality];
    // Resolution = slider x adaptive dip; phones also get a hard pixel cap
    // so a high-density panel cannot bury a weak GPU.
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const hardCap = coarse ? 1.6e6 : Number.POSITIVE_INFINITY;
    let dpr = Math.min(window.devicePixelRatio || 1, q.dpr) * this.userScale * this.resScale;
    dpr = Math.min(dpr, Math.sqrt(Math.min(q.maxPixels, hardCap) / Math.max(1, w * h)));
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
    if (this.perfTime < 2.5) return;
    const avg = this.perfTime / this.perfFrames;
    this.fps = Math.round(1 / avg);
    this.perfTime = 0;
    this.perfFrames = 0;
    // resizing disposes the render targets, so only ever do it on a clear signal
    const now = performance.now();
    if (now - this.lastRescale < 4000) return;
    const q = QUALITY[this.quality];
    if (avg > 0.024 && this.resScale > 0.4) {
      // Headroom first: cheaper clouds, then a lower render scale (bigger
      // steps when frame times are really bad so it settles fast).
      this.resScale = Math.max(0.4, this.resScale - (avg > 0.034 ? 0.2 : 0.12));
      if (this.post) this.post.cloudScale = Math.max(0.12, this.post.cloudScale * 0.82);
      this.lastRescale = now;
      this.resize();
    } else if (avg < 0.0145 && this.resScale < 1) {
      this.resScale = Math.min(1, this.resScale + 0.1);
      if (this.post) this.post.cloudScale = Math.min(q.cloudScale, this.post.cloudScale * 1.18);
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
    if (f.state === "air" || f.state === "takeoff") this.hasFlown = true;

    const d = this.active.group;
    d.position.copy(f.pos);
    d.rotation.set(-f.bodyPitch, f.yaw, f.roll);
    this.active.update({ time: t, dt, flight: f });
    this.updateRemotes(dt);
    this.net?.tick(dt, f.captureRemote());
    if (this.switchT < 1) {
      this.switchT = Math.min(1, this.switchT + dt / 0.5);
      const k = this.switchT;
      const e = 1 - Math.pow(1 - k, 3);
      this.active.group.scale.setScalar(0.5 + 0.55 * e + Math.sin(k * Math.PI) * 0.05);
      if (this.switchT >= 1) this.active.group.scale.setScalar(1);
    }
    this.chase.update(dt, t, this.camera, f, this.input, !this.started);
    this.camera.updateMatrixWorld();
    this.occludeU.value = this.camera.position.distanceTo(f.pos);
    this.streamer.update(this.camera.position);


    // atmosphere follows the biome under the dragon
    const b = biomesAt(f.pos.x, f.pos.z, this.biomes);
    const above = smoothstep(CLOUD_BASE + 40, CLOUD_TOP + 30, this.camera.position.y);
    const hazeTarget = this.hazeTarget.setRGB(0, 0, 0);
    const water = this.water.uniforms;
    const deep = this.deepTarget.setRGB(0, 0, 0);
    const shallow = this.shallowTarget.setRGB(0, 0, 0);
    const w0 = b.v, w1 = b.c, w2 = b.p, w3 = b.j, w4 = b.d, w5 = b.t;
    hazeTarget.setRGB(
      HAZE[0].r * w0 + HAZE[1].r * w1 + HAZE[2].r * w2 + HAZE[4].r * w3 + HAZE[5].r * w4 + HAZE[6].r * w5,
      HAZE[0].g * w0 + HAZE[1].g * w1 + HAZE[2].g * w2 + HAZE[4].g * w3 + HAZE[5].g * w4 + HAZE[6].g * w5,
      HAZE[0].b * w0 + HAZE[1].b * w1 + HAZE[2].b * w2 + HAZE[4].b * w3 + HAZE[5].b * w4 + HAZE[6].b * w5,
    );
    deep.setRGB(
      DEEP[0].r * w0 + DEEP[1].r * w1 + DEEP[2].r * w2 + DEEP[3].r * w3 + DEEP[4].r * w4 + DEEP[5].r * w5,
      DEEP[0].g * w0 + DEEP[1].g * w1 + DEEP[2].g * w2 + DEEP[3].g * w3 + DEEP[4].g * w4 + DEEP[5].g * w5,
      DEEP[0].b * w0 + DEEP[1].b * w1 + DEEP[2].b * w2 + DEEP[3].b * w3 + DEEP[4].b * w4 + DEEP[5].b * w5,
    );
    shallow.setRGB(
      SHALLOW[0].r * w0 + SHALLOW[1].r * w1 + SHALLOW[2].r * w2 + SHALLOW[3].r * w3 + SHALLOW[4].r * w4 + SHALLOW[5].r * w5,
      SHALLOW[0].g * w0 + SHALLOW[1].g * w1 + SHALLOW[2].g * w2 + SHALLOW[3].g * w3 + SHALLOW[4].g * w4 + SHALLOW[5].g * w5,
      SHALLOW[0].b * w0 + SHALLOW[1].b * w1 + SHALLOW[2].b * w2 + SHALLOW[3].b * w3 + SHALLOW[4].b * w4 + SHALLOW[5].b * w5,
    );
    hazeTarget.lerp(HAZE[3], above);
    this.applyDayNight(dt, b, f.pos.y, above > 0.5, hazeTarget, deep, shallow);
    const blend = 1 - Math.exp(-1.2 * dt);
    this.haze.lerp(hazeTarget, blend);
    (water.uDeep.value as THREE.Color).lerp(deep, blend);
    (water.uShallow.value as THREE.Color).lerp(shallow, blend);
    water.uTime.value = t;
    this.cloudMat.uniforms.uHaze.value.copy(this.haze);
    this.sky.uniforms.uTime.value = t;
    this.sky.uniforms.uAlt.value = above;
    this.sky.uniforms.uDay.value = this.day.day;
    this.sky.uniforms.uNight.value = this.day.night;
    this.weather.update(f.pos.x, f.pos.z);
    this.islands.update(t);

    // sun shadow follows the dragon (ground height sampled once per frame)
    const islGround = islandGroundAt(f.pos.x, f.pos.z);
    const groundH = Math.max(heightAt(f.pos.x, f.pos.z), islGround > -Infinity && f.pos.y > islGround - 40 ? islGround : -Infinity);
    const snap = (v: number) => Math.round(v / 2) * 2;
    this.sun.target.position.set(snap(f.pos.x), snap(Math.max(groundH, f.pos.y - 50)), snap(f.pos.z));
    this.sunLightDir.copy(this.sunDirV);
    this.sunLightDir.y = Math.max(this.sunLightDir.y, 0.06);
    this.sunLightDir.normalize();
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunLightDir, 320);
    // the fill light rides opposite the sun - by night it becomes the moon
    this.fill.position.set(-this.sunDirV.x * 300, Math.max(-this.sunDirV.y, 0.22) * 300, -this.sunDirV.z * 300);

    // particles
    const q = QUALITY[this.quality];
    const fwd = f.forward(this.tmp);
    this.leaves.uniforms.uTime.value = t;
    this.leaves.uniforms.uCenter.value.copy(this.camera.position).addScaledVector(fwd, 42);
    this.leaves.uniforms.uDensity.value = (b.v + b.j * 0.22 + b.c * 0.18) * q.leaves * (1 - smoothstep(130, 230, this.camera.position.y));
    this.snow.uniforms.uTime.value = t;
    this.snow.uniforms.uCenter.value.copy(this.camera.position).addScaledVector(fwd, 36);
    this.snow.uniforms.uDensity.value = (b.p + b.t * 0.85) * smoothstep(50, 150, f.pos.y) * (1 - above) * 0.8;
    if (this.weatherKind === "Snowfall") this.snow.uniforms.uDensity.value = Math.max(this.snow.uniforms.uDensity.value, 0.85);
    this.rain.update(dt, this.camera.position, this.rainAmt);
    this.motes.uniforms.uTime.value = t;
    this.motes.uniforms.uCenter.value.copy(this.camera.position).addScaledVector(fwd, 30);
    this.motes.uniforms.uDensity.value = (b.c + b.j * 0.75) * (1 - smoothstep(90, 170, f.pos.y)) * (1 - above);
    if (this.borderTex) this.borderTex.offset.x = (this.borderTex.offset.x + dt * 0.006) % 1;
    this.sparks.update(dt);
    this.streaks.update(dt, f.speed, this.camera);
    const trail = clamp(smoothstep(45, 110, f.speed) + Math.abs(f.yawRate) * smoothstep(12, 45, f.speed) * 0.7, 0, 1);
    this.trails.forEach((tr, i) => tr.update(dt, this.active.wingTipsWorld[i], trail, this.camera));
    if (f.swimming && (Math.abs(f.speed) > 1.2 || Math.abs(f.yawRate) > 0.2)) {
      if (this.frame % 2 === 0) {
        const wake = Math.max(1, Math.ceil(Math.abs(f.speed) / 6));
        this.sparks.splash(f.pos.x - fwd.x * 2.5, f.pos.z - fwd.z * 2.5, -fwd.x * f.speed * 0.4, -fwd.z * f.speed * 0.4, wake);
      }
    } else if (f.pos.y < 9.5 && f.speed > 24 && groundH < -0.5) {
      this.sparks.splash(f.pos.x, f.pos.z, fwd.x * f.speed, fwd.z * f.speed, Math.ceil(f.speed / 22));
    }
    this.birds.update(dt, t, f.pos, fwd);

    const regionIdx = dominantBiome(b);
    this.audio.update(dt, Math.abs(f.speed), this.streamer.nearestWaterfall(f.pos), f.pos.y, f.diveK, Math.max(0, -f.vel.y), {
      region: regionIdx,
      above: above > 0.5,
      night: this.day.night > 0.5,
      rain: this.rainAmt,
      wind: this.windAmt,
    });

    // region + HUD
    const r = regionIdx;
    if (this.started && r !== this.region && [b.v, b.c, b.p, b.j, b.d, b.t][r] > 0.55) {
      this.region = r;
      this.cb.onRegion(r);
    }
    this.journeyT -= dt;
    if (this.journeyT <= 0) {
      this.journeyT = 0.6;
      this.updateJourney(b, above > 0.5, groundH);
    }
    if (this.savePending) {
      saveJourneySave(this.journey);
      this.savePending = false;
    }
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
        biome: regionIdx,
        mode,
        aboveClouds: f.pos.y > CLOUD_TOP,
        fps: this.fps,
        ping: this.net?.pingMs ?? -1,
        timeLabel: this.day.label,
        clock: this.day.clock,
        weather: this.weatherKind,
        px: f.pos.x,
        py: f.pos.y,
        pz: f.pos.z,
        canSwitch: true, // mounts can be swapped anytime, even mid-flight
        edge: f.edge,
        players: this.net?.connected ? this.remotes.size + 1 : 0,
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
    const facing = view.dot(this.sunDirV);
    const sp = this.tmp.copy(cam.position).addScaledVector(this.sunDirV, 1000).project(cam);
    this.sunUv.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    const rays = q.bloom ? smoothstep(0.25, 0.8, facing) * 0.6 * (1 - this.day.night * 0.92) : 0;
    this.post.render(cam, {
      time: this.time,
      frame: this.frame,
      sun: this.sunUv,
      rays,
      speed: smoothstep(65, 135, this.flight.speed) * 0.9,
      fade: this.fade,
    });
  }


  /** Advance the sun/weather and push the mood into lights, sky, clouds and fog targets. */
  private applyDayNight(
    dt: number,
    b: Biomes,
    altitude: number,
    aboveClouds: boolean,
    hazeTarget: THREE.Color,
    deep: THREE.Color,
    shallow: THREE.Color,
  ) {
    this.dayT = (this.dayT + dt / DAY_LENGTH) % 1;
    this.day = dayState(this.dayT);
    const d = this.day;
    // Sun path: arcs east-west as the day turns; elevation follows the day
    // curve, compressed so noon tops out near 50 deg. Tuned so dayT~0.14
    // starts where the old fixed sun sat. One shared uniform (SUN_UNIFORM)
    // feeds the sky dome, fog glow, water glints and cloud silvering.
    const th = d.t * Math.PI * 2;
    const el = Math.asin(clamp(Math.sin(th), -1, 1)) * 0.55;
    const horiz = Math.cos(el);
    const az = -1.532 + th;
    this.sunDirV.set(Math.sin(az) * horiz, Math.sin(el), Math.cos(az) * horiz).normalize();
    SUN_UNIFORM.value.copy(this.sunDirV);
    this.weatherT -= dt;
    if (this.weatherT <= 0) {
      this.weatherT = 14 + Math.random() * 12;
      this.weatherKind = pickWeather(Math.random(), b, altitude, aboveClouds, d.elev);
    }
    const k = 1 - Math.exp(-0.9 * dt);
    this.rainAmt += ((this.weatherKind === "Rain" ? 1 : 0) - this.rainAmt) * k;
    this.windAmt += ((this.weatherKind === "High winds" ? 1 : 0) - this.windAmt) * k;

    hazeTarget.lerp(NIGHT_HAZE, d.night * 0.85);
    if (d.dusk > 0.03) hazeTarget.lerp(DUSK_HAZE, d.dusk * 0.28 * (1 - d.night * 0.6));
    if (this.weatherKind === "Golden mist") hazeTarget.lerp(MIST_HAZE, 0.32 * (0.4 + d.day * 0.6));
    const waterK = 1 - d.night * 0.86;
    if (this.rainAmt > 0.02) hazeTarget.lerp(RAIN_HAZE, this.rainAmt * 0.38);
    deep.multiplyScalar(waterK);
    shallow.multiplyScalar(waterK);

    this.sun.intensity = 0.12 + d.day * 3.18;
    this.sun.color.copy(MOON_SUN).lerp(DAY_SUN, d.day);
    if (d.dusk > 0.03) this.sun.color.lerp(DUSK_SUN, d.dusk * 0.5 * (1 - d.night));
    this.hemi.intensity = 0.2 + d.day * 1.25;
    this.hemi.color.copy(HEMI_NIGHT).lerp(HEMI_DAY, d.day);
    this.hemi.groundColor.copy(HEMI_GND_NIGHT).lerp(HEMI_GND_DAY, d.day);
    this.fill.intensity = 0.12 + d.day * 0.33 + d.night * 0.42;
    this.fill.color.copy(FILL_NIGHT).lerp(FILL_DAY, d.day);

    this.stars.material.opacity = d.night * 0.95;
    this.stars.mesh.position.copy(this.camera.position);
    const u = this.cloudMat.uniforms;
    (u.uSunColor.value as THREE.Color).copy(CLOUD_SUN_NIGHT).lerp(CLOUD_SUN_DAY, d.day).multiplyScalar(1 - this.rainAmt * 0.42);
    (u.uAmbTop.value as THREE.Color).copy(CLOUD_TOP_NIGHT).lerp(CLOUD_TOP_DAY, d.day).multiplyScalar(1 - this.rainAmt * 0.2);
    (u.uAmbBottom.value as THREE.Color).copy(CLOUD_BOT_NIGHT).lerp(CLOUD_BOT_DAY, d.day).multiplyScalar(1 - this.rainAmt * 0.2);
  }

  /** True when the rider is still: landed, swimming, or hovering without drift. */
  isStationary(): boolean {
    const f = this.flight;
    return f.onSurface || Math.abs(f.speed) < 1.6;
  }

  /** The developer's whispered word awakens the secret Owl Griffin. */
  tryOwlPassword(pw: string): boolean {
    if (pw !== OWL_PASSWORD) return false;
    if (!this.owlUnlocked) {
      this.owlUnlocked = true;
      saveOwlUnlocked();
      this.cb.onOwlUnlock(true);
      this.cb.onNotice("🦉 The Owl Griffin awakens! Find its plumage in the Skins tab (M).");
      this.audio.chime(1.2);
      this.sparks.burst(this.flight.pos, 110, 1.3);
    }
    return true;
  }

  isOwlUnlocked(): boolean {
    return this.owlUnlocked;
  }

  private updateJourney(b: Biomes, aboveClouds: boolean, groundH: number) {
    const f = this.flight;
    if (this.started) {
      if (b.c > 0.55 && !this.journey.visitedCanyon) {
        this.journey.visitedCanyon = true;
        this.savePending = true;
      }
      if (b.p > 0.55 && !this.journey.visitedPeaks) {
        this.journey.visitedPeaks = true;
        this.savePending = true;
      }
      const checks: [string, boolean][] = [
        ["mirror-lake", Math.hypot(f.pos.x - 6, f.pos.z - 196) < 240],
        ["pagoda-hill", Math.hypot(f.pos.x, f.pos.z - 480) < 135],
        ["canyon", this.journey.visitedCanyon],
        ["waterfall-song", this.journey.visitedCanyon && this.streamer.nearestWaterfall(f.pos) < 210],
        ["cloud-sea", aboveClouds || f.pos.y > CLOUD_TOP],
        ["peaks", this.journey.visitedPeaks],
        ["first-starlight", this.day.night > 0.62],
        ["skyfall", Math.abs(f.speed) * 3.6 > 150],
        ["lake-skim", groundH < -0.5 && f.pos.y < 14 && Math.abs(f.speed) > 45],
        ["swim", f.state === "swim"],
        ["first-landing", this.hasFlown && f.state === "ground"],
      ];
      for (const [id, ok] of checks) {
        if (!ok || this.discoveredIds.has(id)) continue;
        const def = DISCOVERIES.find((x) => x.id === id);
        if (!def) continue;
        const rec: DiscoveryRecord = { ...def, x: f.pos.x, z: f.pos.z };
        this.journey.discoveries.push(rec);
        this.discoveredIds.add(id);
        this.savePending = true;
        this.cb.onDiscovery(rec);
        this.audio.chime(1.15);
      }
    }
  }

  /** Debug / console helpers. */
  setTimeOfDay(t: number) {
    this.dayT = ((t % 1) + 1) % 1;
    this.day = dayState(this.dayT);
  }

  setWeather(w: WeatherKind) {
    this.weatherKind = w;
    this.weatherT = 30;
  }

  getJourney() {
    return {
      discoveries: this.journey.discoveries.length,
      owlUnlocked: this.owlUnlocked,
      day: this.day,
      weather: this.weatherKind,
      resScale: this.resScale,
    };
  }

  start() {
    this.started = true;
    this.fade = 1;
    this.resetClock = true;
    this.input.enabled = true;
    this.input.capture();
    this.audio.start();
    (document.activeElement as HTMLElement | null)?.blur();
    this.startNet();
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

  /** Resolution slider (0.5..1) from the menus — applies immediately. */
  setResScale(v: number) {
    this.userScale = Math.max(0.5, Math.min(1, Number.isFinite(v) ? v : 1));
    this.resize();
  }

  netJoined() {
    return this.net?.accepted ?? false;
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

  /** Switch between mounts. Allowed anytime, even mid-flight — the flight
   *  state carries over and the new mount picks up the same wingbeat. */
  setSpecies(sp: Species): boolean {
    if (sp === this.species) return true;
    if (sp === "owl" && !this.owlUnlocked) {
      this.cb.onNotice("🦉 A secret sleeps… whisper its name in the Skins tab (M)");
      return false;
    }
    this.species = sp;
    // Mount speed profiles: the Owl Griffin is the fastest bird in the sky.
    if (sp === "owl") this.flight.setSpeedProfile(82, 132);
    else if (sp === "griffin") this.flight.setSpeedProfile(64, 100);
    else this.flight.setSpeedProfile(56, 88);
    const next = sp === "dragon" ? this.dragon : sp === "owl" ? this.owl : this.griffin;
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
    if (sp === "griffin") this.setGriffinSkin(this.griffinSkin);
    else if (sp === "owl") this.setOwlSkin(this.owlSkin);
    this.switchT = 0;
    this.sparks.burst(this.flight.pos, 42, 0.85);
    this.cb.onSpecies(sp);
    this.net?.sendLook(sp, this.skinIdOf(sp));
    return true;
  }

  toggleSpecies(): boolean {
    // G cycles dragon -> griffin -> owl (once awakened) -> dragon...
    const order: Species[] = this.owlUnlocked ? ["dragon", "griffin", "owl"] : ["dragon", "griffin"];
    const idx = Math.max(0, order.indexOf(this.species));
    return this.setSpecies(order[(idx + 1) % order.length]);
  }

  private skinIdOf(sp: Species): string {
    if (sp === "griffin") return this.griffinSkin;
    if (sp === "owl") return this.owlSkin;
    return this.dragonSkin;
  }

  /** Set the name other riders see (mirrors the title-screen username box). */
  setNetName(name: string) {
    this.netName = name.trim().slice(0, 20) || "Skyfarer";
    this.net?.setName();
  }

  /** Log in with username + password (relay replies via callbacks). */
  login(name: string, pass: string) {
    this.net?.login(name, pass);
  }

  /** Create an account and enter the sky under it. */
  signup(name: string, pass: string) {
    this.net?.signup(name, pass);
  }

  /** Log out: forget the session token and leave the sky. */
  logout() {
    this.net?.logout();
  }

  /** Canonical account name when authenticated, else null. */
  accountName(): string | null {
    return this.net?.account ?? null;
  }

  /** Live positions of other riders (for the map). */
  friendDots(): MapFriend[] {
    const out: MapFriend[] = [];
    for (const r of this.remotes.values()) {
      const p = r.dragon.group.position;
      out.push({ id: r.id, name: r.name, x: p.x, y: p.y, z: p.z, sp: r.species });
    }
    return out;
  }

  private startNet() {
    if (this.net) return;
    const url = mpUrl();
    if (!url) return;
    this.net = new NetClient(
      url,
      () => this.netName,
      () => ({ species: this.species, skin: this.skinIdOf(this.species) }),
      {
        onOpen: () => this.cb.onNotice("🌐 Multiplayer connected — other riders will appear in your sky"),
        onNameOk: (name) => {
          if (name) {
            this.netNameOk = name;
            this.netName = name;
          }
          this.cb.onNetAccepted();
        },
        onNameTaken: () => {
          this.netName = this.netNameOk;
          this.cb.onNotice("✨ That name is already taken in this sky");
          this.cb.onNameTaken();
        },
        onAuthOk: (name) => {
          if (name) {
            this.netName = name;
            this.netNameOk = name;
          }
          this.cb.onAuthOk?.(name);
        },
        onAuthError: (code, msg) => {
          this.cb.onAuthError?.(code, msg);
        },
        onAuthRequired: () => {
          this.cb.onAuthError?.("auth-required", "Please log in to enter the sky.");
        },
        onLoggedOut: () => {
          for (const id of [...this.remotes.keys()]) this.removeRemote(id);
          this.cb.onNotice("👋 Logged out — see you in the sky soon");
          this.cb.onLoggedOut?.();
        },
        onRename: (id, name) => this.renameRemote(id, name),
        onClose: () => {
          for (const id of [...this.remotes.keys()]) this.removeRemote(id);
        },
        onJoin: (id, name, sp) => {
          this.addRemote(id, name, sp);
          this.cb.onNotice(`🌐 ${name} joined the sky`);
        },
        onLeave: (id) => {
          const r = this.remotes.get(id);
          if (r) this.cb.onNotice(`🌐 ${r.name} left the sky`);
          this.removeRemote(id);
        },
        onLook: (id, sp) => this.setRemoteSpecies(id, sp),
        onPose: (id, snap) => {
          const r = this.remotes.get(id);
          if (!r) return;
          const now = performance.now();
          r.snaps.push({ t: now, s: snap });
          if (r.snaps.length > 10) r.snaps.splice(0, r.snaps.length - 10);
          r.lastSeen = now;
        },
      },
    );
    this.net.connect();
  }

  private addRemote(id: string, name: string, species: Species) {
    if (this.remotes.has(id) || !this.mountTex) return;
    const dragon = new Dragon(this.mountTex, species);
    const shadow = new Flight();
    const sprite = this.makeNameSprite(name);
    this.scene.add(dragon.group);
    this.scene.add(sprite);
    this.remotes.set(id, {
      id,
      name,
      species,
      dragon,
      shadow,
      snaps: [],
      sprite,
      lastSeen: performance.now(),
    });
  }

  private removeRemote(id: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.scene.remove(r.dragon.group);
    this.disposeMount(r.dragon.group);
    this.scene.remove(r.sprite);
    const m = r.sprite.material as THREE.SpriteMaterial;
    m.map?.dispose();
    m.dispose();
    this.remotes.delete(id);
  }

  private renameRemote(id: string, name: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    r.name = name;
    const old = r.sprite;
    const sprite = this.makeNameSprite(name);
    sprite.position.copy(old.position);
    sprite.visible = old.visible;
    this.scene.add(sprite);
    this.scene.remove(old);
    const m = old.material as THREE.SpriteMaterial;
    m.map?.dispose();
    m.dispose();
    r.sprite = sprite;
  }

  private setRemoteSpecies(id: string, species: Species) {
    const r = this.remotes.get(id);
    if (!r || r.species === species || !this.mountTex) return;
    this.scene.remove(r.dragon.group);
    this.disposeMount(r.dragon.group);
    r.dragon = new Dragon(this.mountTex, species);
    r.species = species;
    this.scene.add(r.dragon.group);
  }

  private makeNameSprite(name: string): THREE.Sprite {
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 128;
    const g = cv.getContext("2d")!;
    g.font = "600 56px Cinzel, Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.shadowColor = "rgba(0,0,0,0.9)";
    g.shadowBlur = 12;
    g.fillStyle = "#fff6da";
    g.fillText(name.slice(0, 20), 256, 68);
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = 4;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    spr.scale.set(17, 4.25, 1);
    return spr;
  }

  private disposeMount(root: THREE.Object3D) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) for (const m of mat) m.dispose();
      else mat?.dispose();
    });
  }

  private updateRemotes(dt: number) {
    if (this.remotes.size === 0) return;
    const now = performance.now();
    const renderT = now - 120;
    for (const r of this.remotes.values()) {
      while (r.snaps.length > 2 && r.snaps[1].t <= renderT) r.snaps.shift();
      const last = r.snaps[r.snaps.length - 1];
      if (!last || now - r.lastSeen >= 4000) {
        r.dragon.group.visible = false;
        r.sprite.visible = false;
        continue;
      }
      let s = last.s;
      if (r.snaps.length > 1) {
        const a = r.snaps[r.snaps.length - 2];
        if (renderT <= a.t) s = a.s;
        else if (renderT < last.t && last.t > a.t) s = lerpSnapshot(a.s, last.s, (renderT - a.t) / (last.t - a.t));
      }
      r.shadow.applyRemote(s);
      const grp = r.dragon.group;
      grp.position.copy(r.shadow.pos);
      grp.rotation.set(-r.shadow.bodyPitch, r.shadow.yaw, r.shadow.roll);
      r.dragon.update({ time: this.time, dt, flight: r.shadow });
      r.sprite.position.set(r.shadow.pos.x, r.shadow.pos.y + 11, r.shadow.pos.z);
      const dist = this.camera.position.distanceTo(r.shadow.pos);
      grp.visible = dist < 1600;
      r.sprite.visible = dist < 700;
    }
  }

  /** Apply a Griffin skin (cached textures -> instant swap with zero hitch). */
  setGriffinSkin(id: GriffinSkinId) {
    this.griffinSkin = id;
    if (this.species === "griffin") this.net?.sendLook("griffin", id);
    if (!this.griffin || this.species !== "griffin") {
      this.cb.onGriffinSkin(id);
      return;
    }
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
    if (this.species === "dragon") this.net?.sendLook("dragon", id);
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

  /** Apply an Owl Griffin plumage; the owl shares the griffin body plan. */
  setOwlSkin(id: OwlSkinId) {
    this.owlSkin = id;
    if (this.species === "owl") this.net?.sendLook("owl", id);
    if (!this.owl || this.species !== "owl") return;
    const skin = getOwlSkin(id) as unknown as GriffinSkin;
    let entry = this.owlTexCache.get(id);
    if (!entry) {
      entry = {
        body: griffinBodyTexture(skin),
        wing: griffinWingTexture(skin),
        feather: griffinFeatherTexture(skin),
      };
      this.owlTexCache.set(id, entry);
    }
    this.owl.applyGriffinSkin(skin, entry.body, entry.wing, entry.feather);
    this.needsRender = true;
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
    return {
      ready: this.ready,
      missing: this.streamer?.missing,
      pos: this.flight.pos.toArray(),
      speed: this.flight.speed,
      fps: this.fps,
      journey: this.getJourney(),
    };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    window.visualViewport?.removeEventListener("resize", this.resize);
    document.removeEventListener("pointerlockchange", this.onLock);
    this.input?.dispose();
    this.audio.dispose();
    this.net?.close();
    for (const id of [...this.remotes.keys()]) this.removeRemote(id);
    this.streamer?.destroy();
    this.post?.dispose();
    this.water?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }
}
