import { useEffect, useRef } from "react";
import { Minimap } from "../game/minimap";
import type { MapFriend } from "../game/game";

/**
 * Live HUD minimap: spins its own rAF loop, feeding the shared Minimap
 * terrain renderer with the latest stats/friends from props (via ref so
 * the loop never needs restarting).
 */
export function MinimapView(props: {
  px: number;
  pz: number;
  heading: number;
  friends: MapFriend[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef(new Minimap());
  const dataRef = useRef(props);
  dataRef.current = props;

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const d = dataRef.current;
      const mm = minimapRef.current;
      mm.update(d.px, d.pz);
      // Minimap.draw rotates by -yaw; Flight yaw = -heading, so pass that.
      mm.draw(canvas, d.px, d.pz, -(d.heading * Math.PI) / 180, null, d.friends);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={224}
      height={224}
      className="h-[112px] w-[112px] rounded-full shadow-lg ring-1 ring-amber-100/30"
    />
  );
}
