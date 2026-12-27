// SkyBorn multiplayer relay — one Durable Object "world" room.
//
// Riders sign up / log in with a username + password (accounts live in DO
// storage with PBKDF2-hashed passwords; no plaintext ever stored). After
// authenticating, a session token resumes the login. One live session per
// account, and rider names are unique in the sky. Authenticated clients
// then stream flight snapshots (~12/s); the room fans everything out to
// everyone else. It simulates nothing — the island is procedural and
// identical on every client, so only rider state travels over the wire.
//
// Runs entirely on Cloudflare Workers' free plan (Durable Objects with
// WebSocket hibernation sleep between messages, so an idle friends-only
// server effectively costs $0). See README.md to deploy.

interface Sess {
  id: string;
  name: string;
  acct: string; // lowercase account key once authenticated ("" before)
  tok: string; // current session token ("" before)
  sp: string;
  sk: string;
  joined: boolean;
  upN: number;
  upT: number;
  authN: number;
  authT: number;
}

interface AcctRec {
  name: string; // display casing from sign-up
  salt: string; // base64
  hash: string; // base64 PBKDF2-SHA256, 100k iterations
}

const MAX_PLAYERS = 24;
const MAX_MSG_BYTES = 4096;
const MAX_UP_PER_SEC = 60;

function cleanSpecies(sp: unknown): string {
  return sp === "griffin" || sp === "owl" ? sp : "dragon";
}

function cleanName(v: unknown): string {
  return Array.from(String(v ?? ""))
    .filter((c) => {
      const n = c.charCodeAt(0);
      return n >= 32 && n !== 127;
    })
    .join("")
    .trim()
    .slice(0, 20);
}

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hashPassword(pass: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 100_000, hash: "SHA-256" },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function timingEq(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a[i] ^ b[i];
  return x === 0;
}

export class Room {
  constructor(
    private ctx: DurableObjectState,
    private env: unknown,
  ) {}

  private sessions(): { ws: WebSocket; s: Sess }[] {
    const out: { ws: WebSocket; s: Sess }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const s = ws.deserializeAttachment() as Sess | null;
      if (s) out.push({ ws, s });
    }
    return out;
  }

  private send(ws: WebSocket, o: unknown) {
    try {
      ws.send(JSON.stringify(o));
    } catch {
      /* socket already gone */
    }
  }

  private broadcast(o: unknown, except?: WebSocket) {
    const m = JSON.stringify(o);
    for (const p of this.sessions()) {
      if (p.ws !== except && p.s.joined) {
        try {
          p.ws.send(m);
        } catch {
          /* socket already gone */
        }
      }
    }
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/health") return new Response("ok");
    if (this.sessions().length >= MAX_PLAYERS) {
      return new Response("world is full", { status: 503 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      id: "",
      name: "",
      acct: "",
      tok: "",
      sp: "dragon",
      sk: "",
      joined: false,
      upN: 0,
      upT: Date.now(),
      authN: 0,
      authT: Date.now(),
    } satisfies Sess);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: ArrayBuffer | string) {
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    if (text.length > MAX_MSG_BYTES) return;
    let m: { t?: string; name?: string; pass?: string; token?: string; sp?: string; sk?: string; s?: unknown; n?: number };
    try {
      m = JSON.parse(text) as typeof m;
    } catch {
      return;
    }
    const s = ws.deserializeAttachment() as Sess | null;
    if (!s) return;

    if (m.t === "hello") {
      // Legacy name-only entry is retired: riders now sign up / log in.
      this.send(ws, { t: "auth-required" });
      return;
    }

    if (m.t === "ping") {
      this.send(ws, { t: "pong", n: m.n });
      return;
    }

    if (m.t === "signup" || m.t === "login" || m.t === "auth") {
      if (s.joined) return;
      const now = Date.now();
      if (now - s.authT > 60_000) {
        s.authT = now;
        s.authN = 0;
      }
      if (++s.authN > 12) return;
      ws.serializeAttachment(s);

      if (m.t === "auth") {
        const token = String(m.token ?? "").slice(0, 128);
        const lower = token ? ((await this.ctx.storage.get("sess:" + token)) as string | undefined) : undefined;
        const rec = lower ? ((await this.ctx.storage.get("acct:" + lower)) as AcctRec | undefined) : undefined;
        if (!lower || !rec) {
          this.send(ws, { t: "auth-error", code: "bad-token", msg: "Your saved login has expired — please log in again." });
          return;
        }
        this.joinAuthed(ws, s, rec.name, lower, token, m);
        return;
      }

      const name = cleanName(m.name);
      const pass = String(m.pass ?? "");
      if (name.length < 3) {
        this.send(ws, { t: "auth-error", code: "bad-name", msg: "Your rider name needs at least 3 characters (up to 20)." });
        return;
      }
      if (pass.length < 4 || pass.length > 72) {
        this.send(ws, { t: "auth-error", code: "bad-pass", msg: "Your password needs 4–72 characters." });
        return;
      }
      const lower = name.toLowerCase();

      if (m.t === "signup") {
        const existing = await this.ctx.storage.get("acct:" + lower);
        if (existing) {
          this.send(ws, { t: "auth-error", code: "name-registered", msg: "That name is already registered — log in instead." });
          return;
        }
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hash = await hashPassword(pass, salt);
        await this.ctx.storage.put("acct:" + lower, { name, salt: b64(salt), hash: b64(hash) } satisfies AcctRec);
        const token = await this.issueToken(lower);
        this.joinAuthed(ws, s, name, lower, token, m);
        return;
      }

      // login: derive against the real salt, or a dummy one for unknown
      // accounts, so failures don't reveal whether the name exists.
      const rec = (await this.ctx.storage.get("acct:" + lower)) as AcctRec | undefined;
      const salt = rec ? unb64(rec.salt) : new Uint8Array(16);
      const hash = await hashPassword(pass, salt);
      const ok = !!rec && timingEq(hash, unb64(rec.hash));
      if (!ok) {
        this.send(ws, { t: "auth-error", code: "bad-credentials", msg: "Invalid username or password." });
        return;
      }
      const token = await this.issueToken(lower);
      this.joinAuthed(ws, s, rec.name, lower, token, m);
      return;
    }

    if (m.t === "logout") {
      if (s.acct && s.tok) {
        try {
          await this.ctx.storage.delete("sess:" + s.tok);
        } catch {
          /* best effort */
        }
        const cur = (await this.ctx.storage.get("accttok:" + s.acct)) as string | undefined;
        if (cur === s.tok) {
          try {
            await this.ctx.storage.delete("accttok:" + s.acct);
          } catch {
            /* best effort */
          }
        }
      }
      const wasJoined = s.joined;
      const id = s.id;
      s.id = "";
      s.name = "";
      s.acct = "";
      s.tok = "";
      s.sp = "dragon";
      s.sk = "";
      s.joined = false;
      ws.serializeAttachment(s);
      if (wasJoined && id) this.broadcast({ t: "leave", id }, ws);
      this.send(ws, { t: "logged-out" });
      return;
    }

    if (!s.joined) return;

    if (m.t === "up") {
      const now = Date.now();
      let windowReset = false;
      if (now - s.upT > 1000) {
        s.upT = now;
        s.upN = 0;
        windowReset = true;
      }
      if (++s.upN > MAX_UP_PER_SEC) return;
      // persist the rate-limit window at most ~1x/s (attachments survive
      // hibernation; between writes the counter is best-effort in-memory)
      if (windowReset) ws.serializeAttachment(s);
      this.broadcast({ t: "up", id: s.id, s: m.s }, ws);
      return;
    }

    if (m.t === "look") {
      s.sp = cleanSpecies(m.sp);
      s.sk = String(m.sk ?? "").slice(0, 32);
      ws.serializeAttachment(s);
      this.broadcast({ t: "look", id: s.id, sp: s.sp, sk: s.sk }, ws);
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.drop(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.drop(ws);
  }

  /** Mint a fresh session token for an account (any previous one dies). */
  private async issueToken(lower: string): Promise<string> {
    const prev = (await this.ctx.storage.get("accttok:" + lower)) as string | undefined;
    if (prev) {
      try {
        await this.ctx.storage.delete("sess:" + prev);
      } catch {
        /* best effort */
      }
    }
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await this.ctx.storage.put("sess:" + token, lower);
    await this.ctx.storage.put("accttok:" + lower, token);
    return token;
  }

  /** Bring an authenticated socket into the sky (or refuse cleanly). */
  private joinAuthed(
    ws: WebSocket,
    s: Sess,
    display: string,
    lower: string,
    token: string,
    m: { sp?: string; sk?: string },
  ) {
    if (s.joined) return;
    // One live session per account…
    const flying = this.sessions().some((p) => p.ws !== ws && p.s.joined && p.s.acct === lower);
    if (flying) {
      this.send(ws, {
        t: "auth-error",
        code: "already-flying",
        msg: "You're already flying in another window or device — log out there first.",
      });
      return;
    }
    // …and rider names are unique in the room (defensive; accounts already are).
    const nameTaken = this.sessions().some(
      (p) => p.ws !== ws && p.s.joined && p.s.name.toLowerCase() === display.toLowerCase(),
    );
    if (nameTaken) {
      this.send(ws, { t: "name-taken", name: display });
      return;
    }
    if (!s.id) {
      do {
        s.id = Math.random().toString(36).slice(2, 8);
      } while (this.sessions().some((p) => p.s.id === s.id));
    }
    s.name = display;
    s.acct = lower;
    s.tok = token;
    s.sp = cleanSpecies(m.sp);
    s.sk = String(m.sk ?? "").slice(0, 32);
    s.joined = true;
    ws.serializeAttachment(s);
    this.send(ws, { t: "auth-ok", name: s.name, token });
    this.send(ws, { t: "name-ok", name: s.name });
    const others = this.sessions()
      .filter((p) => p.ws !== ws && p.s.joined)
      .map((p) => ({ id: p.s.id, name: p.s.name, sp: p.s.sp, sk: p.s.sk }));
    this.send(ws, { t: "list", players: others });
    this.broadcast({ t: "join", id: s.id, name: s.name, sp: s.sp, sk: s.sk }, ws);
  }

  private drop(ws: WebSocket) {
    const s = ws.deserializeAttachment() as Sess | null;
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    if (s?.joined && s.id) this.broadcast({ t: "leave", id: s.id }, ws);
  }
}

export default {
  async fetch(req: Request, env: { ROOM: DurableObjectNamespace }): Promise<Response> {
    const id = env.ROOM.idFromName("world");
    return env.ROOM.get(id).fetch(req);
  },
};
