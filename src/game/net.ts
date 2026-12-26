// Multiplayer relay client.
//
// The island is procedural and identical on every client, so only rider
// state travels over the wire: each client sends its flight snapshot ~12x/s
// to a tiny relay (see server/worker.ts — a free Cloudflare Worker + Durable
// Object) and the relay fans it out to everyone else. The Game animates
// remote riders locally from those snapshots (with 150 ms interpolation).
//
// Fail-safe: if no relay URL is configured, or the relay is unreachable,
// the game simply runs single-player exactly as before.

import type { FlightSnapshot } from "./flight";
import type { Species } from "./dragon";

/** Production relay URL — set after deploying server/ (see server/README.md). */
const MP_PROD_URL = "wss://skyborn-multiplayer.x3qru-lol.workers.dev/ws";

export function mpUrl(): string {
  try {
    const q = new URLSearchParams(location.search).get("mp");
    if (q) return q;
    const stored = localStorage.getItem("skyborne_mp_url");
    if (stored) return stored;
  } catch {
    /* storage unavailable — fall through */
  }
  // Inside the Android app (Capacitor) the origin is https://localhost —
  // always use the production relay there, never the dev one.
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return MP_PROD_URL;
  const h = location.hostname;
  if (h === "localhost" || h === "127.0.0.1") return "ws://localhost:8787/ws";
  return MP_PROD_URL;
}

export interface NetEvents {
  onJoin(id: string, name: string, species: Species): void;
  onLeave(id: string): void;
  onLook(id: string, species: Species): void;
  onPose(id: string, snap: FlightSnapshot): void;
  onOpen(): void;
  onClose(): void;
  /** Server accepted our name (we are in the sky). */
  onNameOk?(name: string): void;
  /** Server refused our name (already taken by another rider). */
  onNameTaken?(): void;
  /** Another rider's name changed (re-hello with a new final name). */
  onRename?(id: string, name: string): void;
}

const NUM_KEYS = [
  "x", "y", "z", "vy", "yaw", "pathYaw", "pathPitch", "speed",
  "steer", "dive", "effort", "gear", "flare", "crouch", "swim", "climbing",
  "groundClearance", "launchIn", "feetDown", "groundPitch", "groundRoll",
  "yawRate", "roll", "rollRate", "bodyPitch", "accel", "diveK",
] as const;

type SnapKey = (typeof NUM_KEYS)[number];

function encodeSnap(s: FlightSnapshot): (number | string)[] {
  const out: (number | string)[] = NUM_KEYS.map((k) => {
    const v = s[k] as number | boolean;
    if (k === "feetDown") return v ? 1 : 0;
    const n = v as number;
    const rounded = k === "x" || k === "y" || k === "z" ? Math.round(n * 10) / 10 : Math.round(n * 1000) / 1000;
    return Number.isFinite(rounded) ? rounded : 0;
  });
  out.push(s.state);
  return out;
}

function decodeSnap(a: unknown): FlightSnapshot | null {
  if (!Array.isArray(a) || a.length < NUM_KEYS.length + 1) return null;
  const o: Record<string, number | string | boolean> = {};
  for (let i = 0; i < NUM_KEYS.length; i++) {
    const k: SnapKey = NUM_KEYS[i];
    const v = a[i];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    o[k] = k === "feetDown" ? v > 0.5 : v;
  }
  const st = a[NUM_KEYS.length];
  if (st !== "air" && st !== "takeoff" && st !== "landing" && st !== "ground" && st !== "swim") return null;
  o.state = st as string;
  return o as unknown as FlightSnapshot;
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Interpolate two snapshots (yaw/pathYaw take the short way around). */
export function lerpSnapshot(a: FlightSnapshot, b: FlightSnapshot, k: number): FlightSnapshot {
  const o: Record<string, number | string | boolean> = {
    ...(b as unknown as Record<string, number | string | boolean>),
  };
  for (const key of NUM_KEYS) {
    if (key === "feetDown") continue;
    const av = a[key] as number;
    const bv = b[key] as number;
    o[key] = key === "yaw" || key === "pathYaw" ? av + wrapAngle(bv - av) * k : av + (bv - av) * k;
  }
  o.feetDown = b.feetDown;
  return o as unknown as FlightSnapshot;
}

const SEND_HZ = 12;

export class NetClient {
  connected = false;
  accepted = false;
  private ws: WebSocket | null = null;
  private closed = false;
  private sendT = 0;

  constructor(
    private url: string,
    private getName: () => string,
    private getLook: () => { species: Species; skin: string },
    private ev: NetEvents,
  ) {}

  connect() {
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.sendHello();
      this.ev.onOpen();
    };
    ws.onmessage = (m) => this.handle(String(m.data));
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      this.accepted = false;
      if (was && !this.closed) this.ev.onClose();
    };
    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        /* already gone */
      }
    };
  }

  private sendHello() {
    const look = this.getLook();
    this.raw({ t: "hello", name: this.getName(), sp: look.species, sk: look.skin });
  }

  /** Re-send hello with the current name (server updates its stored roster). */
  setName() {
    if (this.connected) this.sendHello();
  }

  sendLook(species: Species, skin: string) {
    this.raw({ t: "look", sp: species, sk: skin });
  }

  /** Throttled pose sender — call every frame with the local snapshot. */
  tick(dt: number, snap: FlightSnapshot) {
    if (!this.connected) return;
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = 1 / SEND_HZ;
    this.raw({ t: "up", s: encodeSnap(snap) });
  }

  close() {
    this.closed = true;
    this.connected = false;
    try {
      this.ws?.close();
    } catch {
      /* already gone */
    }
    this.ws = null;
  }

  private raw(o: unknown) {
    if (this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(JSON.stringify(o));
      } catch {
        /* socket died mid-send */
      }
    }
  }

  private handle(data: string) {
    let m: { t?: string; id?: string; name?: string; sp?: string; s?: unknown; players?: { id: string; name: string; sp: string }[] };
    try {
      m = JSON.parse(data) as typeof m;
    } catch {
      return;
    }
    if (m.t === "list" && Array.isArray(m.players)) {
      for (const p of m.players) this.ev.onJoin(p.id, p.name, cleanSpecies(p.sp));
    } else if (m.t === "join" && m.id) {
      this.ev.onJoin(m.id, m.name ?? "Skyfarer", cleanSpecies(m.sp));
    } else if (m.t === "name-taken") {
      this.ev.onNameTaken?.();
    } else if (m.t === "name-ok") {
      this.accepted = true;
      this.ev.onNameOk?.(m.name ?? "");
    } else if (m.t === "rename" && m.id) {
      this.ev.onRename?.(m.id, m.name ?? "Skyfarer");
    } else if (m.t === "leave" && m.id) {
      this.ev.onLeave(m.id);
    } else if (m.t === "look" && m.id) {
      this.ev.onLook(m.id, cleanSpecies(m.sp));
    } else if (m.t === "up" && m.id) {
      const snap = decodeSnap(m.s);
      if (snap) this.ev.onPose(m.id, snap);
    }
  }
}

function cleanSpecies(sp: unknown): Species {
  return sp === "griffin" || sp === "owl" ? sp : "dragon";
}
