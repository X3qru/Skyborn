# SkyBorn Multiplayer Relay

A tiny Cloudflare Worker + Durable Object that relays rider positions between
players. It simulates nothing — the island is procedural and identical on
every client, so only flight snapshots travel over the wire. Deployed on
Cloudflare's **free plan**, this costs $0 for a friends-scale server
(<20 players); Durable Objects hibernate between messages.

## Deploy (one time, ~5 minutes)

Prerequisites: [Node.js 18+](https://nodejs.org) and a free
[Cloudflare](https://cloudflare.com) account.

```bash
cd server
npm install
npx wrangler login     # opens your browser — approve access
npm run deploy         # prints your URL, e.g. https://skyborn-multiplayer.<you>.workers.dev
```

Then put that URL into the game: edit `MP_PROD_URL` in `../src/game/net.ts`
to `"wss://skyborn-multiplayer.<you>.workers.dev/ws"` and rebuild/push the
game (or just tell your developer assistant the URL).

## Local development

```bash
npm run dev   # wrangler dev on ws://localhost:8787 (no account needed)
```

The game picks `ws://localhost:8787/ws` automatically when opened from
`localhost`, and any page can be pointed at a relay with `?mp=wss://…`.

## Protocol (JSON over WebSocket)

Client → relay:

- `{t:"hello", name, sp, sk}` — join (or rename) with rider name, species, skin
- `{t:"up", s:[…27 numbers…, state]}` — flight snapshot, ~12/s (see `encodeSnap` in `../src/game/net.ts`)
- `{t:"look", sp, sk}` — mount/skin changed

Relay → clients: `{t:"list", players}` snapshot on join, `{t:"join", id, name, sp, sk}`,
`{t:"up", id, s}`, `{t:"look", id, sp, sk}`, `{t:"leave", id}`.

The room is a single global "world" instance, capped at 24 sockets with a
per-client 60 msg/s rate limit. Health check: `GET /health` → `ok`.
