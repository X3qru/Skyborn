// Canvas-painted textures (no external assets so the build stays a single file).
import * as THREE from "three";
import { getDragonSkin, type DragonSkin } from "./dragonSkins";
import { getGriffinSkin, type GriffinSkin } from "./griffinSkins";
import { mulberry32 } from "./noise";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function tex(c: HTMLCanvasElement, srgb = true, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Derive a tangent-space normal map from a greyscale height canvas. */
function normalFromHeight(hg: CanvasRenderingContext2D, S: number, strength: number, repeat = true) {
  const hd = hg.getImageData(0, 0, S, S).data;
  const [nc, ng] = canvas(S, S);
  const img = ng.createImageData(S, S);
  const at = (x: number, y: number) => hd[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 2, y) - at(x - 2, y)) * strength;
      const dy = (at(x, y + 2) - at(x, y - 2)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      img.data[i] = (-dx / l) * 127 + 128;
      img.data[i + 1] = (dy / l) * 127 + 128;
      img.data[i + 2] = (1 / l) * 127 + 128;
      img.data[i + 3] = 255;
    }
  }
  ng.putImageData(img, 0, 0);
  return tex(nc, false, repeat);
}

const MAPLE: [number, number][] = [
  [0, 1], [12, 0.6], [22, 0.72], [28, 0.42], [52, 0.9], [62, 0.56], [78, 0.64], [88, 0.36], [110, 0.68], [126, 0.44], [150, 0.3], [178, 0.14],
];

function maplePath(g: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  g.beginPath();
  const pts: [number, number][] = [];
  for (const [a, k] of MAPLE) pts.push([a, k]);
  for (let i = MAPLE.length - 1; i > 0; i--) pts.push([-MAPLE[i][0], MAPLE[i][1]]);
  pts.forEach(([a, k], i) => {
    const t = (a * Math.PI) / 180 + rot;
    const px = x + Math.sin(t) * k * r;
    const py = y - Math.cos(t) * k * r;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  });
  g.closePath();
}

export function leafClusterTexture() {
  const [c, g] = canvas(256, 256);
  const rnd = mulberry32(5);
  for (let i = 0; i < 95; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * 100;
    const x = 128 + Math.cos(a) * d;
    const y = 128 + Math.sin(a) * d;
    const r = 17 + rnd() * 12;
    const shade = 150 + (i / 95) * 90 + rnd() * 15;
    maplePath(g, x, y, r, rnd() * Math.PI * 2);
    g.fillStyle = `rgb(${Math.min(255, shade + 15)},${shade | 0},${(shade * 0.86) | 0})`;
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = "rgba(90,40,20,0.45)";
    g.stroke();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.sin(i) * r * 0.6, y - Math.cos(i) * r * 0.6);
    g.strokeStyle = "rgba(255,245,220,0.35)";
    g.stroke();
  }
  return tex(c);
}

export function singleLeafTexture() {
  const [c, g] = canvas(64, 64);
  maplePath(g, 32, 32, 30, 0);
  g.fillStyle = "#fff4e4";
  g.fill();
  g.strokeStyle = "rgba(120,60,20,0.8)";
  g.lineWidth = 1.5;
  for (const [a, k] of [[0, 0.8], [52, 0.7], [-52, 0.7], [110, 0.5], [-110, 0.5]]) {
    g.beginPath();
    g.moveTo(32, 34);
    g.lineTo(32 + Math.sin((a * Math.PI) / 180) * 30 * k, 34 - Math.cos((a * Math.PI) / 180) * 30 * k);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(32, 34);
  g.lineTo(32, 62);
  g.lineWidth = 2;
  g.stroke();
  return tex(c);
}

export function grassTexture() {
  const [c, g] = canvas(128, 128);
  const rnd = mulberry32(9);
  for (let i = 0; i < 46; i++) {
    const x = 10 + rnd() * 108;
    const h = 55 + rnd() * 70;
    const bend = (rnd() - 0.5) * 50;
    const w = 2.4 + rnd() * 3;
    const grad = g.createLinearGradient(0, 128, 0, 128 - h);
    const v = 0.85 + rnd() * 0.15;
    grad.addColorStop(0, `rgb(${(150 * v) | 0},${(132 * v) | 0},${(100 * v) | 0})`);
    grad.addColorStop(1, `rgb(255,${(240 * v) | 0},${(200 * v) | 0})`);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x - w, 128);
    g.quadraticCurveTo(x - w * 0.4 + bend * 0.3, 128 - h * 0.6, x + bend, 128 - h);
    g.quadraticCurveTo(x + w * 0.4 + bend * 0.3, 128 - h * 0.6, x + w, 128);
    g.fill();
    if (i % 7 === 0) {
      g.fillStyle = "rgb(255,232,170)";
      g.beginPath();
      g.ellipse(x + bend, 128 - h + 3, 2.4, 6, bend * 0.02, 0, Math.PI * 2);
      g.fill();
    }
  }
  return tex(c);
}

/** Dragon skin. u (x) runs around the body with 0 & 1 = dorsal back, 0.5 = belly. */
export function scaleTextures(skin: DragonSkin = getDragonSkin("original")) {
  const S = 512;
  const [c, g] = canvas(S, S);
  const [, hg] = canvas(S, S);
  const rnd = mulberry32(31);
  const base = g.createLinearGradient(0, 0, S, 0);
  for (const [p, col] of skin.bodyStops) base.addColorStop(p, col);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  hg.fillStyle = "#181818";
  hg.fillRect(0, 0, S, S);

  // Soft painterly blotches so the hide reads hand-painted, not flat (drawn 3x3-tiled)
  for (let i = 0; i < 46; i++) {
    const bx = rnd() * S;
    const by = rnd() * S;
    const brx = 20 + rnd() * 62;
    const bry = 14 + rnd() * 42;
    g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.055)" : "rgba(0,12,22,0.075)";
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        g.beginPath();
        g.ellipse(bx + ox, by + oy, brx, bry, rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // Chunky overlapping shield-like osteoderms on the dorsal back, sleeker scales on flanks
  const cols = 11;
  const sw = S / cols;
  const sh = 34;
  for (let row = Math.ceil(S / sh) + 1; row >= -1; row--) {
    for (let col = -1; col <= cols + 1; col++) {
      const x = col * sw + (row % 2 ? sw / 2 : 0);
      const y = row * sh;
      const u = (((x / S) % 1) + 1) % 1;
      if (u > 0.37 && u < 0.63) continue;
      const dorsal = Math.max(0, 1 - Math.min(u, 1 - u) / 0.24);
      const w = sw * (0.94 + dorsal * 0.22);
      const h = sh * (0.98 + dorsal * 0.16);
      const tint = rnd();
      const scale = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.moveTo(x - w * 0.48, y - h * 0.45);
        ctx.lineTo(x - w * 0.5, y + h * 0.25);
        ctx.quadraticCurveTo(x - w * 0.36, y + h * 0.92, x, y + h * 1.05);
        ctx.quadraticCurveTo(x + w * 0.36, y + h * 0.92, x + w * 0.5, y + h * 0.25);
        ctx.lineTo(x + w * 0.48, y - h * 0.45);
        ctx.closePath();
      };
      for (const yy of [0, S, -S]) {
        g.save();
        g.translate(0, yy);
        const sg = g.createLinearGradient(0, y - h * 0.45, 0, y + h * 1.05);
        if (dorsal > 0.25) {
          sg.addColorStop(0, skin.dorsalDark);
          sg.addColorStop(0.38, tint > 0.6 ? skin.dorsalMidAlt : skin.dorsalMid);
          sg.addColorStop(0.82, skin.dorsalBright);
          sg.addColorStop(1, skin.dorsalTip);
        } else {
          sg.addColorStop(0, skin.flankDark);
          sg.addColorStop(0.45, tint > 0.65 ? skin.flankMidAlt : skin.flankMid);
          sg.addColorStop(0.88, skin.flankBright);
          sg.addColorStop(1, skin.flankTip);
        }
        g.fillStyle = sg;
        scale(g);
        g.fill();
        g.strokeStyle = skin.scaleStroke;
        g.lineWidth = 3.1;
        g.stroke();
        // raised central keel highlight on dorsal armor plates
        g.strokeStyle = `rgba(${skin.keelRgb},${0.25 + dorsal * 0.35})`;
        g.lineWidth = 1.6 + dorsal;
        g.beginPath();
        g.moveTo(x, y - h * 0.15);
        g.lineTo(x, y + h * 0.85);
        g.stroke();
        g.restore();

        hg.save();
        hg.translate(0, yy);
        const hr = hg.createRadialGradient(x, y + h * 0.35, h * 0.08, x, y + h * 0.25, w * 0.62);
        hr.addColorStop(0, "#f6f6f6");
        hr.addColorStop(0.68, "#9e9e9e");
        hr.addColorStop(1, "#1e1e1e");
        hg.fillStyle = hr;
        scale(hg);
        hg.fill();
        hg.strokeStyle = "#101010";
        hg.lineWidth = 3.2;
        hg.stroke();
        hg.restore();
      }
    }
  }
  // pale belly plates (seafoam-cream on the original skin)
  const x0 = S * 0.38;
  const x1 = S * 0.62;
  for (let y = 0; y < S; y += 30) {
    const gr = g.createLinearGradient(0, y, 0, y + 30);
    gr.addColorStop(0, skin.bellyStops[0]);
    gr.addColorStop(0.7, skin.bellyStops[1]);
    gr.addColorStop(1, skin.bellyStops[2]);
    g.fillStyle = gr;
    g.beginPath();
    g.roundRect(x0, y + 1.5, x1 - x0, 27, 9);
    g.fill();
    const hr = hg.createLinearGradient(0, y, 0, y + 30);
    hr.addColorStop(0, "#ededed");
    hr.addColorStop(1, "#383838");
    hg.fillStyle = hr;
    hg.beginPath();
    hg.roundRect(x0, y + 1.5, x1 - x0, 27, 9);
    hg.fill();
  }

  // derive a crisp tangent-space normal map from the height canvas
  const hd = hg.getImageData(0, 0, S, S).data;
  const [nc, ng] = canvas(S, S);
  const img = ng.createImageData(S, S);
  const at = (x: number, y: number) => hd[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 2, y) - at(x - 2, y)) * 2.5;
      const dy = (at(x, y + 2) - at(x, y - 2)) * 2.5;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      img.data[i] = (-dx / l) * 127 + 128;
      img.data[i + 1] = (dy / l) * 127 + 128;
      img.data[i + 2] = (1 / l) * 127 + 128;
      img.data[i + 3] = 255;
    }
  }
  ng.putImageData(img, 0, 0);
  return { map: tex(c, true, true), normal: tex(nc, false, true) };
}

/**
 * Above-the-Forgotten-Kingdom dragon wing membrane:
 * turquoise scaled leading border -> warm painterly golden-orange center ->
 * wavy cream-gold dividing line -> cerulean-to-icy-blue trailing edge.
 */
export function wingTexture(skin: DragonSkin = getDragonSkin("original")) {
  const S = 512;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(17);

  // Fill with the outer turquoise -> pale icy-blue gradient first
  const outer = g.createLinearGradient(S * 0.5, 0, S, 0);
  outer.addColorStop(0, skin.wingOuter[0]);
  outer.addColorStop(0.45, skin.wingOuter[1]);
  outer.addColorStop(0.82, skin.wingOuter[2]);
  outer.addColorStop(1, skin.wingOuter[3]);
  g.fillStyle = outer;
  g.fillRect(0, 0, S, S);

  // Painterly blue-ice longitudinal streaks in the outer band
  for (let i = 0; i < 110; i++) {
    const y = rnd() * S;
    const x0 = S * (0.48 + rnd() * 0.25);
    const len = S * (0.16 + rnd() * 0.28);
    g.strokeStyle = i % 2 ? skin.wingStreakLight : skin.wingStreakDark;
    g.lineWidth = 3 + rnd() * 7;
    g.beginPath();
    g.moveTo(x0, y);
    g.quadraticCurveTo(x0 + len * 0.5, y + (rnd() - 0.5) * 14, x0 + len, y + (rnd() - 0.5) * 10);
    g.stroke();
  }

  // Wavy orange-amber inner core polygon (fills ~64-72% of each bay, leaving a turquoise-ice trailing band)
  const waveX = (y: number) => {
    const bay = (y / S) * 4;
    const within = bay - Math.floor(bay);
    const lobe = Math.sin(within * Math.PI) * 0.09;
    const ripple = Math.sin((y / S) * Math.PI * 18) * 0.015 + Math.cos((y / S) * Math.PI * 10 + 0.7) * 0.012;
    return S * (0.61 + lobe + ripple);
  };

  g.save();
  g.beginPath();
  g.moveTo(0, 0);
  for (let y = 0; y <= S; y += 4) g.lineTo(waveX(y), y);
  g.lineTo(0, S);
  g.closePath();
  g.clip();

  const warm = g.createLinearGradient(S * 0.08, 0, S * 0.62, 0);
  warm.addColorStop(0, skin.wingCore[0]);
  warm.addColorStop(0.28, skin.wingCore[1]);
  warm.addColorStop(0.72, skin.wingCore[2]);
  warm.addColorStop(1, skin.wingCore[3]);
  g.fillStyle = warm;
  g.fillRect(0, 0, S, S);

  // Alternating per-bay panel tint so each membrane bay reads as its own sail panel
  for (let b = 0; b < 4; b++) {
    g.fillStyle = b % 2 ? "rgba(20,8,2,0.09)" : "rgba(255,240,210,0.06)";
    g.fillRect(0, b * (S / 4), S * 0.72, S / 4);
  }

  // Painterly amber & burnt-sienna brush mottling inside the warm zone
  for (let i = 0; i < 95; i++) {
    const x = S * (0.09 + rnd() * 0.48);
    const y = rnd() * S;
    const rx = 18 + rnd() * 38;
    const ry = 10 + rnd() * 22;
    g.fillStyle = i % 3 === 0 ? skin.wingMottleA : skin.wingMottleB;
    g.beginPath();
    g.ellipse(x, y, rx, ry, (rnd() - 0.5) * 0.5, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  // Glowing wavy cream-gold border between the golden-orange core and turquoise outer band
  for (const [lw, col] of [
    [14, skin.wingBorderSoft],
    [6, skin.wingBorder],
  ] as const) {
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.beginPath();
    for (let y = 0; y <= S; y += 4) {
      const x = waveX(y);
      if (y === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }

  // Turquoise-blue scaled leading-edge border (near x = 0) with scalloped pale edge
  const leadX = (y: number) => S * (0.105 + Math.sin((y / S) * Math.PI * 22) * 0.012);
  g.save();
  g.beginPath();
  g.moveTo(0, 0);
  for (let y = 0; y <= S; y += 4) g.lineTo(leadX(y), y);
  g.lineTo(0, S);
  g.closePath();
  const leadGrad = g.createLinearGradient(0, 0, S * 0.12, 0);
  leadGrad.addColorStop(0, skin.wingLead[0]);
  leadGrad.addColorStop(0.65, skin.wingLead[1]);
  leadGrad.addColorStop(1, skin.wingLead[2]);
  g.fillStyle = leadGrad;
  g.fill();
  g.strokeStyle = skin.wingLeadStroke;
  g.lineWidth = 3.5;
  g.stroke();
  g.restore();

  // Membrane veins fanning along each bay (from leading edge toward the trailing edge)
  const [fr, fg, fb] = skin.wingFingerRgb;
  g.lineWidth = 2.4;
  for (let b = 0; b < 4; b++) {
    for (const f of [0.3, 0.52, 0.74]) {
      const y = (b + f) * (S / 4);
      g.strokeStyle = `rgba(${fr},${fg},${fb},0.17)`;
      g.beginPath();
      g.moveTo(S * 0.1, y);
      g.quadraticCurveTo(S * 0.55, y - 7, S * 0.99, y + 4);
      g.stroke();
    }
  }

  // Bold finger-bone sheath: soft shade, dark core line and a thin top highlight
  for (let k = 0; k <= 4; k++) {
    const y = k * (S / 4);
    const gr = g.createLinearGradient(0, y - 13, 0, y + 13);
    gr.addColorStop(0, `rgba(${fr},${fg},${fb},0)`);
    gr.addColorStop(0.5, `rgba(${fr},${fg},${fb},0.6)`);
    gr.addColorStop(1, `rgba(${fr},${fg},${fb},0)`);
    g.fillStyle = gr;
    g.fillRect(0, y - 13, S, 26);
    g.fillStyle = `rgba(${fr},${fg},${fb},0.55)`;
    g.fillRect(0, y - 3, S, 6);
    g.fillStyle = "rgba(255,255,255,0.17)";
    g.fillRect(0, y - 9, S, 3);
  }

  // Crisp icy highlight along the scalloped trailing edge
  const [rr, rg, rb] = skin.wingRimRgb;
  const rim = g.createLinearGradient(S * 0.92, 0, S, 0);
  rim.addColorStop(0, `rgba(${rr},${rg},${rb},0)`);
  rim.addColorStop(1, `rgba(${rr},${rg},${rb},0.85)`);
  g.fillStyle = rim;
  g.fillRect(S * 0.92, 0, S * 0.08, S);
  return tex(c);
}

/** Data-driven Griffin body coat generator supporting every skin palette. */
export function griffinBodyTexture(skin: GriffinSkin = getGriffinSkin("original")) {
  const S = 1024;
  const k = S / 512;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(63);

  // Lion hindquarters & whip tail base gradient
  const lion = g.createLinearGradient(0, 0, S, 0);
  for (const [p, col] of skin.lionStops) lion.addColorStop(p, col);
  g.fillStyle = lion;
  g.fillRect(0, 0, S, S);

  // Fine fur streaks on the hindquarters
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * S;
    const y = S * (0.34 + rnd() * 0.66);
    g.strokeStyle = i % 2 ? skin.furDark : skin.furLight;
    g.lineWidth = (1.3 + rnd() * 2) * k;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 4 * k, y + (12 + rnd() * 18) * k);
    g.stroke();
  }
  // Long pale guard hairs standing proud of the coat
  for (let i = 0; i < 260; i++) {
    const x = rnd() * S;
    const y = S * (0.4 + rnd() * 0.6);
    g.strokeStyle = skin.furLight;
    g.globalAlpha = 0.5;
    g.lineWidth = 1.1 * k;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 6 * k, y + (26 + rnd() * 40) * k);
    g.stroke();
  }
  g.globalAlpha = 1;

  // Optional dorsal stripe running down the whip tail (Verdant)
  if (skin.tailStripe) {
    const tailGrad = g.createLinearGradient(0, S * 0.55, 0, S);
    tailGrad.addColorStop(0, "rgba(0,0,0,0)");
    tailGrad.addColorStop(0.25, skin.tailStripe);
    tailGrad.addColorStop(1, skin.tailStripe);
    g.fillStyle = tailGrad;
    g.fillRect(0, S * 0.55, S * 0.055, S * 0.45);
    g.fillRect(S * 0.945, S * 0.55, S * 0.055, S * 0.45);
  }

  // Eagle mantle region over the front torso, neck & chest
  g.save();
  if (skin.dorsalSaddle) {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(S, 0);
    g.lineTo(S, S * 0.63);
    g.quadraticCurveTo(S * 0.88, S * 0.62, S * 0.82, S * 0.48);
    g.quadraticCurveTo(S * 0.66, S * 0.43, S * 0.5, S * 0.49);
    g.quadraticCurveTo(S * 0.34, S * 0.43, S * 0.18, S * 0.48);
    g.quadraticCurveTo(S * 0.12, S * 0.62, 0, S * 0.63);
    g.closePath();
    g.clip();
  }

  const endY = skin.dorsalSaddle ? S * 0.65 : S * 0.52;
  const eagleFade = g.createLinearGradient(0, 0, 0, endY);
  eagleFade.addColorStop(0, skin.mantleTop);
  eagleFade.addColorStop(0.66, skin.mantleMid);
  eagleFade.addColorStop(1, skin.mantleFade);
  g.fillStyle = eagleFade;
  g.fillRect(0, 0, S, endY);

  // Overlapping pointed eagle plumage rows across chest, neck & shoulders
  const rows = skin.dorsalSaddle ? 18 : 16;
  const maxSpan = skin.dorsalSaddle ? 0.58 : 0.47;
  for (let r = rows - 1; r >= 0; r--) {
    const t = r / rows;
    const y = t * S * maxSpan;
    const fh = (22 + t * 8) * k;
    const cols = 18;
    const fw = S / cols;
    for (let col = -1; col <= cols; col++) {
      const x = col * fw + (r % 2 ? fw * 0.5 : 0) + (rnd() - 0.5) * fw * 0.2;
      const u = (((x / S) % 1) + 1) % 1;
      const inBib = Math.abs(u - 0.5) < 0.2 && t < 0.62;
      const pal = skin.dorsalSaddle
        ? skin.featherMid
        : t > 0.58
          ? skin.featherBack
          : inBib || t < 0.32
            ? skin.featherFront
            : skin.featherMid;
      const alpha = skin.dorsalSaddle ? 1 : 1 - Math.max(0, (t - 0.7) / 0.3);
      const fg = g.createLinearGradient(0, y - fh * 0.25, 0, y + fh);
      g.globalAlpha = alpha;
      fg.addColorStop(0, pal[0]);
      fg.addColorStop(0.58, pal[1]);
      fg.addColorStop(1, pal[2]);
      g.fillStyle = fg;
      const fhJ = fh * (0.88 + rnd() * 0.24);
      const fwJ = fw * (0.85 + rnd() * 0.3);
      g.beginPath();
      g.moveTo(x - fwJ * 0.52, y);
      g.quadraticCurveTo(x - fwJ * 0.42, y + fhJ * 0.72, x, y + fhJ);
      g.quadraticCurveTo(x + fwJ * 0.42, y + fhJ * 0.72, x + fwJ * 0.52, y);
      g.closePath();
      g.fill();
      g.strokeStyle = skin.featherEdge;
      g.globalAlpha = alpha * 0.25;
      g.lineWidth = 0.85 * k;
      g.stroke();
      g.globalAlpha = alpha;
      // Fine barbs fanning from each feather's centre toward its tip
      for (let bI = 0; bI < 4; bI++) {
        const bt = (bI + 0.5) / 4;
        const bx = x + (rnd() - 0.5) * fw * 0.5;
        const by = y + fh * bt * 0.7;
        g.strokeStyle = bI % 2 ? "rgba(255,250,235,0.20)" : "rgba(40,30,16,0.16)";
        g.lineWidth = 0.8 * k;
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(bx + (rnd() - 0.5) * fw * 0.55, by + fh * 0.34);
        g.stroke();
      }
      // Per-feather tonal jitter so plumage never reads as printed tiles
      g.fillStyle = rnd() > 0.5 ? "rgba(255,246,222,0.15)" : "rgba(35,26,12,0.15)";
      g.fill();
    }
  }
  // Large soft tonal blotches break up any remaining tile regularity
  for (let i = 0; i < 46; i++) {
    g.fillStyle = rnd() > 0.5 ? "rgba(255,244,214,0.05)" : "rgba(38,28,14,0.05)";
    g.beginPath();
    g.ellipse(rnd() * S, rnd() * S * 0.5, (26 + rnd() * 60) * k, (12 + rnd() * 26) * k, rnd() * 0.8 - 0.4, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  g.restore();

  // Subtle horizontal flank tufts where plumage fades into the lion coat
  if (skin.flankPelt) {
    for (let i = 0; i < 8; i++) {
      const y = S * (0.44 + i * 0.025);
      g.globalAlpha = 0.48 - i * 0.045;
      g.strokeStyle = skin.featherFront[2];
      g.lineWidth = (5 + (i % 3) * 2) * k;
      g.beginPath();
      g.moveTo(S * 0.14, y);
      g.quadraticCurveTo(S * 0.28, y - 6 * k, S * 0.42, y + 4 * k);
      g.stroke();
      g.beginPath();
      g.moveTo(S * 0.86, y);
      g.quadraticCurveTo(S * 0.72, y - 6 * k, S * 0.58, y + 4 * k);
      g.stroke();
    }
    g.globalAlpha = 1;
  } else {
    for (const cx of [S * 0.2, S * 0.8]) {
      g.fillStyle = skin.headCrown;
      g.beginPath();
      g.moveTo(cx - 18 * k, S * 0.52);
      g.lineTo(cx, S * 0.62);
      g.lineTo(cx + 18 * k, S * 0.52);
      g.closePath();
      g.fill();
    }
  }

  // Fine photographic grain so large areas never band or smear
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = rnd() > 0.5 ? "rgba(255,250,238,0.05)" : "rgba(30,24,12,0.05)";
    g.fillRect(rnd() * S, rnd() * S, 1.6 * k, 1.6 * k);
  }

  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Data-driven Griffin wing generator supporting every skin palette. */
export function griffinWingTexture(skin: GriffinSkin = getGriffinSkin("original")) {
  const S = 1024;
  const k = S / 512;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(21);
  g.clearRect(0, 0, S, S);
  // Soft natural mottling under the flight feathers
  for (let i = 0; i < 90; i++) {
    g.fillStyle = rnd() > 0.5 ? "rgba(30,24,14,0.06)" : "rgba(255,246,220,0.05)";
    g.beginPath();
    g.ellipse(rnd() * S, rnd() * S, (18 + rnd() * 46) * k, (8 + rnd() * 20) * k, rnd() * 0.6 - 0.3, 0, Math.PI * 2);
    g.fill();
  }

  const numPrimaries = 20;
  const bandH = S / numPrimaries;
  const xStart = skin.dorsalSaddle ? S * 0.18 : S * 0.3;
  for (let i = 0; i < numPrimaries; i++) {
    const y = (i + 0.5) * bandH;
    const outerK = 1 - i / numPrimaries;
    const xEnd = S * (0.88 + outerK * 0.11 - (i % 2) * 0.02);
    const halfW = bandH * (0.64 - outerK * 0.06);
    const fg = g.createLinearGradient(xStart, 0, xEnd, 0);
    if (skin.wingPrimDark && i >= 12 && i <= 15) {
      fg.addColorStop(0, skin.wingPrimDark[0]);
      fg.addColorStop(0.5, skin.wingPrimDark[1]);
      fg.addColorStop(1, skin.wingPrimDark[2]);
    } else if (skin.wingPrimAlt && i % 3 === 0) {
      fg.addColorStop(0, skin.wingPrimAlt[0]);
      fg.addColorStop(0.48, skin.wingPrimAlt[1]);
      fg.addColorStop(1, skin.wingPrimAlt[2]);
    } else {
      fg.addColorStop(0, skin.wingPrimBase);
      fg.addColorStop(0.48, skin.wingPrimMid);
      fg.addColorStop(1, skin.wingPrimTip);
    }
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(xStart, y - halfW);
    g.lineTo(xEnd - bandH * 1.15, y - halfW * 0.72);
    g.quadraticCurveTo(xEnd, y - halfW * 0.12, xEnd, y + halfW * 0.05);
    g.quadraticCurveTo(xEnd - bandH * 0.55, y + halfW * 0.68, xEnd - bandH * 1.45, y + halfW * 0.82);
    g.lineTo(xStart, y + halfW);
    g.closePath();
    g.fill();
    g.strokeStyle = skin.wingStroke;
    g.lineWidth = 1.4 * k;
    g.stroke();
    // Per-primary tonal jitter so feather bands never read as uniform stripes
    g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.07)" : "rgba(24,26,30,0.09)";
    g.fill();
    g.strokeStyle = skin.wingShaft;
    g.lineWidth = 1.4 * k;
    g.beginPath();
    g.moveTo(xStart, y);
    g.lineTo(xEnd - 8 * k, y);
    g.stroke();
    // Vane barbs angling from the shaft out toward the feather edges
    for (let bI = 0; bI < 16; bI++) {
      const bt = rnd();
      const bx = xStart + bt * (xEnd - xStart) * 0.94;
      const bl = halfW * (0.45 + rnd() * 0.45) * (1 - bt * 0.25);
      const ba = bI % 2 ? -1 : 1;
      g.strokeStyle = bI % 3 ? skin.wingStroke : skin.wingShaft;
      g.globalAlpha = 0.16;
      g.lineWidth = 0.8 * k;
      g.beginPath();
      g.moveTo(bx, y);
      g.lineTo(bx + bl * 0.55, y + ba * bl);
      g.stroke();
    }
    g.globalAlpha = 1;
    // Soft barring bars across the vane (snowy-owl style chevrons)
    g.strokeStyle = skin.wingStroke;
    g.globalAlpha = 0.35;
    g.lineWidth = 3.2 * k;
    for (const bt of [0.34, 0.62]) {
      const bx = xStart + bt * (xEnd - xStart);
      const bw = halfW * (1 - bt * 0.3);
      g.beginPath();
      g.moveTo(bx - bandH * 0.22, y - bw * 0.82);
      g.lineTo(bx + bandH * 0.22, y + bw * 0.82);
      g.stroke();
    }
    g.globalAlpha = 1;
    // Peacock eyespot near the tip of the outermost primaries (owl skins).
    if (skin.eyeSpots && i <= 6) {
      const ex = xEnd - bandH * 1.05;
      const ring = (r: number, col: string) => {
        g.fillStyle = col;
        g.beginPath();
        g.arc(ex, y, r, 0, Math.PI * 2);
        g.fill();
      };
      ring(bandH * 0.6, skin.eyeSpots[0]);
      ring(bandH * 0.4, skin.eyeSpots[1]);
      ring(bandH * 0.2, skin.eyeSpots[2]);
    }
  }

  // Median covert row overlapping flight feather bases
  const medX0 = skin.dorsalSaddle ? S * 0.14 : S * 0.27;
  for (let i = -1; i <= 20; i++) {
    const y = (i + 0.5) * (S / 20);
    const len = S * (0.18 + rnd() * 0.045);
    const isDark = skin.wingPrimDark && i >= 12 && i <= 16;
    const fg = g.createLinearGradient(medX0, 0, medX0 + len, 0);
    const med = isDark ? skin.wingPrimDark! : skin.wingMed;
    fg.addColorStop(0, med[0]);
    fg.addColorStop(0.58, med[1]);
    fg.addColorStop(1, med[2]);
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(medX0, y - 18 * k);
    g.quadraticCurveTo(medX0 + len * 0.7, y - 16 * k, medX0 + len, y);
    g.quadraticCurveTo(medX0 + len * 0.7, y + 16 * k, medX0, y + 18 * k);
    g.closePath();
    g.fill();
    g.strokeStyle = skin.wingStroke;
    g.lineWidth = 0.85 * k;
    g.stroke();
  }

  // Layered leading-edge wing arm coverts
  const tiers = skin.dorsalSaddle
    ? [
        { x0: 0.06, len: 0.14, cols: skin.wingCovertOuter },
        { x0: -0.02, len: 0.13, cols: skin.wingCovertLead },
      ]
    : [
        { x0: 0.19, len: 0.2, cols: skin.wingCovertOuter },
        { x0: 0.09, len: 0.19, cols: skin.wingCovertMid },
        { x0: -0.02, len: 0.17, cols: skin.wingCovertLead },
      ];
  for (const tier of tiers) {
    const rows = 22;
    const h = S / rows;
    for (let r = -1; r <= rows; r++) {
      const y = (r + (tier.x0 * 10) % 1) * h;
      const x = tier.x0 * S;
      const len = S * (tier.len + rnd() * 0.032);
      const fg = g.createLinearGradient(x, 0, x + len, 0);
      fg.addColorStop(0, tier.cols[0]);
      fg.addColorStop(0.62, tier.cols[1]);
      fg.addColorStop(1, tier.cols[2]);
      g.fillStyle = fg;
      g.beginPath();
      g.moveTo(x, y - h * 0.75);
      g.quadraticCurveTo(x + len * 0.65, y - h * 0.7, x + len, y);
      g.quadraticCurveTo(x + len * 0.65, y + h * 0.7, x, y + h * 0.75);
      g.closePath();
      g.fill();
      g.strokeStyle = skin.wingStroke;
      g.lineWidth = 0.7 * k;
      g.stroke();
    }
  }
  return tex(c);
}

/** Data-driven Griffin tail-fan feather generator. */
export function griffinFeatherTexture(skin: GriffinSkin = getGriffinSkin("original")) {
  const [c, g] = canvas(256, 1024);
  g.scale(2, 2); // paint in the original 128x512 space at double resolution
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(64, 512);
  g.bezierCurveTo(8, 430, 4, 150, 64, 4);
  g.bezierCurveTo(124, 150, 120, 430, 64, 512);
  g.fill();
  g.globalCompositeOperation = "destination-out";
  const rnd = mulberry32(3);
  for (let i = 0; i < 16; i++) {
    const y = 40 + rnd() * 380;
    const side = i % 2 ? 1 : -1;
    g.beginPath();
    g.moveTo(64 + side * 70, y - 12);
    g.lineTo(64 + side * (24 + rnd() * 20), y + 16);
    g.lineTo(64 + side * 70, y - 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-atop";
  const grad = g.createLinearGradient(0, 512, 0, 0);
  grad.addColorStop(0, skin.tailStops[0]);
  grad.addColorStop(0.35, skin.tailStops[1]);
  grad.addColorStop(0.75, skin.tailStops[2]);
  grad.addColorStop(1, skin.tailStops[3]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 512);
  g.strokeStyle = skin.tailStroke;
  g.lineWidth = 2;
  for (let y = 0; y < 560; y += 10) {
    g.beginPath();
    g.moveTo(64, y);
    g.lineTo(0, y - 42);
    g.moveTo(64, y);
    g.lineTo(128, y - 42);
    g.stroke();
  }
  // Finer secondary barbs for a soft, layered vane
  g.strokeStyle = skin.tailStroke;
  g.globalAlpha = 0.5;
  g.lineWidth = 0.8;
  for (let y = 6; y < 540; y += 5) {
    g.beginPath();
    g.moveTo(64, y);
    g.lineTo(10 + rnd() * 8, y - 26);
    g.moveTo(64, y);
    g.lineTo(118 - rnd() * 8, y - 26);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.strokeStyle = skin.tailShaft;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(64, 14);
  g.lineTo(64, 512);
  g.stroke();
  // Eyespot near the tail feather's tip (owl skins).
  if (skin.eyeSpots) {
    const ring = (r: number, col: string) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(64, 78, r, 0, Math.PI * 2);
      g.fill();
    };
    ring(30, skin.eyeSpots[0]);
    ring(20, skin.eyeSpots[1]);
    ring(10, skin.eyeSpots[2]);
  }
  return tex(c);
}

export function featherTexture() {
  const [c, g] = canvas(128, 512);
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(64, 512);
  g.bezierCurveTo(10, 420, 0, 200, 64, 0);
  g.bezierCurveTo(128, 200, 118, 420, 64, 512);
  g.fill();
  g.globalCompositeOperation = "destination-out";
  const rnd = mulberry32(3);
  for (let i = 0; i < 24; i++) {
    const y = 30 + rnd() * 400;
    const side = i % 2 ? 1 : -1;
    g.beginPath();
    g.moveTo(64 + side * 70, y - 16);
    g.lineTo(64 + side * (16 + rnd() * 22), y + 24);
    g.lineTo(64 + side * 70, y - 4);
    g.fill();
  }
  g.globalCompositeOperation = "source-atop";
  g.strokeStyle = "rgba(35,95,115,0.28)";
  g.lineWidth = 2;
  for (let y = 0; y < 560; y += 11) {
    g.beginPath();
    g.moveTo(64, y);
    g.lineTo(0, y - 46);
    g.moveTo(64, y);
    g.lineTo(128, y - 46);
    g.stroke();
  }
  g.strokeStyle = "rgba(255,255,255,0.95)";
  g.lineWidth = 4.5;
  g.beginPath();
  g.moveTo(64, 0);
  g.lineTo(64, 512);
  g.stroke();
  return tex(c);
}

export function softSpriteTexture() {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,0.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return tex(c);
}

/** Leather veins, radial tension folds & scale trim normal map for dragon wing membranes. */
export function wingNormalTexture() {
  const S = 256;
  const [, hg] = canvas(S, S);
  const rnd = mulberry32(107);
  hg.fillStyle = "#787878";
  hg.fillRect(0, 0, S, S);
  // radial tension creases fanning across each finger bay
  for (let i = 0; i < 65; i++) {
    const y0 = rnd() * S;
    hg.strokeStyle = i % 2 ? "rgba(220,220,220,0.38)" : "rgba(35,35,35,0.35)";
    hg.lineWidth = 1.5 + rnd() * 2.5;
    hg.beginPath();
    hg.moveTo(0, y0);
    hg.quadraticCurveTo(S * 0.5, y0 + (rnd() - 0.5) * 18, S, y0 + (rnd() - 0.5) * 14);
    hg.stroke();
  }
  // organic branching wing veins
  for (let i = 0; i < 48; i++) {
    let x = rnd() * S * 0.35;
    let y = rnd() * S;
    hg.strokeStyle = "rgba(245,245,245,0.55)";
    hg.lineWidth = 1.8 - (x / S) * 0.8;
    hg.beginPath();
    hg.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += 18 + rnd() * 24;
      y += (rnd() - 0.5) * 20;
      hg.lineTo(x, y);
    }
    hg.stroke();
  }
  // subtle pebbled scale bumps along leading edge
  for (let i = 0; i < 120; i++) {
    hg.fillStyle = "rgba(235,235,235,0.45)";
    hg.beginPath();
    hg.arc(rnd() * S * 0.14, rnd() * S, 2.2 + rnd() * 2.4, 0, Math.PI * 2);
    hg.fill();
  }
  return normalFromHeight(hg, S, 2.1, false);
}

/** Directional overlapping plumage (front 44%) + fine lion fur (rear 56%) normal map for the Griffin. */
/**
 * Neutral greyscale feather micro-detail (scalloped rows + fine barbs).
 * Used as a tint map + bump map on plain-coloured feather parts (head,
 * crest, legs) so solid colours gain a soft, woven plumage relief.
 */
export function featherDetailTexture() {
  const S = 512;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(97);
  g.fillStyle = "#d2d2d2";
  g.fillRect(0, 0, S, S);
  const rows = 26;
  const fh = S / 22;
  for (let r = 0; r < rows; r++) {
    const y = (r / rows) * S;
    const fw = S / 13;
    for (let col = -1; col <= 13; col++) {
      const x = col * fw + (r % 2 ? fw * 0.5 : 0);
      const gr = g.createLinearGradient(0, y, 0, y + fh);
      gr.addColorStop(0, "rgba(120,120,120,0.20)");
      gr.addColorStop(0.7, "rgba(235,235,235,0.16)");
      gr.addColorStop(1, "rgba(255,255,255,0.22)");
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(x - fw * 0.52, y);
      g.quadraticCurveTo(x - fw * 0.42, y + fh * 0.72, x, y + fh);
      g.quadraticCurveTo(x + fw * 0.42, y + fh * 0.72, x + fw * 0.52, y);
      g.closePath();
      g.fill();
    }
  }
  for (let i = 0; i < 1600; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    g.strokeStyle = i % 2 ? "rgba(70,70,70,0.12)" : "rgba(245,245,245,0.12)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 7, y + 9 + rnd() * 10);
    g.stroke();
  }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function griffinBodyNormalTexture() {
  const S = 1024;
  const k = S / 256;
  const [, hg] = canvas(S, S);
  const rnd = mulberry32(131);
  hg.fillStyle = "#686868";
  hg.fillRect(0, 0, S, S);
  // fine directional fur strands across the lion coat
  for (let i = 0; i < 2400; i++) {
    const x = rnd() * S;
    const y = S * (0.32 + rnd() * 0.68);
    hg.strokeStyle = i % 2 ? "rgba(225,225,225,0.34)" : "rgba(28,28,28,0.32)";
    hg.lineWidth = (1 + rnd() * 1.4) * k;
    hg.beginPath();
    hg.moveTo(x, y);
    hg.lineTo(x + (rnd() - 0.5) * 3 * k, y + (8 + rnd() * 14) * k);
    hg.stroke();
  }
  // overlapping sculpted eagle feathers over the front mantle
  const rows = 14;
  for (let r = rows - 1; r >= 0; r--) {
    const t = r / rows;
    const y = t * S * 0.44;
    const fh = (12 + t * 5) * k;
    const cols = 16;
    const fw = S / cols;
    for (let col = -1; col <= cols; col++) {
      const x = col * fw + (r % 2 ? fw * 0.5 : 0) + (rnd() - 0.5) * fw * 0.2;
      const gr = hg.createLinearGradient(0, y, 0, y + fh);
      gr.addColorStop(0, "#343434");
      gr.addColorStop(0.75, "#d8d8d8");
      gr.addColorStop(1, "#f2f2f2");
      hg.fillStyle = gr;
      hg.beginPath();
      hg.moveTo(x - fw * 0.5, y);
      hg.quadraticCurveTo(x - fw * 0.38, y + fh * 0.72, x, y + fh);
      hg.quadraticCurveTo(x + fw * 0.38, y + fh * 0.72, x + fw * 0.5, y);
      hg.closePath();
      hg.fill();
      hg.strokeStyle = "#181818";
      hg.lineWidth = 1.4 * k;
      hg.stroke();
    }
  }
  const t = normalFromHeight(hg, S, 0.9, true);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Raised feather shafts, barbs & layered covert tiers normal map for Griffin eagle wings. */
export function griffinWingNormalTexture() {
  const S = 1024;
  const [, hg] = canvas(S, S);
  const rnd = mulberry32(151);
  hg.fillStyle = "#505050";
  hg.fillRect(0, 0, S, S);
  const nP = 18;
  const bh = S / nP;
  for (let i = 0; i < nP; i++) {
    const y = (i + 0.5) * bh;
    const gr = hg.createLinearGradient(0, y - bh * 0.5, 0, y + bh * 0.5);
    gr.addColorStop(0, "#242424");
    gr.addColorStop(0.45, "#cccccc");
    gr.addColorStop(0.5, "#ffffff");
    gr.addColorStop(0.55, "#cccccc");
    gr.addColorStop(1, "#242424");
    hg.fillStyle = gr;
    hg.fillRect(S * 0.32, y - bh * 0.5, S * 0.68, bh);
  }
  // overlapping covert rows
  for (const x0 of [0.22, 0.11, 0.0]) {
    const rows = 20;
    const h = S / rows;
    for (let r = -1; r <= rows; r++) {
      const y = (r + (x0 * 10) % 1) * h;
      const len = S * (0.18 + rnd() * 0.04);
      const gr = hg.createLinearGradient(x0 * S, 0, x0 * S + len, 0);
      gr.addColorStop(0, "#404040");
      gr.addColorStop(0.85, "#e8e8e8");
      gr.addColorStop(1, "#1e1e1e");
      hg.fillStyle = gr;
      hg.beginPath();
      hg.moveTo(x0 * S, y - h * 0.72);
      hg.quadraticCurveTo(x0 * S + len * 0.65, y - h * 0.68, x0 * S + len, y);
      hg.quadraticCurveTo(x0 * S + len * 0.65, y + h * 0.68, x0 * S, y + h * 0.72);
      hg.closePath();
      hg.fill();
    }
  }
  return normalFromHeight(hg, S, 2.5, false);
}

/** Gnarled tree bark diffuse + normal map for maple & pine trunks. */
export function barkTextures() {
  const S = 256;
  const [c, g] = canvas(S, S);
  const [, hg] = canvas(S, S);
  const rnd = mulberry32(211);
  g.fillStyle = "#8a705d";
  g.fillRect(0, 0, S, S);
  hg.fillStyle = "#808080";
  hg.fillRect(0, 0, S, S);
  for (let i = 0; i < 95; i++) {
    const x = rnd() * S;
    const w = 3 + rnd() * 9;
    const dark = i % 3 === 0;
    g.strokeStyle = dark ? "rgba(42,26,18,0.68)" : "rgba(182,154,128,0.34)";
    g.lineWidth = w;
    hg.strokeStyle = dark ? "rgba(22,22,22,0.78)" : "rgba(232,232,232,0.52)";
    hg.lineWidth = w;
    for (const oy of [-S, 0, S]) {
      const draw = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.moveTo(x, oy);
        for (let y = 0; y <= S; y += 32) ctx.lineTo(x + Math.sin(y * 0.04 + i) * 7, oy + y);
        ctx.stroke();
      };
      draw(g);
      draw(hg);
    }
  }
  // subtle horizontal lenticels & lichen flecks
  for (let i = 0; i < 70; i++) {
    g.fillStyle = i % 5 === 0 ? "rgba(130,152,96,0.3)" : "rgba(58,36,24,0.35)";
    g.fillRect(rnd() * S, rnd() * S, 6 + rnd() * 14, 1.5 + rnd() * 2);
  }
  return { map: tex(c, true, true), normal: normalFromHeight(hg, S, 2.5, true) };
}

/** Fractured granite & lichen stone diffuse + normal map for boulders & rocks. */
export function rockTextures() {
  const S = 256;
  const [c, g] = canvas(S, S);
  const [, hg] = canvas(S, S);
  const rnd = mulberry32(257);
  g.fillStyle = "#b5aea6";
  g.fillRect(0, 0, S, S);
  hg.fillStyle = "#808080";
  hg.fillRect(0, 0, S, S);
  // angular stone facets
  for (let i = 0; i < 80; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 12 + rnd() * 34;
    const v = 135 + Math.floor(rnd() * 90);
    const hv = 55 + Math.floor(rnd() * 170);
    const poly = (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      const sides = 5 + (i % 3);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2 + rnd() * 0.4;
        const rr = r * (0.65 + rnd() * 0.55);
        if (k === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
    };
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        g.save();
        g.translate(ox, oy);
        g.fillStyle = `rgba(${v},${(v * 0.97) | 0},${(v * 0.92) | 0},0.48)`;
        poly(g);
        g.fill();
        g.strokeStyle = "rgba(42,38,35,0.42)";
        g.lineWidth = 1.6;
        g.stroke();
        g.restore();
        hg.save();
        hg.translate(ox, oy);
        hg.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
        poly(hg);
        hg.fill();
        hg.strokeStyle = "rgba(18,18,18,0.65)";
        hg.lineWidth = 2;
        hg.stroke();
        hg.restore();
      }
    }
  }
  // fine mineral speckle
  for (let i = 0; i < 320; i++) {
    const d = i % 2 ? 235 : 55;
    g.fillStyle = `rgba(${d},${d},${d},0.22)`;
    g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  return { map: tex(c, true, true), normal: normalFromHeight(hg, S, 2.6, true) };
}

/**
 * Multi-channel architectural texture for pagodas, huts, stone lamps & torii gates:
 * R = wood grain & plank seams, G = stone masonry blocks & mortar, B = curved roof tiles / thatch ribs.
 */
export function structureDetailTexture() {
  const S = 256;
  const [rc, rg] = canvas(S, S);
  const [gc, gg] = canvas(S, S);
  const [bc, bg] = canvas(S, S);
  const rnd = mulberry32(311);

  // R: Wood grain + vertical plank joints
  rg.fillStyle = "#c8c8c8";
  rg.fillRect(0, 0, S, S);
  for (let i = 0; i < 160; i++) {
    const x = rnd() * S;
    rg.strokeStyle = i % 2 ? "rgba(75,75,75,0.32)" : "rgba(245,245,245,0.22)";
    rg.lineWidth = 1 + rnd() * 3;
    rg.beginPath();
    rg.moveTo(x, 0);
    for (let y = 0; y <= S; y += 32) rg.lineTo(x + Math.sin(y * 0.05 + i) * 3.5, y);
    rg.stroke();
  }
  rg.fillStyle = "#3a3a3a";
  for (let x = 0; x < S; x += 32) rg.fillRect(x, 0, 2, S);

  // G: Ashlar stone masonry blocks & mortar seams
  gg.fillStyle = "#3c3c3c";
  gg.fillRect(0, 0, S, S);
  const bh = 32;
  const bw = 64;
  for (let row = 0; row < S / bh; row++) {
    const off = (row % 2) * (bw / 2);
    for (let col = -1; col <= S / bw; col++) {
      const shade = 160 + Math.floor(rnd() * 75);
      gg.fillStyle = `rgb(${shade},${shade},${shade})`;
      gg.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
    }
  }

  // B: Overlapping pagoda tile / thatch shingle ribs
  bg.fillStyle = "#a8a8a8";
  bg.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 16) {
    const gr = bg.createLinearGradient(x, 0, x + 16, 0);
    gr.addColorStop(0, "#484848");
    gr.addColorStop(0.45, "#ececec");
    gr.addColorStop(1, "#484848");
    bg.fillStyle = gr;
    bg.fillRect(x, 0, 16, S);
  }
  for (let y = 0; y < S; y += 24) {
    bg.fillStyle = "rgba(32,32,32,0.55)";
    bg.fillRect(0, y, S, 3);
  }

  const rd = rg.getImageData(0, 0, S, S).data;
  const gd = gg.getImageData(0, 0, S, S).data;
  const bd = bg.getImageData(0, 0, S, S).data;
  const [outC, outG] = canvas(S, S);
  const out = outG.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const o = i * 4;
    out.data[o] = rd[o];
    out.data[o + 1] = gd[o];
    out.data[o + 2] = bd[o];
    out.data[o + 3] = 255;
  }
  outG.putImageData(out, 0, 0);
  void rc;
  void gc;
  void bc;
  return tex(outC, false, true);
}

// ---------------------------------------------------------------- trim sheet
export interface PropAtlas {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  rects: { leaves: [number, number, number, number]; grass: [number, number, number, number]; bark: [number, number, number, number]; rock: [number, number, number, number] };
}

/**
 * One trim-sheet atlas for all textured vegetation props: the leaf, grass,
 * bark and rock diffuse paintings share a single 1024 texture (and bark/rock
 * normals a second), so the GPU uploads two textures instead of six and every
 * prop material binds the same images. UVs are remapped per geometry.
 */
export function propAtlas(): PropAtlas {
  const S = 1024;
  const [c, g] = canvas(S, S);
  const [nc, ng] = canvas(S, S);
  ng.fillStyle = "rgb(128,128,255)";
  ng.fillRect(0, 0, S, S);
  const bark = barkTextures();
  const rock = rockTextures();
  const draw = (tgt: CanvasRenderingContext2D, t: THREE.Texture, x: number, y: number) => {
    const img = t.image as HTMLCanvasElement;
    tgt.drawImage(img, x, y, img.width, img.height);
  };
  draw(g, leafClusterTexture(), 0, 0);
  draw(g, bark.map, 256, 0);
  draw(g, rock.map, 512, 0);
  draw(g, grassTexture(), 768, 0);
  draw(ng, bark.normal, 256, 0);
  draw(ng, rock.normal, 512, 0);
  const inset = 3;
  const rect = (x: number, y: number, w: number, h: number): [number, number, number, number] => [
    (x + inset) / S,
    1 - (y + h - inset) / S,
    (x + w - inset) / S,
    1 - (y + inset) / S,
  ];
  return {
    map: tex(c, true),
    normalMap: tex(nc, false),
    rects: {
      leaves: rect(0, 0, 256, 256),
      bark: rect(256, 0, 256, 256),
      rock: rect(512, 0, 256, 256),
      grass: rect(768, 0, 128, 128),
    },
  };
}
