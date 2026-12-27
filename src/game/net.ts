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
  /** Login/sign-up/token accepted — we are this account now. */
  onAuthOk?(name: string): void;
  /** Login/sign-up/token refused (bad credentials, name registered, …). */
  onAuthError?(code: string, msg: string): void;
  /** Server confirmed logout (token forgotten, left the sky). */
  onLoggedOut?(): void;
  /** Server wants a login first (legacy hello from an old client). */
  onAuthRequired?(): void;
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

const SEND_HZ = 20;

/** Saved session token — resumes the login without re-typing the password. */
const TOKEN_KEY = "skyborne_token";

function loadToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function saveToken(t: string) {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
}

export class NetClient {
  connected = false;
  accepted = false;
  /** Canonical account name once authenticated (null while anonymous). */
  account: string | null = null;
  private ws: WebSocket | null = null;
  private closed = false;
  private sendT = 0;
  /** Auth intent queued while the socket is still connecting (sent on open). */
  private pendingAuth: string | null = null;
  /** Round-trip latency to the relay in ms (-1 = unknown/offline), read by the HUD. */
  pingMs = -1;
  private pingSeq = 0;
  private pingT = 0;
  private pingSent = new Map<number, number>();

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
      if (this.pendingAuth) {
        // an explicit login/signup typed before the socket opened wins
        // over silently resuming a saved token
        const msg = this.pendingAuth;
        this.pendingAuth = null;
        try {
          ws.send(msg);
        } catch {
          /* socket died mid-send */
        }
      } else {
        const tok = loadToken();
        if (tok) this.sendAuthToken(tok);
      }
      this.ev.onOpen();
    };
    ws.onmessage = (m) => this.handle(String(m.data));
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      this.accepted = false;
      this.pingMs = -1;
      this.pingSent.clear();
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

  private sendAuthToken(token: string) {
    const look = this.getLook();
    this.raw({ t: "auth", token, sp: look.species, sk: look.skin });
  }

  /** Log in with username + password (server replies auth-ok / auth-error). */
  login(name: string, pass: string) {
    const look = this.getLook();
    this.sendAuth({ t: "login", name: name || this.getName(), pass, sp: look.species, sk: look.skin });
  }

  /** Create an account, then enter the sky under it. */
  signup(name: string, pass: string) {
    const look = this.getLook();
    this.sendAuth({ t: "signup", name: name || this.getName(), pass, sp: look.species, sk: look.skin });
  }

  /** Send an auth message now if the socket is open; otherwise queue it for
   *  onopen — never silently drop a login the rider just typed. */
  private sendAuth(o: unknown) {
    if (this.ws && this.ws.readyState === 1) this.raw(o);
    else this.pendingAuth = JSON.stringify(o);
  }

  /** End the session: forget the token locally and leave the sky. */
  logout() {
    saveToken("");
    this.account = null;
    this.accepted = false;
    this.pendingAuth = null;
    this.raw({ t: "logout" });
  }

  /** Kept for API compatibility — identity is authoritative server-side now. */
  setName() {
    /* nothing to send: the account name comes from the server */
  }

  sendLook(species: Species, skin: string) {
    this.raw({ t: "look", sp: species, sk: skin });
  }

  /** Throttled pose sender — call every frame with the local snapshot. */
  tick(dt: number, snap: FlightSnapshot) {
    if (!this.connected) return;
    this.pingT -= dt;
    if (this.pingT <= 0) {
      this.pingT = 2;
      const n = ++this.pingSeq;
      this.pingSent.set(n, performance.now());
      if (this.pingSent.size > 6) {
        const oldest = this.pingSent.keys().next().value;
        if (oldest !== undefined) this.pingSent.delete(oldest);
      }
      this.raw({ t: "ping", n });
    }
    if (!this.accepted) return;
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
    let m: {
      t?: string;
      id?: string;
      name?: string;
      token?: string;
      code?: string;
      msg?: string;
      sp?: string;
      s?: unknown;
      players?: { id: string; name: string; sp: string }[];
      n?: number;
    };
    try {
      m = JSON.parse(data) as typeof m;
    } catch {
      return;
    }
    if (m.t === "pong" && typeof m.n === "number") {
      const sent = this.pingSent.get(m.n);
      if (sent !== undefined) {
        this.pingMs = Math.max(0, Math.round(performance.now() - sent));
        this.pingSent.delete(m.n);
      }
    } else if (m.t === "list" && Array.isArray(m.players)) {
      for (const p of m.players) this.ev.onJoin(p.id, p.name, cleanSpecies(p.sp));
    } else if (m.t === "join" && m.id) {
      this.ev.onJoin(m.id, m.name ?? "Skyfarer", cleanSpecies(m.sp));
    } else if (m.t === "name-taken") {
      this.ev.onNameTaken?.();
    } else if (m.t === "auth-ok") {
      this.account = m.name ?? "";
      if (m.token) saveToken(m.token);
      this.ev.onAuthOk?.(m.name ?? "");
    } else if (m.t === "auth-error") {
      if (m.code === "bad-token") saveToken("");
      this.ev.onAuthError?.(m.code ?? "auth", m.msg ?? "Login failed — please try again.");
    } else if (m.t === "auth-required") {
      this.ev.onAuthRequired?.();
    } else if (m.t === "logged-out") {
      saveToken("");
      this.account = null;
      this.accepted = false;
      this.ev.onLoggedOut?.();
    } else if (m.t === "name-ok") {
      this.accepted = true;
      if (m.name) this.account = m.name;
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
