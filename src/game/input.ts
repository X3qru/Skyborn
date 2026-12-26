// Keyboard, mouse-look, touch and gamepad input.
//
// Robustness notes:
//  - Keys are tracked by every identifier an event provides (e.code plus a logical
//    e.key fallback), so non-QWERTY layouts and odd browser events still register.
//  - Each press gets a sequence number. When two opposing directions are held at
//    once (ghosted keyboards, missed key-ups, lost touch capture), the direction
//    that was pressed MOST RECENTLY wins instead of cancelling out to zero, so
//    pressing Left while Up is held always turns Left.
//  - Turn also accepts Q / E and , / . so keyboards with ghosted WASD combos can
//    still climb + turn without changing the primary A/D and arrow controls.
export interface Controls {
  pitch: number; // +1 = pull up / climb, -1 = dive
  turn: number; // +1 = left, -1 = right
  forward: boolean;
  /** Left Shift: sprint. In the air it dives only while looking down. */
  sprint: boolean;
  /** Smoothed camera pitch: negative when looking down. */
  lookPitch: number;
}

export type VirtualKey = "up" | "down" | "left" | "right" | "forward" | "sprint";

const BLOCK = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
]);

/** Every physical/logical key that maps to each direction. Order does not matter. */
const UP_KEYS = ["KeyW", "ArrowUp"];
const DOWN_KEYS = ["KeyS", "ArrowDown"];
const LEFT_KEYS = ["KeyA", "ArrowLeft", "KeyQ", "Comma"];
const RIGHT_KEYS = ["KeyD", "ArrowRight", "KeyE", "Period"];

const VIRTUAL_LEFT = ["left"] as const;
const VIRTUAL_RIGHT = ["right"] as const;
const VIRTUAL_UP = ["up"] as const;
const VIRTUAL_DOWN = ["down"] as const;

/** All canonical ids an event refers to (physical code + logical key fallback). */
function eventIds(e: KeyboardEvent): string[] {
  const out = new Set<string>();
  if (e.code) out.add(e.code);
  const k = (e.key || "").toLowerCase();
  if (k === "w") out.add("KeyW");
  else if (k === "s") out.add("KeyS");
  else if (k === "a") out.add("KeyA");
  else if (k === "d") out.add("KeyD");
  else if (k === "q") out.add("KeyQ");
  else if (k === "e") out.add("KeyE");
  else if (k === "," || k === "<") out.add("Comma");
  else if (k === "." || k === ">") out.add("Period");
  else if (k === "arrowup") out.add("ArrowUp");
  else if (k === "arrowdown") out.add("ArrowDown");
  else if (k === "arrowleft") out.add("ArrowLeft");
  else if (k === "arrowright") out.add("ArrowRight");
  else if (k === " " || k === "spacebar") out.add("Space");
  else if (k === "control" && !e.code) {
    out.add("ControlLeft");
    out.add("ControlRight");
  }
  if (k === "shift" && !e.code) {
    out.add("ShiftLeft");
    out.add("ShiftRight");
  }
  return [...out];
}

export class Input {
  private held = new Map<string, number>();
  private virtual = new Map<VirtualKey, number>();
  private virtualAxis = { steer: 0, climb: 0 };
  private seq = 0;
  orbitYaw = 0;
  orbitPitch = 0;
  zoom = 1;
  private idle = 0;
  private lookX = 0;
  private lookY = 0;
  /** Live touch/pen pointers on the canvas, for drag-to-look and pinch zoom. */
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private landQueued = false;
  private spaceAt = -1;
  private takeoffQueued = false;
  /** When true, moving the mouse steers left/right & climbs/descends toward where you look. */
  mouseSteer = false;
  enabled = false;

  constructor(private element: HTMLElement) {
    window.addEventListener("keydown", this.onDown, { capture: true });
    window.addEventListener("keyup", this.onUp, { capture: true });
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibility);
    element.addEventListener("pointerdown", this.onPointerDown);
    element.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
    element.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private onDown = (e: KeyboardEvent) => {
    const ids = eventIds(e);
    for (const id of ids) {
      if (this.enabled && (BLOCK.has(id) || e.ctrlKey || id === "ControlLeft" || id === "ControlRight")) e.preventDefault();
      if (!this.held.has(id)) this.held.set(id, ++this.seq);
    }
    const isP = ids.includes("KeyP") || (e.key || "").toLowerCase() === "p";
    if (isP && !e.repeat) this.queueLanding();
    const isFwd = ids.includes("Space") || ids.includes("ControlLeft") || ids.includes("ControlRight");
    if (isFwd && !e.repeat) this.pressSpace();
  };

  private onUp = (e: KeyboardEvent) => {
    for (const id of eventIds(e)) this.held.delete(id);
  };

  private clearAll() {
    this.held.clear();
    this.virtual.clear();
    this.pointers.clear();
    this.pinchDist = 0;
  }

  private onBlur = () => this.clearAll();
  private onVisibility = () => {
    if (document.hidden) this.clearAll();
  };

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") {
      this.capture();
      return;
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  private onPointerMove = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerType !== "mouse") {
      // Touch/pen drag orbits the camera (same handedness as mouse-look:
      // drag right = look right). Two fingers pinch to zoom.
      const pt = this.pointers.get(e.pointerId);
      if (!pt) return;
      const dx = e.clientX - pt.x;
      const dy = e.clientY - pt.y;
      pt.x = e.clientX;
      pt.y = e.clientY;
      this.idle = 0;
      if (this.pointers.size === 1) {
        this.lookX -= dx * 0.0042;
        this.lookY -= dy * 0.0038;
      } else if (this.pointers.size === 2 && this.pinchDist > 0) {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist > 0) this.zoom = Math.max(0.6, Math.min(1.9, this.zoom * (this.pinchDist / dist)));
        this.pinchDist = dist;
      }
      return;
    }
    // while the lock is engaging some browsers report one huge jump
    const lim = (v: number) => Math.max(-120, Math.min(120, v));
    this.lookX -= lim(e.movementX) * 0.0014;
    this.lookY -= lim(e.movementY) * 0.0012;
    this.idle = 0;
  };
  private onPointerUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchDist = 0;
    // Touch pads release themselves (per-button up/cancel/lost-capture), so a
    // lifted look-drag finger must not cancel a still-held FLY pad. Mouse
    // release still clears pads as a stuck-key safety net.
    if (e.pointerType !== "mouse") return;
    for (const k of [...this.virtual.keys()]) this.virtual.delete(k);
  };

  /** Clear every held key; called on pause/resume so nothing carries over. */
  reset() {
    this.clearAll();
  }

  clearVirtual() {
    this.virtual.clear();
  }

  /** Hide the cursor so the mouse can look around without hitting the screen edge. */
  capture() {
    if (!this.enabled || document.pointerLockElement || !this.element.requestPointerLock) return;
    // may be refused right after Esc; looking still works, and a click retries
    const r = this.element.requestPointerLock() as unknown as Promise<void> | undefined;
    r?.catch?.(() => undefined);
  }

  release() {
    if (document.pointerLockElement === this.element) document.exitPointerLock();
  }

  /** When mouse steering is active, subtract the mount's turn so the camera holds your aimed world heading. */
  applyMountTurn(dYaw: number) {
    if (!this.mouseSteer || !dYaw) return;
    this.lookX -= dYaw;
    this.orbitYaw -= dYaw;
  }

  /** Smooth the look, and drift back behind the mount once the mouse rests (in keyboard mode). */
  settle(dt: number, moving: boolean) {
    this.idle += dt;
    if (!this.mouseSteer && this.idle > 1.6 && moving) {
      const k = Math.exp(-1.5 * Math.min(1, (this.idle - 1.6) / 1.2) * dt);
      const turns = Math.round(this.lookX / (Math.PI * 2)) * Math.PI * 2;
      this.orbitYaw -= turns;
      this.lookX = (this.lookX - turns) * k;
      this.lookY *= k;
    }
    // Wrap lookX nicely so long mouse turns never accumulate large angles
    const turns = Math.round(this.lookX / (Math.PI * 2)) * Math.PI * 2;
    if (turns !== 0) {
      this.lookX -= turns;
      this.orbitYaw -= turns;
    }
    this.lookY = Math.max(-0.85, Math.min(this.mouseSteer ? 0.72 : 0.6, this.lookY));
    const e = 1 - Math.exp(-16 * dt);
    this.orbitYaw += (this.lookX - this.orbitYaw) * e;
    this.orbitPitch += (this.lookY - this.orbitPitch) * e;
  }

  queueLanding() {
    if (this.enabled) this.landQueued = true;
  }

  /** Two quick taps of Space: take off again from the ground or water. */
  private pressSpace() {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.spaceAt < 360) {
      this.takeoffQueued = true;
      this.spaceAt = -1;
    } else this.spaceAt = now;
  }

  /** True once per double-tap of Space. */
  takeTakeoff() {
    const q = this.takeoffQueued;
    this.takeoffQueued = false;
    return q;
  }

  /** True once per press of P. */
  takeLanding() {
    const q = this.landQueued;
    this.landQueued = false;
    return q;
  }
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = Math.max(0.6, Math.min(1.9, this.zoom * Math.exp(e.deltaY * 0.0009)));
  };

  setVirtual(key: VirtualKey, down: boolean) {
    if (down) {
      if (!this.virtual.has(key) && key === "forward") this.pressSpace();
      if (!this.virtual.has(key)) this.virtual.set(key, ++this.seq);
    } else this.virtual.delete(key);
  }

  /** Analog stick axes from the touch joystick (steer: + = left, climb: + = up). */
  setVirtualAxis(steer: number, climb: number) {
    const clamp = (v: number) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
    this.virtualAxis.steer = clamp(steer);
    this.virtualAxis.climb = clamp(climb);
  }

  /** Latest press sequence among any of the given physical keys and virtual pads. */
  private latest(keys: string[], pads: readonly string[]): number {
    let best = -1;
    for (const c of keys) {
      const v = this.held.get(c);
      if (v !== undefined && v > best) best = v;
    }
    for (const p of pads) {
      const v = this.virtual.get(p as VirtualKey);
      if (v !== undefined && v > best) best = v;
    }
    return best;
  }

  read(invertPitch: boolean): Controls {
    const has = (...codes: string[]) => codes.some((c) => this.held.has(c));
    // Most-recently-pressed direction wins, so a ghosted/stuck opposing key can
    // never cancel a fresh turn or climb input.
    const upT = this.latest(UP_KEYS, VIRTUAL_UP);
    const downT = this.latest(DOWN_KEYS, VIRTUAL_DOWN);
    const leftT = this.latest(LEFT_KEYS, VIRTUAL_LEFT);
    const rightT = this.latest(RIGHT_KEYS, VIRTUAL_RIGHT);

    let pitch = upT > downT ? 1 : downT > upT ? -1 : 0;
    let turn = leftT > rightT ? 1 : rightT > leftT ? -1 : 0;
    let forward = has("ControlLeft", "ControlRight", "Space") || this.virtual.has("forward");
    let sprint = has("ShiftLeft", "ShiftRight") || this.virtual.has("sprint");

    // Touch joystick fills in when no digital key is held.
    if (turn === 0 && this.virtualAxis.steer !== 0) turn = this.virtualAxis.steer;
    if (pitch === 0 && this.virtualAxis.climb !== 0) pitch = this.virtualAxis.climb;

    // Mouse Flight Controls: steer smoothly toward where the mouse aims (keyboard keys still override when pressed)
    if (this.mouseSteer && this.enabled) {
      const dead = (x: number, d: number) => (Math.abs(x) < d ? 0 : x - Math.sign(x) * d);
      if (turn === 0) {
        const yawErr = Math.atan2(Math.sin(this.orbitYaw), Math.cos(this.orbitYaw));
        const steer = dead(yawErr, 0.03) * 1.7;
        if (steer !== 0) turn = Math.max(-1, Math.min(1, steer));
      }
      if (pitch === 0) {
        const upErr = dead(this.orbitPitch, 0.05) * 1.6;
        if (upErr !== 0) pitch = Math.max(-1, Math.min(1, upErr));
      }
    }

    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const dz = (x: number) => (Math.abs(x) < 0.2 ? 0 : x);
      if (turn === 0) {
        const gx = -dz(p.axes[0] ?? 0);
        if (gx !== 0) turn = gx;
      }
      if (pitch === 0) {
        const gy = -dz(p.axes[1] ?? 0);
        if (gy !== 0) pitch = gy;
      }
      forward = forward || !!p.buttons[0]?.pressed;
      sprint = sprint || !!p.buttons[7]?.pressed || !!p.buttons[5]?.pressed;
    }
    if (invertPitch) pitch = -pitch;
    return { pitch, turn, forward, sprint, lookPitch: this.orbitPitch };
  }

  /** Diagnostics: which direction keys are currently registered. */
  debugState() {
    return {
      held: [...this.held.keys()],
      virtual: [...this.virtual.keys()],
      axis: { ...this.virtualAxis },
      ctrl: this.read(false),
    };
  }

  dispose() {
    window.removeEventListener("keydown", this.onDown, { capture: true });
    window.removeEventListener("keyup", this.onUp, { capture: true });
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.element.removeEventListener("pointerdown", this.onPointerDown);
    this.element.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
    this.release();
    this.element.removeEventListener("wheel", this.onWheel);
  }
}
