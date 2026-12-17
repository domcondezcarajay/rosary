// Sequence editor: tap a step to select it, then move, copy, remove or insert below it.
// Blocks (such as the ten Hail Marys) open to show their beads; select a bead and Insert
// to put a meditation between two Hail Marys.
import { openSheet, closeSheet } from './sheets.js';

const $ = (id) => document.getElementById(id);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const copy = (o) => JSON.parse(JSON.stringify(o));
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  kids.flat().forEach((k) => e.append(k));
  return e;
};

const GROUP_OF = { opening: 'Opening Prayers', decade: 'Decade Prayers', closing: 'Closing Prayers', custom: 'Custom Slides' };
const LITANY_TITLES = { litany: 'Litany of Loreto', litany_saints: 'Litany of the Saints' };
const LORETO_BREAKS = ['litany_05', 'litany_09', 'litany_63'];

const litanyName = (cat) => LITANY_TITLES[cat] ?? cap(cat.replace(/_/g, ' '));

/** The picker's content: [[groupName, [{label, item, pseudo, search}]], ...] */
export function libraryEntries(ctx) {
  const { lib, state } = ctx;
  const groups = new Map();
  const add = (name, entry) => { if (!groups.has(name)) groups.set(name, []); groups.get(name).push(entry); };

  const set = lib.mysterySets()[state.mysterySet] ?? [];
  for (let n = 1; n <= 5; n++) {
    add('Mysteries', { label: `Mystery slot ${n}: ${set[n - 1] ? lib.title(set[n - 1]) : '(follows the chosen set)'}`,
      item: { id: `mystery_${n}` }, pseudo: true, search: `mystery slot ${n}` });
  }
  add('Decade Prayers', { label: 'Hail Mary block (10 beads)', item: { id: 'hail_mary', repeat: 10 }, pseudo: true, search: 'hail mary block decade' });

  const litanyCats = [...new Set(lib.order.map((p) => lib.category(p)).filter((c) => c.startsWith('litany')))];
  for (const cat of litanyCats) {
    const ids = lib.order.filter((p) => lib.category(p) === cat);
    let lcp = ids[0];
    for (const id of ids) while (!id.startsWith(lcp)) lcp = lcp.slice(0, -1);
    const prefix = lcp.slice(0, lcp.lastIndexOf('_') + 1);
    if (!prefix) continue;
    const name = litanyName(cat);
    const item = { id: `${prefix}*`, label: 'Litany', title: name };
    if (cat === 'litany' && LORETO_BREAKS.every((b) => lib.has(b))) item.breaks_after = [...LORETO_BREAKS];
    add(name, { label: `${name} (all invocations)`, item, pseudo: true, search: `${name} litany all` });
  }

  for (const pid of lib.order) {
    const cat = lib.category(pid);
    const group = cat.startsWith('mystery_') ? 'Mysteries' : cat.startsWith('litany') ? litanyName(cat) : (GROUP_OF[cat] ?? 'Other');
    add(group, { label: lib.title(pid), item: { id: pid }, pseudo: false, search: `${lib.title(pid)} ${pid}` });
  }

  const order = ['Opening Prayers', 'Mysteries', 'Decade Prayers', ...litanyCats.map(litanyName), 'Closing Prayers', 'Custom Slides', 'Other'];
  return order.filter((g) => groups.has(g)).map((g) => [g, groups.get(g)]);
}

export function initEditor(ctx) {
  const list = $('e-list');
  let selected = null;                 // "uid" for a step, "uid#k" for the k-th bead of a block
  const open = new Set();              // blocks currently expanded

  const parse = (id) => {
    if (id == null) return { uid: null, bead: null };
    const [uid, k] = id.split('#');
    return { uid, bead: k === undefined ? null : Number(k) + 1 };
  };

  // ---------------------------------------------------------------- render
  function rowEl(r) {
    const isSel = selected === r.uid;
    const li = el('li', { className: ['e-row', r.kind, r.off ? 'off' : '', isSel ? 'selected' : ''].filter(Boolean).join(' ') });
    li.dataset.id = r.uid;
    if (r.children.length) {
      const chev = el('button', { type: 'button', className: 'e-chev', ariaLabel: open.has(r.uid) ? 'Hide beads' : 'Show beads' });
      chev.setAttribute('aria-expanded', String(open.has(r.uid)));
      chev.innerHTML = '<svg><use href="#i-next"/></svg>';
      li.append(chev);
    }
    const sel = el('button', { type: 'button', className: 'e-select' }, el('span', { className: 'e-label', textContent: r.label }));
    if (r.note) sel.append(el('span', { className: 'e-note', textContent: r.note }));
    if (isSel) sel.setAttribute('aria-current', 'true');
    li.append(sel);
    return li;
  }

  function childEl(r, label, k) {
    const id = `${r.uid}#${k}`;
    const li = el('li', { className: ['e-row', 'child', r.off ? 'off' : '', selected === id ? 'selected' : ''].filter(Boolean).join(' ') });
    li.dataset.id = id;
    const b = el('button', { type: 'button', className: 'e-select' }, el('span', { className: 'e-label', textContent: label }));
    if (selected === id) b.setAttribute('aria-current', 'true');
    li.append(b);
    return li;
  }

  function render(scrollTo) {
    const { model, lib, state } = ctx;
    const { uid, bead } = parse(selected);
    if (uid && !model.has(uid)) selected = null;
    const rows = model.rows(lib, state.mysterySet);
    const top = list.scrollTop;
    list.replaceChildren();
    if (!rows.length) list.append(el('li', { className: 'e-empty', textContent: 'This sequence is empty. Tap Insert to add a step.' }));
    for (const r of rows) {
      list.append(rowEl(r));
      if (r.children.length && open.has(r.uid)) r.children.forEach((c, k) => list.append(childEl(r, c, k)));
    }

    const sel = parse(selected);
    const i = sel.uid ? model.index(sel.uid) : -1;
    const isChild = sel.bead !== null;
    $('e-up').disabled = !sel.uid || isChild || i <= 0;
    $('e-down').disabled = !sel.uid || isChild || i >= model.items.length - 1;
    $('e-dup').disabled = $('e-del').disabled = !sel.uid || isChild;
    $('e-undo').disabled = !model.canUndo;
    $('e-sub').textContent = `${state.preset?.name ?? ''}${state.modified ? ' (edited)' : ''}  \u00B7  ${cap(state.mysterySet)} Mysteries`;
    $('e-hint').textContent = isChild
      ? `Bead ${sel.bead}: Insert adds a step after it. Close the block to move, copy or remove it.`
      : sel.uid ? '' : 'Tap a step to select it. With nothing selected, Insert adds to the end.';
    void bead;

    if (scrollTo) list.querySelector(`[data-id="${CSS.escape(scrollTo)}"]`)?.scrollIntoView({ block: 'nearest' });
    else list.scrollTop = top;
  }

  const changed = (id) => { ctx.markModified(); selected = id; render(id); };

  // ---------------------------------------------------------------- list taps
  list.addEventListener('click', (e) => {
    const row = e.target.closest('.e-row');
    if (!row) return;
    const id = row.dataset.id;
    if (e.target.closest('.e-chev')) {
      if (open.has(id)) { open.delete(id); if (parse(selected).uid === id && selected !== id) selected = id; } else open.add(id);
      render(id);
      return;
    }
    selected = selected === id ? null : id;
    render(selected);
  });

  // ---------------------------------------------------------------- actions
  const withSel = (fn) => () => { const { uid } = parse(selected); if (uid) fn(uid); };
  $('e-up').addEventListener('click', withSel((uid) => { if (ctx.model.move(uid, -1)) changed(uid); }));
  $('e-down').addEventListener('click', withSel((uid) => { if (ctx.model.move(uid, 1)) changed(uid); }));
  $('e-dup').addEventListener('click', withSel((uid) => changed(ctx.model.duplicate(uid))));
  $('e-del').addEventListener('click', withSel((uid) => {
    const { model, lib, state } = ctx;
    const label = model.rows(lib, state.mysterySet).find((r) => r.uid === uid)?.label ?? 'step';
    const i = model.index(uid);
    model.remove(uid);
    const next = model.items[Math.min(i, model.items.length - 1)]?._uid ?? null;
    changed(next);
    ctx.toast(`Removed \u201C${label}\u201D.`, { label: 'Undo', run: undo });
  }));
  $('e-undo').addEventListener('click', undo);
  $('e-add').addEventListener('click', () => openInsertSheet());
  $('e-save').addEventListener('click', () => openSaveSheet());
  $('e-back').addEventListener('click', () => ctx.closeEditor());

  function undo() {
    const before = new Set(ctx.model.items.map((i) => i._uid));
    if (!ctx.model.undo()) return;
    const restored = ctx.model.items.find((i) => !before.has(i._uid));   // e.g. the step that was removed
    if (restored) selected = restored._uid;
    ctx.markModified();
    render(selected);
  }

  // ---------------------------------------------------------- insert sheet
  function insertItem(item) {
    const { uid, bead } = parse(selected);
    const added = ctx.model.insertAfter(uid, item, bead);
    ctx.model.splitUids.forEach((u) => open.add(u));
    closeSheet();
    changed(added);
    ctx.toast('Inserted.');
  }

  function libraryPane() {
    const wrap = el('div');
    const search = el('input', { type: 'search', className: 'search', placeholder: 'Search prayers', ariaLabel: 'Search prayers' });
    const results = el('div');
    wrap.append(search, results);
    const entries = libraryEntries(ctx);
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      results.replaceChildren();
      for (const [name, items] of entries) {
        const shown = items.filter((e) => !q || e.search.toLowerCase().includes(q));
        if (!shown.length) continue;
        const d = el('details', { className: 'pick-group', open: !!q });
        d.append(el('summary', {}, el('span', { textContent: name }), el('small', { textContent: String(shown.length) })));
        const ul = el('ul', { className: 'pick-list' });
        for (const e of shown) {
          const b = el('button', { type: 'button', className: e.pseudo ? 'pseudo' : '', textContent: e.label });
          b.addEventListener('click', () => insertItem(copy(e.item)));
          ul.append(el('li', {}, b));
        }
        d.append(ul);
        results.append(d);
      }
      if (!results.children.length) results.append(el('p', { className: 'sheet-note', textContent: 'Nothing matches.' }));
    };
    search.addEventListener('input', draw);
    draw();
    return wrap;
  }

  function customPane() {
    const title = el('input', { type: 'text', className: 'text-input', maxLength: 80, placeholder: 'e.g. Family intention', ariaLabel: 'Slide title' });
    const text = el('textarea', { className: 'text-input', rows: 5, placeholder: 'The text of the slide', ariaLabel: 'Slide text' });
    const keep = el('input', { type: 'checkbox' });
    const add = el('button', { type: 'button', className: 'primary', textContent: 'Add to sequence', style: 'width:100%;min-height:52px;margin-top:12px' });
    add.addEventListener('click', () => {
      const t = title.value.trim(), body = text.value.trim();
      if (!body) { text.focus(); ctx.toast('Type the text of the slide first.'); return; }
      if (keep.checked) {
        const pid = ctx.addCustomPrayer(t || 'Custom slide', body);
        if (!pid) return;
        insertItem({ id: pid });
      } else insertItem({ custom: body, title: t });
    });
    return el('div', {},
      el('label', { className: 'field-label', textContent: 'Title (optional)' }), title,
      el('label', { className: 'field-label', textContent: 'Text' }), text,
      el('label', { className: 'check-row' }, keep, el('span', { textContent: 'Also keep it in my prayer library (CSV)' })),
      el('p', { className: 'sheet-note', textContent: `A library copy is saved in ${cap(ctx.state.lang)}; other languages show English until you add their text.` }),
      add);
  }

  function headingPane() {
    const input = el('input', { type: 'text', className: 'text-input', maxLength: 60, placeholder: 'e.g. Prayers for the dead', ariaLabel: 'Heading' });
    const add = el('button', { type: 'button', className: 'primary', textContent: 'Add heading', style: 'width:100%;min-height:52px;margin-top:12px' });
    add.addEventListener('click', () => {
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      insertItem({ section: name });
    });
    return el('div', {},
      el('label', { className: 'field-label', textContent: 'Heading text' }), input,
      el('p', { className: 'sheet-note', textContent: 'A heading starts a new section: its name appears at the top of the following slides.' }), add);
  }

  function openInsertSheet() {
    const { uid, bead } = parse(selected);
    const where = uid ? (bead ? `after bead ${bead}` : 'below the selected step') : 'at the end';
    const root = el('div');
    const panes = [['Library', libraryPane()], ['Custom slide', customPane()], ['Heading', headingPane()]];
    const tabs = el('div', { className: 'segmented', role: 'group', ariaLabel: 'What to insert' });
    const show = (n) => {
      panes.forEach(([, pane], k) => { pane.hidden = k !== n; });
      [...tabs.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === n)));
    };
    panes.forEach(([label], n) => {
      const b = el('button', { type: 'button', textContent: label });
      b.addEventListener('click', () => show(n));
      tabs.append(b);
    });
    root.append(el('p', { className: 'sheet-note', textContent: `Adds a step ${where}.` }), tabs, ...panes.map(([, p]) => p));
    show(0);
    openSheet('Insert a step', root);
  }

  // ------------------------------------------------------------ save sheet
  function openSaveSheet() {
    const cur = ctx.state.preset;
    const input = el('input', { type: 'text', className: 'text-input', maxLength: 60, placeholder: 'e.g. Family Rosary', ariaLabel: 'Preset name',
      value: cur && !cur.builtin ? cur.name : '' });
    const msg = el('p', { className: 'error', hidden: true });
    const btn = el('button', { type: 'button', className: 'primary', textContent: 'Save preset', style: 'width:100%;min-height:52px;margin-top:12px' });
    btn.addEventListener('click', () => {
      const name = input.value.trim();
      if (ctx.hasUserPreset(name) && !confirm(`Replace your preset \u201C${name}\u201D?`)) return;
      try {
        ctx.savePreset(name);
      } catch (e) { msg.textContent = e.message; msg.hidden = false; return; }
      closeSheet();
      render(selected);
      ctx.toast(`Saved \u201C${name}\u201D.`);
    });
    openSheet('Save as a preset', el('div', {},
      el('label', { className: 'field-label', textContent: 'Name' }), input, msg,
      el('p', { className: 'sheet-note', textContent: 'Saved on this device, with your current toggle choices. The built-in presets are never changed. You can export it from Settings to use on the desktop app.' }),
      btn));
    input.focus();
  }

  return {
    open() { selected = null; open.clear(); render(); },
    render: () => render(selected),
  };
}
