// Data-driven palette definitions for all Dragon skins (no DOM / three.js dependencies).
// Mirrors griffinSkins.ts: the "original" palette reproduces the dragon's
// launch colours exactly, so switching away and back restores the classic look.

export type DragonSkinId = "original" | "ember" | "verdant" | "frost" | "storm";

export interface DragonSkin {
  id: DragonSkinId;
  name: string;
  desc: string;
  /** Preview swatch hexes shown in the Skins tab card: [scales, belly, wing core, wing edge] */
  swatches: [string, string, string, string];
  // Body texture (scaleTextures) colours
  bodyStops: [number, string][];
  dorsalDark: string;
  dorsalMidAlt: string;
  dorsalMid: string;
  dorsalBright: string;
  dorsalTip: string;
  flankDark: string;
  flankMidAlt: string;
  flankMid: string;
  flankBright: string;
  flankTip: string;
  scaleStroke: string;
  /** "r,g,b" used with a dynamic alpha for the dorsal keel highlight. */
  keelRgb: string;
  bellyStops: [string, string, string]; // top -> mid -> edge of each belly plate
  // Wing texture (wingTexture) colours
  wingOuter: [string, string, string, string];
  wingStreakLight: string;
  wingStreakDark: string;
  wingCore: [string, string, string, string];
  wingMottleA: string;
  wingMottleB: string;
  wingBorderSoft: string;
  wingBorder: string;
  wingLead: [string, string, string];
  wingLeadStroke: string;
  wingFingerRgb: [number, number, number];
  wingRimRgb: [number, number, number];
  // Solid-part material colours (head, armour plates, jaw, eyes, bones...)
  head: string;
  armor: string;
  belly: string;
  eye: string;
  eyeEmissive: string;
  rim: string;
  ridge: [string, string, string]; // dorsal fin base -> tip -> side
  feather: [string, string, string]; // tail fan / fin vertex colours base -> mid -> tip
  finger: string;
  whisker: string;
  /** Multiplier tint for the (vertex-coloured) neck mane. "#ffffff" = untouched. */
  maneTint: string;
  wingBacklight: [number, number, number];
}

export const DRAGON_SKINS: DragonSkin[] = [
  {
    id: "original",
    name: "Original",
    desc: "Turquoise lake scales, golden-orange wings, pearl belly",
    swatches: ["#1f92b8", "#e2f4f4", "#f59e1d", "#4daec9"],
    bodyStops: [
      [0, "#0c3f5e"], [0.12, "#156c92"], [0.26, "#1f92b8"], [0.36, "#4fc0da"], [0.39, "#a8e2ec"], [0.42, "#e2f4f4"],
      [0.58, "#e2f4f4"], [0.61, "#a8e2ec"], [0.64, "#4fc0da"], [0.74, "#1f92b8"], [0.88, "#156c92"], [1, "#0c3f5e"],
    ],
    dorsalDark: "#0e3a58", dorsalMidAlt: "#2fa8cc", dorsalMid: "#1f8cb4", dorsalBright: "#57cbe6", dorsalTip: "#bdf0fa",
    flankDark: "#12506f", flankMidAlt: "#3ab4d4", flankMid: "#259cc2", flankBright: "#6fd8ec", flankTip: "#c6f2fa",
    scaleStroke: "rgba(8,36,54,0.82)",
    keelRgb: "205,248,255",
    bellyStops: ["#eef4ea", "#c9deda", "#6d99a2"],
    wingOuter: ["#2b86a8", "#4daec9", "#8fd7e4", "#daf3f6"],
    wingStreakLight: "rgba(225,250,255,0.28)",
    wingStreakDark: "rgba(24,95,128,0.22)",
    wingCore: ["#b84f0a", "#e27b12", "#f59e1d", "#ffca4b"],
    wingMottleA: "rgba(255,214,96,0.22)",
    wingMottleB: "rgba(175,68,8,0.18)",
    wingBorderSoft: "rgba(255,232,165,0.42)",
    wingBorder: "rgba(255,248,214,0.92)",
    wingLead: ["#1d6c8e", "#42a5c2", "#8adbe8"],
    wingLeadStroke: "rgba(225,248,245,0.85)",
    wingFingerRgb: [38, 118, 146],
    wingRimRgb: [230, 252, 255],
    head: "#1d88ad",
    armor: "#135674",
    belly: "#dcf0f0",
    eye: "#ffbe2e",
    eyeEmissive: "#d97a00",
    rim: "#a8ecff",
    ridge: ["#166b8e", "#d8f6fc", "#49b8d8"],
    feather: ["#228fb4", "#9ae0ec", "#f7eed6"],
    finger: "#b7dce4",
    whisker: "#f5f1e6",
    maneTint: "#ffffff",
    wingBacklight: [1.0, 0.78, 0.45],
  },
  {
    id: "ember",
    name: "Ember",
    desc: "Molten copper scales, ember-red wings, gold belly plates",
    swatches: ["#7a2a12", "#eda86a", "#dc5a14", "#a0441c"],
    bodyStops: [
      [0, "#2e0d06"], [0.12, "#4a180a"], [0.26, "#7a2a12"], [0.36, "#9c3f18"], [0.39, "#c96a2e"], [0.42, "#eda86a"],
      [0.58, "#eda86a"], [0.61, "#c96a2e"], [0.64, "#9c3f18"], [0.74, "#7a2a12"], [0.88, "#4a180a"], [1, "#2e0d06"],
    ],
    dorsalDark: "#2e0d06", dorsalMidAlt: "#8a2d10", dorsalMid: "#66200d", dorsalBright: "#b34a16", dorsalTip: "#e07f36",
    flankDark: "#3a1408", flankMidAlt: "#a83c12", flankMid: "#7e2a0e", flankBright: "#cf621f", flankTip: "#eda25c",
    scaleStroke: "rgba(30,8,2,0.85)",
    keelRgb: "255,190,120",
    bellyStops: ["#f4dcb8", "#dda878", "#8a5a34"],
    wingOuter: ["#7a2e16", "#a0441c", "#c96a2e", "#f2b36b"],
    wingStreakLight: "rgba(255,220,170,0.28)",
    wingStreakDark: "rgba(70,20,6,0.22)",
    wingCore: ["#5e1506", "#9c2b0e", "#dc5a14", "#ff9a2e"],
    wingMottleA: "rgba(255,180,90,0.22)",
    wingMottleB: "rgba(120,30,6,0.18)",
    wingBorderSoft: "rgba(255,196,130,0.42)",
    wingBorder: "rgba(255,230,180,0.92)",
    wingLead: ["#4a180a", "#8a3512", "#c97430"],
    wingLeadStroke: "rgba(255,214,170,0.85)",
    wingFingerRgb: [110, 38, 12],
    wingRimRgb: [255, 190, 120],
    head: "#a83e16",
    armor: "#5e2010",
    belly: "#f2ddba",
    eye: "#ffb02e",
    eyeEmissive: "#ff5a00",
    rim: "#ffb37a",
    ridge: ["#6e2410", "#ffb37a", "#c05e20"],
    feather: ["#b44e1e", "#f09a4a", "#ffe6bd"],
    finger: "#e8b07a",
    whisker: "#f7e3c2",
    maneTint: "#ffd9ae",
    wingBacklight: [1.0, 0.55, 0.25],
  },
  {
    id: "verdant",
    name: "Verdant",
    desc: "Deep emerald scales, lime-gold wings, sage belly plates",
    swatches: ["#1f7a48", "#d3ecd2", "#a8c41e", "#2b8a5c"],
    bodyStops: [
      [0, "#0c3520"], [0.12, "#155434"], [0.26, "#1f7a48"], [0.36, "#35a862"], [0.39, "#79d69a"], [0.42, "#d3ecd2"],
      [0.58, "#d3ecd2"], [0.61, "#79d69a"], [0.64, "#35a862"], [0.74, "#1f7a48"], [0.88, "#155434"], [1, "#0c3520"],
    ],
    dorsalDark: "#0b2e1c", dorsalMidAlt: "#2c8a52", dorsalMid: "#20663c", dorsalBright: "#52c078", dorsalTip: "#b9eec4",
    flankDark: "#10402a", flankMidAlt: "#2f9455", flankMid: "#238248", flankBright: "#63ce8a", flankTip: "#c2f2cd",
    scaleStroke: "rgba(6,34,20,0.82)",
    keelRgb: "190,255,210",
    bellyStops: ["#eef4dc", "#c2dcb4", "#6d9a78"],
    wingOuter: ["#17573a", "#2b8a5c", "#5cc48c", "#bbeabe"],
    wingStreakLight: "rgba(220,255,225,0.28)",
    wingStreakDark: "rgba(10,70,40,0.22)",
    wingCore: ["#3d5a08", "#6e9112", "#a8c41e", "#d8e85e"],
    wingMottleA: "rgba(220,240,140,0.22)",
    wingMottleB: "rgba(50,80,10,0.18)",
    wingBorderSoft: "rgba(235,250,170,0.42)",
    wingBorder: "rgba(250,255,214,0.92)",
    wingLead: ["#0e3d24", "#247a46", "#6ad08c"],
    wingLeadStroke: "rgba(215,250,220,0.85)",
    wingFingerRgb: [20, 90, 50],
    wingRimRgb: [200, 250, 200],
    head: "#2c8a52",
    armor: "#155434",
    belly: "#dff0d8",
    eye: "#c8f05a",
    eyeEmissive: "#7db800",
    rim: "#9af0b8",
    ridge: ["#155434", "#c2f2cd", "#35a862"],
    feather: ["#2f9455", "#7ad69a", "#eef7d6"],
    finger: "#a8dcb4",
    whisker: "#eef4dc",
    maneTint: "#d8f5c8",
    wingBacklight: [0.65, 0.95, 0.45],
  },
  {
    id: "frost",
    name: "Frost",
    desc: "Pale glacier scales, violet aurora wings, snow-white belly",
    swatches: ["#7ea6c6", "#f2fafc", "#a58ad8", "#9cc4e2"],
    bodyStops: [
      [0, "#33506e"], [0.12, "#55779c"], [0.26, "#7ea6c6"], [0.36, "#a9cbe4"], [0.39, "#d6ecf8"], [0.42, "#f2fafc"],
      [0.58, "#f2fafc"], [0.61, "#d6ecf8"], [0.64, "#a9cbe4"], [0.74, "#7ea6c6"], [0.88, "#55779c"], [1, "#33506e"],
    ],
    dorsalDark: "#2b465f", dorsalMidAlt: "#6d97bc", dorsalMid: "#5583ac", dorsalBright: "#9cc4e2", dorsalTip: "#eaf7ff",
    flankDark: "#3d648c", flankMidAlt: "#8db6d8", flankMid: "#6fa5cf", flankBright: "#b9d9ee", flankTip: "#f4fcff",
    scaleStroke: "rgba(38,62,88,0.82)",
    keelRgb: "235,250,255",
    bellyStops: ["#ffffff", "#e2f0f4", "#8aa8bc"],
    wingOuter: ["#6d97bc", "#9cc4e2", "#cfeaf8", "#f6fdff"],
    wingStreakLight: "rgba(255,255,255,0.35)",
    wingStreakDark: "rgba(70,110,150,0.22)",
    wingCore: ["#5a4a8c", "#7d68b8", "#a58ad8", "#cfc0f2"],
    wingMottleA: "rgba(220,210,255,0.25)",
    wingMottleB: "rgba(70,50,130,0.18)",
    wingBorderSoft: "rgba(235,240,255,0.45)",
    wingBorder: "rgba(255,255,255,0.95)",
    wingLead: ["#40648c", "#74a8cc", "#b9def2"],
    wingLeadStroke: "rgba(240,252,255,0.9)",
    wingFingerRgb: [80, 120, 170],
    wingRimRgb: [240, 252, 255],
    head: "#8db6d8",
    armor: "#55779c",
    belly: "#eef8fc",
    eye: "#bfe8ff",
    eyeEmissive: "#5aa8e8",
    rim: "#d6f2ff",
    ridge: ["#55779c", "#f2fafc", "#7ea6c6"],
    feather: ["#7ea6c6", "#cfeaf8", "#ffffff"],
    finger: "#dceef8",
    whisker: "#f6fcff",
    maneTint: "#eaf6ff",
    wingBacklight: [0.75, 0.85, 1.0],
  },
  {
    id: "storm",
    name: "Storm",
    desc: "Indigo storm scales, magenta wings, lavender belly plates",
    swatches: ["#44308e", "#c0b2ee", "#dc3a9e", "#5540a8"],
    bodyStops: [
      [0, "#1c1436"], [0.12, "#2e2060"], [0.26, "#44308e"], [0.36, "#5f46ba"], [0.39, "#8d76dc"], [0.42, "#c0b2ee"],
      [0.58, "#c0b2ee"], [0.61, "#8d76dc"], [0.64, "#5f46ba"], [0.74, "#44308e"], [0.88, "#2e2060"], [1, "#1c1436"],
    ],
    dorsalDark: "#17102c", dorsalMidAlt: "#4e379b", dorsalMid: "#3a2a78", dorsalBright: "#7a5fd0", dorsalTip: "#c9b8fa",
    flankDark: "#241a4a", flankMidAlt: "#5540a8", flankMid: "#44338f", flankBright: "#967fe0", flankTip: "#d3c6fa",
    scaleStroke: "rgba(10,6,28,0.85)",
    keelRgb: "215,200,255",
    bellyStops: ["#e6def8", "#b3a3de", "#65539e"],
    wingOuter: ["#2e2060", "#5540a8", "#8d76dc", "#c9b8fa"],
    wingStreakLight: "rgba(230,220,255,0.28)",
    wingStreakDark: "rgba(16,10,44,0.25)",
    wingCore: ["#6e1056", "#a81c7e", "#dc3a9e", "#f46ab8"],
    wingMottleA: "rgba(255,150,210,0.22)",
    wingMottleB: "rgba(80,10,60,0.20)",
    wingBorderSoft: "rgba(255,190,230,0.42)",
    wingBorder: "rgba(255,225,248,0.92)",
    wingLead: ["#1c1436", "#3d2b84", "#6d54c2"],
    wingLeadStroke: "rgba(230,220,255,0.85)",
    wingFingerRgb: [50, 36, 110],
    wingRimRgb: [210, 190, 255],
    head: "#5540a8",
    armor: "#2e2060",
    belly: "#d9d0f2",
    eye: "#e8b4ff",
    eyeEmissive: "#a83ae8",
    rim: "#c4a8ff",
    ridge: ["#2e2060", "#e2d4ff", "#6d54c2"],
    feather: ["#5540a8", "#a58ad8", "#ffe2f6"],
    finger: "#bfa8ea",
    whisker: "#ece4ff",
    maneTint: "#dcc8ff",
    wingBacklight: [0.8, 0.55, 1.0],
  },
];

export function getDragonSkin(id: DragonSkinId): DragonSkin {
  return DRAGON_SKINS.find((s) => s.id === id) ?? DRAGON_SKINS[0];
}
