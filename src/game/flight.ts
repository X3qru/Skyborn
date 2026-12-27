// Momentum-based flight, ground movement, takeoff/landing and the chase camera.
//
// Every controllable quantity goes through a spring or an acceleration limit, so
// nothing can start, stop or turn instantly. The body turns first and the flight
// path follows it, which is what gives the dragon its weight.
import * as THREE from "three";
import type { Controls, Input } from "./input";
import { clamp, lerp, smoothstep } from "./noise";
import { forestDensity, heightAt, newBiomes, SPAWN, WORLD_RADIUS } from "./world";
import { islandConePush, islandGroundAt, updraftLiftAt } from "./islands";

/** Unconditionally stable damped spring (implicit integration). */
export class Spring {
  v = 0;
  constructor(public x = 0) {}
  to(target: number, omega: number, dt: number, zeta = 1) {
    if (!(dt > 0) || !Number.isFinite(target)) return this.x;
    const oo = omega * omega * dt;
    const f = 1 + 2 * dt * zeta * omega;
    const det = 1 / (f + dt * oo);
    const x = (f * this.x + dt * this.v + dt * oo * target) * det;
    this.v = (this.v + oo * (target - this.x)) * det;
    this.x = x;
    return x;
  }
}

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export type FlightState = "air" | "takeoff" | "landing" | "ground" | "swim";

/** Full animation-relevant flight state, for network snapshots of remote riders. */
export interface FlightSnapshot {
  x: number; y: number; z: number; vy: number;
  yaw: number; pathYaw: number; pathPitch: number; speed: number;
  state: FlightState;
  steer: number; dive: number; effort: number; gear: number; flare: number;
  crouch: number; swim: number; climbing: number; groundClearance: number;
  launchIn: number; feetDown: boolean; groundPitch: number; groundRoll: number;
  yawRate: number; roll: number; rollRate: number; bodyPitch: number; accel: number; diveK: number;
}

/** Height of the body centre above the ground when standing. */
export const STAND = 2.95;
/** Height of the body centre above water level when floating/swimming like a duck. */
export const FLOAT_Y = 0.92;
const CRUISE = 56;
const SPRINT = 88;
const WALK = 8.2;
const RUN = 22;
const SWIM = 9.5;
const SWIM_SPRINT = 19;
const STEP = 1 / 120;

export class Flight {
  readonly pos = new THREE.Vector3(SPAWN.x, SPAWN.y, SPAWN.z);
  readonly vel = new THREE.Vector3();
  state: FlightState = "air";
  yaw = SPAWN.yaw;
  speed = 0;
  /** 0..1 proximity to the world border — drives the HUD warning. */
  edge = 0;
  /** Top speeds (m/s) for the current mount — set by the Game on species swap. */
  cruiseSpeed = CRUISE;
  sprintSpeed = SPRINT;

  setSpeedProfile(cruise: number, sprint: number) {
    this.cruiseSpeed = cruise;
    this.sprintSpeed = sprint;
  }

  // --- read by the dragon's animation ---
  /** Smoothed player steering, leads the actual turn. */
  steer = 0;
  /** 0 = open wings, 1 = fully tucked for a dive. */
  dive = 0;
  /** How hard the wings have to work, 0..1.2. */
  effort = 0.7;
  /** Landing gear: 0 = legs trailing, 1 = legs reaching for the ground. */
  gear = 0;
  /** Wings cupped to brake. */
  flare = 0;
  /** Weight on the legs, >0 = compressed. */
  crouch = 0;
  /** 0..1 buoyant swimming blend (duck-style surface paddling). */
  swim = 0;
  /** 0..1 steep-slope climbing intensity while grounded. */
  climbing = 0;
  /** Actual clearance of the belly above terrain/water (for ground-effect wing flaps). */
  groundClearance = 30;
  /** Seconds until launch while preparing to take off, otherwise -1. */
  launchIn = -1;
  /** True while the feet are allowed to touch the ground. */
  feetDown = false;
  groundPitch = 0;
  groundRoll = 0;

  private steerS = new Spring();
  private climbS = new Spring();
  private yawRateS = new Spring();
  private pitchS = new Spring();
  private rollS = new Spring();
  private bodyPitchS = new Spring(0.14);
  private accelS = new Spring();
  private liftS = new Spring();
  private diveS = new Spring();
  private crouchS = new Spring();
  private gearS = new Spring();
  private flareS = new Spring();
  private swimS = new Spring();
  private effortS = new Spring(0.7);
  private gPitchS = new Spring();
  private gRollS = new Spring();
  private footing = new Spring(); // vertical motion while the legs/water carry the body
  private pathYaw = SPAWN.yaw;
  private pathPitch = 0;
  private minBodyPitchAir = -1.1;
  private maxBodyPitchAir = 1.05;
  private maxRollAir = 1.12;
  private swimTime = 0;
  private takeoffFromWater = false;
  private timer = 0;
  private prep = 0.45;
  private spot = new THREE.Vector2();
  private settled = false;
  private biomes = newBiomes();

  get yawRate() {
    return this.yawRateS.x;
  }
  get pitch() {
    return this.pathPitch;
  }
  get roll() {
    return this.rollS.x;
  }
  get rollRate() {
    return this.rollS.v;
  }
  /** What the body shows: attitude plus hover lean, flare and ground slope. */
  get bodyPitch() {
    return this.bodyPitchS.x;
  }
  get accel() {
    return this.accelS.x;
  }
  get grounded() {
    return this.state === "ground";
  }
  get swimming() {
    return this.state === "swim";
  }
  /** 0..1, how hard into a dive we are (drives the wind rush sound). */
  get diveK() {
    return this.diveS.x;
  }

  get onSurface() {
    return this.state === "ground" || this.state === "swim";
  }

  forward(out = new THREE.Vector3()) {
    const c = Math.cos(this.pathPitch);
    return out.set(Math.sin(this.pathYaw) * c, Math.sin(this.pathPitch), Math.cos(this.pathYaw) * c);
  }

  reset(x: number, y: number, z: number, yaw: number) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = this.pathYaw = yaw;
    this.pathPitch = this.speed = 0;
    this.state = "air";
    this.edge = 0;
    this.launchIn = -1;
    this.feetDown = false;
    this.swim = this.climbing = 0;
    this.groundClearance = 30;
    this.minBodyPitchAir = -1.1;
    this.maxBodyPitchAir = 1.05;
    this.maxRollAir = 1.12;
    for (const s of [
      this.steerS,
      this.climbS,
      this.yawRateS,
      this.pitchS,
      this.rollS,
      this.accelS,
      this.liftS,
      this.diveS,
      this.crouchS,
      this.gearS,
      this.flareS,
      this.swimS,
    ]) {
      s.x = s.v = 0;
    }
    this.bodyPitchS.x = 0.14;
    this.bodyPitchS.v = 0;
  }

  /** Capture everything the dragon animation reads (for multiplayer remotes). */
  captureRemote(): FlightSnapshot {
    return {
      x: this.pos.x, y: this.pos.y, z: this.pos.z, vy: this.vel.y,
      yaw: this.yaw, pathYaw: this.pathYaw, pathPitch: this.pathPitch, speed: this.speed,
      state: this.state,
      steer: this.steer, dive: this.dive, effort: this.effort, gear: this.gear, flare: this.flare,
      crouch: this.crouch, swim: this.swim, climbing: this.climbing,
      groundClearance: this.groundClearance, launchIn: this.launchIn,
      feetDown: this.feetDown, groundPitch: this.groundPitch, groundRoll: this.groundRoll,
      yawRate: this.yawRateS.x, roll: this.rollS.x, rollRate: this.rollS.v,
      bodyPitch: this.bodyPitchS.x, accel: this.accelS.x, diveK: this.diveS.x,
    };
  }

  /** Pose this (shadow) flight exactly from a network snapshot — no physics step. */
  applyRemote(s: FlightSnapshot) {
    this.pos.set(s.x, s.y, s.z);
    const cp = Math.cos(s.pathPitch) * s.speed;
    this.vel.set(Math.sin(s.pathYaw) * cp, s.vy, Math.cos(s.pathYaw) * cp);
    this.yaw = s.yaw;
    this.pathYaw = s.pathYaw;
    this.pathPitch = s.pathPitch;
    this.speed = s.speed;
    this.state = s.state;
    this.steer = s.steer;
    this.dive = s.dive;
    this.effort = s.effort;
    this.gear = s.gear;
    this.flare = s.flare;
    this.crouch = s.crouch;
    this.swim = s.swim;
    this.climbing = s.climbing;
    this.groundClearance = s.groundClearance;
    this.launchIn = s.launchIn;
    this.feetDown = s.feetDown;
    this.groundPitch = s.groundPitch;
    this.groundRoll = s.groundRoll;
    this.yawRateS.x = s.yawRate;
    this.yawRateS.v = 0;
    this.rollS.x = s.roll;
    this.rollS.v = s.rollRate;
    this.bodyPitchS.x = s.bodyPitch;
    this.bodyPitchS.v = 0;
    this.accelS.x = s.accel;
    this.accelS.v = 0;
    this.diveS.x = s.diveK;
    this.diveS.v = 0;
  }

  /** P: take off / land (on solid ground OR float down onto water). */
  toggleLanding(): boolean {
    if (this.state === "ground" || this.state === "swim") {
      this.takeoffFromWater = this.state === "swim";
      this.state = "takeoff";
      this.timer = 0;
      this.prep = lerp(0.4, 0.22, smoothstep(4, RUN, Math.abs(this.speed)));
      return true;
    }
    if (this.state === "landing") {
      this.state = "air";
      return true;
    }
    if (this.state === "takeoff") return true;
    if (!this.findSpot()) return false;
    this.state = "landing";
    this.settled = false;
    return true;
  }

  private landable(x: number, z: number, open: boolean, allowWater: boolean) {
    // a floating isle's flat top is a fine landing field at its own level
    const iy = islandGroundAt(x, z);
    if (iy > -Infinity && Math.abs(this.pos.y - iy) < 140) return true;
    const h = heightAt(x, z, this.biomes);
    // Open water is always landable (splash-down into duck-style swimming!)
    if (h < -0.7) return allowWater;
    // Steep/wet shoreline edge avoided in first pass; any solid ground works
    if (h < 0.9 && !allowWater) return false;
    if (open && this.biomes.v > 0.3 && Math.max(forestDensity(x, z), forestDensity(x + 12, z), forestDensity(x, z + 12)) > 0.12) return false;
    const a = Math.abs(heightAt(x + 5, z) - heightAt(x - 5, z)) / 10;
    const b = Math.abs(heightAt(x, z + 5) - heightAt(x, z - 5)) / 10;
    return Math.max(a, b) < (allowWater ? 0.85 : 0.5);
  }

  private findSpot() {
    const hereH = heightAt(this.pos.x, this.pos.z);
    // hovering low over a floating isle: land right here on its grassy top
    const islHere = islandGroundAt(this.pos.x, this.pos.z);
    if (islHere > -Infinity && this.pos.y > islHere - 4 && this.pos.y - islHere < 70 && this.speed < 30) {
      const drift = Math.min(this.speed * 0.6, 10);
      this.spot.set(this.pos.x + Math.sin(this.pathYaw) * drift, this.pos.z + Math.cos(this.pathYaw) * drift);
      return true;
    }
    const h = Math.max(0, this.pos.y - Math.max(0, hereH));
    // If hovering/slow right above open water, land directly onto the water below!
    if (hereH < -0.8 && this.speed < 18) {
      this.spot.set(this.pos.x + Math.sin(this.pathYaw) * (this.speed * 0.6), this.pos.z + Math.cos(this.pathYaw) * (this.speed * 0.6));
      return true;
    }
    const want = clamp(this.speed * 1.15 + h * 0.42, 4, 260);
    for (const [open, water] of [
      [true, false],
      [false, false],
      [false, true],
    ] as const) {
      for (const k of [1, 1.35, 0.7, 1.8, 2.3]) {
        for (const a of [0, 0.3, -0.3, 0.65, -0.65, 1.1, -1.1]) {
          const d = want * k + (k > 1 ? 12 : 0);
          const x = this.pos.x + Math.sin(this.pathYaw + a) * d;
          const z = this.pos.z + Math.cos(this.pathYaw + a) * d;
          if (this.landable(x, z, open, water)) {
            this.spot.set(x, z);
            return true;
          }
        }
      }
    }
    // Always able to land right ahead on whatever surface is underneath
    this.spot.set(this.pos.x + Math.sin(this.pathYaw) * Math.min(want, 20), this.pos.z + Math.cos(this.pathYaw) * Math.min(want, 20));
    return true;
  }

  /** @param stroke 0..1, how hard the current downstroke is pushing. */
  update(dt: number, c: Controls, stroke: number) {
    if (!(dt > 1e-5)) return;
    const n = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      if (this.state === "ground") this.stepGround(h, c);
      else if (this.state === "swim") this.stepSwim(h, c);
      else this.stepAir(h, c, stroke);
      this.stepBody(h, c);
    }
    this.applyBorder(dt);
  }

  /**
   * The world border: a shimmering wind-wall at WORLD_RADIUS. From 6450 m out
   * the air itself bends the mount back toward the centre; at the wall the
   * position is clamped and outward momentum is removed, so the realm can
   * never be flown out of — and the rider can never get lost in the void.
   */
  private applyBorder(dt: number) {
    const r = Math.hypot(this.pos.x, this.pos.z);
    this.edge = smoothstep(6150, WORLD_RADIUS, r);
    if (r <= 1) return;
    const ux = this.pos.x / r;
    const uz = this.pos.z / r;
    if (r > WORLD_RADIUS) {
      this.pos.x = ux * WORLD_RADIUS;
      this.pos.z = uz * WORLD_RADIUS;
      const vr = this.vel.x * ux + this.vel.z * uz;
      if (vr > 0) {
        this.vel.x -= ux * vr;
        this.vel.z -= uz * vr;
      }
    }
    const bend = smoothstep(6450, WORLD_RADIUS, r);
    if (bend <= 0) return;
    const homeYaw = Math.atan2(-this.pos.x, -this.pos.z);
    const err = wrapAngle(homeYaw - this.pathYaw);
    const authority = bend * (this.state === "air" || this.state === "takeoff" ? 1 : 0.35);
    this.yaw += err * Math.min(1, authority * dt * 1.5);
    this.pathYaw += err * Math.min(1, authority * dt * 2.1);
  }

  // ------------------------------------------------------------ in the air

  private stepAir(dt: number, c: Controls, stroke: number) {
    const taking = this.state === "takeoff";
    const landing = this.state === "landing";
    const preparing = taking && this.timer < this.prep;
    if (taking) {
      this.timer += dt;
      this.launchIn = preparing ? this.prep - this.timer : -1;
      if (preparing) {
        if (this.takeoffFromWater) this.stepSwim(dt, { ...c, sprint: false }, true);
        else this.stepGround(dt, { ...c, sprint: false }, true);
        return;
      }
      if (this.timer > this.prep + 0.95) this.state = "air";
    }

    const islAt = islandGroundAt(this.pos.x, this.pos.z);
    const groundH = Math.max(heightAt(this.pos.x, this.pos.z), islAt > -Infinity && this.pos.y >= islAt - 8 ? islAt : -Infinity);
    const overWater = groundH < -0.5;
    const surface = Math.max(groundH, 0);
    const landHeight = overWater ? FLOAT_Y : STAND;
    const alt = this.pos.y - surface;
    let turn = c.turn;
    let climb = c.pitch;
    // Shift sprints; it only dives while the camera is looking down
    let dive = c.sprint && c.lookPitch < -0.22 && !taking ? 1 : 0;
    let approach = 0;
    if (landing) {
      const dx = this.spot.x - this.pos.x;
      const dz = this.spot.y - this.pos.z;
      const dist = Math.hypot(dx, dz);
      const err = wrapAngle(Math.atan2(dx, dz) - this.pathYaw);
      if (dist < 2 || (dist < 14 && Math.abs(err) > 1.4)) this.settled = true;
      turn = this.settled ? 0 : clamp(err * 1.6, -1, 1) * smoothstep(1, 8, dist);
      approach = this.settled ? 0 : dist * 0.85 * Math.max(0.12, Math.cos(err)) * (1 + c.pitch * 0.45);
      climb = 0;
      dive = 0;
    }

    // --- Reaction-time control assist: instant, smooth, collision-avoiding ---
    // Probes are spaced in SECONDS, not metres, so it reacts just as early at 15 m/s
    // as at 150 m/s. It nudges toward the roomier side like a rider's late reflex:
    // smooth, capped below the player's own hard steer, so a crash you mean to make
    // still happens - but an accidental one usually does not.
    let assist = 0;
    let assistPitch = 0;
    if (!landing && !taking && this.speed > 9) {
      const px = this.pos.x;
      const py = this.pos.y;
      const pz = this.pos.z;
      const dx = Math.sin(this.pathYaw);
      const dz = Math.cos(this.pathYaw);
      const slope = Math.sin(this.pathPitch);
      const probes =
        this.speed > 24
          ? [0.3, 0.55, 0.9, 1.3, 1.75].map((k) => clamp(this.speed * k, 15, 300))
          : [12, 18, 26, 36, 52];
      let bestT = 0;
      let bestThreat = 0;
      let bestExcess = 0;
      let bestDist = 0;
      for (const d of probes) {
        const need = (heightAt(px + dx * d, pz + dz * d) + 2.8 - py) / d;
        const excess = need - slope;
        if (excess <= 0.02) continue;
        const t = d / Math.max(this.speed, 10);
        const threat = smoothstep(1.9, 0.25, t) * smoothstep(0.02, 0.22, excess);
        if (threat > bestThreat) {
          bestThreat = threat;
          bestT = t;
          bestExcess = excess;
          bestDist = d;
        }
      }
      if (bestThreat > 0.015) {
        const ax = px + dx * bestDist;
        const az = pz + dz * bestDist;
        const hL = heightAt(ax + dz * 12, az - dx * 12);
        const hR = heightAt(ax - dz * 12, az + dx * 12);
        const side = hL <= hR ? 1 : -1; // +1 = drift toward the mount's left
        // Full strength as the threat closes, but never quite beats a deliberate hard steer
        const urgency = 0.55 + 0.45 * smoothstep(1.5, 0.3, bestT);
        const hold = smoothstep(0.5, 1.0, Math.abs(turn)) * 0.75;
        assist = clamp(side * bestThreat * urgency * (1 - hold), -0.95, 0.95);
        // Imminent wall: ease the nose up just enough to clear it (only when you are not already choosing a pitch)
        assistPitch =
          smoothstep(0.8, 0.25, bestT) *
          smoothstep(0.15, 0.55, bestExcess) *
          0.42 *
          (1 - smoothstep(0.6, 1, Math.abs(c.pitch)));
      }
    }
    const assistedTurn = clamp(turn + assist, -1, 1);
    const steer = this.steerS.to(assistedTurn, 32, dt);
    const updown = this.climbS.to(climb, 28, dt);
    this.diveS.to(dive, 6.2, dt);
    const tuck = clamp(this.diveS.x, 0, 1);
    const fast = smoothstep(4, 34, this.speed);

    // Smooth, controlled, realistic ARK-Griffin turn speed (instant start, slower max turn rate)
    const rate = lerp(1.55, 0.92, smoothstep(15, 125, this.speed));
    this.yawRateS.to(steer * rate, 14, dt);
    this.yaw += this.yawRateS.x * dt;
    this.pathYaw += (this.yaw - this.pathYaw) * ease(lerp(8, 11, fast), dt);

    // --- Full-body anatomical clearance: sample ground at head, chest, tail & both wingtips ---
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const surfAt = (x: number, z: number) => {
      const t = Math.max(heightAt(x, z), 0);
      const iy = islandGroundAt(x, z);
      return iy > -Infinity && this.pos.y >= iy - 8 ? Math.max(t, iy) : t;
    };
    const midSurf = surfAt(this.pos.x + sy * 4.8, this.pos.z + cy * 4.8);
    const headSurf = surfAt(this.pos.x + sy * 9.5, this.pos.z + cy * 9.5);
    const tailSurf = surfAt(this.pos.x - sy * 11.0, this.pos.z - cy * 11.0);
    const leftSurf = surfAt(this.pos.x + cy * 9.5, this.pos.z - sy * 9.5);
    const rightSurf = surfAt(this.pos.x - cy * 9.5, this.pos.z + sy * 9.5);

    const noseSurf = Math.max(headSurf, midSurf);
    const bellyClear = overWater ? 2.55 : 2.95;
    const skimFloor = Math.max(surface, midSurf * 0.65 + surface * 0.35) + bellyClear;

    // Prevent the head/jaw (+9.5 m ahead) from EVER clipping below terrain or water!
    const headNeedY = noseSurf + 2.45;
    const minPitchForHead = landing || taking ? -0.35 : Math.asin(clamp((headNeedY - this.pos.y) / 9.5, -0.95, 0.72));
    // Prevent tail from slicing underground when pitching steeply upward near the ground
    const maxPitchForTail = landing || taking ? 0.55 : Math.asin(clamp((this.pos.y - (tailSurf + 1.3)) / 11.0, 0.14, 0.95));
    // Prevent the low wingtip from slicing into ground when banking close to terrain
    const wingClear = Math.min(this.pos.y - leftSurf, this.pos.y - rightSurf);
    this.maxRollAir = lerp(0.16, 1.12, smoothstep(2.8, 12.5, wingClear));
    this.minBodyPitchAir = minPitchForHead;
    this.maxBodyPitchAir = maxPitchForTail;
    this.groundClearance = Math.max(0, Math.min(alt, this.pos.y - headSurf));

    // Pitch attitude: never forces a climb, only levels smoothly so the head & jaw clear the grass/water
    let pitchT = updown * (0.16 + 0.4 * fast);
    pitchT = lerp(pitchT, -0.92 + updown * 0.42, tuck);
    pitchT += assistPitch; // bounded by the head-clearance clamp, so no tail dig-in
    pitchT = clamp(pitchT, minPitchForHead, maxPitchForTail);
    if (landing) pitchT = 0;
    this.pitchS.to(pitchT, 12, dt);
    this.pitchS.v = clamp(this.pitchS.v, -1.8, 1.8);
    this.pathPitch += (this.pitchS.x - this.pathPitch) * ease(11, dt);
    if (!landing && !taking) {
      if (this.pathPitch < minPitchForHead) this.pathPitch = lerp(this.pathPitch, minPitchForHead, ease(16, dt));
      if (this.pathPitch > maxPitchForTail) this.pathPitch = lerp(this.pathPitch, maxPitchForTail, ease(12, dt));
    }

    // speed: thrust, drag, and gravity traded along the flight path
    const v = this.speed;
    const slope = Math.sin(this.pathPitch);
    let a: number;
    if (landing) a = clamp((approach - v) * 2.6, -55, 20);
    else {
      // climbing out of a dive must NOT kill momentum: gravity only nibbles at it
      a = -slope * (slope < 0 ? 15 : 5.5) * smoothstep(3, 20, v);
      if (dive) a += (17 + 14 * Math.max(0, -slope)) * Math.max(0, 1 - (v / (this.sprintSpeed * 1.58)) ** 2);
      else if (c.forward) {
        const top = c.sprint ? this.sprintSpeed : this.cruiseSpeed;
        a += v < top ? 26 * (1 - v / top) * (0.72 + stroke * 0.56) + 1.2 : -(v - top) * 0.17;
      } else a -= v * lerp(0.34, 0.085, smoothstep(this.cruiseSpeed, this.sprintSpeed * 1.7, v)) + Math.min(1.3, v * 0.6);
      if (c.sprint && !dive) a += Math.max(0, this.sprintSpeed - v) * 0.35;
      a -= Math.abs(this.yawRateS.x) * v * 0.035;
      if (taking) a += Math.max(0, 12 - v) * 0.9;
    }
    this.accelS.to(a, 7, dt);
    this.speed += this.accelS.x * dt;
    if (this.speed < 0) {
      this.speed = 0;
      if (this.accelS.x < 0) this.accelS.x = this.accelS.v = 0;
    }

    // lift: direct vertical movement, dominant when slow
    let liftT = updown * 12.5 * (1 - 0.7 * smoothstep(12, 48, this.speed)) * (1 - tuck);
    if (taking) liftT += 16 * (1 - smoothstep(this.prep + 0.45, this.prep + 1.3, this.timer));
    if (landing) {
      const dist = this.settled ? 0 : Math.hypot(this.spot.x - this.pos.x, this.spot.y - this.pos.z);
      const over = alt - landHeight - Math.min(dist * 0.22, 30);
      liftT = clamp(-over * 1.3, -68, 18);
      if (this.settled || dist < 6) liftT = Math.min(liftT, -1.3);
    }
    // gentle vertical sympathy with a dodge so a graze becomes a clean miss (never in a dive)
    if (!landing && !taking) liftT += clamp(Math.abs(assist) * 5 * (1 - tuck * 0.6), 0, 2.4);
    this.liftS.to(liftT, taking ? 6.5 : 4, dt);

    let vy = this.speed * slope + this.liftS.x;
    if (!landing && !taking && this.pos.y < skimFloor + 2.6) {
      vy = Math.max(vy, -(this.pos.y - skimFloor) * 7.0);
    }
    if (landing) vy = Math.max(vy, -(alt - landHeight) * 5.2);
    // thermal columns under the floating isles carry riders up to them
    if (!landing) vy += updraftLiftAt(this.pos.x, this.pos.y, this.pos.z);
    if (this.pos.y > 1050) vy = Math.min(vy, (1100 - this.pos.y) * 0.5);

    const cp = Math.cos(this.pathPitch) * this.speed;
    const nx = this.pos.x + Math.sin(this.pathYaw) * cp * dt;
    const nz = this.pos.z + Math.cos(this.pathYaw) * cp * dt;
    const nextSurface = surfAt(nx, nz);
    const wall = nextSurface - this.pos.y;
    if (wall > 3.5) {
      if (wall < 15) {
        // climbable slope: keep moving and let the ground clamp carry us up it
        this.pos.x = nx;
        this.pos.z = nz;
        this.speed *= Math.exp(-1.4 * dt);
      } else {
        // near-vertical wall: SLIDE along it so the turn is never cancelled
        const gx = (heightAt(nx + 2, this.pos.z) - heightAt(nx - 2, this.pos.z)) / 4;
        const gz = (heightAt(nx, this.pos.z + 2) - heightAt(nx, this.pos.z - 2)) / 4;
        const gl = Math.hypot(gx, gz) || 1;
        const vx = nx - this.pos.x;
        const vz = nz - this.pos.z;
        const into = (vx * gx + vz * gz) / gl;
        if (into > 0) {
          this.pos.x += vx - (gx / gl) * into;
          this.pos.z += vz - (gz / gl) * into;
        } else {
          this.pos.x = nx;
          this.pos.z = nz;
        }
        this.speed *= Math.exp(-2.2 * dt);
      }
      if (this.liftS.x < 0) this.liftS.x = 0;
    } else {
      this.pos.x = nx;
      this.pos.z = nz;
    }
    const y0 = this.pos.y;
    this.pos.y += vy * dt;
    const islAt2 = islandGroundAt(this.pos.x, this.pos.z);
    const ground2 = Math.max(heightAt(this.pos.x, this.pos.z), islAt2 > -Infinity && this.pos.y >= islAt2 - 8 ? islAt2 : -Infinity);
    const surf2 = Math.max(ground2, 0);
    const headSurf2 = surfAt(this.pos.x + sy * 9.5, this.pos.z + cy * 9.5);
    // Guarantee BOTH belly and head remain above terrain/water
    const headFloor = headSurf2 + 2.45 - 9.5 * Math.sin(Math.max(this.bodyPitchS.x, minPitchForHead));
    const low = landing || taking
      ? surf2 + (ground2 < -0.5 ? FLOAT_Y : STAND)
      : Math.max(surf2 + (ground2 < 0.2 ? 2.55 : 2.95), headFloor);
    if (this.pos.y < low) {
      this.pos.y = low;
      if (this.liftS.x < 0) this.liftS.x *= 0.35;
      if (this.liftS.v < 0) this.liftS.v = 0;
    }
    this.vel.set(Math.sin(this.pathYaw) * cp, (this.pos.y - y0) / dt, Math.cos(this.pathYaw) * cp);

    if (landing && this.pos.y <= surf2 + (ground2 < -0.5 ? FLOAT_Y : STAND) + 0.14) {
      if (ground2 < -0.5) this.touchWater(vy);
      else this.touchDown(vy);
    }
    // never clip through a floating isle's rock cone from underneath
    const conePush = islandConePush(this.pos.x, this.pos.y, this.pos.z);
    if (conePush) {
      this.pos.x = conePush.x;
      this.pos.z = conePush.z;
      this.speed *= Math.exp(-1.8 * dt);
    }

    // animation drivers
    const near = 1 - smoothstep(4, 17, alt - landHeight);
    this.feetDown = (landing && !overWater) || (taking && !this.takeoffFromWater && this.timer < this.prep + 0.5);
    this.gearS.to(landing ? near : taking ? 1 - smoothstep(this.prep + 0.3, this.prep + 1, this.timer) : 0, 5, dt);
    this.flareS.to(landing ? 1 - smoothstep(5, 34, alt - landHeight) : 0, 4, dt);
    this.swimS.to(taking && this.takeoffFromWater ? 1 - smoothstep(this.prep, this.prep + 0.5, this.timer) : 0, 6, dt);
    this.crouchS.to(taking ? -0.35 * (1 - smoothstep(this.prep + 0.2, this.prep + 0.6, this.timer)) : 0, 11, dt, 0.8);
    this.climbing = 0;

    const hover = 1 - smoothstep(6, 40, this.speed);
    const rising = clamp((vy + 1) / 16, 0, 1);
    const push = c.forward && !dive ? 0.3 + 0.75 * (1 - clamp(this.speed / this.cruiseSpeed, 0, 1)) : 0;
    let effort = Math.max(0.68 * hover, 0.98 * rising, push) + (updown > 0 ? updown * 0.22 : updown * 0.3 * hover);
    if (taking) effort = 1.2;
    if (landing) effort = lerp(0.35, 0.95, this.flareS.x);
    this.effortS.to(clamp(effort, 0.04, 1.2) * (1 - tuck * 0.96), taking ? 9 : 3.4, dt);
  }

  private touchDown(vy: number) {
    this.state = "ground";
    this.crouchS.v += clamp(-vy, 1, 5) * 4.6; // the legs take the weight, then push back up
    this.liftS.x = this.liftS.v = 0;
    this.footing.x = this.pos.y;
    this.footing.v = clamp(this.vel.y, -4, 4);
    this.gPitchS.x = this.gRollS.x = 0;
    this.gPitchS.v = this.gRollS.v = 0;
  }

  private touchWater(vy: number) {
    this.state = "swim";
    this.liftS.x = this.liftS.v = 0;
    this.footing.x = this.pos.y;
    this.footing.v = clamp(vy * 0.55, -7, 0); // dip gently into water then buoy right back up
    this.gPitchS.x = this.gRollS.x = 0;
    this.gPitchS.v = this.gRollS.v = 0;
  }

  // ---------------------------------------------------------- on the ground (with climbing!)

  private stepGround(dt: number, c: Controls, preparing = false) {
    const steer = this.steerS.to(c.turn, 28, dt);
    this.climbS.to(0, 18, dt);
    this.diveS.to(0, 6, dt);
    this.pitchS.to(0, 8, dt);
    this.pathPitch += (0 - this.pathPitch) * ease(8, dt);

    const absV = Math.abs(this.speed);
    const rate = lerp(1.55, 1.05, smoothstep(0, RUN, absV));
    this.yawRateS.to(steer * rate, 15, dt);
    this.yaw += this.yawRateS.x * dt;
    this.pathYaw += (this.yaw - this.pathYaw) * ease(10, dt);

    const sx = Math.sin(this.pathYaw);
    const sz = Math.cos(this.pathYaw);

    // standing on a floating isle: its flat top is the ground (probes too)
    const islHere = islandGroundAt(this.pos.x, this.pos.z);
    const onIsl = islHere > -Infinity && this.pos.y >= islHere - 2 && this.pos.y <= islHere + 16;
    const gAt = (x: number, z: number) => (onIsl ? islHere : heightAt(x, z));
    // Measure slope ahead so the mount can climb steep hills & canyon walls smoothly
    const hf0 = gAt(this.pos.x + sx * 4.5, this.pos.z + sz * 4.5);
    const hb0 = gAt(this.pos.x - sx * 4.5, this.pos.z - sz * 4.5);
    const rawSlope = Math.atan2(hf0 - hb0, 9);
    const moveDir = c.pitch < 0 ? -1 : 1;
    const uphill = Math.max(0, rawSlope * moveDir);
    // Natural physical climb pace: slower on steep vertical rock faces, steady with claws digging in
    const slopeScale = 1 / (1 + uphill * 1.15);

    // W walks forward, S walks backwards, Shift runs / climbs fast
    const baseDrive = c.pitch > 0 ? (c.sprint ? RUN : WALK) : c.pitch < 0 ? -WALK * 0.62 : preparing ? this.speed : 0;
    const target = baseDrive * slopeScale;
    const a = target > this.speed ? Math.min((target - this.speed) * 2.2, 13) : (target - this.speed) * 2.4;
    this.accelS.to(a, 8, dt);
    this.speed = clamp(this.speed + this.accelS.x * dt, -WALK, RUN * 1.35);

    // Advance along the slope tangent so horizontal motion matches true climb speed
    const cosSlope = Math.max(0.42, Math.cos(clamp(rawSlope, -1.12, 1.12)));
    this.pos.x += sx * this.speed * cosSlope * dt;
    this.pos.z += sz * this.speed * cosSlope * dt;

    const hNow = gAt(this.pos.x, this.pos.z);
    // Wade smoothly into deep water -> switch seamlessly to duck-style swimming!
    if (!preparing && hNow < -0.65) {
      this.state = "swim";
      this.footing.x = this.pos.y;
      this.footing.v = clamp(this.vel.y, -4, 4);
      return;
    }

    const hf = gAt(this.pos.x + sx * 4.5, this.pos.z + sz * 4.5);
    const hb = gAt(this.pos.x - sx * 4.5, this.pos.z - sz * 4.5);
    const hl = gAt(this.pos.x + sz * 2.5, this.pos.z - sx * 2.5);
    const hr = gAt(this.pos.x - sz * 2.5, this.pos.z + sx * 2.5);
    const slopePitch = clamp(Math.atan2(hf - hb, 9), -1.12, 1.12);
    const slopeRoll = clamp(Math.atan2(hl - hr, 5), -0.52, 0.52);
    this.groundPitch = this.gPitchS.to(slopePitch, 7.5, dt);
    this.groundRoll = this.gRollS.to(slopeRoll, 7.5, dt);
    this.climbing = smoothstep(0.28, 0.68, Math.abs(this.groundPitch)) * smoothstep(0.2, 2.5, Math.abs(this.speed));

    const y0 = this.pos.y;
    const standOffset = STAND * Math.max(0.68, Math.cos(this.groundPitch)) + Math.abs(Math.sin(this.groundPitch)) * 0.95;
    const want = Math.max(hNow, (hNow + hf + hb) / 3) + standOffset;
    if (this.pos.y - want > 9.5 && !preparing && hNow > 0.2) {
      // sprinted off a sheer cliff edge -> transition cleanly into flight
      this.state = "air";
      this.feetDown = false;
      this.liftS.x = this.footing.v;
      this.liftS.v = 0;
      return;
    }
    this.footing.x = this.pos.y;
    this.pos.y = Math.max(this.footing.to(want, 14, dt), hNow + standOffset - 0.65);
    if (preparing) this.liftS.x = this.footing.v;
    this.vel.set(sx * this.speed * cosSlope, (this.pos.y - y0) / dt, sz * this.speed * cosSlope);
    this.groundClearance = Math.max(0, this.pos.y - hNow);

    this.feetDown = true;
    this.gearS.to(1, 6, dt);
    this.flareS.to(0, 3, dt);
    this.swimS.to(0, 6, dt);
    this.crouchS.to(preparing ? 1 : this.climbing * 0.22, preparing ? 9 : 8, dt, preparing ? 1 : 0.65);
    this.effortS.to(preparing ? 1.15 : 0, preparing ? 10 : 4.5, dt);
  }

  // --------------------------------------------------- floating & swimming on water (duck-style!)

  private stepSwim(dt: number, c: Controls, preparing = false) {
    this.swimTime += dt;
    const steer = this.steerS.to(c.turn, 24, dt);
    this.climbS.to(0, 14, dt);
    this.diveS.to(0, 5, dt);
    this.pitchS.to(0, 6, dt);
    this.pathPitch += (0 - this.pathPitch) * ease(6, dt);
    this.climbing = 0;

    const absV = Math.abs(this.speed);
    const rate = lerp(1.4, 0.95, smoothstep(0, SWIM_SPRINT, absV));
    this.yawRateS.to(steer * rate, 14, dt);
    this.yaw += this.yawRateS.x * dt;
    this.pathYaw += (this.yaw - this.pathYaw) * ease(8, dt);

    const sx = Math.sin(this.pathYaw);
    const sz = Math.cos(this.pathYaw);

    // W paddles forward, Shift sprint-paddles, S paddles backward; natural water drag on release
    const target = c.pitch > 0 ? (c.sprint ? SWIM_SPRINT : SWIM) : c.pitch < 0 ? -5.5 : preparing ? this.speed : 0;
    const a = target > this.speed ? Math.min((target - this.speed) * 1.7, 9.5) : (target - this.speed) * 1.45;
    this.accelS.to(a, 6.5, dt);
    this.speed = clamp(this.speed + this.accelS.x * dt, -6.5, SWIM_SPRINT * 1.15);
    this.pos.x += sx * this.speed * dt;
    this.pos.z += sz * this.speed * dt;

    const hNow = heightAt(this.pos.x, this.pos.z);
    // Swim ashore -> wade seamlessly back onto dry land!
    if (!preparing && hNow > -0.5) {
      this.state = "ground";
      this.footing.x = this.pos.y;
      this.footing.v = clamp(this.vel.y, -2, 3);
      return;
    }

    const y0 = this.pos.y;
    const bob = Math.sin(this.swimTime * 2.3) * 0.14 + Math.cos(this.swimTime * 1.55) * 0.08 + smoothstep(2, SWIM_SPRINT, absV) * 0.16;
    const wantY = FLOAT_Y + bob - (preparing ? 0.35 : 0);
    this.footing.x = this.pos.y;
    this.pos.y = this.footing.to(wantY, 6.5, dt, 0.72);
    if (preparing) this.liftS.x = this.footing.v;
    this.vel.set(sx * this.speed, (this.pos.y - y0) / dt, sz * this.speed);
    this.groundClearance = Math.max(0, this.pos.y);

    // Subtle buoyant pitch & roll rock on the water
    this.groundPitch = this.gPitchS.to(0.06 + Math.sin(this.swimTime * 1.9) * 0.03 + clamp(this.accelS.x * 0.008, -0.08, 0.12), 5, dt);
    this.groundRoll = this.gRollS.to(Math.cos(this.swimTime * 1.5) * 0.035 - this.yawRateS.x * 0.14, 5, dt);

    this.feetDown = false;
    this.gearS.to(0.75, 5, dt);
    this.flareS.to(0, 3, dt);
    this.swimS.to(1, 7, dt);
    this.crouchS.to(preparing ? 0.75 : 0, 8, dt, 0.75);
    this.effortS.to(preparing ? 1.15 : 0, preparing ? 10 : 4.5, dt);
  }

  // ------------------------------------------------------------- attitude

  private stepBody(dt: number, c: Controls) {
    const onSurface = this.state === "ground" || this.state === "swim" || this.launchIn >= 0;
    const g = 21;
    let rollT: number;
    let pitchT: number;
    if (onSurface) {
      rollT = this.groundRoll - this.yawRateS.x * this.speed * 0.011;
      pitchT = this.groundPitch * 0.94 + (this.launchIn >= 0 ? 0.12 : 0);
    } else {
      // coordinated bank, smoothly bounded near the ground so wingtips never clip terrain
      const lead = lerp(this.yawRateS.x, this.steerS.x * 0.95, 0.45);
      rollT = -clamp(Math.atan((lead * this.speed) / g) * 0.8 + lead * 0.2, -this.maxRollAir, this.maxRollAir);
      const slow = 1 - smoothstep(5, 38, this.speed);
      pitchT = this.pitchS.x * 0.92 + slow * 0.14 - clamp(this.accelS.x, -16, 16) * 0.009 * (1 - this.diveS.x);
      pitchT += this.flareS.x * 0.26 + (this.state === "takeoff" ? 0.24 : 0);
      if (this.state === "landing") pitchT += clamp(this.liftS.x * 0.012, -0.3, 0) * (1 - this.flareS.x);
      if (c.pitch && !this.diveS.x) pitchT += c.pitch * 0.02;
      // Enforce anatomical pitch bounds so the head/jaw & tail stay cleanly above terrain
      pitchT = clamp(pitchT, this.minBodyPitchAir, this.maxBodyPitchAir);
    }
    this.rollS.to(rollT, 8.5, dt, 0.9);
    this.bodyPitchS.to(pitchT, 9, dt, 0.88);
    this.steer = this.steerS.x;
    this.dive = clamp(this.diveS.x, 0, 1);
    this.effort = this.effortS.x;
    this.gear = clamp(this.gearS.x, 0, 1);
    this.flare = clamp(this.flareS.x, 0, 1);
    this.swim = clamp(this.swimS.x, 0, 1);
    this.crouch = clamp(this.crouchS.x, -0.6, 1.3);
    if (this.state !== "takeoff") this.launchIn = -1;
  }
}

// ------------------------------------------------------------------ camera

export class ChaseCamera {
  private yaw = new Spring(SPAWN.yaw);
  private pitch = new Spring();
  private dist = new Spring(34);
  private height = new Spring(10);
  private roll = new Spring();
  private fov = new Spring(54);
  private lift = new Spring();
  private surge = new Spring();
  private heave = new Spring();
  private lookY = new Spring(3);
  private pos = new THREE.Vector3();
  private at = new THREE.Vector3();
  private view = new THREE.Vector3();

  snap(yaw: number) {
    this.yaw.x = yaw;
    this.yaw.v = this.pitch.x = this.pitch.v = this.lift.x = this.lift.v = this.surge.x = this.heave.x = 0;
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera, f: Flight, input: Input, title: boolean) {
    const speedK = smoothstep(25, 130, Math.abs(f.speed));
    const ground = f.onSurface;
    if (title) {
      this.yaw.to(f.yaw + 0.62 + Math.sin(time * 0.11) * 0.32, 2, dt);
      this.pitch.to(-0.04, 2, dt);
      this.dist.to(37, 2, dt);
      this.height.to(9, 2, dt);
    } else {
      input.settle(dt, Math.abs(f.speed) > 5);
      // follows the body a beat late, so turns and dives are seen from outside
      this.yaw.to(f.yaw, 8, dt);
      this.pitch.to(ground ? f.groundPitch * 0.45 : f.pitch * 0.72, 6, dt);
      this.dist.to(((ground ? 28 : 34) + speedK * 6) * input.zoom, 3, dt);
      this.height.to((ground ? 8.2 : 10.8 - speedK * 2) * (0.4 + input.zoom * 0.6), 2.6, dt);
    }
    // the dragon pulls ahead under acceleration and rises/sinks in frame
    this.surge.to(clamp(f.accel * 0.16, -3, 5), 3.2, dt);
    this.heave.to(clamp(f.vel.y * 0.07, -3.2, 2.4), 3.4, dt);

    const yaw = this.yaw.x + (title ? 0 : input.orbitYaw);
    const pitch = clamp(this.pitch.x + (title ? 0 : input.orbitPitch), -1.25, 1.1);
    const dist = this.dist.x + this.surge.x;
    const cp = Math.cos(pitch);
    this.pos.set(
      f.pos.x - Math.sin(yaw) * cp * dist,
      f.pos.y - Math.sin(pitch) * dist + this.height.x - this.heave.x,
      f.pos.z - Math.cos(yaw) * cp * dist,
    );
    const floor = Math.max(heightAt(this.pos.x, this.pos.z), 0) + 2.1;
    const need = Math.max(0, floor - this.pos.y);
    this.lift.to(need, need > this.lift.x ? 14 : 3, dt);
    this.pos.y = Math.max(this.pos.y + this.lift.x, floor - 1.1);
    camera.position.copy(this.pos);

    const free = title ? 0 : smoothstep(0.35, 1.1, Math.abs(input.orbitYaw));
    const reach = 13 * (1 - free);
    const lookYaw = title ? f.yaw + 0.25 : this.yaw.x;
    this.lookY.to(3.2 + Math.sin(f.pitch) * 8 * (1 - free), 4, dt);
    this.at.set(f.pos.x + Math.sin(lookYaw) * reach, f.pos.y + this.lookY.x, f.pos.z + Math.cos(lookYaw) * reach);

    this.view.copy(this.at).sub(this.pos).normalize();
    this.roll.to(ground ? 0 : f.roll * 0.4 * (1 - free), 4, dt);
    camera.up.set(0, 1, 0).applyAxisAngle(this.view, this.roll.x);
    camera.lookAt(this.at);

    const fov = this.fov.to(title ? 54 : 58 + speedK * 19, 2.6, dt);
    if (Math.abs(camera.fov - fov) > 0.005) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}
