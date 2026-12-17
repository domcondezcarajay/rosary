// Bottom sheets: settings (text, display, library, install) and the jump-to list.
import { store, CSV_KEY } from './storage.js';

export const FONTS = {
  piazzolla: { label: 'Piazzolla (serif)', css: "'Piazzolla', Georgia, 'Times New Roman', serif" },
  noto: { label: 'Noto Sans', css: "'Noto Sans', 'Segoe UI', system-ui, sans-serif" },
  georgia: { label: 'Georgia', css: "Georgia, 'Times New Roman', serif" },
  palatino: { label: 'Palatino', css: "'Palatino Linotype', Palatino, 'Book Antiqua', serif" },
  system: { label: 'System sans', css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
};
export const SIZE_MIN = 14, SIZE_MAX = 56, SIZE_STEP = 2;

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  kids.flat().forEach((k) => e.append(k));
  return e;
};

let onClose = null;

export function openSheet(title, content, closed) {
  $('toast').hidden = true;                 // an old message must not sit on top of the form
  $('sheet-title').textContent = title;
  $('sheet-body').replaceChildren(content);
  $('sheet-backdrop').hidden = false;
  onClose = closed ?? null;
  $('sheet-close').focus({ preventScroll: true });
}

export function closeSheet() {
  if ($('sheet-backdrop').hidden) return;
  $('sheet-backdrop').hidden = true;
  const cb = onClose; onClose = null;
  cb?.();
}
export const sheetOpen = () => !$('sheet-backdrop').hidden;

export function initSheets() {
  $('sheet-close').addEventListener('click', closeSheet);
  $('sheet-backdrop').addEventListener('click', (e) => { if (e.target === $('sheet-backdrop')) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) { e.stopPropagation(); closeSheet(); } }, true);
}

// ------------------------------------------------------------ settings
export function openSettings(ctx, { withLibrary }) {
  const s = ctx.settings;
  const change = (patch) => { Object.assign(s, patch); ctx.saveAndApply(); };
  const root = el('div');

  // --- Text
  const sizeOut = el('output', { textContent: `${s.fontSize}px` });
  const range = el('input', { type: 'range', min: SIZE_MIN, max: SIZE_MAX, step: SIZE_STEP, value: s.fontSize });
  const setSize = (v) => {
    v = Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.round(v / SIZE_STEP) * SIZE_STEP));
    range.value = v; sizeOut.textContent = `${v}px`; change({ fontSize: v });
  };
  range.addEventListener('input', () => setSize(Number(range.value)));
  const minus = el('button', { className: 'step-btn', type: 'button', textContent: 'A\u2212', ariaLabel: 'Smaller text' });
  const plus = el('button', { className: 'step-btn', type: 'button', textContent: 'A+', ariaLabel: 'Larger text' });
  minus.addEventListener('click', () => setSize(s.fontSize - SIZE_STEP));
  plus.addEventListener('click', () => setSize(s.fontSize + SIZE_STEP));

  const fontSel = el('select', { ariaLabel: 'Font' });
  for (const [key, f] of Object.entries(FONTS)) fontSel.append(el('option', { value: key, textContent: f.label, selected: key === s.font }));
  fontSel.addEventListener('change', () => change({ font: fontSel.value }));

  root.append(
    el('h3', { textContent: 'Prayer text' }),
    el('div', { className: 'size-row' }, minus, range, plus, sizeOut),
    el('label', { className: 'field', style: 'margin-top:10px' }, el('span', { className: 'cap', textContent: 'Font' }), fontSel),
    switchRow('Bold text', s.bold, (v) => change({ bold: v })),
    el('p', { className: 'sample', textContent: 'Hail Mary, full of grace' }),
  );

  // --- Display
  const seg = el('div', { className: 'segmented', role: 'group', ariaLabel: 'Theme' });
  for (const [val, label] of [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]) {
    const b = el('button', { type: 'button', textContent: label });
    b.setAttribute('aria-pressed', String(s.theme === val));
    b.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      change({ theme: val });
    });
    seg.append(b);
  }
  root.append(el('h3', { textContent: 'Display' }), seg,
    switchRow('Keep screen on during the slideshow', s.keepAwake, (v) => change({ keepAwake: v })));

  // --- Library
  if (withLibrary) {
    const info = el('p', { className: 'sheet-note' });
    const refreshInfo = () => {
      const custom = store.get(CSV_KEY) ? 'your imported file' : 'built-in file';
      info.textContent = `${ctx.lib.order.length} prayers, languages: ${ctx.lib.languages.join(', ')} (${custom}).`;
    };
    refreshInfo();
    const importBtn = el('button', { className: 'secondary', type: 'button', textContent: 'Import rosary_prayers.csv\u2026' });
    importBtn.addEventListener('click', () => ctx.pickCSV(() => { refreshInfo(); }));
    const exportBtn = el('button', { className: 'secondary', type: 'button', textContent: 'Export current library (CSV)' });
    exportBtn.addEventListener('click', () => ctx.exportCSV());
    const resetBtn = el('button', { className: 'secondary', type: 'button', textContent: 'Restore the built-in library' });
    resetBtn.addEventListener('click', () => { if (confirm('Replace your imported library with the built-in one?')) ctx.resetLibrary().then(refreshInfo); });
    root.append(el('h3', { textContent: 'Prayer library' }), info,
      el('div', { className: 'btn-row', style: 'margin-top:10px' }, importBtn, exportBtn, resetBtn),
      el('p', { className: 'sheet-note', textContent: 'Edit the CSV in a spreadsheet on your computer, send it to this device, then import it here. New language columns appear automatically.' }));

    // --- My presets
    const presetBox = el('div');
    const drawPresets = () => {
      presetBox.replaceChildren();
      const mine = ctx.presets.filter((p) => !p.builtin);
      if (!mine.length) presetBox.append(el('p', { className: 'sheet-note', textContent: 'None yet. Edit a sequence, then tap "Save as\u2026".' }));
      for (const p of mine) {
        const exp = el('button', { type: 'button', textContent: 'Export' });
        exp.addEventListener('click', () => ctx.exportPreset(p.id));
        const del = el('button', { type: 'button', textContent: 'Delete' });
        del.addEventListener('click', () => { if (confirm(`Delete the preset \u201C${p.name}\u201D?`)) { ctx.deletePreset(p.id); drawPresets(); } });
        presetBox.append(el('div', { className: 'preset-row' }, el('span', { textContent: p.name }), el('span', { className: 'btns' }, exp, del)));
      }
    };
    drawPresets();
    const importPresets = el('button', { className: 'secondary', type: 'button', textContent: 'Import preset file(s)\u2026' });
    importPresets.addEventListener('click', () => ctx.pickPresets(drawPresets));
    root.append(el('h3', { textContent: 'My presets' }), presetBox,
      el('div', { className: 'btn-row', style: 'margin-top:10px' }, importPresets),
      el('p', { className: 'sheet-note', textContent: 'Presets use the same .json files as the desktop app, so you can move them either way.' }));

    // --- Install
    const install = el('div');
    if (ctx.isStandalone()) install.append(el('p', { className: 'sheet-note', textContent: 'Installed. You are using the app version.' }));
    else if (ctx.canPromptInstall()) {
      const b = el('button', { className: 'secondary', type: 'button', textContent: 'Install this app' });
      b.addEventListener('click', () => ctx.promptInstall());
      install.append(b);
    } else if (ctx.isIOS()) {
      install.append(el('p', { className: 'sheet-note', textContent: 'On iPhone or iPad: tap the Share button in Safari, then "Add to Home Screen".' }));
    } else install.append(el('p', { className: 'sheet-note', textContent: 'Use your browser menu and choose "Install app" or "Add to Home screen".' }));
    root.append(el('h3', { textContent: 'App' }), install,
      el('p', { className: 'sheet-note', textContent: `Version ${ctx.version}. Works offline once loaded.` }));
  }

  openSheet(withLibrary ? 'Settings' : 'Text and display', root, () => ctx.onSheetClosed?.());
}

function switchRow(label, checked, onChange) {
  const input = el('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return el('label', { className: 'switch-row' }, el('span', { textContent: label }),
    el('span', { className: 'switch' }, input, el('span')));
}

// ---------------------------------------------------------- jump to...
export function openJump(slides, index, onPick) {
  const first = [];
  slides.forEach((s, i) => { if (!first.length || first[first.length - 1].section !== s.section) first.push({ section: s.section || 'Start', i }); });
  const current = [...first].reverse().find((f) => f.i <= index);
  const list = el('ul', { className: 'jump-list' });
  first.forEach((f, n) => {
    const b = el('button', { type: 'button' }, el('span', { textContent: f.section }), el('small', { textContent: `${f.i + 1}` }));
    if (f === current) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => { closeSheet(); onPick(f.i); });
    list.append(el('li', {}, b));
  });
  openSheet('Jump to', list);
}
