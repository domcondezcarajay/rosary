// localStorage wrappers that never throw (private browsing can block storage).

export const DEFAULT_SETTINGS = {
  language: '',
  theme: 'auto',        // auto | light | dark
  fontSize: 22,         // px, applies to prayer text
  font: 'piazzolla',    // key of FONTS in sheets.js
  bold: false,
  litanyOne: false,
  keepAwake: true,
};

const SETTINGS_KEY = 'rosary.settings';
export const CSV_KEY = 'rosary.csv';

export const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
};

export function loadSettings() {
  try {
    const saved = JSON.parse(store.get(SETTINGS_KEY) || '{}');
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export function saveSettings(settings) { store.set(SETTINGS_KEY, JSON.stringify(settings)); }
