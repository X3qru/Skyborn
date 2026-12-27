// North-up biome map, refreshed a few rows per frame.
import { biomesAt, heightAt, newBiomes } from "./world";
import { ISLANDS } from "./islands";

const RES = 144;
const SPAN = 4200;

export class Minimap {
  private back = document.createElement("canvas");
  private front = document.createElement("canvas");
  private bctx: CanvasRenderingContext2D;
  private img: ImageData;
  private row = 0;
  private cx = 0;
  private cz = 0;
  private fx = 0;
  private fz = 0;
  private ready = false;
  private biomes = newBiomes();

  constructor() {
    this.back.width = this.back.height = this.front.width = this.front.height = RES;
    this.bctx = this.back.getContext("2d")!;
    this.img = this.bctx.createImageData(RES, RES);
  }

  update(x: number, z: number) {
    if (this.row === 0) {
      if (this.ready && Math.abs(x - this.fx) < 120 && Math.abs(z - this.fz) < 120) return;
      this.cx = x;
      this.cz = z;
    }
    const rows = this.ready ? 4 : 24;
    const cell = SPAN / RES;
    for (let k = 0; k < rows && this.row < RES; k++, this.row++) {
      const j = this.row;
      const wz = this.cz + (0.5 - (j + 0.5) / RES) * SPAN;
      for (let i = 0; i < RES; i++) {
        const wx = this.cx + (0.5 - (i + 0.5) / RES) * SPAN;
        // 2x2 supersampling: one sample per 78 m cell used to speckle the
        // chart with stray blue water dots — averaging smooths the coasts.
        let r = 0, g = 0, bl = 0;
        for (const ox of [-0.25, 0.25]) {
          for (const oz of [-0.25, 0.25]) {
            const sx = wx + ox * cell;
            const sz = wz + oz * cell;
            const h = heightAt(sx, sz, this.biomes);
            const b = biomesAt(sx, sz, this.biomes);
            let pr = 226 * b.v + 45 * b.c + 176 * b.p;
            let pg = 160 * b.v + 122 * b.c + 186 * b.p;
            let pb = 56 * b.v + 112 * b.c + 214 * b.p;
            if (h < 0) {
              const d = Math.min(1, -h / 12);
              pr = 126 + (52 - 126) * d;
              pg = 184 + (110 - 184) * d;
              pb = 214 + (168 - 214) * d;
            } else {
              const sh = 0.72 + Math.min(0.55, h / (b.p > 0.5 ? 520 : 260));
              pr *= sh;
              pg *= sh;
              pb *= sh;
            }
            r += pr;
            g += pg;
            bl += pb;
          }
        }
        const o = (j * RES + i) * 4;
        this.img.data[o] = r / 4;
        this.img.data[o + 1] = g / 4;
        this.img.data[o + 2] = bl / 4;
        this.img.data[o + 3] = 255;
      }
    }
    if (this.row >= RES) {
      this.row = 0;
      this.ready = true;
      this.bctx.putImageData(this.img, 0, 0);
      const f = this.front.getContext("2d")!;
      f.drawImage(this.back, 0, 0);
      this.fx = this.cx;
      this.fz = this.cz;
    }
  }

  draw(canvas: HTMLCanvasElement, x: number, z: number, yaw: number, target?: { x: number; z: number } | null, friends?: { x: number; z: number; sp: string }[]) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const S = canvas.width;
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#24333f";
    ctx.fillRect(0, 0, S, S);
    if (this.ready) {
      const zoom = 1.3;
      const scale = (S * zoom) / SPAN;
      const size = S * zoom;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.front, S / 2 - size / 2 + (x - this.fx) * scale, S / 2 - size / 2 + (z - this.fz) * scale, size, size);
    }
    // Journey beacon: pulsing amber diamond (screen right = -x, up = +z, like the terrain)
    if (target) {
      const mPerPx = SPAN / (S * 1.3);
      const tx = S / 2 - (target.x - x) / mPerPx;
      const ty = S / 2 - (target.z - z) / mPerPx;
      if (tx > 4 && tx < S - 4 && ty > 4 && ty < S - 4) {
        const pr = 4 + Math.sin(performance.now() * 0.005) * 1.2;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = "#ffb02e";
        ctx.strokeStyle = "rgba(60,25,0,0.85)";
        ctx.lineWidth = 1.5;
        ctx.fillRect(-pr / 1.4, -pr / 1.4, pr * 1.42, pr * 1.42);
        ctx.strokeRect(-pr / 1.4, -pr / 1.4, pr * 1.42, pr * 1.42);
        ctx.restore();
      }
    }
    // floating isles (dashed rings) + fellow riders (species dots)
    {
      const mPerPx = SPAN / (S * 1.3);
      ctx.strokeStyle = "rgba(125,211,252,0.8)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      for (const isl of ISLANDS) {
        const ix = S / 2 - (isl.x - x) / mPerPx;
        const iy = S / 2 - (isl.z - z) / mPerPx;
        const ir = Math.max(2, isl.r / mPerPx);
        if (ix < -ir || iy < -ir || ix > S + ir || iy > S + ir) continue;
        ctx.beginPath();
        ctx.arc(ix, iy, ir, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (friends) {
        for (const f of friends) {
          const fx = S / 2 - (f.x - x) / mPerPx;
          const fy = S / 2 - (f.z - z) / mPerPx;
          if (fx < 3 || fy < 3 || fx > S - 3 || fy > S - 3) continue;
          ctx.beginPath();
          ctx.arc(fx, fy, Math.max(3, S * 0.032), 0, Math.PI * 2);
          ctx.fillStyle = f.sp === "griffin" ? "#7dd3fc" : f.sp === "owl" ? "#c4b5fd" : "#ffb02e";
          ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.9)";
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    }
    ctx.translate(S / 2, S / 2);
    ctx.rotate(-yaw);
    ctx.beginPath();
    ctx.moveTo(0, -S * 0.085);
    ctx.lineTo(S * 0.055, S * 0.06);
    ctx.lineTo(0, S * 0.03);
    ctx.lineTo(-S * 0.055, S * 0.06);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#7a1d10";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
