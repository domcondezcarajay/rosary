// Setup screen: language, mystery set, preset, toggles and a read-only sequence preview.
import { FLAG_SHORT, buildSlides, flagsUsed, mysteryForToday, SequenceError } from './sequence.js';

const $ = (id) => document.getElementById(id);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function initSetup(ctx) {
  const lang = $('sel-lang'), myst = $('sel-mystery'), presetSel = $('sel-preset');

  function fillSelects() {
    const { lib, state } = ctx;
    lang.replaceChildren(...lib.languages.map((l) => new Option(cap(l), l, false, l === state.lang)));
    const sets = Object.keys(lib.mysterySets());
    myst.replaceChildren(...sets.map((m) => new Option(`${cap(m)} Mysteries`, m, false, m === state.mysterySet)));
    const group = (label, list) => {
      if (!list.length) return null;
      const g = document.createElement('optgroup');
      g.label = label;
      list.forEach((p) => g.append(new Option(p.name, p.id, false, p.id === state.preset.id)));
      return g;
    };
    presetSel.replaceChildren(...[
      group('Built-in', ctx.presets.filter((p) => p.builtin)),
      group('My presets', ctx.presets.filter((p) => !p.builtin)),
    ].filter(Boolean));
    if (!ctx.presets.some((p) => p.id === state.preset.id)) presetSel.prepend(new Option(state.preset.name, state.preset.id, true, true));
    $('mystery-hint').textContent = `${WEEKDAYS[new Date().getDay()]} usually: ${cap(mysteryForToday())}`;
  }

  function fillToggles() {
    const { model } = ctx;
    const used = flagsUsed(model.items);
    const box = $('toggles');
    box.replaceChildren();
    const row = (label, checked, enabled, onChange) => {
      const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked, disabled: !enabled });
      input.addEventListener('change', () => onChange(input.checked));
      const lab = document.createElement('label');
      lab.className = `switch-row${enabled ? '' : ' off'}`;
      const text = document.createElement('span'); text.textContent = label;
      const sw = document.createElement('span'); sw.className = 'switch';
      sw.append(input, document.createElement('span'));
      lab.append(text, sw);
      box.append(lab);
    };
    for (const [flag, label] of Object.entries(FLAG_SHORT)) {
      row(label, !!model.flags[flag], used.has(flag), (v) => { model.flags[flag] = v; ctx.saveDraft(); renderSequence(); });
    }
    row('Litany: one invocation per slide', ctx.settings.litanyOne, true, (v) => { ctx.settings.litanyOne = v; ctx.saveAndApply(); renderSequence(); });
  }

  function renderSequence() {
    const { lib, state, model } = ctx;
    const list = $('seq-list');
    list.replaceChildren();
    const err = $('seq-error');
    let count = null;
    try {
      count = buildSlides(model.items, lib, model.flags, state.mysterySet, ctx.settings.litanyOne ? 1 : 6).length;
      err.hidden = true;
    } catch (e) {
      err.hidden = false;
      err.textContent = e instanceof SequenceError ? e.message : String(e);
    }
    $('seq-count').textContent = count === null ? '' : `(${count} slides)`;
    $('btn-start').disabled = count === null || count === 0;
    for (const r of model.rows(lib, state.mysterySet)) {
      const li = document.createElement('li');
      li.className = [r.kind === 'section' ? 'section' : '', r.off ? 'off' : ''].join(' ').trim();
      const label = document.createElement('span'); label.textContent = r.label;
      li.append(label);
      if (r.note) { const n = document.createElement('small'); n.textContent = r.note; li.append(n); }
      list.append(li);
    }
    renderBadges();
  }

  function renderBadges() {
    $('seq-edited').hidden = !ctx.state.modified;
    $('draft-banner').hidden = !ctx.draft || ctx.state.modified;
  }

  function refresh() { fillSelects(); fillToggles(); renderSequence(); }

  lang.addEventListener('change', () => { ctx.state.lang = lang.value; ctx.settings.language = lang.value; ctx.saveAndApply(); });
  myst.addEventListener('change', () => { ctx.state.mysterySet = myst.value; renderSequence(); });
  presetSel.addEventListener('change', () => {
    if (ctx.state.modified && !confirm('Discard your unsaved edits to the current sequence?')) { presetSel.value = ctx.state.preset.id; return; }
    ctx.loadPreset(presetSel.value);
    refresh();
  });
  $('btn-reset').addEventListener('click', () => {
    if (ctx.state.modified && !confirm('Discard your unsaved edits and reset to the default?')) return;
    ctx.resetToDefault();
    refresh();
    ctx.toast('Reset to the default sequence and today\u2019s mysteries.');
  });
  $('btn-settings').addEventListener('click', () => ctx.openSettings(true));
  $('btn-start').addEventListener('click', () => ctx.showPlayer());
  $('btn-edit').addEventListener('click', () => ctx.showEditor());
  $('draft-restore').addEventListener('click', () => { ctx.restoreDraft(); refresh(); ctx.toast('Edits restored.'); });
  $('draft-discard').addEventListener('click', () => { ctx.discardDraft(); renderBadges(); });

  return { refresh, renderSequence };
}
