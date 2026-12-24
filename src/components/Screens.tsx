import { useState } from "react";
import type { Species } from "../game/dragon";
import { DRAGON_SKINS, type DragonSkinId } from "../game/dragonSkins";
import type { Quality } from "../game/game";
import { GRIFFIN_SKINS, type GriffinSkinId } from "../game/griffinSkins";
import { cn } from "../utils/cn";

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
  { keys: <Key wide>G</Key>, label: "Change mount: dragon / griffin" },
  { keys: <Key wide>Mouse</Key>, label: "Look around" },
];

const QUALITY_LABELS: { id: Quality; label: string }[] = [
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

export function LoadingScreen({ progress, label, leaving }: { progress: number; label: string; leaving: boolean }) {
  return (
    <div
      className={cn(
        "absolute inset-0 z-40 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_50%_65%,#7a3a1c_0%,#35183a_45%,#0f0b18_100%)] transition-opacity duration-1000",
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

export function TitleScreen(props: { onStart: () => void; quality: Quality; onQuality: (q: Quality) => void; leaving: boolean }) {
  return (
    <div
      className={cn(
        "absolute inset-0 z-30 flex items-center transition-opacity duration-700",
        props.leaving && "pointer-events-none opacity-0",
      )}
    >
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#140a12]/85 via-[#140a12]/45 to-transparent" />
      <div className="title-panel relative ml-[6vw] max-h-full max-w-md overflow-y-auto py-8 pr-4">
        <p className="font-serif-soft text-lg italic text-amber-200/90">A dragon-rider's journey</p>
        <h1 className="mt-1 font-display text-5xl font-black leading-none tracking-[0.12em] text-transparent sm:text-6xl bg-clip-text bg-gradient-to-b from-amber-50 via-amber-200 to-orange-400 drop-shadow-[0_4px_18px_rgba(0,0,0,0.5)]">
          SkyBorn
        </h1>
        <h2 className="mt-2 font-display text-base font-semibold tracking-[0.28em] text-amber-100/90">ABOVE THE FORGOTTEN REALM</h2>
        <p className="mt-4 font-serif-soft text-lg leading-snug text-amber-50/80">
          Ride the turquoise dragon through golden maple valleys, mossy waterfall gorges and peaks that pierce a sea of cloud. Fly through lantern
          gates to set them ablaze with golden sparks.
        </p>
        <ul className="mt-5 space-y-1.5">
          {CONTROLS.map((c) => (
            <li key={c.label} className="flex items-center gap-3 text-sm text-amber-50/85">
              <span className="flex w-36 shrink-0 gap-1">{c.keys}</span>
              <span>{c.label}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-amber-100/55">Release every key and your dragon settles into a steady hover.</p>
        <div className="mt-6 flex flex-wrap items-center gap-5">
          <button
            onClick={props.onStart}
            className="group relative overflow-hidden rounded-full bg-gradient-to-b from-red-500 to-red-800 px-9 py-3.5 font-display text-sm font-bold tracking-[0.25em] text-amber-50 shadow-[0_10px_35px_rgba(220,60,30,0.45)] ring-1 ring-amber-200/60 transition hover:scale-[1.04] hover:brightness-110"
          >
            TAKE FLIGHT
          </button>
          <QualityPicker value={props.quality} onChange={props.onQuality} />
        </div>
        <p className="mt-3 text-[11px] uppercase tracking-[0.2em] text-amber-100/40">or press Enter · sound on for the full journey</p>
      </div>
    </div>
  );
}

interface SkinPreview {
  id: string;
  name: string;
  desc: string;
  swatches: readonly string[];
}

/** One mount's skin list in the pause menu (shared by dragon & griffin). */
function SkinSection(props: {
  title: string;
  skins: readonly SkinPreview[];
  selectedId: string;
  isActiveSpecies: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[10px] uppercase tracking-[0.25em] text-amber-100/55">{props.title}</span>
        <span className="text-[11px] text-amber-100/45">Click a skin to equip</span>
      </div>
      <div className="space-y-1.5">
        {props.skins.map((skin) => {
          const active = props.isActiveSpecies && props.selectedId === skin.id;
          const selected = props.selectedId === skin.id;
          return (
            <button
              key={skin.id}
              onClick={() => props.onPick(skin.id)}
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
                    <span className="rounded-full bg-amber-300 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-stone-900">
                      Active
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] text-amber-100/60">{skin.desc}</div>
              </div>
            </button>
          );
        })}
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
  species: Species;
  onSpecies: (sp: Species) => void;
  griffinSkin: GriffinSkinId;
  onGriffinSkin: (id: GriffinSkinId) => void;
  dragonSkin: DragonSkinId;
  onDragonSkin: (id: DragonSkinId) => void;
}) {
  const [tab, setTab] = useState<"settings" | "skins">("settings");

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
        <p className="mt-0.5 text-center font-serif-soft text-sm italic text-amber-100/60">
          {props.species === "griffin" ? "The griffin waits on the wind." : "The dragon waits on the wind."}
        </p>

        {/* Settings / Skins Tabs */}
        <div className="mt-3 flex rounded-full border border-amber-100/20 bg-black/35 p-1">
          {(["settings", "skins"] as const).map((id) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                "flex-1 rounded-full py-1.5 font-display text-xs font-semibold uppercase tracking-[0.2em] transition",
                tab === id ? "bg-amber-300 text-stone-900 shadow" : "text-amber-100/75 hover:text-amber-50",
              )}
            >
              {id === "settings" ? "Settings" : "Skins"}
            </button>
          ))}
        </div>

        {tab === "settings" ? (
          <>
            <div className="my-4 space-y-1">
              {toggle("Sound", null, !props.muted, props.onMute)}
              {toggle(
                "Mouse flight controls",
                props.mouseControls ? "ON — move mouse to steer up, down, left & right" : "OFF — regular keyboard steering (mouse looks around)",
                props.mouseControls,
                props.onMouseControls,
              )}
              {toggle("Invert pitch", props.invert ? "W / mouse-up dives" : "W / mouse-up climbs", props.invert, props.onInvert)}
            </div>
            <div className="flex justify-center">
              <QualityPicker value={props.quality} onChange={props.onQuality} />
            </div>
            <ul className="mt-4 space-y-1 border-t border-amber-100/10 pt-3">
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
              <li className="pt-1 text-xs text-amber-100/50">M mute · H help · C photo mode · Esc pause · G change mount</li>
            </ul>
          </>
        ) : (
          <div className="my-4 space-y-4">
            {/* Active Mount Selector */}
            <div>
              <div className="mb-1.5 text-[10px] uppercase tracking-[0.25em] text-amber-100/55">Mount</div>
              <div className="flex gap-2">
                {(["dragon", "griffin"] as const).map((sp) => (
                  <button
                    key={sp}
                    onClick={() => props.onSpecies(sp)}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-2 rounded-xl border py-2 text-xs font-semibold uppercase tracking-[0.18em] transition",
                      props.species === sp
                        ? "border-amber-300 bg-amber-300/20 text-amber-100"
                        : "border-amber-100/15 bg-black/25 text-amber-100/70 hover:bg-white/5",
                    )}
                  >
                    <span>{sp === "dragon" ? "🐉" : "🦅"}</span>
                    {sp}
                  </button>
                ))}
              </div>
            </div>

            {/* Dragon & Griffin Skins Lists */}
            <SkinSection
              title="Dragon Skins"
              skins={DRAGON_SKINS}
              selectedId={props.dragonSkin}
              isActiveSpecies={props.species === "dragon"}
              onPick={(id) => {
                props.onDragonSkin(id as DragonSkinId);
                if (props.species !== "dragon") props.onSpecies("dragon");
              }}
            />
            <SkinSection
              title="Griffin Skins"
              skins={GRIFFIN_SKINS}
              selectedId={props.griffinSkin}
              isActiveSpecies={props.species === "griffin"}
              onPick={(id) => {
                props.onGriffinSkin(id as GriffinSkinId);
                if (props.species !== "griffin") props.onSpecies("griffin");
              }}
            />
          </div>
        )}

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
