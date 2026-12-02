const STORAGE_KEY = 'territories.saved_match.v1';

export function saveMatchSnapshot(snapshot) {
  try {
    if (!snapshot || !Array.isArray(snapshot.grid) || snapshot.grid.length !== 600) {
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
  }
}

export function loadMatchSnapshot() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Array.isArray(parsed.grid) ||
      parsed.grid.length !== 600 ||
      (parsed.mode !== 'vs_ai' && parsed.mode !== '2p')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
