// North-up biome map, refreshed a few rows per frame.
import { biomesAt, heightAt, newBiomes } from "./world";

const RES = 72;
const SPAN = 5600;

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
    const rows = this.ready ? 2 : 12;
    for (let k = 0; k < rows && this.row < RES; k++, this.row++) {
      const j = this.row;
      // screen up is +z (north), screen right is -x (east)
      const wz = this.cz + (0.5 - (j + 0.5) / RES) * SPAN;
      for (let i = 0; i < RES; i++) {
        const wx = this.cx + (0.5 - (i + 0.5) / RES) * SPAN;
        const h = heightAt(wx, wz, this.biomes);
        const b = biomesAt(wx, wz, this.biomes);
        let r = 226 * b.v + 45 * b.c + 176 * b.p;
        let g = 160 * b.v + 122 * b.c + 186 * b.p;
        let bl = 56 * b.v + 112 * b.c + 214 * b.p;
        if (h < 0) [r, g, bl] = [84, 150, 196];
        else {
          const s = 0.72 + Math.min(0.55, h / (b.p > 0.5 ? 520 : 260));
          r *= s;
          g *= s;
          bl *= s;
        }
        const o = (j * RES + i) * 4;
        this.img.data[o] = r;
        this.img.data[o + 1] = g;
        this.img.data[o + 2] = bl;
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

  draw(canvas: HTMLCanvasElement, x: number, z: number, yaw: number, target?: { x: number; z: number } | null) {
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
