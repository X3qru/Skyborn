// The Owl Griffin is the one secret mount. It is unlocked ONLY by whispering
// the developer's word (see OWL_PASSWORD) in the Skins tab (M) — nothing
// else in the game gates it. The unlock persists in localStorage; a password
// unlock earned on the old quest save is migrated across once.
export const OWL_PASSWORD = "Owl griffin";

const KEY = "skyborne_owl_unlocked_v1";
const LEGACY_KEY = "skyborne_quests_v1";

export function loadOwlUnlocked(): boolean {
  try {
    if (localStorage.getItem(KEY) === "1") return true;
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { owlPassword?: unknown };
      if (p.owlPassword === true) {
        saveOwlUnlocked();
        return true;
      }
    }
  } catch {
    // storage unavailable; owl simply stays locked until entered this session
  }
  return false;
}

export function saveOwlUnlocked() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // storage unavailable; progress just won't persist
  }
}
