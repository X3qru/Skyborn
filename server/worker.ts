// SkyBorn multiplayer relay — one Durable Object "world" room.
//
// Clients connect over WebSocket, say hello with their rider name + mount,
// then stream flight snapshots (~12/s). The room fans everything out to
// everyone else. It simulates nothing — the island is procedural and
// identical on every client, so only rider state travels over the wire.
//
// Runs entirely on Cloudflare Workers' free plan (Durable Objects with
// WebSocket hibernation sleep between messages, so an idle friends-only
// server effectively costs $0). See README.md to deploy.

interface Sess {
  id: string;
  name: string;
  sp: string;
  sk: string;
  joined: boolean;
  upN: number;
  upT: number;
}

const MAX_PLAYERS = 24;
const MAX_MSG_BYTES = 4096;
const MAX_UP_PER_SEC = 60;

function cleanSpecies(sp: unknown): string {
  return sp === "griffin" || sp === "owl" ? sp : "dragon";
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
      sp: "dragon",
      sk: "",
      joined: false,
      upN: 0,
      upT: Date.now(),
    } satisfies Sess);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: ArrayBuffer | string) {
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    if (text.length > MAX_MSG_BYTES) return;
    let m: { t?: string; name?: string; sp?: string; sk?: string; s?: unknown };
    try {
      m = JSON.parse(text) as typeof m;
    } catch {
      return;
    }
    const s = ws.deserializeAttachment() as Sess | null;
    if (!s) return;

    if (m.t === "hello") {
      if (!s.id) {
        do {
          s.id = Math.random().toString(36).slice(2, 8);
        } while (this.sessions().some((p) => p.s.id === s.id));
      }
      const wasJoined = s.joined;
      const wanted = String(m.name ?? "").trim().slice(0, 24) || "Skyfarer";
      // names are unique in the room — duplicates get a numeric suffix
      const taken = new Set(
        this.sessions()
          .filter((p) => p.ws !== ws && p.s.joined)
          .map((p) => p.s.name.toLowerCase()),
      );
      let finalName = wanted;
      for (let n = 2; taken.has(finalName.toLowerCase()) && n < 100; n++) {
        const suf = ` ${n}`;
        finalName = wanted.slice(0, 24 - suf.length) + suf;
      }
      const prevName = s.name;
      s.name = finalName;
      s.sp = cleanSpecies(m.sp);
      s.sk = String(m.sk ?? "").slice(0, 32);
      s.joined = true;
      ws.serializeAttachment(s);
      if (wasJoined && finalName !== prevName) {
        this.broadcast({ t: "rename", id: s.id, name: s.name }, ws);
      }
      if (finalName !== wanted) this.send(ws, { t: "renamed", name: s.name });
      if (!wasJoined) {
        const others = this.sessions()
          .filter((p) => p.ws !== ws && p.s.joined)
          .map((p) => ({ id: p.s.id, name: p.s.name, sp: p.s.sp, sk: p.s.sk }));
        this.send(ws, { t: "list", players: others });
        this.broadcast({ t: "join", id: s.id, name: s.name, sp: s.sp, sk: s.sk }, ws);
      }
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
