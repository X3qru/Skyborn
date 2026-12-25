import { useEffect, useRef } from "react";
import type { VirtualKey } from "../game/input";
import { cn } from "../utils/cn";

export function TouchControls({ onKey, onLand }: { onKey: (k: VirtualKey, down: boolean) => void; onLand: () => void }) {
  // Track which pads are held so they are always released on unmount / lost capture,
  // never leaving a stuck direction that would block turning the other way.
  const held = useRef(new Set<VirtualKey>());
  useEffect(() => {
    return () => {
      for (const k of held.current) onKey(k, false);
      held.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = (k: VirtualKey, down: boolean) => {
    if (down) held.current.add(k);
    else held.current.delete(k);
    onKey(k, down);
  };

  const btn = (k: VirtualKey, label: React.ReactNode, className: string) => (
    <button
      className={cn(
        "pointer-events-auto touch-none select-none rounded-full border border-amber-100/30 bg-black/35 font-semibold text-amber-50 backdrop-blur active:bg-amber-300/40",
        className,
      )}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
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
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between p-4">
      <div className="grid grid-cols-3 gap-1.5">
        <span />
        {btn("up", "▲", "h-14 w-14")}
        <span />
        {btn("left", "◀", "h-14 w-14")}
        {btn("down", "▼", "h-14 w-14")}
        {btn("right", "▶", "h-14 w-14")}
      </div>
      <div className="flex items-end gap-3">
        <button
          className="pointer-events-auto h-14 w-14 touch-none select-none rounded-full border border-amber-100/30 bg-black/35 text-[11px] font-semibold text-amber-50 backdrop-blur active:bg-amber-300/40"
          onPointerDown={onLand}
        >
          Land
        </button>
        {btn("sprint", "Dive", "h-16 w-16 text-xs")}
        {btn("forward", "FLY", "h-24 w-24 text-sm tracking-widest")}
      </div>
    </div>
  );
}
