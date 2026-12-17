// Bootstrap: loads the library and presets, owns shared state, wires screens together.
import { Library, LibraryError } from './library.js';
import { loadBuiltinPresets, mysteryForToday } from './sequence.js';
import { SequenceModel } from './model.js';
import { loadSettings, saveSettings, store, CSV_KEY } from './storage.js';
import { readUserPresets, writeUserPreset, removeUserPreset, presetToJSON, parsePresetJSON, slug } from './presets.js';
import { FONTS, initSheets, openSettings, closeSheet, SIZE_MAX, SIZE_MIN } from './sheets.js';
import { initSetup } from './setup.js';
import { initEditor } from './editor.js';
import { initPlayer } from './player.js';

const VERSION = '0.2.0';
const DEFAULT_PRESET = 'roman_default';
const DRAFT_KEY = 'rosary.draft';
const $ = (id) => document.getElementById(id);

const ctx = {
  version: VERSION,
  settings: loadSettings(),
  lib: null,
  builtinPresets: [],
  presets: [],                       // built-in + the ones you saved
  model: new SequenceModel(),        // the working sequence (items + toggle flags)
  draft: null,                       // unsaved edits found from an earlier visit
  state: { preset: null, mysterySet: 'joyful', lang: 'english', modified: false },
};

// ------------------------------------------------------------- toast
let toastTimer = 0;
ctx.toast = (message, action) => {
  const t = $('toast');
  t.replaceChildren(Object.assign(document.createElement('span'), { textContent: message }));
  if (action) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: action.label });
    b.addEventListener('click', () => { t.hidden = true; action.run(); });
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 8000 : 3500);
};

// ------------------------------------------------------ theme / fonts
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = ctx.settings.theme;
  const dark = t === 'dark' || (t === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#1C1B1A' : '#FBF8F1';
}
darkQuery.addEventListener('change', applyTheme);

function applyTextSettings() {
  const s = ctx.settings, r = document.documentElement.style;
  r.setProperty('--slide-size', `${s.fontSize}px`);
  r.setProperty('--slide-font', (FONTS[s.font] ?? FONTS.piazzolla).css);
  r.setProperty('--slide-weight', s.bold ? '700' : '400');
}

ctx.saveAndApply = () => {
  saveSettings(ctx.settings);
  applyTheme();
  applyTextSettings();
  ctx.player?.refresh();
};
ctx.changeFontSize = (delta) => {
  ctx.settings.fontSize = Math.max(SIZE_MIN, Math.min(SIZE_MAX, ctx.settings.fontSize + delta));
  ctx.saveAndApply();
};
ctx.openSettings = (withLibrary) => openSettings(ctx, { withLibrary });

// ------------------------------------------------- files out and in
ctx.downloadFile = async (name, text, type) => {
  const file = new File([text], name, { type });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

// ----------------------------------------------- working sequence
const readDraft = () => {
  try { const d = JSON.parse(store.get(DRAFT_KEY) || 'null'); return d && Array.isArray(d.items) ? d : null; } catch { return null; }
};

ctx.saveDraft = () => {
  if (!ctx.state.modified) return;
  store.set(DRAFT_KEY, JSON.stringify({ presetId: ctx.state.preset?.id ?? '', items: ctx.model.blueprint(), flags: ctx.model.flags }));
};
ctx.markModified = () => { ctx.state.modified = true; ctx.draft = null; ctx.saveDraft(); };
ctx.discardDraft = () => { store.remove(DRAFT_KEY); ctx.draft = null; };

ctx.refreshPresets = () => { ctx.presets = [...ctx.builtinPresets, ...readUserPresets()]; };

ctx.loadPreset = (id, keepDraft = false) => {
  const preset = ctx.presets.find((p) => p.id === id) ?? ctx.presets[0];
  ctx.state.preset = preset;
  ctx.model.load(preset.items, preset.defaults);
  ctx.state.modified = false;
  if (!keepDraft) ctx.discardDraft();
};
ctx.resetToDefault = (keepDraft = false) => {
  ctx.state.mysterySet = defaultMystery();
  ctx.loadPreset(DEFAULT_PRESET, keepDraft);
};
ctx.restoreDraft = () => {
  const d = ctx.draft;
  if (!d) return;
  ctx.state.preset = ctx.presets.find((p) => p.id === d.presetId) ?? ctx.presets.find((p) => p.id === DEFAULT_PRESET) ?? ctx.presets[0];
  ctx.model.load(d.items, d.flags ?? {});
  ctx.state.modified = true;
  ctx.draft = null;
  ctx.saveDraft();
};

function defaultMystery() {
  const sets = Object.keys(ctx.lib.mysterySets());
  const today = mysteryForToday();
  return sets.includes(today) ? today : sets[0];
}
function chooseLanguage() {
  const wanted = ctx.settings.language;
  ctx.state.lang = ctx.lib.languages.includes(wanted) ? wanted : ctx.lib.defaultLanguage;
}

// ------------------------------------------------------- my presets
ctx.hasUserPreset = (name) => { const id = slug(name); return !!id && readUserPresets().some((p) => p.id === id); };

ctx.savePreset = (rawName) => {
  const name = (rawName ?? '').trim();
  if (!name) throw new Error('Please type a name.');
  const id = slug(name);
  if (!id) throw new Error('Use at least one letter or number in the name.');
  if (ctx.builtinPresets.some((p) => p.id === id || p.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('That name is used by a built-in preset. Please choose another.');
  }
  const ok = writeUserPreset(id, { name, defaults: { ...ctx.model.flags }, items: ctx.model.blueprint() });
  if (!ok) throw new Error('Could not save on this device (storage is full or blocked).');
  ctx.refreshPresets();
  ctx.state.preset = ctx.presets.find((p) => p.id === id);
  ctx.state.modified = false;
  store.remove(DRAFT_KEY);
  return id;
};

ctx.deletePreset = (id) => {
  removeUserPreset(id);
  ctx.refreshPresets();
  if (ctx.state.preset?.id === id) {            // keep the working sequence, but it is no longer saved
    ctx.state.preset = { id: '', name: 'Unsaved sequence', builtin: false };
    ctx.state.modified = true;
    ctx.saveDraft();
  }
  ctx.setup?.refresh();
};

ctx.exportPreset = (id) => {
  const p = ctx.presets.find((x) => x.id === id);
  if (p) ctx.downloadFile(`${id}.json`, presetToJSON(p), 'application/json');
};

ctx.pickPresets = (done) => {
  const input = $('preset-input');
  input.value = '';
  input.onchange = async () => {
    let added = 0;
    const errors = [];
    for (const file of input.files ?? []) {
      try {
        const p = parsePresetJSON(await file.text(), file.name);
        let name = p.name;
        if (ctx.builtinPresets.some((b) => b.id === slug(name) || b.name.toLowerCase() === name.toLowerCase())) name += ' (imported)';
        if (!writeUserPreset(slug(name), { name, defaults: p.defaults, items: p.items })) throw new Error('storage is full or blocked');
        added++;
      } catch (e) { errors.push(e.message); }
    }
    ctx.refreshPresets();
    ctx.setup?.refresh();
    ctx.toast(errors.length ? errors[0] : `Imported ${added} preset${added === 1 ? '' : 's'}.`);
    done?.();
  };
  input.click();
};

// ----------------------------------------------------------- library
async function loadLibrary() {
  const saved = store.get(CSV_KEY);
  if (saved) {
    try { return Library.fromCSV(saved); } catch { store.remove(CSV_KEY); ctx.toast('Your imported CSV was invalid, so the built-in library was restored.'); }
  }
  const res = await fetch('rosary_prayers.csv');
  if (!res.ok) throw new LibraryError('Could not load rosary_prayers.csv');
  return Library.fromCSV(await res.text());
}

function adoptLibrary(lib) {
  ctx.lib = lib;
  chooseLanguage();
  const sets = Object.keys(lib.mysterySets());
  if (!sets.includes(ctx.state.mysterySet)) ctx.state.mysterySet = defaultMystery();
  ctx.setup?.refresh();
}

ctx.pickCSV = (done) => {
  const input = $('file-input');
  input.value = '';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lib = Library.fromCSV(text);
      if (!store.set(CSV_KEY, text)) throw new LibraryError('Could not save the file on this device (storage is full or blocked).');
      adoptLibrary(lib);
      ctx.toast(`Imported ${lib.order.length} prayers in ${lib.languages.length} languages.`);
      done?.();
    } catch (e) { ctx.toast(e.message || 'That file could not be read.'); }
  };
  input.click();
};

ctx.exportCSV = () => ctx.downloadFile('rosary_prayers.csv', ctx.lib.raw, 'text/csv');

ctx.resetLibrary = async () => {
  store.remove(CSV_KEY);
  adoptLibrary(await loadLibrary());
  ctx.toast('Built-in library restored.');
};

/** "Also keep it in my prayer library": appends a row and saves the CSV on this device. */
ctx.addCustomPrayer = (title, text) => {
  try {
    const pid = ctx.lib.newCustomId(title);
    const lib = ctx.lib.withPrayer(pid, 'custom', title, ctx.state.lang, text);
    if (!store.set(CSV_KEY, lib.raw)) throw new Error('Could not save on this device (storage is full or blocked).');
    ctx.lib = lib;
    return pid;
  } catch (e) { ctx.toast(e.message || 'Could not add the prayer.'); return null; }
};

// ----------------------------------------------- screens and history
ctx.showPlayer = () => {
  $('toast').hidden = true;
  history.pushState({ view: 'player' }, '');
  ctx.player.start();
};
ctx.showEditor = () => {
  history.pushState({ view: 'editor' }, '');
  $('setup').hidden = true;
  $('editor').hidden = false;
  ctx.editor.open();
};
ctx.closePlayer = () => { if (history.state?.view === 'player') history.back(); else showSetup(); };
ctx.closeEditor = () => { if (history.state?.view === 'editor') history.back(); else showSetup(); };

function showSetup() {
  ctx.player?.stop();
  closeSheet();
  $('editor').hidden = true;
  $('setup').hidden = false;
  ctx.setup?.refresh();
}
window.addEventListener('popstate', () => { if (ctx.player?.active || !$('editor').hidden) showSetup(); });

// ------------------------------------------------------------ install
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
window.addEventListener('appinstalled', () => { deferredInstall = null; ctx.toast('Installed.'); });
ctx.canPromptInstall = () => !!deferredInstall;
ctx.promptInstall = async () => { await deferredInstall?.prompt(); deferredInstall = null; };
ctx.isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
ctx.isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// ------------------------------------------------------ service worker
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) ctx.toast('A new version is ready.', { label: 'Reload', run: () => location.reload() });
  });
  navigator.storage?.persist?.().catch(() => {});
}

// -------------------------------------------------------------- boot
async function boot() {
  applyTheme();
  applyTextSettings();
  initSheets();
  try {
    ctx.lib = await loadLibrary();
    ctx.builtinPresets = await loadBuiltinPresets();
    ctx.refreshPresets();
  } catch (e) {
    document.body.innerHTML = `<p style="padding:2rem;font-family:sans-serif">Could not start: ${e.message}</p>`;
    return;
  }
  chooseLanguage();
  ctx.draft = readDraft();                 // offered on the setup screen; the app still opens on the default
  ctx.resetToDefault(true);
  ctx.setup = initSetup(ctx);
  ctx.editor = initEditor(ctx);
  ctx.player = initPlayer(ctx);
  ctx.setup.refresh();
  registerServiceWorker();
  window.__rosary = ctx;               // handy for debugging in the browser console
}
boot();
