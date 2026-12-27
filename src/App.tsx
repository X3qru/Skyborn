import { useCallback, useEffect, useRef, useState } from "react";
import { GameMap, type MountId } from "./components/GameMap";
import { Hud, type HudLayout } from "./components/Hud";
import { BIOMES } from "./game/biomes";
import { LoadingScreen, PauseMenu, TitleScreen } from "./components/Screens";
import { TouchControls, type TouchStyle } from "./components/TouchControls";
import { Game, type HudStats, type MapFriend, type Quality } from "./game/game";
import type { Species } from "./game/dragon";
import { DRAGON_SKINS, type DragonSkinId } from "./game/dragonSkins";
import { GRIFFIN_SKINS, type GriffinSkinId } from "./game/griffinSkins";
import { OWL_SKINS, type OwlSkinId } from "./game/owlSkins";
import { loadJourneySave, type DiscoveryRecord } from "./game/journey";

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

function loadOwlSkin(): OwlSkinId {
  try {
    const saved = localStorage.getItem("skyborne_owl_skin");
    if (saved && OWL_SKINS.some((s) => s.id === saved)) return saved as OwlSkinId;
  } catch {
    // ignore storage errors
  }
  return "moonlit";
}

function loadMouseControls(): boolean {
  try {
    return localStorage.getItem("skyborne_mouse_controls") === "1";
  } catch {
    return false;
  }
}

function loadUsername(): string {
  try {
    return localStorage.getItem("skyborne_username_v1") ?? "";
  } catch {
    return "";
  }
}

function loadHudLayout(): HudLayout {
  try {
    const raw = localStorage.getItem("skyborne_hud_layout_v1");
    if (raw) return JSON.parse(raw) as HudLayout;
  } catch {
    // ignore storage errors
  }
  return {};
}

const params = new URLSearchParams(window.location.search);
const isTouch = window.matchMedia?.("(pointer: coarse)").matches ?? false;

function defaultQuality(): Quality {
  const q = params.get("q");
  if (q === "potato") return "potato";
  if (q === "very_low" || q === "verylow") return "very_low";
  if (q === "low" || q === "medium" || q === "high") return q;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (cores <= 2) return "potato";
  if (isTouch) return "potato";
  return cores >= 8 ? "high" : "medium";
}

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [phase, setPhase] = useState<"loading" | "title" | "playing">("loading");
  const [progress, setProgress] = useState({ p: 0, label: "Waking the dragon…" });
  const [paused, setPaused] = useState(false);
  const [stats, setStats] = useState<HudStats | null>(null);
  const [banner, setBanner] = useState<{ id: number; key: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const [quality, setQuality] = useState<Quality>(defaultQuality);
  const [nameTaken, setNameTaken] = useState(false);
  const nameTakenRef = useRef(false);
  const [joining, setJoining] = useState(false);
  const joiningRef = useRef(false);
  const joinTimerRef = useRef(0);
  const [resScale, setResScale] = useState<number>(() => {
    try {
      const v = parseFloat(localStorage.getItem("skyborne_res_scale") ?? "");
      if (Number.isFinite(v) && v >= 0.5 && v <= 1) return v;
    } catch {
      /* storage unavailable */
    }
    return isTouch ? 0.8 : 1;
  });
  const resScaleRef = useRef(resScale);
  const [muted, setMuted] = useState(false);
  const [invert, setInvert] = useState(false);
  const [mouseControls, setMouseControls] = useState(loadMouseControls);
  const [touchStyle, setTouchStyle] = useState<TouchStyle>(() => {
    try {
      const v = localStorage.getItem("skyborne_control_style");
      return v === "arrows" || v === "off" ? v : "joystick";
    } catch {
      return "joystick";
    }
  });
  const changeTouchStyle = (s: TouchStyle) => {
    setTouchStyle(s);
    try {
      localStorage.setItem("skyborne_control_style", s);
    } catch {
      /* storage unavailable */
    }
  };
  const [minimapOn, setMinimapOn] = useState(() => {
    try {
      return localStorage.getItem("skyborne_minimap") !== "0";
    } catch {
      return true;
    }
  });
  const toggleMinimap = () =>
    setMinimapOn((v) => {
      const next = !v;
      try {
        localStorage.setItem("skyborne_minimap", next ? "1" : "0");
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  const [friends, setFriends] = useState<MapFriend[]>([]);
  const [showHelp, setShowHelp] = useState(true);
  const [species, setSpecies] = useState<MountId>("dragon");
  const [griffinSkin, setGriffinSkin] = useState<GriffinSkinId>(loadGriffinSkin);
  const [dragonSkin, setDragonSkin] = useState<DragonSkinId>(loadDragonSkin);
  const [owlSkin, setOwlSkin] = useState<OwlSkinId>(loadOwlSkin);
  const [username, setUsername] = useState(loadUsername);
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authError, setAuthError] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [hud, setHud] = useState(true);
  const [mapOpen, setMapOpen] = useState(false);
  const [editHud, setEditHud] = useState(false);
  const [hudLayout, setHudLayout] = useState<HudLayout>(loadHudLayout);
  const [owlUnlocked, setOwlUnlocked] = useState(false);
  const [discoveries, setDiscoveries] = useState<DiscoveryRecord[]>(() => loadJourneySave().discoveries);
  const [discoveryToast, setDiscoveryToast] = useState<{ d: DiscoveryRecord; key: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const qualityRef = useRef(quality);
  const griffinSkinRef = useRef(griffinSkin);
  const dragonSkinRef = useRef(dragonSkin);
  const owlSkinRef = useRef(owlSkin);
  const mouseControlsRef = useRef(mouseControls);
  const pausedRef = useRef(false);
  const editHudRef = useRef(false);
  const speciesRef = useRef<MountId>("dragon");
  const releasedAt = useRef(-1e4);
  const usernameRef = useRef(username);
  const passwordRef = useRef("");
  const authModeRef = useRef<"login" | "signup">("login");
  const soloRef = useRef(false);

  const applyPaused = useCallback((next: boolean) => {
    pausedRef.current = next;
    gameRef.current?.setPaused(next);
    setPaused(next);
  }, []);

  const start = useCallback(() => {
    const game = gameRef.current;
    if (!game) return;
    // Already riding (logged in) or explicitly flying offline — straight in.
    if (soloRef.current || game.netJoined()) {
      if (nameTakenRef.current) {
        setToast({ text: "✨ That name is already taken in this sky — choose another name", key: performance.now() });
        return;
      }
      pausedRef.current = false;
      setPaused(false);
      game.start();
      setPhase("playing");
      return;
    }
    // Online entry needs a login. Validate the form first, then fire the
    // auth attempt and wait for the relay's verdict (auth-ok enters,
    // auth-error shows the reason). If the relay never answers (offline),
    // enter anyway after a grace wait, flying solo.
    const name = usernameRef.current.trim();
    const pass = passwordRef.current;
    if (name.length < 3) {
      setAuthError("Your rider name needs at least 3 characters (up to 20).");
      return;
    }
    if (pass.length < 4) {
      setAuthError(
        authModeRef.current === "signup"
          ? "Choose a password with at least 4 characters."
          : "Enter your password — at least 4 characters.",
      );
      return;
    }
    pausedRef.current = false;
    setPaused(false);
    game.start();
    joiningRef.current = true;
    setJoining(true);
    setAuthError(null);
    game.setPaused(true);
    if (authModeRef.current === "signup") game.signup(name, pass);
    else game.login(name, pass);
    window.clearTimeout(joinTimerRef.current);
    joinTimerRef.current = window.setTimeout(() => {
      if (!joiningRef.current) return;
      joiningRef.current = false;
      setJoining(false);
      gameRef.current?.setPaused(false);
      setPhase("playing");
    }, 3000);
  }, []);

  useEffect(() => {
    const host = hostRef.current!;
    const game = new Game(
      host,
      {
        onProgress: (p, label) => setProgress({ p, label }),
        onReady: () => {
          if (params.has("autostart")) start();
          else setPhase("title");
        },
        onStats: (s) => {
          setStats(s);
          setFriends(gameRef.current?.friendDots() ?? []);
        },
        onRegion: (id) => {
          setBanner({ id, key: performance.now() });
        },
        onNotice: (text) => setToast({ text, key: performance.now() }),
        onDiscovery: (d) => {
          setDiscoveries((prev) => (prev.some((x) => x.id === d.id) ? prev : [...prev, d]));
          setDiscoveryToast({ d, key: performance.now() });
        },
        onSpecies: (sp) => {
          speciesRef.current = sp;
          setSpecies(sp);
        },
        onOwlUnlock: (u) => setOwlUnlocked(u),
        onGriffinSkin: (id) => {
          griffinSkinRef.current = id;
          setGriffinSkin(id);
        },
        onDragonSkin: (id) => {
          dragonSkinRef.current = id;
          setDragonSkin(id);
        },
        onNameTaken: () => {
          nameTakenRef.current = true;
          setNameTaken(true);
          setAuthError("That name is already in use in this sky — pick another name to enter.");
          if (joiningRef.current) {
            joiningRef.current = false;
            setJoining(false);
            window.clearTimeout(joinTimerRef.current);
          }
        },
        onNetAccepted: () => {
          nameTakenRef.current = false;
          setNameTaken(false);
          setAuthError(null);
          if (joiningRef.current) {
            joiningRef.current = false;
            setJoining(false);
            window.clearTimeout(joinTimerRef.current);
            gameRef.current?.setPaused(false);
            setPhase("playing");
          }
        },
        onAuthOk: (name) => {
          setAccount(name);
          setUsername(name);
          usernameRef.current = name;
          try {
            localStorage.setItem("skyborne_username_v1", name);
          } catch {
            /* ignore storage errors */
          }
          setAuthError(null);
          nameTakenRef.current = false;
          setNameTaken(false);
          if (joiningRef.current) {
            joiningRef.current = false;
            setJoining(false);
            window.clearTimeout(joinTimerRef.current);
            gameRef.current?.setPaused(false);
            setPhase("playing");
          }
        },
        onAuthError: (code, msg) => {
          setAuthError(msg);
          if (code === "name-registered") {
            authModeRef.current = "login";
            setAuthMode("login");
          }
          if (code === "bad-token") setAccount(null);
          if (joiningRef.current) {
            joiningRef.current = false;
            setJoining(false);
            window.clearTimeout(joinTimerRef.current);
          }
        },
        onLoggedOut: () => {
          setAccount(null);
          soloRef.current = false;
          passwordRef.current = "";
          setPassword("");
          setAuthError(null);
          nameTakenRef.current = false;
          setNameTaken(false);
          joiningRef.current = false;
          setJoining(false);
          window.clearTimeout(joinTimerRef.current);
          pausedRef.current = false;
          setPaused(false);
          gameRef.current?.setPaused(false);
          setPhase("title");
        },
        onMouseReleased: () => {
          releasedAt.current = performance.now();
          if (editHudRef.current) return;
          pausedRef.current = true;
          game.setPaused(true);
          setPaused(true);
        },
      },
      qualityRef.current,
    );
    game.griffinSkin = griffinSkinRef.current;
    game.dragonSkin = dragonSkinRef.current;
    game.owlSkin = owlSkinRef.current;
    gameRef.current = game;
    game.setNetName(loadUsername());
    game.setResScale(resScaleRef.current);
    setOwlUnlocked(game.isOwlUnlocked());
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
      window.clearTimeout(joinTimerRef.current);
      gameRef.current = null;
      game.dispose();
    };
  }, []);

  const togglePause = useCallback(() => {
    applyPaused(!pausedRef.current);
  }, [applyPaused]);

  const openMap = useCallback(() => {
    setMapOpen(true);
    // Pausing releases the pointer lock and freezes flight while reading the map.
    gameRef.current?.setPaused(true);
  }, []);

  const closeMap = useCallback(() => {
    setMapOpen(false);
    if (!editHudRef.current) {
      gameRef.current?.setPaused(false);
      setPaused(false);
      pausedRef.current = false;
    }
  }, []);

  const enterEditHud = useCallback(() => {
    editHudRef.current = true;
    setEditHud(true);
    setPaused(false);
    pausedRef.current = true;
    gameRef.current?.setPaused(true);
  }, []);

  const exitEditHud = useCallback(() => {
    editHudRef.current = false;
    setEditHud(false);
    pausedRef.current = false;
    gameRef.current?.setPaused(false);
  }, []);

  const onHudLayout = useCallback((id: string, dx: number, dy: number, s: number) => {
    setHudLayout((prev) => {
      const next = { ...prev, [id]: { dx, dy, s } };
      try {
        localStorage.setItem("skyborne_hud_layout_v1", JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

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

  const changeUsername = (v: string) => {
    const clean = Array.from(v)
      .filter((c) => {
        const n = c.charCodeAt(0);
        return n >= 32 && n !== 127;
      })
      .join("")
      .slice(0, 20);
    setUsername(clean);
    usernameRef.current = clean;
    setNameTaken(false);
    nameTakenRef.current = false;
    setAuthError(null);
    gameRef.current?.setNetName(clean);
    try {
      localStorage.setItem("skyborne_username_v1", clean);
    } catch {
      // ignore storage errors
    }
  };
  const changePassword = (v: string) => {
    passwordRef.current = v;
    setPassword(v);
    setAuthError(null);
  };

  const changeAuthMode = (m: "login" | "signup") => {
    authModeRef.current = m;
    setAuthMode(m);
    setAuthError(null);
  };

  const playOffline = () => {
    soloRef.current = true;
    setAuthError(null);
    start();
  };

  const logout = () => {
    gameRef.current?.logout();
    // Optimistic local reset (the server's logged-out reply runs it again).
    setAccount(null);
    soloRef.current = false;
    passwordRef.current = "";
    setPassword("");
    setAuthError(null);
    joiningRef.current = false;
    setJoining(false);
    window.clearTimeout(joinTimerRef.current);
    pausedRef.current = false;
    setPaused(false);
    gameRef.current?.setPaused(false);
    setPhase("title");
  };

  const displayName = username.trim() || "Skyfarer";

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

  const changeOwlSkin = (id: OwlSkinId) => {
    owlSkinRef.current = id;
    setOwlSkin(id);
    gameRef.current?.setOwlSkin(id);
    try {
      localStorage.setItem("skyborne_owl_skin", id);
    } catch {
      // ignore storage errors
    }
  };

  /** Pick a skin from the map's Skins tab. Equipping another mount's skin
   *  also tries to switch mounts (the game enforces the "perfectly still"
   *  rule and explains itself with a toast when refused). */
  const onPickSkin = useCallback((mount: MountId, id: string) => {
    if (mount === "dragon") changeDragonSkin(id as DragonSkinId);
    else if (mount === "griffin") changeGriffinSkin(id as GriffinSkinId);
    else changeOwlSkin(id as OwlSkinId);
    if (mount !== speciesRef.current) {
      gameRef.current?.setSpecies(mount as Species);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onOwlPassword = useCallback((pw: string) => {
    const g = gameRef.current;
    if (!g) return false;
    const ok = g.tryOwlPassword(pw);
    if (ok) setOwlUnlocked(g.isOwlUnlocked());
    return ok;
  }, []);

  const changeQuality = (q: Quality) => {
    qualityRef.current = q;
    setQuality(q);
    gameRef.current?.setQuality(q);
  };

  const changeResScale = (v: number) => {
    const next = Math.max(0.5, Math.min(1, v));
    resScaleRef.current = next;
    setResScale(next);
    gameRef.current?.setResScale(next);
    try {
      localStorage.setItem("skyborne_res_scale", String(next));
    } catch {
      /* ignore storage errors */
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (phase === "title" && e.code === "Enter") start();
      if (phase !== "playing") return;
      if (editHudRef.current) {
        if (e.code === "Escape") exitEditHud();
        return;
      }
      // some browsers report Esc both as "mouse released" and as a key press
      if (e.code === "Escape" && mapOpen) {
        closeMap();
        return;
      }
      if (e.code === "Escape" && performance.now() - releasedAt.current > 400) togglePause();
      if (e.code === "KeyM") {
        if (mapOpen) closeMap();
        else if (!pausedRef.current) openMap();
      }
      if (e.code === "KeyB") toggleMute();
      if (e.code === "KeyG") gameRef.current?.toggleSpecies();
      if (e.code === "KeyH") setShowHelp((v) => !v);
      if (e.code === "KeyC") setHud((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, start, togglePause, toggleMute, mapOpen, openMap, closeMap, exitEditHud]);

  // auto-pause when the tab loses focus
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && phase === "playing" && !editHudRef.current) {
        applyPaused(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [phase, applyPaused]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 4600);
    return () => clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    if (!discoveryToast) return;
    const t = setTimeout(() => setDiscoveryToast(null), 3600);
    return () => clearTimeout(t);
  }, [discoveryToast]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#120d14] font-sans">
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

      {phase === "playing" && hud && (
        <Hud
          stats={stats}
          friends={friends}
          minimapOn={minimapOn}
          showHelp={showHelp}
          muted={muted}
          onPause={togglePause}
          onMute={toggleMute}
          onHelp={() => setShowHelp((v) => !v)}
          onPhoto={() => setHud(false)}
          onMap={openMap}
          species={species}
          onSpecies={() => gameRef.current?.toggleSpecies()}
          touch={isTouch}
          layout={hudLayout}
          editMode={editHud}
          onLayout={onHudLayout}
          onExitEdit={exitEditHud}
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

      {banner && hud && !paused && !editHud && (
        <div key={banner.key} className="pointer-events-none absolute inset-x-0 top-[17%] z-20 flex animate-[banner_4.6s_ease_forwards] flex-col items-center px-4 text-center">
          <div className="h-px w-56 bg-gradient-to-r from-transparent via-amber-200 to-transparent" />
          <div className="mt-3 font-serif-soft text-lg italic text-amber-100 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">Now entering</div>
          <div className="font-display text-3xl font-black tracking-[0.18em] text-amber-50 drop-shadow-[0_4px_18px_rgba(0,0,0,0.75)] sm:text-5xl">
            {BIOMES[banner.id].name}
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

      {discoveryToast && hud && !mapOpen && (
        <div key={discoveryToast.key} className="pointer-events-none absolute inset-x-0 bottom-[30%] z-20 flex animate-[banner_3.6s_ease_forwards] justify-center px-4">
          <div className="rounded-2xl border border-amber-200/40 bg-gradient-to-r from-amber-600/85 to-orange-600/85 px-5 py-2 text-center shadow-[0_0_36px_rgba(255,170,40,0.55)]">
            <div className="text-[9px] font-bold uppercase tracking-[0.3em] text-amber-100/80">✦ Discovered ✦</div>
            <div className="font-display text-lg font-bold tracking-wider text-amber-50">{discoveryToast.d.title}</div>
            <div className="font-serif-soft text-sm italic text-amber-100/85">{discoveryToast.d.sub}</div>
          </div>
        </div>
      )}

      {mapOpen && phase === "playing" && (
        <GameMap
          stats={stats}
          getFriends={() => gameRef.current?.friendDots() ?? []}
          discoveries={discoveries}
          owlUnlocked={owlUnlocked}
          species={species}
          dragonSkin={dragonSkin}
          griffinSkin={griffinSkin}
          owlSkin={owlSkin}
          onClose={closeMap}
          onPickSkin={onPickSkin}
          onOwlPassword={onOwlPassword}
        />
      )}

      {phase === "playing" && isTouch && touchStyle !== "off" && !mapOpen && (!paused || editHud) && (
        <TouchControls
          style={touchStyle}
          edit={editHud}
          onDoneEdit={exitEditHud}
          onKey={(k, d) => gameRef.current?.input?.setVirtual(k, d)}
          onAxis={(s, c) => gameRef.current?.input?.setVirtualAxis(s, c)}
          onLand={() => gameRef.current?.input?.queueLanding()}
        />
      )}
      {phase === "playing" && isTouch && (
        <div className="pointer-events-none absolute left-1/2 top-[40%] z-30 hidden -translate-x-1/2 -translate-y-1/2 [@media(orientation:portrait)]:block">
          <div className="rounded-full border border-amber-100/25 bg-black/55 px-4 py-2 text-center text-xs font-semibold tracking-wide text-amber-100/90 backdrop-blur">
            🔄 Rotate your phone for a bigger sky
          </div>
        </div>
      )}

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
          editHud={editHud}
          onEditHud={enterEditHud}
          username={displayName}
          touch={isTouch}
          players={stats?.players ?? 0}
          resScale={resScale}
          onResScale={changeResScale}
          nameTaken={nameTaken}
          account={account}
          onLogout={logout}
          touchStyle={touchStyle}
          onTouchStyle={changeTouchStyle}
          minimap={minimapOn}
          onMinimap={toggleMinimap}
        />
      )}

      {phase !== "loading" && <TitleScreen onStart={start} quality={quality} onQuality={changeQuality} leaving={phase === "playing"} username={username} onUsername={changeUsername} password={password} onPassword={changePassword} authMode={authMode} onAuthMode={changeAuthMode} authError={authError} account={account} onLogout={logout} onPlayOffline={playOffline} touch={isTouch} nameTaken={nameTaken} joining={joining} resScale={resScale} onResScale={changeResScale} />}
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
