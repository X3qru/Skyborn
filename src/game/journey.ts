// The Journey: a gentle guided pilgrimage (visit every region) plus a
// discovery journal. Progress persists in localStorage, so the journey
// continues between visits.

export interface JourneyStepDef {
  id: string;
  title: string;
  detail: string;
}

export const JOURNEY_STEPS: JourneyStepDef[] = [
  { id: "canyon", title: "Into the Gorge", detail: "Reach the Mossy Waterfall Canyon" },
  { id: "peaks", title: "Above the World", detail: "Reach the High Cloud Peaks" },
];

export interface DiscoveryDef {
  id: string;
  title: string;
  sub: string;
}

export const DISCOVERIES: DiscoveryDef[] = [
  { id: "mirror-lake", title: "Mirror Lake", sub: "Where the journey begins" },
  { id: "pagoda-hill", title: "Pagoda Hill", sub: "It has watched the valley for a thousand years" },
  { id: "canyon", title: "Mossy Waterfall Canyon", sub: "Where the falls never sleep" },
  { id: "waterfall-song", title: "Song of the Falls", sub: "Close enough to hear the river sing" },
  { id: "cloud-sea", title: "Sea of Cloud", sub: "You are above the weather itself" },
  { id: "peaks", title: "High Cloud Peaks", sub: "Snow-crowned summits, closer to the sky" },
  { id: "first-starlight", title: "First Starlight", sub: "Under a sky full of stars" },
  { id: "skyfall", title: "Skyfall Dive", sub: "Faster than the wind" },
  { id: "lake-skim", title: "Lake Skimmer", sub: "Close enough to touch the water" },
  { id: "swim", title: "A Dragon's Swim", sub: "Even dragons enjoy a paddle" },
  { id: "first-landing", title: "First Landing", sub: "Feet on solid ground once more" },
];

export interface DiscoveryRecord extends DiscoveryDef {
  x: number;
  z: number;
}

export interface JourneySave {
  visitedCanyon: boolean;
  visitedPeaks: boolean;
  completed: boolean;
  discoveries: DiscoveryRecord[];
}

const KEY = "skyborne_journey_v1";

export function emptyJourneySave(): JourneySave {
  return {
    visitedCanyon: false,
    visitedPeaks: false,
    completed: false,
    discoveries: [],
  };
}

export function loadJourneySave(): JourneySave {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyJourneySave();
    const p = JSON.parse(raw) as Partial<JourneySave>;
    return {
      visitedCanyon: !!p.visitedCanyon,
      visitedPeaks: !!p.visitedPeaks,
      completed: !!p.completed,
      discoveries: Array.isArray(p.discoveries)
        ? p.discoveries.filter(
            (d): d is DiscoveryRecord =>
              !!d && typeof d.id === "string" && typeof d.title === "string" && typeof d.x === "number" && typeof d.z === "number",
          )
        : [],
    };
  } catch {
    return emptyJourneySave();
  }
}

export function saveJourneySave(s: JourneySave) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage may be unavailable (private mode); progress just will not persist
  }
}

/** Index of the first incomplete step (=== JOURNEY_STEPS.length when complete). */
export function currentJourneyStep(save: JourneySave): number {
  for (let i = 0; i < JOURNEY_STEPS.length; i++) {
    if (!isStepComplete(JOURNEY_STEPS[i].id, save)) return i;
  }
  return JOURNEY_STEPS.length;
}

export function isStepComplete(id: string, s: JourneySave): boolean {
  switch (id) {
    case "canyon":
      return s.visitedCanyon;
    case "peaks":
      return s.visitedPeaks;
    default:
      return false;
  }
}

/** Human progress text for a step, e.g. "2 / 3 gates". */
export function stepProgress(id: string, s: JourneySave): string {
  switch (id) {
    case "canyon":
      return s.visitedCanyon ? "Reached ✦" : "Follow the golden beacon";
    case "peaks":
      return s.visitedPeaks ? "Reached ✦" : "Follow the golden beacon";
    default:
      return "";
  }
}
