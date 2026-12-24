import type { HudStats } from "../game/game";
import { cn } from "../utils/cn";
import { CONTROLS } from "./Screens";

export const REGIONS = [
  { name: "Golden Autumn Valley", sub: "Maple groves, lantern gates and river villages", accent: "from-amber-300 to-orange-500" },
  { name: "Mossy Waterfall Canyon", sub: "Blue-green gorges where the falls never sleep", accent: "from-teal-200 to-emerald-500" },
  { name: "High Cloud Peaks", sub: "Snow-crowned summits above a sea of cloud", accent: "from-sky-100 to-indigo-300" },
];

const compass = (h: number) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(h / 45) % 8];

const panel = "rounded-2xl border border-amber-100/20 bg-[#1a1016]/45 shadow-lg backdrop-blur-md";

export function Hud(props: {
  stats: HudStats | null;
  region: number;
  showHelp: boolean;
  muted: boolean;
  onPause: () => void;
  onMute: () => void;
  onHelp: () => void;
  onPhoto: () => void;
  species: "dragon" | "griffin";
  onSpecies: () => void;
  minimapRef: (c: HTMLCanvasElement | null) => void;
  touch: boolean;
}) {
  const s = props.stats;
  const r = REGIONS[props.region] ?? REGIONS[0];
  const speed = s ? Math.round(Math.abs(s.speed) * 3.6) : 0;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none text-amber-50">
      {/* region */}
      <div className={cn(panel, "absolute left-3 top-3 max-w-[60vw] px-4 py-3 sm:left-5 sm:top-5")}>
        <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.3em] text-amber-100/60">
          <span className={cn("h-2 w-2 rounded-full bg-gradient-to-br", r.accent)} />
          {s?.aboveClouds ? "Above the clouds" : "Region"}
        </div>
        <div className="mt-1 font-display text-base font-bold tracking-wider sm:text-lg">{r.name}</div>
        <div className="hidden font-serif-soft text-sm italic text-amber-100/70 sm:block">{r.sub}</div>
      </div>

      {/* minimap */}
      <div className="absolute right-3 top-3 flex flex-col items-center gap-2 sm:right-5 sm:top-5">
        <div className="relative rounded-full bg-gradient-to-b from-amber-200/80 to-amber-700/70 p-[3px] shadow-xl">
          <canvas ref={props.minimapRef} width={220} height={220} className="h-28 w-28 rounded-full sm:h-40 sm:w-40" />
          <span className="absolute left-1/2 top-1 -translate-x-1/2 font-display text-[10px] font-bold text-white drop-shadow">N</span>
        </div>
        <div className={cn(panel, "px-3 py-1 text-xs font-semibold tabular-nums")}>
          {s ? `${compass(s.heading)} ${Math.round(s.heading)}°` : "—"}
        </div>
        <div className="pointer-events-auto flex gap-1.5">
          <IconButton label="Settings / Pause (Esc)" onClick={props.onPause}>❚❚</IconButton>
          <IconButton label="Sound (M)" onClick={props.onMute}>{props.muted ? "🔇" : "♪"}</IconButton>
          <IconButton label="Help (H)" onClick={props.onHelp}>?</IconButton>
          <IconButton label="Photo mode (C)" onClick={props.onPhoto}>◎</IconButton>
          <IconButton label="Change mount (G)" onClick={props.onSpecies}>
            {props.species === "dragon" ? "🐉" : "🦅"}
          </IconButton>
        </div>
      </div>

      {/* flight data */}
      <div className={cn(panel, "absolute left-3 w-44 px-4 py-3 sm:left-5 sm:w-52", props.touch ? "top-28" : "bottom-5")}>
        <div className="flex items-baseline justify-between">
          <span className="text-[10px] uppercase tracking-[0.3em] text-amber-100/60">{s?.mode ?? "Hovering"}</span>
          <span className="text-[10px] tabular-nums text-amber-100/40">{s ? `${s.fps} fps` : ""}</span>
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
      </div>

      {/* lanterns */}
      <div
        className={cn(
          panel,
          "absolute flex items-center gap-5 whitespace-nowrap px-5 py-2.5",
          props.touch
            ? "left-1/2 top-24 -translate-x-1/2 scale-90"
            : "bottom-5 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2",
        )}
      >
        <div className="flex items-center gap-2">
          <Lantern />
          <div>
            <div className="font-display text-lg font-bold leading-none tabular-nums">{s?.lanterns ?? 0}</div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-amber-100/60">Lanterns lit</div>
          </div>
        </div>
        <div className="h-7 w-px bg-amber-100/20" />
        <div className="flex items-center gap-2">
          <span className="text-xl text-red-400">⛩</span>
          <div>
            <div className="font-display text-lg font-bold leading-none tabular-nums">{s?.gates ?? 0}</div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-amber-100/60">Gates passed</div>
          </div>
        </div>
      </div>

      {props.showHelp && !props.touch && (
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

function Lantern() {
  return (
    <svg viewBox="0 0 24 32" className="h-7 w-5 drop-shadow-[0_0_6px_rgba(255,160,60,0.9)]">
      <path d="M12 0v4" stroke="#f5c15a" strokeWidth="1.5" />
      <rect x="7" y="4" width="10" height="3" rx="1" fill="#3a1a10" />
      <ellipse cx="12" cy="16" rx="10" ry="10" fill="#ff7a2a" />
      <ellipse cx="12" cy="16" rx="5" ry="10" fill="#ffb347" />
      <rect x="7" y="25" width="10" height="3" rx="1" fill="#3a1a10" />
      <path d="M12 28v4" stroke="#e0352a" strokeWidth="2" />
    </svg>
  );
}
