// Presets you save on this device (localStorage), and import/export in the desktop app's format.
import { store } from './storage.js';

const KEY = 'rosary.presets';

export const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function readRaw() {
  try { const v = JSON.parse(store.get(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

export function readUserPresets() {
  return Object.entries(readRaw())
    .filter(([, v]) => Array.isArray(v?.items))
    .map(([id, v]) => ({ id, name: v.name ?? id, items: v.items, defaults: v.defaults ?? {}, builtin: false, order: v.order ?? 100 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function writeUserPreset(id, preset) {
  const all = readRaw();
  all[id] = { name: preset.name, order: 100, defaults: preset.defaults, items: preset.items };
  return store.set(KEY, JSON.stringify(all));
}

export function removeUserPreset(id) {
  const all = readRaw();
  delete all[id];
  store.set(KEY, JSON.stringify(all));
}

/** Same layout the desktop app writes, so files move between the two unchanged. */
export function presetToJSON({ name, defaults, items }) {
  const lines = items.map((i) => '    ' + JSON.stringify(i)).join(',\n');
  return `{\n  "name": ${JSON.stringify(name)},\n  "order": 100,\n  "defaults": ${JSON.stringify(defaults)},\n  "items": [\n${lines}\n  ]\n}\n`;
}

export function parsePresetJSON(text, fileName = 'preset') {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`${fileName}: not a valid preset file.`); }
  if (!data || !Array.isArray(data.items)) throw new Error(`${fileName}: the preset has no "items" list.`);
  const name = String(data.name || fileName.replace(/\.json$/i, '')).trim();
  return { name, defaults: data.defaults && typeof data.defaults === 'object' ? data.defaults : {}, items: data.items };
}
