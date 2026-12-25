// Shared metadata for the six island biomes: names, map colours and the
// per-biome weather personality used by the day/night system.
import type { WeatherKind } from "./daynight";

export interface BiomeMeta {
  index: number;
  key: "v" | "c" | "p" | "j" | "d" | "t";
  name: string;
  short: string;
  sub: string;
  /** Gradient chip shown in the region banner. */
  accent: string;
  /** Flat map colours: lowland -> highland (used by the chart). */
  mapLow: string;
  mapHigh: string;
  /** Weather roll table: [kind, weight] pairs (weights need not sum to 1). */
  weather: [WeatherKind, number][];
}

export const BIOMES: BiomeMeta[] = [
  {
    index: 0,
    key: "v",
    name: "Golden Autumn Valley",
    short: "The Valley",
    sub: "Maple groves and river villages",
    accent: "from-amber-300 to-orange-500",
    mapLow: "#7fae4a",
    mapHigh: "#b8a33a",
    weather: [
      ["Clear", 55],
      ["Golden mist", 22],
      ["Rain", 8],
    ],
  },
  {
    index: 1,
    key: "c",
    name: "Mossy Waterfall Canyon",
    short: "The Canyon",
    sub: "Blue-green gorges where the falls never sleep",
    accent: "from-teal-200 to-emerald-500",
    mapLow: "#5f8a52",
    mapHigh: "#8a7a5c",
    weather: [
      ["Rain", 42],
      ["Golden mist", 26],
      ["Clear", 22],
    ],
  },
  {
    index: 2,
    key: "p",
    name: "High Cloud Peaks",
    short: "The Peaks",
    sub: "Snow-crowned summits above a sea of cloud",
    accent: "from-sky-100 to-indigo-300",
    mapLow: "#7d8894",
    mapHigh: "#eef3f8",
    weather: [
      ["Clear", 30],
      ["High winds", 28],
      ["Snowfall", 26],
      ["Golden mist", 12],
    ],
  },
  {
    index: 3,
    key: "j",
    name: "Emerald Jungle",
    short: "The Jungle",
    sub: "Canopy seas, mirror lakes and singing rain",
    accent: "from-emerald-300 to-green-600",
    mapLow: "#2e7d32",
    mapHigh: "#4d9e48",
    weather: [
      ["Rain", 38],
      ["Golden mist", 30],
      ["Clear", 28],
    ],
  },
  {
    index: 4,
    key: "d",
    name: "Crimson Dunes",
    short: "The Dunes",
    sub: "Red sands, stone giants and breathless heat",
    accent: "from-orange-200 to-red-400",
    mapLow: "#e0b978",
    mapHigh: "#c97e4a",
    weather: [
      ["Clear", 62],
      ["Golden mist", 16],
      ["High winds", 14],
    ],
  },
  {
    index: 5,
    key: "t",
    name: "Frozen Tundra",
    short: "The Tundra",
    sub: "Wind-scoured ice plains under a pale sun",
    accent: "from-cyan-100 to-sky-400",
    mapLow: "#d7e4f2",
    mapHigh: "#f4f9ff",
    weather: [
      ["Snowfall", 42],
      ["Clear", 24],
      ["Golden mist", 16],
      ["High winds", 14],
    ],
  },
];

/** Key of biome i in a Biomes weight set. */
export function biomeKey(i: number): "v" | "c" | "p" | "j" | "d" | "t" {
  return BIOMES[i].key;
}
