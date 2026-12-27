import { useEffect, useRef, useState } from "react";
import type { VirtualKey } from "../game/input";
import { cn } from "../utils/cn";

interface ClusterPos {
  x: number; // fraction of screen width (cluster centre)
  y: number; // fraction of screen height (cluster centre)
}

const STORE_KEY = "skyborne_touch_layout_v1";
const SCALE_STEPS = [0.8, 0.9, 1, 1.15, 1.3];
const DEFAULTS: Record<"stick" | "btns", ClusterPos> = {
  stick: { x: 0.13, y: 0.8 },
  btns: { x: 0.87, y: 0.8 },
};
const X_RANGE: Record<"stick" | "btns", [number, number]> = {
  stick: [0.09, 0.45],
  btns: [0.55, 0.91],
};

function loadPos(): Record<"stick" | "btns", ClusterPos> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Record<"stick" | "btns", ClusterPos>>;
      return {
        stick: { ...DEFAULTS.stick, ...p.stick },
        btns: { ...DEFAULTS.btns, ...p.btns },
      };
    }
  } catch {
    /* storage unavailable — fall through to defaults */
  }
  return { stick: { ...DEFAULTS.stick }, btns: { ...DEFAULTS.btns } };
}

export type TouchStyle = "joystick" | "arrows" | "off";

export function TouchControls({
  onKey,
  onAxis,
  onLand,
  style = "joystick",
  edit = false,
  onDoneEdit,
}: {
  onKey: (k: VirtualKey, down: boolean) => void;
  onAxis: (steer: number, climb: number) => void;
  onLand: () => void;
  style?: TouchStyle;
  edit?: boolean;
  onDoneEdit?: () => void;
}) {
  // Track held pads so they are always released on unmount / lost capture,
  // never leaving a stuck direction (or a stuck stick) behind.
  const held = useRef(new Set<VirtualKey>());
  const [pos, setPos] = useState<Record<"stick" | "btns", ClusterPos>>(loadPos);
  const posRef = useRef(pos);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [scaleIdx, setScaleIdx] = useState(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const saved = raw ? (JSON.parse(raw) as { scale?: number }).scale : undefined;
      if (typeof saved === "number") {
        let best = 2;
        for (let i = 0; i < SCALE_STEPS.length; i++) {
          if (Math.abs(SCALE_STEPS[i] - saved) < Math.abs(SCALE_STEPS[best] - saved)) best = i;
        }
        return best;
      }
    } catch {
      /* storage unavailable */
    }
    return 2;
  });
  const scaleIdxRef = useRef(scaleIdx);
  const stepScale = (d: number) => {
    const next = Math.max(0, Math.min(SCALE_STEPS.length - 1, scaleIdxRef.current + d));
    scaleIdxRef.current = next;
    setScaleIdx(next);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...posRef.current, scale: SCALE_STEPS[next] }));
    } catch {
      /* ignore storage errors */
    }
  };
  const stickBaseRef = useRef<HTMLDivElement>(null);
  const stickPointer = useRef<number | null>(null);
  const dragRef = useRef<{ id: "stick" | "btns"; pointerId: number; dx: number; dy: number } | null>(null);
  const arrowHeld = useRef(new Set<"up" | "down" | "left" | "right">());
  const applyArrows = () => {
    const h = arrowHeld.current;
    onAxis(
      (h.has("left") ? 1 : 0) + (h.has("right") ? -1 : 0),
      (h.has("up") ? 1 : 0) + (h.has("down") ? -1 : 0),
    );
  };
  useEffect(() => {
    // switching scheme mid-hold must never leave a stuck axis behind
    arrowHeld.current.clear();
    stickPointer.current = null;
    setKnob({ x: 0, y: 0 });
    onAxis(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style]);

  useEffect(() => {
    return () => {
      for (const k of held.current) onKey(k, false);
      held.current.clear();
      onAxis(0, 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = (k: VirtualKey, down: boolean) => {
    if (down) held.current.add(k);
    else held.current.delete(k);
    onKey(k, down);
  };

  // ---- joystick ----
  const stickUpdate = (clientX: number, clientY: number) => {
    const el = stickBaseRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const max = r.width / 2 - 16;
    let dx = clientX - (r.left + r.width / 2);
    let dy = clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > max && len > 0) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    setKnob({ x: dx, y: dy });
    const dead = 0.12;
    let sx = dx / max;
    let sy = dy / max;
    if (Math.abs(sx) < dead) sx = 0;
    if (Math.abs(sy) < dead) sy = 0;
    onAxis(-sx, -sy); // steer: + = left · climb: + = up
  };
  const stickEnd = (pointerId: number) => {
    if (stickPointer.current !== pointerId) return;
    stickPointer.current = null;
    setKnob({ x: 0, y: 0 });
    onAxis(0, 0);
  };

  // ---- cluster dragging (edit mode) ----
  const clusterDown = (id: "stick" | "btns") => (e: React.PointerEvent) => {
    if (!edit) return;
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    dragRef.current = {
      id,
      pointerId: e.pointerId,
      dx: e.clientX - (r.left + r.width / 2),
      dy: e.clientY - (r.top + r.height / 2),
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer — dragging still tracks moves */
    }
  };
  const clusterMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const [xMin, xMax] = X_RANGE[d.id];
    const x = Math.max(xMin, Math.min(xMax, (e.clientX - d.dx) / w));
    const y = Math.max(0.45, Math.min(0.88, (e.clientY - d.dy) / h));
    const next = { ...posRef.current, [d.id]: { x, y } };
    posRef.current = next;
    setPos(next);
  };
  const clusterUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...posRef.current, scale: SCALE_STEPS[scaleIdxRef.current] }));
    } catch {
      /* ignore storage errors */
    }
  };
  const resetLayout = () => {
    const d = { stick: { ...DEFAULTS.stick }, btns: { ...DEFAULTS.btns } };
    posRef.current = d;
    setPos(d);
    scaleIdxRef.current = 2;
    setScaleIdx(2);
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {
      /* ignore */
    }
  };

  const btn = (k: VirtualKey, label: React.ReactNode, className: string) => (
    <button
      className={cn(
        "touch-none select-none rounded-full border border-amber-100/30 bg-black/35 font-semibold text-amber-50 backdrop-blur active:bg-amber-300/40",
        edit && "opacity-70",
        className,
      )}
      onPointerDown={(e) => {
        if (edit) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* synthetic pointer — the press still counts */
        }
        press(k, true);
      }}
      onPointerUp={() => press(k, false)}
      onPointerCancel={() => press(k, false)}
      onLostPointerCapture={() => press(k, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );

  const arrowBtn = (dir: "up" | "down" | "left" | "right", glyph: string, pos: string) => (
    <button
      className={cn(
        "absolute flex h-12 w-12 touch-none select-none items-center justify-center rounded-full border border-amber-100/35 bg-black/40 text-base text-amber-50 backdrop-blur active:bg-amber-300/45 sm:h-14 sm:w-14",
        edit && "opacity-70",
        pos,
      )}
      onPointerDown={(e) => {
        if (edit) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* synthetic pointer — the press still counts */
        }
        arrowHeld.current.add(dir);
        applyArrows();
      }}
      onPointerUp={() => {
        arrowHeld.current.delete(dir);
        applyArrows();
      }}
      onPointerCancel={() => {
        arrowHeld.current.delete(dir);
        applyArrows();
      }}
      onLostPointerCapture={() => {
        arrowHeld.current.delete(dir);
        applyArrows();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {glyph}
    </button>
  );

  const clusterStyle = (id: "stick" | "btns"): React.CSSProperties => ({
    left: `${pos[id].x * 100}%`,
    top: `${pos[id].y * 100}%`,
    transform: `translate(-50%, -50%) scale(${SCALE_STEPS[scaleIdx]})`,
  });

  return (
    <div className={cn("pointer-events-none absolute inset-0 z-20", edit && "z-[60]")}>
      {edit && (
        <div className="pointer-events-auto absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2">
          <span className="rounded-full bg-black/60 px-3 py-1.5 text-[11px] font-semibold text-amber-100/90 backdrop-blur">
            Drag the joystick &amp; buttons to place them
          </span>
          <span className="flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-[11px] font-semibold text-amber-100/90 backdrop-blur">
            Size
            <button onClick={() => stepScale(-1)} className="px-1.5 font-bold hover:text-amber-300">A−</button>
            <span className="w-9 text-center tabular-nums">{Math.round(SCALE_STEPS[scaleIdx] * 100)}%</span>
            <button onClick={() => stepScale(1)} className="px-1.5 font-bold hover:text-amber-300">A+</button>
          </span>
          <button
            onClick={resetLayout}
            className="rounded-full bg-black/60 px-3 py-1.5 text-[11px] font-semibold text-amber-100/90 backdrop-blur transition hover:bg-black/80"
          >
            Reset
          </button>
          <button
            onClick={onDoneEdit}
            className="rounded-full bg-gradient-to-b from-amber-200 to-amber-400 px-4 py-1.5 text-[11px] font-bold text-stone-900 transition hover:brightness-110"
          >
            Done
          </button>
        </div>
      )}

      {/* steering cluster (joystick or arrow pad), bottom-left */}
      <div
        className={cn("pointer-events-auto absolute touch-none", edit && "cursor-grab active:cursor-grabbing")}
        style={clusterStyle("stick")}
        onPointerDown={clusterDown("stick")}
        onPointerMove={clusterMove}
        onPointerUp={clusterUp}
        onPointerCancel={clusterUp}
      >
        {style === "arrows" ? (
          <div
            className={cn(
              "relative h-32 w-32 touch-none select-none rounded-full border border-amber-100/35 bg-black/30 backdrop-blur sm:h-36 sm:w-36",
              edit && "outline-2 outline-dashed outline-amber-300/80 outline-offset-4",
            )}
          >
            {arrowBtn("up", "\u25b2", "left-1/2 top-1 -translate-x-1/2")}
            {arrowBtn("down", "\u25bc", "bottom-1 left-1/2 -translate-x-1/2")}
            {arrowBtn("left", "\u25c0", "left-1 top-1/2 -translate-y-1/2")}
            {arrowBtn("right", "\u25b6", "right-1 top-1/2 -translate-y-1/2")}
          </div>
        ) : style === "joystick" ? (
          <div
          ref={stickBaseRef}
          className={cn(
            "relative h-32 w-32 touch-none select-none rounded-full border border-amber-100/35 bg-black/30 backdrop-blur sm:h-36 sm:w-36",
            edit && "outline-2 outline-dashed outline-amber-300/80 outline-offset-4",
          )}
          onPointerDown={(e) => {
            if (edit) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* synthetic pointer — the stick still tracks */
            }
            stickPointer.current = e.pointerId;
            stickUpdate(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!edit && stickPointer.current === e.pointerId) stickUpdate(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => stickEnd(e.pointerId)}
          onPointerCancel={(e) => stickEnd(e.pointerId)}
          onLostPointerCapture={(e) => stickEnd(e.pointerId)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div
            className="absolute left-1/2 top-1/2 h-14 w-14 rounded-full border border-amber-100/50 bg-amber-100/25 shadow-lg backdrop-blur"
            style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
          />
        </div>
        ) : null}
      </div>

      {/* action buttons cluster */}
      <div
        className={cn("pointer-events-auto absolute flex touch-none items-end gap-2 sm:gap-3", edit && "cursor-grab active:cursor-grabbing")}
        style={clusterStyle("btns")}
        onPointerDown={clusterDown("btns")}
        onPointerMove={clusterMove}
        onPointerUp={clusterUp}
        onPointerCancel={clusterUp}
      >
        <div className={cn("flex items-end gap-2 sm:gap-3", edit && "pointer-events-none outline-2 outline-dashed outline-amber-300/80 outline-offset-4 rounded-full")}>
          <button
            className={cn(
              "h-12 w-12 touch-none select-none rounded-full border border-amber-100/30 bg-black/35 text-[11px] font-semibold text-amber-50 backdrop-blur active:bg-amber-300/40 sm:h-14 sm:w-14",
              edit && "opacity-70",
            )}
            onPointerDown={() => {
              if (!edit) onLand();
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            Land
          </button>
          {btn("sprint", "Dive", "h-14 w-14 text-xs sm:h-16 sm:w-16")}
          {btn("forward", "FLY", "h-20 w-20 text-sm tracking-widest sm:h-24 sm:w-24")}
        </div>
      </div>
    </div>
  );
}
