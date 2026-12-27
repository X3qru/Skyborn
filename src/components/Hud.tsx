import { useRef, useState } from "react";
import type { HudStats, MapFriend } from "../game/game";
import { MinimapView } from "./MinimapView";
import { BIOMES } from "../game/biomes";
import { cn } from "../utils/cn";
import { CONTROLS } from "./Screens";

export interface HudSlotLayout {
  dx: number;
  dy: number;
  s: number;
}
export type HudLayout = Record<string, HudSlotLayout>;

const WEATHER_ICON: Record<string, string> = {
  Clear: "☀️",
  "Golden mist": "🌫️",
  Rain: "🌧️",
  "High winds": "🌬️",
  Snowfall: "❄️",
};

const panel = "rounded-2xl border border-amber-100/20 bg-[#1a1016]/45 shadow-lg backdrop-blur-md";

const wrap180 = (d: number) => ((d + 540) % 360) - 180;

/**
 * A movable/scalable HUD cluster. In edit mode it can be dragged (offsets are
 * stored relative to its natural anchor) and scaled via the edit bar.
 */
function Slot(props: {
  id: string;
  layout: HudLayout;
  editMode: boolean;
  origin: string;
  style: React.CSSProperties;
  extraTransform?: string;
  selected: boolean;
  onSelect(id: string): void;
  onLayout(id: string, dx: number, dy: number, s: number): void;
  children: React.ReactNode;
}) {
  const st = props.layout[props.id] ?? { dx: 0, dy: 0, s: 1 };
  const drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!props.editMode) return;
    e.preventDefault();
    props.onSelect(props.id);
    drag.current = { x: e.clientX, y: e.clientY, dx: st.dx, dy: st.dy };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer — dragging still tracks moves over the slot */
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    props.onLayout(props.id, Math.round(d.dx + (e.clientX - d.x)), Math.round(d.dy + (e.clientY - d.y)), st.s);
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  return (
    <div
      className="absolute"
      style={{
        ...props.style,
        transform: `translate(${props.extraTransform ? `calc(${props.extraTransform} + ${st.dx}px)` : `${st.dx}px`}, ${st.dy}px) scale(${st.s})`,
        transformOrigin: props.origin,
        touchAction: props.editMode ? "none" : undefined,
        pointerEvents: props.editMode ? "auto" : undefined,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className={cn(
          "h-full w-full",
          props.editMode && "cursor-move outline outline-1 outline-dashed",
          props.selected ? "outline-amber-300" : "outline-amber-100/40",
        )}
      >
        {props.children}
      </div>
    </div>
  );
}

const COMPASS_W = 340;
const PX_PER_DEG = 2.4;
const CARDINALS: Record<number, string> = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };

function Compass(props: { stats: HudStats | null }) {
  const s = props.stats;
  const heading = s?.heading ?? 0;
  const ticks: React.ReactNode[] = [];
  for (let d = 0; d < 360; d += 15) {
    const rel = wrap180(d - heading);
    const x = COMPASS_W / 2 + rel * PX_PER_DEG;
    if (x < -24 || x > COMPASS_W + 24) continue;
    const card = CARDINALS[d];
    ticks.push(
      <div key={d} className="absolute top-0 flex flex-col items-center" style={{ left: x, transform: "translateX(-50%)" }}>
        <span className={cn("font-display leading-none", card ? "text-[13px] font-bold text-amber-100" : "text-[9px] text-amber-100/50")}>
          {card ?? "·"}
        </span>
        <span className={cn("mt-0.5 w-px bg-amber-100/60", card ? "h-2.5" : "h-1.5")} />
      </div>,
    );
  }
  const hdg = Math.round(((heading % 360) + 360) % 360);
  const card = CARDINALS[Math.round(hdg / 45) * 45 % 360] ?? "";
  return (
    <div className={cn(panel, "relative overflow-hidden px-2 pb-1.5 pt-2")} style={{ width: "min(340px, 40vw)" }}>
      <div className="relative mx-auto h-8" style={{ width: COMPASS_W }}>
        {ticks}
        <div className="absolute left-1/2 top-0 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent border-t-amber-200" />
        <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[#1a1016]/70 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#1a1016]/70 to-transparent" />
      </div>
      <div className="mt-0.5 text-center font-display text-[11px] font-bold tracking-wider text-amber-50">
        {String(hdg).padStart(3, "0")}°{card ? ` ${card}` : ""}
      </div>
    </div>
  );
}

export function Hud(props: {
  stats: HudStats | null;
  showHelp: boolean;
  muted: boolean;
  onPause: () => void;
  onMute: () => void;
  onHelp: () => void;
  onPhoto: () => void;
  onMap: () => void;
  friends: MapFriend[];
  minimapOn: boolean;
  species: "dragon" | "griffin" | "owl";
  onSpecies: () => void;
  touch: boolean;
  layout: HudLayout;
  editMode: boolean;
  onLayout(id: string, dx: number, dy: number, s: number): void;
  onExitEdit(): void;
}) {
  const s = props.stats;
  const biome = BIOMES[s?.biome ?? 0];
  const speed = s ? Math.round(Math.abs(s.speed) * 3.6) : 0;
  const [selected, setSelected] = useState<string | null>("compass");
  const selScale = selected ? (props.layout[selected]?.s ?? 1) : 1;
  const slotProps = {
    layout: props.layout,
    editMode: props.editMode,
    onLayout: props.onLayout,
    onSelect: setSelected,
  };

  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 select-none text-amber-50"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingRight: "env(safe-area-inset-right)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
      }}
    >
      {/* region */}
      <Slot id="region" {...slotProps} origin="top left" style={{ left: 12, top: 12 }} selected={selected === "region"}>
        <div className={cn(panel, "w-[190px] max-w-[46vw] px-4 py-3 sm:w-[220px]")}>
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.3em] text-amber-100/60">
            <span className={cn("h-2 w-2 rounded-full bg-gradient-to-br", biome.accent)} />
            {s?.aboveClouds ? "Above the clouds" : "Region"}
            <span className="ml-2 normal-case tracking-normal text-amber-100/75">
              {s ? `${s.clock} · ${s.timeLabel} · ${WEATHER_ICON[s.weather] ?? ""} ${s.weather}` : ""}
            </span>
          </div>
          <div className="mt-1 font-display text-base font-bold leading-tight tracking-wide sm:text-lg">{biome.name}</div>
          <div className="hidden font-serif-soft text-sm italic leading-snug text-amber-100/70 sm:block">{biome.sub}</div>
        </div>
      </Slot>

      {/* compass */}
      <Slot id="compass" {...slotProps} origin="top center" style={{ left: "50%", top: 10 }} extraTransform="-50%" selected={selected === "compass"}>
        <div className="hidden origin-top scale-[0.8] min-[540px]:block min-[1024px]:scale-100"><Compass stats={s} /></div>
      </Slot>

      {/* icon buttons — each one its own slot: drag + resize individually in edit mode */}
      {(
        [
          { id: "btn-pause", label: "Settings / Pause (Esc)", onClick: props.onPause, glyph: "\u275a\u275a" },
          { id: "btn-sound", label: "Sound (B)", onClick: props.onMute, glyph: props.muted ? "\ud83d\udd07" : "\u266a" },
          { id: "btn-map", label: "Map & Skins (M)", onClick: props.onMap, glyph: "\ud83d\uddfa\ufe0f" },
          { id: "btn-help", label: "Help (H)", onClick: props.onHelp, glyph: "?" },
          { id: "btn-photo", label: "Photo mode (C)", onClick: props.onPhoto, glyph: "\u25ce" },
          {
            id: "btn-species",
            label: "Change mount (G)",
            onClick: props.onSpecies,
            glyph: props.species === "dragon" ? "\ud83d\udc09" : props.species === "owl" ? "\ud83e\udd89" : "\ud83e\udd85",
          },
        ] as const
      ).map((b, i, arr) => {
        const pitch = props.touch ? 50 : 38;
        return (
          <Slot
            key={b.id}
            id={b.id}
            {...slotProps}
            origin="top right"
            style={{ right: 12 + (arr.length - 1 - i) * pitch, top: 12 }}
            selected={selected === b.id}
          >
            <div className={cn("pointer-events-auto", props.touch && "[&>button]:h-11 [&>button]:w-11 [&>button]:text-base")}>
              <IconButton label={b.label} onClick={b.onClick}>
                {b.glyph}
              </IconButton>
            </div>
            {b.id === "btn-species" && s && !s.canSwitch && (
              <div className="mt-1.5 w-24 -translate-x-8 text-right text-[10px] uppercase tracking-[0.2em] text-amber-100/50">
                land to swap mount
              </div>
            )}
          </Slot>
        );
      })}

      {/* minimap */}
      {props.minimapOn && (
        <Slot
          id="minimap"
          {...slotProps}
          origin={props.touch ? "top right" : "bottom left"}
          style={props.touch ? { right: 12, top: 72 } : { left: 12, bottom: 140 }}
          selected={selected === "minimap"}
        >
          <MinimapView px={s?.px ?? 0} pz={s?.pz ?? 0} heading={s?.heading ?? 0} friends={props.friends} />
        </Slot>
      )}

      {/* flight data */}
      <Slot
        id="flight"
        {...slotProps}
        origin={props.touch ? "top left" : "bottom left"}
        style={props.touch ? { left: 12, top: 112 } : { left: 12, bottom: 12 }}
        selected={selected === "flight"}
      >
        <div className={cn(panel, "w-44 px-4 py-3 sm:w-52")}>
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] uppercase tracking-[0.3em] text-amber-100/60">{s?.mode ?? "Hovering"}</span>
            <span className="text-[10px] tabular-nums text-amber-100/40">{s ? `${s.fps} fps${s.ping >= 0 ? ` \u00b7 ${s.ping}ms` : ""}` : ""}</span>
          </div>
          <div className="mt-1 flex items-end gap-1">
            <span className="font-display text-3xl font-bold tabular-nums leading-none">{speed}</span>
            <span className="pb-0.5 text-xs text-amber-100/60">km/h</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className={cn("h-full rounded-full bg-gradient-to-r", s?.mode === "Diving" ? "from-orange-400 to-red-400" : "from-teal-300 to-amber-300")}
              style={{ width: `${Math.min(100, ((s?.speed ?? 0) / 150) * 100)}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-xs text-amber-100/70">
            <span>Altitude</span>
            <span className="font-semibold tabular-nums text-amber-50">{s ? Math.round(s.altitude) : 0} m</span>
          </div>
          {s && s.edge > 0.03 && (
            <div
              className={cn(
                "mt-2 rounded-lg border border-red-300/30 bg-red-400/10 px-2 py-1 text-center text-[11px] font-semibold text-red-100",
                s.edge > 0.55 && "animate-pulse",
              )}
            >
              🌪️ Realm's edge — the wind turns you back
            </div>
          )}
        </div>
      </Slot>

      {props.showHelp && !props.touch && !props.editMode && (
        <div className={cn(panel, "absolute bottom-5 right-5 hidden px-4 py-3 min-[1240px]:block")}>
          <ul className="space-y-1">
            {CONTROLS.map((c) => (
              <li key={c.label} className="flex items-center gap-2 text-xs text-amber-50/80">
                <span className="flex w-36 gap-1">{c.keys}</span>
                {c.label}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Edit-UI bar */}
      {props.editMode && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex w-[min(560px,92vw)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-200/40 bg-[#1c1219]/90 px-4 py-3 shadow-2xl backdrop-blur-md">
          <div className="min-w-0 flex-1">
            <div className="font-display text-xs font-bold tracking-wider text-amber-100">✥ EDIT UI</div>
            <div className="truncate text-[11px] text-amber-100/60">Drag any panel to move it · select then scale</div>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-amber-100/75">
            Size
            <input
              type="range"
              min={60}
              max={160}
              value={Math.round(selScale * 100)}
              disabled={!selected}
              onChange={(e) => {
                if (!selected) return;
                const cur = props.layout[selected] ?? { dx: 0, dy: 0, s: 1 };
                props.onLayout(selected, cur.dx, cur.dy, Number(e.target.value) / 100);
              }}
              className="w-28 accent-amber-300"
            />
            <span className="w-9 tabular-nums">{Math.round(selScale * 100)}%</span>
          </label>
          <button
            onClick={() => {
              setSelected(null);
              props.onExitEdit();
            }}
            className="rounded-full bg-amber-300 px-4 py-1.5 font-display text-xs font-bold tracking-wider text-stone-900 hover:brightness-110"
          >
            DONE
          </button>
        </div>
      )}
    </div>
  );
}

function IconButton({ children, label, onClick }: { children: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={(e) => {
        onClick();
        e.currentTarget.blur();
      }}
      className={cn(panel, "flex h-8 w-8 items-center justify-center !rounded-full text-xs hover:bg-amber-200/20")}
    >
      {children}
    </button>
  );
}
