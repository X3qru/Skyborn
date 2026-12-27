import type { Quality } from "../game/game";
import { cn } from "../utils/cn";
import { useEffect, useState } from "react";

export function Key({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-amber-100/30 bg-black/35 px-1.5 font-sans text-[11px] font-semibold text-amber-50 shadow-[0_2px_0_rgba(255,226,170,0.18)]",
        wide && "min-w-16",
      )}
    >
      {children}
    </kbd>
  );
}

export const CONTROLS: { keys: React.ReactNode; label: string }[] = [
  { keys: (<><Key>Ctrl</Key><Key wide>Space</Key></>), label: "Move forward (L/R Ctrl or Space)" },
  { keys: (<><Key>W</Key><Key>↑</Key></>), label: "Fly up · walk, climb & swim forward" },
  { keys: (<><Key>S</Key><Key>↓</Key></>), label: "Fly down · walk & swim backward" },
  { keys: (<><Key>A</Key><Key>D</Key><Key>←</Key><Key>→</Key></>), label: "Turn left / right (also Q / E)" },
  { keys: (<><Key>P</Key><Key>Ctrl ×2</Key></>), label: "Take off / land (or Space ×2)" },
  { keys: <Key wide>L Shift</Key>, label: "Sprint · dive while looking down" },
  { keys: <Key wide>G</Key>, label: "Change mount anytime: dragon / griffin / owl" },
  { keys: <Key wide>M</Key>, label: "Map · Skins" },
  { keys: <Key wide>Mouse</Key>, label: "Look around" },
];

export const TOUCH_HINTS = [
  "🕹️ Left joystick — steer, climb & dive",
  "🚀 Hold FLY to fly · Dive button to sprint down",
  "👆 Drag the sky to look around · pinch to zoom",
  "🦅 Bird button (top right) — switch mount anytime",
  "🛬 Land button — double-tap FLY to take off again",
];

const QUALITY_LABELS: { id: Quality; label: string }[] = [
  { id: "potato", label: "🥔 Potato" },
  { id: "very_low", label: "Very Low" },
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

export function QualityPicker({ value, onChange }: { value: Quality; onChange: (q: Quality) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span className="font-serif-soft text-sm text-amber-100/70">Graphics</span>
      <div className="flex rounded-full border border-amber-100/20 bg-black/30 p-1">
        {QUALITY_LABELS.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => onChange(id)}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap tracking-wide transition",
              value === id ? "bg-amber-300 text-stone-900" : "text-amber-100/75 hover:text-amber-50",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ResolutionSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-2.5 text-sm text-amber-100/85">
      <span className="font-serif-soft">Resolution</span>
      <input
        type="range"
        min={0.5}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-28 accent-amber-300"
        aria-label="Render resolution"
      />
      <span className="w-10 text-xs text-amber-100/60">{Math.round(value * 100)}%</span>
    </label>
  );
}

export function LoadingScreen({ progress, label, leaving }: { progress: number; label: string; leaving: boolean }) {
  // Fully remove ourselves shortly after the fade starts — a lingering
  // overlay on slow devices left the loading screen stacked over the title.
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setGone(true), 550);
    return () => clearTimeout(t);
  }, [leaving]);
  if (gone) return null;
  return (
    <div
      className={cn(
        "absolute inset-0 z-40 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_50%_65%,#7a3a1c_0%,#35183a_45%,#0f0b18_100%)] transition-opacity duration-500",
        leaving && "pointer-events-none opacity-0",
      )}
    >
      <Seal />
      <h1 className="mt-6 font-display text-3xl font-bold tracking-[0.35em] text-amber-100 sm:text-4xl">SkyBorn</h1>
      <p className="mt-2 font-serif-soft text-lg italic text-amber-200/70">Above the Forgotten Realm</p>
      <div className="mt-10 h-1.5 w-64 overflow-hidden rounded-full bg-amber-100/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-orange-500 via-amber-300 to-yellow-100 transition-[width] duration-300"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>
      <p className="mt-3 text-xs uppercase tracking-[0.25em] text-amber-100/50">{label}</p>
    </div>
  );
}

function Seal() {
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 animate-[drift_6s_ease-in-out_infinite]">
      <circle cx="32" cy="32" r="30" fill="none" stroke="#f5c15a" strokeWidth="1.5" opacity="0.7" />
      <path d="M12 38c8-2 10-14 20-14 7 0 9 6 16 4-3 6-9 7-13 6 2 4 8 6 14 4-6 9-20 10-26 3-3 2-7 1-11-3z" fill="#1fb3bd" />
      <path d="M30 24c-2-7 3-13 12-15-3 4-2 8 1 10-4-1-8 1-9 6z" fill="#ff7a1f" />
      <circle cx="42" cy="30" r="1.6" fill="#ffcf5a" />
    </svg>
  );
}

export function TitleScreen(props: {
  onStart: () => void;
  quality: Quality;
  onQuality: (q: Quality) => void;
  leaving: boolean;
  username: string;
  onUsername: (v: string) => void;
  password: string;
  onPassword: (v: string) => void;
  authMode: "login" | "signup";
  onAuthMode: (m: "login" | "signup") => void;
  authError: string | null;
  account: string | null;
  onLogout: () => void;
  onPlayOffline: () => void;
  touch: boolean;
  nameTaken: boolean;
  joining: boolean;
  resScale: number;
  onResScale: (v: number) => void;
}) {
  return (
    <div
      className={cn(
        "absolute inset-0 z-30 flex items-center transition-opacity duration-700",
        props.leaving && "pointer-events-none opacity-0",
      )}
    >
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#140a12]/85 via-[#140a12]/45 to-transparent" />
      <div className="title-panel relative ml-[6vw] max-h-full max-w-md overflow-y-auto py-8 pr-4 [@media(max-height:640px)]:py-3">
        <p className="font-serif-soft text-lg italic text-amber-200/90">A dragon-rider's journey</p>
        <h1 className="mt-1 font-display text-5xl font-black leading-none tracking-[0.12em] text-transparent sm:text-6xl [@media(max-height:640px)]:text-4xl bg-clip-text bg-gradient-to-b from-amber-50 via-amber-200 to-orange-400 drop-shadow-[0_4px_18px_rgba(0,0,0,0.5)]">
          SkyBorn
        </h1>
        <h2 className="mt-2 font-display text-base font-semibold tracking-[0.28em] text-amber-100/90">ABOVE THE FORGOTTEN REALM</h2>
        <p className="mt-4 font-serif-soft text-lg leading-snug text-amber-50/80 [@media(max-height:640px)]:hidden">
          Ride across a vast island of six wild biomes — golden valleys, emerald jungles, mossy gorges, crimson dunes, frozen tundra and peaks that
          pierce a sea of cloud. Every biome is open and every plumage is yours — and one secret mount still sleeps, waiting for a whispered word.
        </p>
        {props.touch ? (
          <ul className="mt-5 space-y-1.5 text-sm text-amber-50/85">
            {TOUCH_HINTS.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : (
          <ul className="mt-5 space-y-1.5 [@media(max-height:640px)]:hidden">
            {CONTROLS.map((c) => (
              <li key={c.label} className="flex items-center gap-3 text-sm text-amber-50/85">
                <span className="flex w-36 shrink-0 gap-1">{c.keys}</span>
                <span>{c.label}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-amber-100/55 [@media(max-height:640px)]:hidden">
          {props.touch ? "Release the pads and your dragon settles into a steady hover." : "Release every key and your dragon settles into a steady hover."}
        </p>
        <div className="mt-5">
          {props.account ? (
            <div>
              <p className="font-display text-[11px] font-bold tracking-[0.25em] text-amber-100/70">RIDER ACCOUNT</p>
              <p className="mt-1.5 text-lg text-amber-50">
                Welcome back, <span className="font-display font-bold text-amber-200">{props.account}</span> 🐉
              </p>
              <button onClick={props.onLogout} className="mt-0.5 text-xs font-semibold text-red-200/80 underline-offset-2 hover:text-red-100 hover:underline">
                Log out
              </button>
            </div>
          ) : (
            <>
              <div className="flex w-64 items-center justify-between gap-2">
                <label htmlFor="skyborn-username" className="font-display text-[11px] font-bold tracking-[0.25em] text-amber-100/70">
                  RIDER NAME
                </label>
                <div className="flex rounded-full border border-amber-100/25 bg-black/40 p-0.5">
                  {(["login", "signup"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => props.onAuthMode(m)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition",
                        props.authMode === m ? "bg-amber-300 text-stone-900" : "text-amber-100/70 hover:text-amber-50",
                      )}
                    >
                      {m === "login" ? "Log in" : "Sign up"}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="skyborn-username"
                value={props.username}
                onChange={(e) => props.onUsername(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                maxLength={20}
                placeholder="Skyfarer"
                autoComplete="username"
                className="mt-1.5 w-64 rounded-full bg-white/10 px-4 py-2 text-base text-amber-50 outline-none ring-1 ring-amber-100/30 placeholder:text-amber-100/40 focus:ring-amber-200/80"
              />
              <label htmlFor="skyborn-password" className="mt-3 block font-display text-[11px] font-bold tracking-[0.25em] text-amber-100/70">
                PASSWORD
              </label>
              <input
                id="skyborn-password"
                type="password"
                value={props.password}
                onChange={(e) => props.onPassword(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") props.onStart();
                }}
                maxLength={72}
                placeholder="••••••••"
                autoComplete={props.authMode === "signup" ? "new-password" : "current-password"}
                className="mt-1.5 w-64 rounded-full bg-white/10 px-4 py-2 text-base text-amber-50 outline-none ring-1 ring-amber-100/30 placeholder:text-amber-100/40 focus:ring-amber-200/80"
              />
              {(props.authError || props.nameTaken) && (
                <p className="mt-2 max-w-64 text-xs font-semibold text-red-300">
                  ✖ {props.authError ?? "That name is already in use in this sky — pick another name to enter."}
                </p>
              )}
            </>
          )}
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-5">
          <button
            onClick={props.onStart}
            disabled={props.joining}
            className="group relative overflow-hidden rounded-full bg-gradient-to-b from-red-500 to-red-800 px-9 py-3.5 font-display text-sm font-bold tracking-[0.25em] text-amber-50 shadow-[0_10px_35px_rgba(220,60,30,0.45)] ring-1 ring-amber-200/60 transition hover:scale-[1.04] hover:brightness-110"
          >
            {props.joining ? "ENTERING THE SKY…" : "TAKE FLIGHT"}
          </button>
          <QualityPicker value={props.quality} onChange={props.onQuality} />
        </div>
        {!props.account && (
          <button onClick={props.onPlayOffline} className="mt-3 text-xs font-semibold text-amber-200/70 underline-offset-2 hover:text-amber-100 hover:underline">
            Play offline — no account needed
          </button>
        )}
        <div className="mt-4">
          <ResolutionSlider value={props.resScale} onChange={props.onResScale} />
        </div>
        <p className="mt-3 text-[11px] uppercase tracking-[0.2em] text-amber-100/40">{props.touch ? "sound on for the full journey" : "or press Enter · sound on for the full journey"}</p>
      </div>
    </div>
  );
}

export function PauseMenu(props: {
  onResume: () => void;
  quality: Quality;
  onQuality: (q: Quality) => void;
  muted: boolean;
  onMute: () => void;
  invert: boolean;
  onInvert: () => void;
  mouseControls: boolean;
  onMouseControls: () => void;
  editHud: boolean;
  onEditHud(): void;
  username: string;
  touch: boolean;
  players: number;
  resScale: number;
  onResScale: (v: number) => void;
  touchStyle: "joystick" | "arrows" | "off";
  onTouchStyle: (s: "joystick" | "arrows" | "off") => void;
  minimap: boolean;
  onMinimap: () => void;
  nameTaken: boolean;
  account: string | null;
  onLogout: () => void;
}) {
  const toggle = (label: string, sub: string | null, on: boolean, fn: () => void) => (
    <button onClick={fn} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-amber-50/90 transition hover:bg-white/5">
      <div>
        <div>{label}</div>
        {sub && <div className="text-[11px] text-amber-100/50">{sub}</div>}
      </div>
      <span className={cn("h-5 w-9 shrink-0 rounded-full p-0.5 transition", on ? "bg-amber-400" : "bg-white/15")}>
        <span className={cn("block h-4 w-4 rounded-full bg-white transition", on && "translate-x-4")} />
      </span>
    </button>
  );

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 p-3 backdrop-blur-sm">
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-amber-200/25 bg-[#1c1219]/92 p-5 shadow-2xl">
        <h3 className="text-center font-display text-lg font-bold tracking-[0.3em] text-amber-100">RESTING</h3>
        <p className="mt-0.5 text-center font-serif-soft text-sm italic text-amber-100/60">The mount waits on the wind.</p>
        <p className="mt-1.5 text-center font-display text-[11px] font-bold uppercase tracking-[0.3em] text-amber-200/85">{props.username}</p>
        {props.account && (
          <p className="mt-1 text-center">
            <button onClick={props.onLogout} className="text-[11px] font-semibold text-red-200/80 underline-offset-2 hover:text-red-100 hover:underline">
              Log out ({props.account})
            </button>
          </p>
        )}
        {props.nameTaken && (
          <p className="mt-1 text-center text-[11px] font-semibold text-red-300">✖ Name taken — you're flying under your previous name</p>
        )}

        <div className="my-4 space-y-1">
          {toggle("Sound", null, !props.muted, props.onMute)}
          {toggle("Minimap", props.minimap ? "Live map in the corner — riders & sky isles" : "Corner map hidden", props.minimap, props.onMinimap)}
          {!props.touch &&
            toggle(
              "Mouse flight controls",
              props.mouseControls ? "ON — move mouse to steer up, down, left & right" : "OFF — regular keyboard steering (mouse looks around)",
              props.mouseControls,
              props.onMouseControls,
            )}
          {toggle("Invert pitch", props.invert ? "W / mouse-up dives" : "W / mouse-up climbs", props.invert, props.onInvert)}
          {toggle("Edit HUD layout", props.touch ? "Drag panels, joystick and buttons anywhere" : "Drag panels anywhere and scale them", props.editHud, props.onEditHud)}
        </div>
        {props.touch && (
          <div className="mb-3 flex items-center justify-center gap-2.5">
            <span className="font-serif-soft text-sm text-amber-100/70">Touch controls</span>
            <div className="flex rounded-full border border-amber-100/20 bg-black/30 p-1">
              {(
                [
                  ["joystick", "Joystick"],
                  ["arrows", "Arrow keys"],
                  ["off", "Off"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => props.onTouchStyle(id)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap tracking-wide transition",
                    props.touchStyle === id ? "bg-amber-300 text-stone-900" : "text-amber-100/75 hover:text-amber-50",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-col items-center gap-3">
          <QualityPicker value={props.quality} onChange={props.onQuality} />
          <ResolutionSlider value={props.resScale} onChange={props.onResScale} />
        </div>
        <div className="mt-4 rounded-xl border border-amber-100/15 bg-black/25 px-3 py-2.5 text-center text-[12px] text-amber-100/75">
          🗺️ The full map and all your <b>Skins</b> live here — press <b>M</b>. No quests, no locks: the whole island is open to explore — only the shimmering wind-wall at the realm's edge gently turns you back.
        </div>
        {props.players > 0 && (
          <div className="mt-2 rounded-xl border border-sky-200/20 bg-sky-400/10 px-3 py-2 text-center text-[12px] text-sky-100/85">
            🌐 Multiplayer — {props.players === 1 ? "you're riding solo right now" : `${props.players} riders share the sky`}
          </div>
        )}
        <ul className="mt-4 space-y-1 border-t border-amber-100/10 pt-3">
          {props.touch ? (
            <>
              {TOUCH_HINTS.map((h) => (
                <li key={h} className="text-xs text-amber-50/70">{h}</li>
              ))}
              <li className="pt-1 text-xs text-amber-100/50">Top-right buttons: pause · sound · map &amp; skins · photo · mount</li>
            </>
          ) : (
            <>
              {props.mouseControls && (
                <li className="flex items-center gap-3 pb-1 text-xs text-amber-200">
                  <span className="flex w-36 shrink-0 gap-1">
                    <Key wide>Mouse</Key>
                  </span>
                  <span>Steer up, down, left &amp; right</span>
                </li>
              )}
              {CONTROLS.map((c) => (
                <li key={c.label} className="flex items-center gap-3 text-xs text-amber-50/70">
                  <span className="flex w-36 shrink-0 gap-1">{c.keys}</span>
                  <span>{c.label}</span>
                </li>
              ))}
              <li className="pt-1 text-xs text-amber-100/50">M map · B sound · H help · C photo mode · Esc pause · G change mount (anytime)</li>
            </>
          )}
        </ul>

        <button
          onClick={props.onResume}
          className="mt-3 w-full rounded-full bg-gradient-to-b from-amber-200 to-amber-400 py-2 font-display text-sm font-bold tracking-[0.25em] text-stone-900 hover:brightness-110"
        >
          RESUME
        </button>
      </div>
    </div>
  );
}
