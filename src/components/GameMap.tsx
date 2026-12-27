import { useEffect, useRef, useState } from "react";
import type { HudStats, MapFriend } from "../game/game";
import { ISLANDS } from "../game/islands";
import { BIOMES } from "../game/biomes";
import { DRAGON_SKINS, type DragonSkinId } from "../game/dragonSkins";
import { GRIFFIN_SKINS, type GriffinSkinId } from "../game/griffinSkins";
import type { DiscoveryRecord } from "../game/journey";
import { OWL_SKINS, type OwlSkinId } from "../game/owlSkins";
import { biomesAt, heightAt, newBiomes, type Biomes } from "../game/world";
import { cn } from "../utils/cn";

export type MountId = "dragon" | "griffin" | "owl";
interface GameMapProps {
  stats: HudStats | null;
  /** Live positions of fellow riders (polled each frame). */
  getFriends?: () => MapFriend[];
  discoveries: DiscoveryRecord[];
  owlUnlocked: boolean;
  species: MountId;
  dragonSkin: DragonSkinId;
  griffinSkin: GriffinSkinId;
  owlSkin: OwlSkinId;
  onClose(): void;
  onPickSkin(species: MountId, id: string): void;
  onOwlPassword(pw: string): boolean;
}

// --------------------------------------------------------------------- chart

const RES = 448;
const WORLD = 14600; // metres covered by the chart (±7300)
const STEP = WORLD / (RES - 1);

let terrainCanvas: HTMLCanvasElement | null = null;
const labelPointsCache: { biome: number; x: number; z: number }[] = [];

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const tmpB = newBiomes();
function texelWorld(u: number, v: number): [number, number] {
  // Screen convention (matches compass): up = +z (north), right = -x.
  return [WORLD / 2 - u * STEP, WORLD / 2 - v * STEP];
}

function buildLabelPoints() {
  if (labelPointsCache.length) return;
  const keys: (keyof Biomes)[] = ["v", "c", "p", "j", "d", "t"];
  // One label per biome, at the sampled point nearest that biome's
  // strong-ground centroid — six names total, never a stacked pile.
  const strong: { x: number; z: number }[][] = BIOMES.map(() => []);
  for (let x = -5800; x <= 5800; x += 200) {
    for (let z = -5800; z <= 5800; z += 200) {
      if (Math.hypot(x, z) > 5800) continue;
      const b = biomesAt(x, z, tmpB);
      let bi = 0;
      let bw = b.v;
      keys.forEach((k, i) => {
        if (b[k] > bw) { bw = b[k]; bi = i; }
      });
      if (bw > 0.62 && heightAt(x, z) > 4) strong[bi].push({ x, z });
    }
  }
  strong.forEach((pts, bi) => {
    if (!pts.length) return;
    const cx = pts.reduce((a, pt) => a + pt.x, 0) / pts.length;
    const cz = pts.reduce((a, pt) => a + pt.z, 0) / pts.length;
    // Aim the label outward from the island centre toward the biome's own
    // territory — the strong-ground centroids all crowd near the middle,
    // so the label sits at the strong point nearest that outward target.
    const cl = Math.hypot(cx, cz) || 1;
    const tx = (cx / cl) * 3400;
    const tz = (cz / cl) * 3400;
    // Nearest to the outward target that keeps clear of labels already placed,
    // so no two biome names ever sit on top of each other.
    const sorted = [...pts].sort((a, b) => (a.x - tx) ** 2 + (a.z - tz) ** 2 - ((b.x - tx) ** 2 + (b.z - tz) ** 2));
    const best =
      sorted.find((pt) => labelPointsCache.every((q) => Math.hypot(pt.x - q.x, pt.z - q.z) >= 1700)) ?? sorted[0];
    labelPointsCache.push({ biome: bi, x: best.x, z: best.z });
  });
}

// ----------------------------------------------------------------- component

type Tab = "map" | "skins";

export function GameMap(props: GameMapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const view = useRef({ cx: 0, cz: 200, scale: 0.05 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = useRef(0);
  const [tab, setTab] = useState<Tab>("map");
  const [mountTab, setMountTab] = useState<MountId>(props.species);
  const [chartProgress, setChartProgress] = useState(terrainCanvas ? 1 : 0);
  const [pw, setPw] = useState("");
  const [pwError, setPwError] = useState(false);

  const stats = props.stats;

  // centre on the player when the map first opens
  useEffect(() => {
    if (stats) {
      view.current.cx = stats.px;
      view.current.cz = stats.pz;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // build the base terrain chart once (chunked so opening never stalls)
  useEffect(() => {
    if (terrainCanvas) return;
    let cancelled = false;
    const heights = new Float32Array(RES * RES);
    const domIdx = new Uint8Array(RES * RES);
    const domW = new Float32Array(RES * RES);
    const canvas = document.createElement("canvas");
    canvas.width = RES;
    canvas.height = RES;
    const ctx = canvas.getContext("2d")!;
    const img = ctx.createImageData(RES, RES);
    let row = 0;
    const keys: (keyof Biomes)[] = ["v", "c", "p", "j", "d", "t"];
    const chunk = () => {
      if (cancelled) return;
      const until = Math.min(RES, row + 26);
      for (; row < until; row++) {
        for (let u = 0; u < RES; u++) {
          const [wx, wz] = texelWorld(u, row);
          const h = heightAt(wx, wz);
          const b = biomesAt(wx, wz, tmpB);
          let bi = 0;
          let bw = b.v;
          keys.forEach((k, i) => {
            if (b[k] > bw) { bw = b[k]; bi = i; }
          });
          const idx = row * RES + u;
          heights[idx] = h;
          domIdx[idx] = bi;
          domW[idx] = bw;
        }
      }
      setChartProgress(row / RES);
      if (row < RES) {
        setTimeout(chunk, 0);
        return;
      }
      // colour pass with hillshade
      const d = img.data;
      for (let v = 0; v < RES; v++) {
        for (let u = 0; u < RES; u++) {
          const idx = v * RES + u;
          const h = heights[idx];
          const i = idx * 4;
          if (h < 0.2) {
            const depth = Math.min(1, -h / 26);
            d[i] = 58 - depth * 26;
            d[i + 1] = 130 - depth * 42;
            d[i + 2] = 158 - depth * 38;
          } else {
            const meta = BIOMES[domIdx[idx]];
            const lo = hexRgb(meta.mapLow);
            const hi = hexRgb(meta.mapHigh);
            const t = Math.max(0, Math.min(1, h / 360));
            const hx = heights[v * RES + Math.max(0, u - 1)] - heights[v * RES + Math.min(RES - 1, u + 1)];
            const hz = heights[Math.max(0, v - 1) * RES + u] - heights[Math.min(RES - 1, v + 1) * RES + u];
            let shade = 0.82 + (hx * 0.9 - hz * 0.55) * 0.011;
            shade = Math.max(0.5, Math.min(1.22, shade));
            let r = (lo[0] + (hi[0] - lo[0]) * t) * shade;
            let g = (lo[1] + (hi[1] - lo[1]) * t) * shade;
            let bl = (lo[2] + (hi[2] - lo[2]) * t) * shade;
            if (domIdx[idx] === 2 && h > 230) {
              const sk = Math.min(1, (h - 230) / 130);
              r = r + (242 - r) * sk * 0.85;
              g = g + (246 - g) * sk * 0.85;
              bl = bl + (250 - bl) * sk * 0.85;
            }
            d[i] = r;
            d[i + 1] = g;
            d[i + 2] = bl;
          }
          d[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      terrainCanvas = canvas;
      buildLabelPoints();
    };
    chunk();
    return () => {
      cancelled = true;
    };
  }, []);

  // render loop
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const cw = canvas.width;
      const ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);
      // ocean backdrop
      ctx.fillStyle = "#17455e";
      ctx.fillRect(0, 0, cw, ch);
      const { cx, cz, scale } = view.current;
      const toScreen = (wx: number, wz: number): [number, number] => [cw / 2 - (wx - cx) * scale, ch / 2 - (wz - cz) * scale];
      const img = terrainCanvas;
      if (img) {
        const [x0, y0] = toScreen(WORLD / 2, WORLD / 2);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, x0, y0, WORLD * scale, WORLD * scale);
      } else {
        ctx.fillStyle = "rgba(232,216,170,0.75)";
        ctx.font = `${Math.max(13, cw * 0.016)}px Georgia, serif`;
        ctx.textAlign = "center";
        ctx.fillText(`Charting the island… ${Math.round(chartProgress * 100)}%`, cw / 2, ch / 2);
      }
      const fontPx = Math.max(11, Math.min(17, scale * 320));
      // biome labels
      if (scale > 0.012) {
        ctx.textAlign = "center";
        for (const lp of labelPointsCache) {
          const [sx, sy] = toScreen(lp.x, lp.z);
          if (sx < -120 || sy < -30 || sx > cw + 120 || sy > ch + 30) continue;
          ctx.font = `600 ${fontPx}px Georgia, serif`;
          ctx.fillStyle = "rgba(24,16,8,0.55)";
          ctx.fillText(BIOMES[lp.biome].name, sx + 1, sy + 1);
          ctx.fillStyle = "rgba(255,246,220,0.92)";
          ctx.fillText(BIOMES[lp.biome].name, sx, sy);
        }
      }
      // discoveries
      ctx.textAlign = "left";
      for (const disc of props.discoveries) {
        const [sx, sy] = toScreen(disc.x, disc.z);
        if (sx < -20 || sy < -20 || sx > cw + 20 || sy > ch + 20) continue;
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.moveTo(sx, sy - 6);
        ctx.lineTo(sx + 5, sy);
        ctx.lineTo(sx, sy + 6);
        ctx.lineTo(sx - 5, sy);
        ctx.closePath();
        ctx.fill();
        if (scale > 0.09) {
          ctx.font = `11px Georgia, serif`;
          ctx.fillStyle = "rgba(255,240,200,0.9)";
          ctx.fillText(disc.title, sx + 8, sy + 4);
        }
      }
      // floating sky isles — dashed rings in the clouds
      ctx.strokeStyle = "rgba(125,211,252,0.85)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      for (const isl of ISLANDS) {
        const [sx, sy] = toScreen(isl.x, isl.z);
        const rr = Math.max(3, isl.r * scale);
        if (sx < -rr || sy < -rr || sx > cw + rr || sy > ch + rr) continue;
        ctx.beginPath();
        ctx.arc(sx, sy, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // fellow riders
      const friends = props.getFriends?.() ?? [];
      for (const f of friends) {
        const [sx, sy] = toScreen(f.x, f.z);
        if (sx < -30 || sy < -30 || sx > cw + 30 || sy > ch + 30) continue;
        const col = f.sp === "griffin" ? "#7dd3fc" : f.sp === "owl" ? "#c4b5fd" : "#ffb02e";
        ctx.beginPath();
        ctx.arc(sx, sy, 7, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(20,12,20,0.85)";
        ctx.stroke();
        ctx.font = `600 ${fontPx * 0.85}px Georgia, serif`;
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(24,16,8,0.55)";
        ctx.fillText(f.name, sx + 1, sy - 11);
        ctx.fillStyle = "rgba(255,246,220,0.95)";
        ctx.fillText(f.name, sx, sy - 12);
        if (stats && Math.abs(f.y - stats.py) > 80) {
          ctx.fillStyle = "rgba(255,246,220,0.9)";
          ctx.fillText(f.y > stats.py ? "▲" : "▼", sx, sy + 19);
        }
      }
      // player arrow
      if (stats) {
        const [sx, sy] = toScreen(stats.px, stats.pz);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate((stats.heading * Math.PI) / 180);
        ctx.fillStyle = "rgba(20,12,20,0.65)";
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.lineTo(7, 8);
        ctx.lineTo(0, 4);
        ctx.lineTo(-7, 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, props.discoveries, chartProgress]);

  // size the canvas to its wrapper
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const apply = () => {
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(50, Math.round(r.width * dpr));
      canvas.height = Math.max(50, Math.round(r.height * dpr));
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [tab]);

  const screenToWorld = (sx: number, sy: number): [number, number] => {
    const canvas = canvasRef.current!;
    const cw = canvas.width;
    const ch = canvas.height;
    const { cx, cz, scale } = view.current;
    return [cx + (cw / 2 - sx) / scale, cz + (ch / 2 - sy) / scale];
  };

  const zoomAt = (sx: number, sy: number, factor: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const [wx, wz] = screenToWorld(sx, sy);
    const v = view.current;
    v.scale = Math.max(0.018, Math.min(0.6, v.scale * factor));
    v.cx = wx - (canvas.width / 2 - sx) / v.scale;
    v.cz = wz - (canvas.height / 2 - sy) / v.scale;
    clampView();
  };

  const clampView = () => {
    const v = view.current;
    v.cx = Math.max(-7600, Math.min(7600, v.cx));
    v.cz = Math.max(-7600, Math.min(7600, v.cz));
  };

  const centreOn = (wx: number, wz: number, scale?: number) => {
    view.current.cx = wx;
    view.current.cz = wz;
    if (scale) view.current.scale = scale;
    clampView();
  };

  const canvasPos = (e: { clientX: number; clientY: number }): [number, number] => {
    const canvas = canvasRef.current!;
    const r = canvas.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    return [cx * (canvas.width / r.width), cy * (canvas.height / r.height)];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const k = canvas.width / rect.width;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current > 0 && d > 0) {
        const mid: [number, number] = [((a.x + b.x) / 2 - rect.left) * k, ((a.y + b.y) / 2 - rect.top) * k];
        zoomAt(mid[0], mid[1], d / pinchDist.current);
      }
      pinchDist.current = d;
      return;
    }
    const dx = (e.clientX - prev.x) * k;
    const dy = (e.clientY - prev.y) * k;
    view.current.cx += dx / view.current.scale;
    view.current.cz += dy / view.current.scale;
    clampView();
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinchDist.current = 0;
  };
  const onWheel = (e: React.WheelEvent) => {
    const [sx, sy] = canvasPos(e);
    zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0013));
  };

  const scaleBarM = scaleBarMetres(view.current.scale);
  const canSwitch = stats?.canSwitch ?? false;

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-[#120d16]/97 text-amber-50 backdrop-blur-sm">
      {/* header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-amber-100/15 px-4 py-3">
        <div>
          <div className="font-display text-base font-bold tracking-[0.25em]">THE FORGOTTEN REALM</div>
          <div className="text-[11px] text-amber-100/55">
            {props.discoveries.length} discoveries · the whole island is charted · drag to pan · scroll to zoom
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded-full border border-amber-100/20 bg-black/35 p-1">
            {(["map", "skins"] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn(
                  "rounded-full px-4 py-1.5 font-display text-xs font-semibold uppercase tracking-[0.18em] transition",
                  tab === t ? "bg-amber-300 text-stone-900 shadow" : "text-amber-100/75 hover:text-amber-50",
                )}
              >
                {t === "map" ? "🗺️ Map" : "✨ Skins"}
              </button>
            ))}
          </div>
          <button
            onClick={props.onClose}
            className="rounded-full border border-amber-200/30 bg-black/40 px-4 py-1.5 font-display text-xs font-bold tracking-[0.18em] hover:bg-amber-200/15"
          >
            CLOSE ✕
          </button>
        </div>
      </div>

      {tab === "map" ? (
        <div ref={wrapRef} className="relative min-h-0 flex-1">
          <canvas
            ref={canvasRef}
            className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
          />
          <div className="absolute left-3 top-3 rounded-full border border-amber-200/30 bg-black/45 px-2.5 py-1 font-display text-[11px] font-bold">N ↑</div>
          <div className="absolute bottom-3 left-3 flex items-center gap-2">
            <div className="flex flex-col gap-1">
              <button onClick={() => stats && centreOn(stats.px, stats.pz, Math.max(view.current.scale, 0.06))} className="h-8 w-8 rounded-full border border-amber-200/30 bg-black/50 text-sm hover:bg-amber-200/20" title="Centre on rider">⌂</button>
              <button onClick={() => zoomAt(canvasRef.current!.width / 2, canvasRef.current!.height / 2, 1.45)} className="h-8 w-8 rounded-full border border-amber-200/30 bg-black/50 text-sm hover:bg-amber-200/20">＋</button>
              <button onClick={() => zoomAt(canvasRef.current!.width / 2, canvasRef.current!.height / 2, 1 / 1.45)} className="h-8 w-8 rounded-full border border-amber-200/30 bg-black/50 text-sm hover:bg-amber-200/20">－</button>
            </div>
            <div className="rounded-lg bg-black/45 px-2.5 py-1.5">
              <div className="h-1.5 bg-amber-100/85" style={{ width: Math.min(160, Math.max(30, scaleBarM.px)) }} />
              <div className="mt-0.5 text-center text-[10px] tabular-nums text-amber-100/85">{scaleBarM.label}</div>
            </div>
          </div>
          <div className="absolute bottom-3 right-3 hidden rounded-lg bg-black/45 px-3 py-1.5 text-[11px] text-amber-100/75 sm:block">
            ✦ discovery · ◌ sky isle · ● fellow rider · the white arrow is you
          </div>
        </div>

      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-2xl pb-6">
            <SkinsPanel
              mountTab={mountTab}
              setMountTab={setMountTab}
              species={props.species}
              dragonSkin={props.dragonSkin}
              griffinSkin={props.griffinSkin}
              owlSkin={props.owlSkin}
              owlUnlocked={props.owlUnlocked}
              canSwitch={canSwitch}
              pw={pw}
              setPw={setPw}
              pwError={pwError}
              onPassword={() => {
                const ok = props.onOwlPassword(pw);
                setPwError(!ok);
                if (ok) setPw("");
              }}
              onPickSkin={props.onPickSkin}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function scaleBarMetres(scale: number): { px: number; label: string } {
  const targetPx = 120;
  const steps = [100, 250, 500, 1000, 2000, 5000];
  let chosen = steps[0];
  for (const s of steps) if (Math.abs(s * scale - targetPx) < Math.abs(chosen * scale - targetPx)) chosen = s;
  return { px: chosen * scale, label: chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m` };
}

interface SkinRow {
  id: string;
  name: string;
  desc: string;
  swatches: readonly string[];
}

function SkinsPanel(props: {
  mountTab: MountId;
  setMountTab(id: MountId): void;
  species: MountId;
  dragonSkin: DragonSkinId;
  griffinSkin: GriffinSkinId;
  owlSkin: OwlSkinId;
  owlUnlocked: boolean;
  canSwitch: boolean;
  pw: string;
  setPw(v: string): void;
  pwError: boolean;
  onPassword(): void;
  onPickSkin(species: MountId, id: string): void;
}) {
  const owlOpen = props.owlUnlocked;
  const mounts: { id: MountId; label: string; icon: string; locked?: boolean }[] = [
    { id: "dragon", label: "Dragon", icon: "🐉" },
    { id: "griffin", label: "Griffin", icon: "🦅" },
    { id: "owl", label: "Owl Griffin", icon: "🦉", locked: !owlOpen },
  ];
  const rows: SkinRow[] =
    props.mountTab === "dragon"
      ? DRAGON_SKINS
      : props.mountTab === "griffin"
        ? GRIFFIN_SKINS
        : OWL_SKINS;
  const selectedId = props.mountTab === "dragon" ? props.dragonSkin : props.mountTab === "griffin" ? props.griffinSkin : props.owlSkin;
  const isActiveSpecies = props.species === props.mountTab;

  return (
    <div className="space-y-3 p-4">
      <div className="flex gap-1.5">
        {mounts.map((m) => (
          <button
            key={m.id}
            onClick={() => props.setMountTab(m.id)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2 text-[11px] font-semibold uppercase tracking-wider transition",
              props.mountTab === m.id ? "border-amber-300 bg-amber-300/20 text-amber-100" : "border-amber-100/15 bg-black/25 text-amber-100/70 hover:bg-white/5",
              m.locked && props.mountTab !== m.id && "opacity-60",
            )}
          >
            <span>{m.icon}</span>
            <span className="hidden sm:inline">{m.label}</span>
            {m.locked && <span>🔒</span>}
          </button>
        ))}
      </div>

      {props.mountTab === "owl" && !owlOpen ? (
        <div className="rounded-2xl border border-violet-300/30 bg-gradient-to-b from-violet-950/60 to-black/40 px-4 py-5 text-center">
          <div className="text-4xl">🦉</div>
          <div className="mt-2 font-display text-sm font-bold tracking-[0.25em] text-violet-100">SECRET MOUNT</div>
          <p className="mt-2 text-[12px] leading-relaxed text-amber-100/70">
            The <b>Owl Griffin</b> is a secret mount — the fastest bird in the sky. It sleeps until the developer's whispered word opens this
            roost…
          </p>
          <div className="mt-4 flex gap-2">
            <input
              value={props.pw}
              onChange={(e) => props.setPw(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && props.onPassword()}
              placeholder="Whisper the word…"
              className="min-w-0 flex-1 rounded-full border border-violet-200/30 bg-black/50 px-3 py-2 text-center text-sm text-amber-50 placeholder:text-amber-100/35 focus:border-violet-300 focus:outline-none"
            />
            <button onClick={props.onPassword} className="shrink-0 rounded-full bg-violet-300 px-4 py-2 font-display text-xs font-bold tracking-wider text-stone-900 hover:brightness-110">
              WHISPER
            </button>
          </div>
          {props.pwError && <div className="mt-2 text-[11px] italic text-rose-200/90">The wind does not stir… not that word.</div>}
        </div>
      ) : (
        <>
          {!props.canSwitch && !isActiveSpecies && (
            <div className="rounded-xl border border-amber-200/30 bg-amber-300/10 px-3 py-2 text-[11px] text-amber-100/85">
              🪶 You are moving — land (P) or hover perfectly still so the mount can change. The skin is saved either way.
            </div>
          )}
          <div className="space-y-1.5">
            {rows.map((skin) => {
              const active = isActiveSpecies && selectedId === skin.id;
              const selected = selectedId === skin.id;
              return (
                <button
                  key={skin.id}
                  onClick={() => props.onPickSkin(props.mountTab, skin.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border px-2.5 py-1.5 text-left transition",
                    active
                      ? "border-amber-300 bg-amber-300/15 shadow-[0_0_20px_rgba(252,211,77,0.16)]"
                      : selected
                        ? "border-amber-200/40 bg-white/5"
                        : "border-amber-100/12 bg-black/25 hover:border-amber-200/35 hover:bg-white/5",
                  )}
                >
                  <div className="flex h-7 w-10 shrink-0 overflow-hidden rounded-md border border-white/20 shadow-inner">
                    {skin.swatches.map((hex, i) => (
                      <div key={i} className="h-full flex-1" style={{ backgroundColor: hex }} />
                    ))}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xs font-bold tracking-wider text-amber-50">{skin.name}</span>
                      {active && (
                        <span className="rounded-full bg-amber-300 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-stone-900">Active</span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-amber-100/60">{skin.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] italic leading-relaxed text-amber-100/55">
            Every plumage is yours to wear. Switching mounts needs you perfectly still: landed, or hovering with no drift. (The Owl Griffin —
            the fastest bird of all — still sleeps until its word is whispered.)
          </p>
        </>
      )}
    </div>
  );
}
