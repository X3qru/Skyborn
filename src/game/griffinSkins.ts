// Data-driven palette definitions for all Griffin skins (no DOM / three.js dependencies).

export type GriffinSkinId = "original" | "storm" | "azure" | "frost" | "verdant";

export interface GriffinSkin {
  id: GriffinSkinId;
  name: string;
  desc: string;
  /** Preview swatch hexes shown in the Skins tab card: [eagle, lion, wing, accent] */
  swatches: [string, string, string, string];
  // Body coat texture colors
  lionStops: [number, string][];
  furDark: string;
  furLight: string;
  mantleTop: string;
  mantleMid: string;
  mantleFade: string;
  featherBack: [string, string, string]; // base -> mid -> tip for lower shoulder transition
  featherMid: [string, string, string]; // base -> mid -> tip for mid-back/crown feathers
  featherFront: [string, string, string]; // base -> mid -> tip for chest/throat bib
  featherEdge: string;
  dorsalSaddle: boolean; // jagged dorsal green stripe on Verdant
  tailStripe: string | null;
  // Wing texture colors
  wingPrimBase: string;
  wingPrimMid: string;
  wingPrimTip: string;
  wingPrimAlt?: [string, string, string]; // alternating streak feathers
  wingPrimDark?: [string, string, string]; // subtle dark inner secondaries
  wingShaft: string;
  wingStroke: string;
  wingMed: [string, string, string];
  wingCovertOuter: [string, string, string];
  wingCovertMid: [string, string, string];
  wingCovertLead: [string, string, string];
  wingLeadBone: string;
  wingTuftBase: string;
  wingTuftTip: string;
  wingTuftDarkBase?: string;
  wingTuftDarkTip?: string;
  wingPrimaryColors: [string, string, string]; // 8 fanned wingtip primary blades
  eyeSpots?: [string, string, string]; // [outer, ring, core] peacock eyespots (owl skins)
  wingEmissive: string;
  wingBacklight: [number, number, number];
  // Tail fan feather texture colors
  tailStops: [string, string, string, string];
  tailShaft: string;
  tailStroke: string;
  tailVertColors: [string, string, string];
  // 3D Head, Crest, Legs & Rim colors
  headCrown: string;
  faceCheek: string;
  cere: string;
  gapeLine: boolean;
  beak: string;
  beakTip: string;
  eyeColor: string;
  eyeEmissive: string;
  crestBase: string;
  crestTip: string;
  cheekRuffBase: string;
  cheekRuffTip: string;
  napeBase: string;
  napeAlt: string;
  napeTip: string;
  elbowFlag: string;
  eagleScale: string;
  eagleFeather: string;
  lionFur: string;
  claw: string;
  rimFur: string;
  rimHead: string;
  ridgeColors: [string, string, string];
  flankPelt: boolean; // pale cheek/throat bib accent
}

export const GRIFFIN_SKINS: GriffinSkin[] = [
  {
    id: "original",
    name: "Original",
    desc: "White-headed eagle nature, dark brown wings, tawny lion coat",
    swatches: ["#ece2c8", "#96754a", "#5f4f38", "#e8b41c"],
    lionStops: [
      [0, "#77603a"],
      [0.2, "#8a7147"],
      [0.4, "#9f875c"],
      [0.5, "#b89a6c"],
      [0.6, "#9f875c"],
      [0.8, "#8a7147"],
      [1, "#77603a"],
    ],
    furDark: "rgba(70,52,28,0.26)",
    furLight: "rgba(226,204,158,0.20)",
    mantleTop: "#9a7743",
    mantleMid: "#77592f",
    mantleFade: "rgba(151,117,63,0)",
    featherBack: ["#5d4525", "#8a6a38", "#b28c52"],
    featherMid: ["#6e5228", "#97753f", "#c3a15f"],
    featherFront: ["#7d6339", "#9e814e", "#c2a26e"],
    featherEdge: "rgba(66,50,26,0.15)",
    dorsalSaddle: false,
    tailStripe: null,
    wingPrimBase: "#4a4034",
    wingPrimMid: "#6b5a3e",
    wingPrimTip: "#94784a",
    wingPrimAlt: ["#4d4438", "#77613e", "#a8843f"],
    wingPrimDark: ["#3d2f1a", "#665026", "#8a6d2c"],
    wingShaft: "rgba(226,206,160,0.55)",
    wingStroke: "rgba(44,34,20,0.45)",
    wingMed: ["#55452e", "#7d643a", "#a4834c"],
    wingCovertOuter: ["#63553a", "#8f7648", "#b79a5f"],
    wingCovertMid: ["#716146", "#9d8152", "#c9ab6e"],
    wingCovertLead: ["#5a4a32", "#77613e", "#9c7f4e"],
    wingLeadBone: "#58462a",
    wingTuftBase: "#5f4c30",
    wingTuftTip: "#a8895c",
    wingTuftDarkBase: "#453824",
    wingTuftDarkTip: "#857049",
    wingPrimaryColors: ["#8a6c3c", "#755c36", "#4e4636"],
    wingEmissive: "#1a1408",
    wingBacklight: [1.0, 0.85, 0.45],
    tailStops: ["#bfa06c", "#a08050", "#7d6540", "#5f4c34"],
    tailShaft: "rgba(232,214,170,0.75)",
    tailStroke: "rgba(64,50,28,0.32)",
    tailVertColors: ["#8a6d42", "#b08c54", "#cdb07a"],
    headCrown: "#eae3d3",
    faceCheek: "#f6f0dd",
    cere: "#dfa51e",
    gapeLine: true,
    beak: "#cf9a27",
    beakTip: "#7d5c14",
    eyeColor: "#f2ba1c",
    eyeEmissive: "#a66c00",
    crestBase: "#c9bb9c",
    crestTip: "#faf4e2",
    cheekRuffBase: "#9c7f58",
    cheekRuffTip: "#77592f",
    napeBase: "#8a6a44",
    napeAlt: "#93754c",
    napeTip: "#77592f",
    elbowFlag: "#b08c54",
    eagleScale: "#c2942a",
    eagleFeather: "#c9ae76",
    lionFur: "#99794f",
    claw: "#2b2118",
    rimFur: "#fff0c8",
    rimHead: "#fff3d0",
    ridgeColors: ["#8a7147", "#e3d3a8", "#a8895a"],
    flankPelt: true,
  },
  {
    id: "storm",
    name: "Storm Grey",
    desc: "Silver-grey crown, crisp white chest, charcoal-black lion body",
    swatches: ["#d8dce2", "#1e2024", "#485260", "#22252a"],
    lionStops: [
      [0, "#14161a"],
      [0.2, "#1f2228"],
      [0.42, "#292d34"],
      [0.5, "#323740"],
      [0.58, "#292d34"],
      [0.8, "#1f2228"],
      [1, "#14161a"],
    ],
    furDark: "rgba(10,12,15,0.34)",
    furLight: "rgba(92,98,108,0.24)",
    mantleTop: "#d4d8de",
    mantleMid: "#c0c5cc",
    mantleFade: "rgba(130,136,144,0)",
    featherBack: ["#5e636a", "#8d939c", "#cfd4dc"],
    featherMid: ["#80868e", "#b0b6be", "#e2e6ec"],
    featherFront: ["#b8bec6", "#dfe3e8", "#f7f9fc"],
    featherEdge: "rgba(56,60,68,0.3)",
    dorsalSaddle: false,
    tailStripe: null,
    wingPrimBase: "#2e3640",
    wingPrimMid: "#475361",
    wingPrimTip: "#788696",
    wingPrimAlt: ["#36404d", "#586677", "#8e9cae"],
    wingPrimDark: ["#1e2228", "#343942", "#5c6470"],
    wingShaft: "rgba(198,208,220,0.62)",
    wingStroke: "rgba(22,26,32,0.58)",
    wingMed: ["#353e49", "#525f6e", "#828f9f"],
    wingCovertOuter: ["#434e5c", "#6b7888", "#9ca8b6"],
    wingCovertMid: ["#505c6a", "#7c8896", "#b2bcc8"],
    wingCovertLead: ["#5f6b7a", "#8e99a8", "#c8d0da"],
    wingLeadBone: "#5c6876",
    wingTuftBase: "#3b4450",
    wingTuftTip: "#b6c0cc",
    wingTuftDarkBase: "#1e2228",
    wingTuftDarkTip: "#6a727e",
    wingPrimaryColors: ["#687584", "#4f5b69", "#37414c"],
    wingEmissive: "#0c1016",
    wingBacklight: [0.7, 0.78, 0.92],
    tailStops: ["#cbd2da", "#98a2ae", "#66707c", "#3a424c"],
    tailShaft: "rgba(228,234,242,0.8)",
    tailStroke: "rgba(38,44,52,0.38)",
    tailVertColors: ["#6a7480", "#9ba4b0", "#d4dae2"],
    headCrown: "#a8adb4",
    faceCheek: "#eef1f5",
    cere: "#24272c",
    gapeLine: false,
    beak: "#2a2d33",
    beakTip: "#121417",
    eyeColor: "#f5b018",
    eyeEmissive: "#a86800",
    crestBase: "#828890",
    crestTip: "#eceff3",
    cheekRuffBase: "#c4c9d0",
    cheekRuffTip: "#f8fafc",
    napeBase: "#7a8088",
    napeAlt: "#a0a6ae",
    napeTip: "#e8ecf0",
    elbowFlag: "#9ca3ac",
    eagleScale: "#2d3036",
    eagleFeather: "#cfd4dc",
    lionFur: "#1e2127",
    claw: "#15171b",
    rimFur: "#dce4f0",
    rimHead: "#e6ecf5",
    ridgeColors: ["#787f88", "#e2e6ec", "#b0b6be"],
    flankPelt: true,
  },
  {
    id: "azure",
    name: "Azure",
    desc: "Bright sky-blue plumage, snowy cheeks, deep cobalt hindquarters",
    swatches: ["#38b6ff", "#071f66", "#0088ee", "#0c2254"],
    lionStops: [
      [0, "#041448"],
      [0.2, "#07206c"],
      [0.42, "#0b2e8e"],
      [0.5, "#143ea8"],
      [0.58, "#0b2e8e"],
      [0.8, "#07206c"],
      [1, "#041448"],
    ],
    furDark: "rgba(2,10,36,0.34)",
    furLight: "rgba(64,158,242,0.28)",
    mantleTop: "#4fc4ff",
    mantleMid: "#28a2f2",
    mantleFade: "rgba(20,120,210,0)",
    featherBack: ["#0858b8", "#1c94ec", "#64d2ff"],
    featherMid: ["#1ca4f2", "#58ceff", "#b8ecff"],
    featherFront: ["#9ed4f8", "#d8eeff", "#f6fbff"],
    featherEdge: "rgba(6,58,128,0.28)",
    dorsalSaddle: false,
    tailStripe: null,
    wingPrimBase: "#06499e",
    wingPrimMid: "#0a84e8",
    wingPrimTip: "#2ec4ff",
    wingPrimAlt: ["#0458b8", "#1aa4ff", "#6ce0ff"],
    wingPrimDark: ["#042f74", "#0866c4", "#249ef0"],
    wingShaft: "rgba(182,238,255,0.7)",
    wingStroke: "rgba(4,34,88,0.48)",
    wingMed: ["#0648a0", "#0a86ea", "#3cc8ff"],
    wingCovertOuter: ["#0864c4", "#1ca0f4", "#6ad8ff"],
    wingCovertMid: ["#0a76d8", "#2eb4fc", "#86e2ff"],
    wingCovertLead: ["#1486e6", "#42c4ff", "#a2ebff"],
    wingLeadBone: "#1c96ee",
    wingTuftBase: "#0868cc",
    wingTuftTip: "#78e0ff",
    wingTuftDarkBase: "#043884",
    wingTuftDarkTip: "#20a4f2",
    wingPrimaryColors: ["#32c8ff", "#1098f0", "#0860c8"],
    wingEmissive: "#041a36",
    wingBacklight: [0.35, 0.8, 1.15],
    tailStops: ["#88e4ff", "#38bfff", "#148ce2", "#0854a8"],
    tailShaft: "rgba(210,246,255,0.88)",
    tailStroke: "rgba(6,56,118,0.34)",
    tailVertColors: ["#188ce2", "#4cc8ff", "#9ce8ff"],
    headCrown: "#5ecbff",
    faceCheek: "#f2f8ff",
    cere: "#14244d",
    gapeLine: false,
    beak: "#122148",
    beakTip: "#080f24",
    eyeColor: "#dce8f8",
    eyeEmissive: "#60a8ff",
    crestBase: "#32b4ff",
    crestTip: "#e8f8ff",
    cheekRuffBase: "#a8d8f8",
    cheekRuffTip: "#f8fcff",
    napeBase: "#1e9ef2",
    napeAlt: "#58ccff",
    napeTip: "#e8f7ff",
    elbowFlag: "#22a8ff",
    eagleScale: "#14203d",
    eagleFeather: "#3cb8ff",
    lionFur: "#07206a",
    claw: "#0c111d",
    rimFur: "#8ad8ff",
    rimHead: "#a8e6ff",
    ridgeColors: ["#1a9cf2", "#a8e6ff", "#4cc8ff"],
    flankPelt: true,
  },
  {
    id: "frost",
    name: "Frost",
    desc: "Snow-white feathers, icy-blue flanks, amber cere & talons",
    swatches: ["#f4f8fc", "#9ab4cf", "#8fb4d6", "#eca212"],
    lionStops: [
      [0, "#8ea7c2"],
      [0.18, "#aac1d8"],
      [0.34, "#c8d8e8"],
      [0.5, "#eef4fa"],
      [0.66, "#c8d8e8"],
      [0.82, "#aac1d8"],
      [1, "#8ea7c2"],
    ],
    furDark: "rgba(102,126,154,0.22)",
    furLight: "rgba(246,250,255,0.34)",
    mantleTop: "#f8fbff",
    mantleMid: "#ebf2f9",
    mantleFade: "rgba(202,219,235,0)",
    featherBack: ["#92aecb", "#c4d6e8", "#f2f7fc"],
    featherMid: ["#a2bcd6", "#dee9f4", "#fafcff"],
    featherFront: ["#c0d0e0", "#eaf0f7", "#fdfeff"],
    featherEdge: "rgba(118,142,168,0.28)",
    dorsalSaddle: false,
    tailStripe: null,
    wingPrimBase: "#6c8fb4",
    wingPrimMid: "#92b3d4",
    wingPrimTip: "#dce8f4",
    wingPrimAlt: ["#8eb0d2", "#bfd4e8", "#eff5fb"],
    wingPrimDark: ["#6c7888", "#4b505a", "#32353c"],
    wingShaft: "rgba(246,250,255,0.78)",
    wingStroke: "rgba(74,94,116,0.48)",
    wingMed: ["#7aa0c4", "#adc7e0", "#e6eff8"],
    wingCovertOuter: ["#789cc0", "#a9c5e0", "#e4eef7"],
    wingCovertMid: ["#82a6c8", "#b8d0e6", "#f0f6fb"],
    wingCovertLead: ["#90b2d4", "#c8dcee", "#f7fafd"],
    wingLeadBone: "#9dbbd8",
    wingTuftBase: "#7fa5ca",
    wingTuftTip: "#f6f9fd",
    wingTuftDarkBase: "#505662",
    wingTuftDarkTip: "#e6ecf2",
    wingPrimaryColors: ["#eef4fa", "#c3d8ec", "#8fb0d2"],
    wingEmissive: "#0d1620",
    wingBacklight: [0.75, 0.88, 1.05],
    tailStops: ["#ffffff", "#e2edf7", "#c4d8eb", "#9cb8d4"],
    tailShaft: "rgba(255,255,255,0.92)",
    tailStroke: "rgba(118,146,176,0.32)",
    tailVertColors: ["#b6cee5", "#e2ecf6", "#ffffff"],
    headCrown: "#f5f8fc",
    faceCheek: "#fcfdff",
    cere: "#eca212",
    gapeLine: true,
    beak: "#58606d",
    beakTip: "#24272f",
    eyeColor: "#f4ad12",
    eyeEmissive: "#a86400",
    crestBase: "#c8d9ea",
    crestTip: "#ffffff",
    cheekRuffBase: "#cdddeb",
    cheekRuffTip: "#ffffff",
    napeBase: "#d0e0ef",
    napeAlt: "#a9c5df",
    napeTip: "#ffffff",
    elbowFlag: "#e8f1f9",
    eagleScale: "#dc9a1e",
    eagleFeather: "#f2f6fb",
    lionFur: "#adc4da",
    claw: "#18191e",
    rimFur: "#e6f2ff",
    rimHead: "#e8f4ff",
    ridgeColors: ["#98b8d8", "#ffffff", "#cfe1f2"],
    flankPelt: true,
  },
  {
    id: "verdant",
    name: "Verdant",
    desc: "Vibrant lime-green coat, burnt-orange wings, stone-grey haunches",
    swatches: ["#76cf04", "#76726c", "#e44406", "#1d7078"],
    lionStops: [
      [0, "#686560"],
      [0.18, "#77736e"],
      [0.42, "#807c76"],
      [0.5, "#87837c"],
      [0.58, "#807c76"],
      [0.82, "#77736e"],
      [1, "#686560"],
    ],
    furDark: "rgba(56,54,50,0.2)",
    furLight: "rgba(155,150,142,0.18)",
    mantleTop: "#7dd808",
    mantleMid: "#6ec404",
    mantleFade: "rgba(110,196,4,0)",
    featherBack: ["#4c8e02", "#74cc06", "#90e612"],
    featherMid: ["#4c8e02", "#74cc06", "#90e612"],
    featherFront: ["#4c8e02", "#74cc06", "#90e612"],
    featherEdge: "rgba(44,82,2,0.28)",
    dorsalSaddle: true,
    tailStripe: "rgba(26,112,118,0.9)",
    wingPrimBase: "#9e2302",
    wingPrimMid: "#cf3704",
    wingPrimTip: "#f04e08",
    wingShaft: "rgba(255,126,38,0.45)",
    wingStroke: "rgba(125,28,2,0.48)",
    wingMed: ["#6e2e02", "#8f2002", "#cc3504"],
    wingCovertOuter: ["#6ec404", "#7ad406", "#701d02"],
    wingCovertMid: ["#7ed808", "#74cc04", "#5a9602"],
    wingCovertLead: ["#7ed808", "#74cc04", "#5a9602"],
    wingLeadBone: "#72c904",
    wingTuftBase: "#5ea802",
    wingTuftTip: "#8ae00c",
    wingTuftDarkBase: "#8c2c02",
    wingTuftDarkTip: "#de4204",
    wingPrimaryColors: ["#e64406", "#dc3e04", "#cc3604"],
    wingEmissive: "#220a02",
    wingBacklight: [1.0, 0.52, 0.2],
    tailStops: ["#f4580c", "#ec4c08", "#de4006", "#b83004"],
    tailShaft: "rgba(255,132,42,0.72)",
    tailStroke: "rgba(110,24,2,0.35)",
    tailVertColors: ["#e04606", "#eb5608", "#ff6812"],
    headCrown: "#76cf04",
    faceCheek: "#d7dbd6",
    cere: "#5a6068",
    gapeLine: false,
    beak: "#3d424b",
    beakTip: "#1d2026",
    eyeColor: "#f4ad12",
    eyeEmissive: "#a86400",
    crestBase: "#c63402",
    crestTip: "#f2500a",
    cheekRuffBase: "#5ea402",
    cheekRuffTip: "#88e00c",
    napeBase: "#72cc04",
    napeAlt: "#5ca002",
    napeTip: "#92e812",
    elbowFlag: "#e44406",
    eagleScale: "#92762b",
    eagleFeather: "#76cf04",
    lionFur: "#78746e",
    claw: "#18191e",
    rimFur: "#e8e4d8",
    rimHead: "#c4ff5a",
    ridgeColors: ["#5ea402", "#8be210", "#74cc04"],
    flankPelt: false,
  },
];

export function getGriffinSkin(id: GriffinSkinId): GriffinSkin {
  return GRIFFIN_SKINS.find((s) => s.id === id) ?? GRIFFIN_SKINS[0];
}
