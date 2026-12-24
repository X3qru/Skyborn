import { useCallback, useEffect, useRef, useState } from "react";
import { Hud, REGIONS } from "./components/Hud";
import { LoadingScreen, PauseMenu, TitleScreen } from "./components/Screens";
import { TouchControls } from "./components/TouchControls";
import { Game, type HudStats, type Quality } from "./game/game";
import type { Species } from "./game/dragon";
import { DRAGON_SKINS, type DragonSkinId } from "./game/dragonSkins";
import { GRIFFIN_SKINS, type GriffinSkinId } from "./game/griffinSkins";

function loadGriffinSkin(): GriffinSkinId {
  try {
    const saved = localStorage.getItem("skyborne_griffin_skin");
    if (saved && GRIFFIN_SKINS.some((s) => s.id === saved)) return saved as GriffinSkinId;
  } catch {
    // ignore storage errors
  }
  return "original";
}

function loadDragonSkin(): DragonSkinId {
  try {
    const saved = localStorage.getItem("skyborne_dragon_skin");
    if (saved && DRAGON_SKINS.some((s) => s.id === saved)) return saved as DragonSkinId;
  } catch {
    // ignore storage errors
  }
  return "original";
}

function loadMouseControls(): boolean {
  try {
    return localStorage.getItem("skyborne_mouse_controls") === "1";
  } catch {
    return false;
  }
}

const params = new URLSearchParams(window.location.search);
const isTouch = window.matchMedia?.("(pointer: coarse)").matches ?? false;

function defaultQuality(): Quality {
  const q = params.get("q");
  if (q === "very_low" || q === "verylow" || q === "potato") return "very_low";
  if (q === "low" || q === "medium" || q === "high") return q;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (cores <= 2) return "very_low";
  if (isTouch) return "low";
  return cores >= 8 ? "high" : "medium";
}

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [phase, setPhase] = useState<"loading" | "title" | "playing">("loading");
  const [progress, setProgress] = useState({ p: 0, label: "Waking the dragon…" });
  const [paused, setPaused] = useState(false);
  const [stats, setStats] = useState<HudStats | null>(null);
  const [region, setRegion] = useState(0);
  const [banner, setBanner] = useState<{ id: number; key: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const [quality, setQuality] = useState<Quality>(defaultQuality);
  const [muted, setMuted] = useState(false);
  const [invert, setInvert] = useState(false);
  const [mouseControls, setMouseControls] = useState(loadMouseControls);
  const [showHelp, setShowHelp] = useState(true);
  const [species, setSpecies] = useState<Species>("dragon");
  const [griffinSkin, setGriffinSkin] = useState<GriffinSkinId>(loadGriffinSkin);
  const [dragonSkin, setDragonSkin] = useState<DragonSkinId>(loadDragonSkin);
  const [hud, setHud] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const qualityRef = useRef(quality);
  const griffinSkinRef = useRef(griffinSkin);
  const dragonSkinRef = useRef(dragonSkin);
  const mouseControlsRef = useRef(mouseControls);
  const pausedRef = useRef(false);
  const releasedAt = useRef(-1e4);

  const applyPaused = useCallback((next: boolean) => {
    pausedRef.current = next;
    gameRef.current?.setPaused(next);
    setPaused(next);
  }, []);

  useEffect(() => {
    const host = hostRef.current!;
    const game = new Game(
      host,
      {
        onProgress: (p, label) => setProgress({ p, label }),
        onReady: () => {
          if (params.has("autostart")) {
            game.start();
            setPhase("playing");
          } else setPhase("title");
        },
        onStats: setStats,
        onRegion: (id) => {
          setRegion(id);
          setBanner({ id, key: performance.now() });
        },
        onGate: (n) => setToast({ text: `✦ GATE ${n} ABLAZE ✦`, key: performance.now() }),
        onNotice: (text) => setToast({ text, key: performance.now() }),
        onSpecies: (sp) => setSpecies(sp),
        onGriffinSkin: (id) => {
          griffinSkinRef.current = id;
          setGriffinSkin(id);
        },
        onDragonSkin: (id) => {
          dragonSkinRef.current = id;
          setDragonSkin(id);
        },
        onMouseReleased: () => {
          releasedAt.current = performance.now();
          pausedRef.current = true;
          game.setPaused(true);
          setPaused(true);
        },
      },
      qualityRef.current,
    );
    game.griffinSkin = griffinSkinRef.current;
    game.dragonSkin = dragonSkinRef.current;
    gameRef.current = game;
    game
      .init()
      .then(() => {
        game.setMouseControls(mouseControlsRef.current);
      })
      .catch((e: unknown) => {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      gameRef.current = null;
      game.dispose();
    };
  }, []);

  const start = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    gameRef.current?.start();
    setPhase("playing");
  }, []);

  const togglePause = useCallback(() => {
    applyPaused(!pausedRef.current);
  }, [applyPaused]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      gameRef.current?.audio.setMuted(!m);
      return !m;
    });
  }, []);

  const toggleInvert = () => {
    setInvert((v) => {
      if (gameRef.current) gameRef.current.invertPitch = !v;
      return !v;
    });
  };

  const toggleMouseControls = () => {
    const next = !mouseControlsRef.current;
    mouseControlsRef.current = next;
    setMouseControls(next);
    gameRef.current?.setMouseControls(next);
    try {
      localStorage.setItem("skyborne_mouse_controls", next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  };

  const changeGriffinSkin = (id: GriffinSkinId) => {
    griffinSkinRef.current = id;
    setGriffinSkin(id);
    gameRef.current?.setGriffinSkin(id);
    try {
      localStorage.setItem("skyborne_griffin_skin", id);
    } catch {
      // ignore storage errors
    }
  };

  const changeDragonSkin = (id: DragonSkinId) => {
    dragonSkinRef.current = id;
    setDragonSkin(id);
    gameRef.current?.setDragonSkin(id);
    try {
      localStorage.setItem("skyborne_dragon_skin", id);
    } catch {
      // ignore storage errors
    }
  };

  const changeSpecies = (sp: Species) => {
    gameRef.current?.setSpecies(sp);
  };

  const changeQuality = (q: Quality) => {
    qualityRef.current = q;
    setQuality(q);
    gameRef.current?.setQuality(q);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (phase === "title" && e.code === "Enter") start();
      if (phase !== "playing") return;
      // some browsers report Esc both as "mouse released" and as a key press
      if (e.code === "Escape" && performance.now() - releasedAt.current > 400) togglePause();
      if (e.code === "KeyM") toggleMute();
      if (e.code === "KeyG") gameRef.current?.toggleSpecies();
      if (e.code === "KeyH") setShowHelp((v) => !v);
      if (e.code === "KeyC") setHud((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, start, togglePause, toggleMute]);

  // auto-pause when the tab loses focus
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && phase === "playing") {
        applyPaused(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [phase, applyPaused]);

  const minimapRef = useCallback((c: HTMLCanvasElement | null) => gameRef.current?.setMinimap(c), []);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 4600);
    return () => clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#120d14] font-sans">
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

      {phase === "playing" && hud && (
        <Hud
          stats={stats}
          region={region}
          showHelp={showHelp}
          muted={muted}
          onPause={togglePause}
          onMute={toggleMute}
          onHelp={() => setShowHelp((v) => !v)}
          onPhoto={() => setHud(false)}
          species={species}
          onSpecies={() => gameRef.current?.toggleSpecies()}
          minimapRef={minimapRef}
          touch={isTouch}
        />
      )}
      {phase === "playing" && !hud && (
        <button
          onClick={() => setHud(true)}
          className="absolute right-4 top-4 z-10 rounded-full bg-black/25 px-3 py-1 text-xs text-white/60 hover:text-white"
        >
          Show HUD (C)
        </button>
      )}

      {banner && hud && !paused && (
        <div key={banner.key} className="pointer-events-none absolute inset-x-0 top-[17%] z-20 flex animate-[banner_4.6s_ease_forwards] flex-col items-center px-4 text-center">
          <div className="h-px w-56 bg-gradient-to-r from-transparent via-amber-200 to-transparent" />
          <div className="mt-3 font-serif-soft text-lg italic text-amber-100 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">Now entering</div>
          <div className="font-display text-3xl font-black tracking-[0.18em] text-amber-50 drop-shadow-[0_4px_18px_rgba(0,0,0,0.75)] sm:text-5xl">
            {REGIONS[banner.id].name}
          </div>
          <div className="mt-3 h-px w-56 bg-gradient-to-r from-transparent via-amber-200 to-transparent" />
        </div>
      )}

      {toast && hud && (
        <div key={toast.key} className="pointer-events-none absolute inset-x-0 bottom-[22%] z-20 flex animate-[banner_2.2s_ease_forwards] justify-center">
          <div className="rounded-full bg-gradient-to-r from-red-700/80 to-orange-600/80 px-5 py-1.5 font-display text-sm font-bold tracking-[0.2em] text-amber-50 shadow-[0_0_30px_rgba(255,150,40,0.55)]">
            {toast.text}
          </div>
        </div>
      )}

      {phase === "playing" && isTouch && !paused && <TouchControls onKey={(k, d) => gameRef.current?.input?.setVirtual(k, d)} onLand={() => gameRef.current?.input?.queueLanding()} />}

      {paused && (
        <PauseMenu
          onResume={togglePause}
          quality={quality}
          onQuality={changeQuality}
          muted={muted}
          onMute={toggleMute}
          invert={invert}
          onInvert={toggleInvert}
          mouseControls={mouseControls}
          onMouseControls={toggleMouseControls}
          species={species}
          onSpecies={changeSpecies}
          griffinSkin={griffinSkin}
          onGriffinSkin={changeGriffinSkin}
          dragonSkin={dragonSkin}
          onDragonSkin={changeDragonSkin}
        />
      )}

      {phase !== "loading" && <TitleScreen onStart={start} quality={quality} onQuality={changeQuality} leaving={phase === "playing"} />}
      <LoadingScreen progress={progress.p} label={progress.label} leaving={phase !== "loading"} />

      {error && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#120d14] p-8 text-center text-amber-100">
          <div>
            <h2 className="font-display text-2xl">The dragon could not take flight</h2>
            <p className="mt-3 text-sm text-amber-100/70">This game needs WebGL 2. {error}</p>
          </div>
        </div>
      )}
    </div>
  );
}
