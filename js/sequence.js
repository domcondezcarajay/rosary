// Sequence blueprints: presets and their expansion into a flat list of slides.
// Same item forms as the desktop app, so the same preset .json files work here.
//
//  {id}                       one prayer            {id:"mystery_3"}  decade slot (follows the Mystery Set)
//  {id, repeat, start?, of?}  a block of beads      {ids:[..], label}  a block of different prayers
//  {id:"litany_*", title}     all rows with prefix  {custom, title}    one-off text slide
//  {section}                  starts a header       any item: "if"/"unless": flag

export const FLAG_SHORT = {
  intentions: 'Intentions (faith, hope, charity)',
  fatima: 'Fatima Prayer',
  concluding_hm: 'Concluding 3 Hail Marys',
  litany: 'Litany of Loreto',
  litany_saints: 'Litany of the Saints',
};

// JS getDay(): Sunday = 0
const WEEKDAY_MYSTERIES = ['glorious', 'joyful', 'sorrowful', 'glorious', 'luminous', 'sorrowful', 'joyful'];

export class SequenceError extends Error {}

export function mysteryForToday(date = new Date()) {
  return WEEKDAY_MYSTERIES[date.getDay()];
}

// ---------------------------------------------------------------- helpers
export function mysterySlot(pid) {
  const m = /^mystery_(\d+)$/.exec(pid);
  return m ? Number(m[1]) : null;
}

export function resolveId(pid, lib, mysterySet) {
  const slot = mysterySlot(pid);
  if (slot === null) return pid;
  const ids = lib.mysterySets()[mysterySet] ?? [];
  return slot > 0 && slot <= ids.length ? ids[slot - 1] : pid;
}

export function isHidden(item, flags) {
  if ('if' in item && !flags[item.if]) return true;
  return 'unless' in item && !!flags[item.unless];
}

export const nbeads = (item) => ('ids' in item ? item.ids.length : Number(item.repeat ?? 1));
export const isBlock = (item) => 'ids' in item || Number(item.repeat ?? 1) > 1;

export function flagsUsed(items) {
  const used = new Set();
  for (const it of items) for (const k of ['if', 'unless']) if (k in it) used.add(it[k]);
  return used;
}

// ---------------------------------------------------------------- presets
/** raw: { id: json }. Resolves "extends" and returns an ordered array of presets. */
export function resolvePresets(raw, builtin = true) {
  const done = new Map();
  const resolve = (id, seen = []) => {
    if (done.has(id)) return done.get(id);
    if (!(id in raw) || seen.includes(id)) return null;
    const data = raw[id];
    let items = data.items;
    let defaults = { ...(data.defaults ?? {}) };
    if (data.extends) {
      const base = resolve(data.extends, [...seen, id]);
      if (!base) return null;
      items ??= base.items;
      defaults = { ...base.defaults, ...defaults };
    }
    if (!Array.isArray(items)) return null;
    const preset = { id, name: data.name ?? id, items, defaults, builtin, order: data.order ?? 100 };
    done.set(id, preset);
    return preset;
  };
  Object.keys(raw).forEach((id) => resolve(id));
  return [...done.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export async function loadBuiltinPresets(base = 'presets/') {
  const index = await (await fetch(`${base}index.json`)).json();
  const raw = {};
  await Promise.all(index.presets.map(async (id) => { raw[id] = await (await fetch(`${base}${id}.json`)).json(); }));
  return resolvePresets(raw, true);
}

// -------------------------------------------------------------- expansion
function group(ids, size, breaks) {
  size = Math.max(1, size);
  const groups = [];
  let cur = [];
  for (const pid of ids) {
    cur.push(pid);
    if (cur.length >= size || breaks.has(pid)) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  return groups;
}

export function sectionFor(item, current, lib, mysterySet) {
  if ('section' in item) return item.section;
  const real = resolveId(item.id ?? '', lib, mysterySet);
  return lib.category(real).startsWith('mystery_') ? lib.title(real) : current;
}

export function buildSlides(items, lib, flags, mysterySet, litanyChunk = 6) {
  if (!(mysterySet in lib.mysterySets())) throw new SequenceError(`Mystery set "${mysterySet}" is not in the library.`);
  const missing = new Set();
  const slides = [];
  let section = '';
  const kindOf = (pid) => (lib.category(pid).startsWith('mystery_') ? 'mystery' : 'prayer');
  const slide = (ids, bead = '', kind = 'prayer', extra = {}) =>
    slides.push({ ids, section, bead, kind, title: '', text: '', beadPos: null, ...extra });

  for (const it of items) {
    if (isHidden(it, flags)) continue;
    section = sectionFor(it, section, lib, mysterySet);
    if ('section' in it) continue;

    if ('custom' in it) { slide([], '', 'custom', { title: it.title ?? '', text: it.custom }); continue; }

    if ('ids' in it) {
      const label = it.label ?? '';
      const start = Number(it.start ?? 1), total = Number(it.of ?? it.ids.length);
      it.ids.forEach((pid, k) => {
        if (!lib.has(pid)) missing.add(pid);
        slide([pid], label ? `${label} ${start + k} of ${total}` : '', kindOf(pid),
          { beadPos: label ? [start + k, total] : null });
      });
      continue;
    }

    const pid = resolveId(it.id ?? '', lib, mysterySet);
    if (pid.endsWith('*')) {
      const rows = lib.idsWithPrefix(pid.slice(0, -1));
      if (!rows.length) { missing.add(pid); continue; }
      const groups = group(rows, litanyChunk, new Set(it.breaks_after ?? []));
      const label = it.label ?? 'Part';
      groups.forEach((g, k) =>
        slide(g, groups.length > 1 ? `${label} ${k + 1} of ${groups.length}` : '', 'group', { title: it.title ?? '' }));
      continue;
    }

    if (!lib.has(pid)) { missing.add(pid); continue; }
    const n = Number(it.repeat ?? 1);
    const start = Number(it.start ?? 1), total = Number(it.of ?? n);
    for (let k = 0; k < n; k++) {
      slide([pid], total > 1 ? `${lib.title(pid)} ${start + k} of ${total}` : '', kindOf(pid),
        { beadPos: total > 1 ? [start + k, total] : null });
    }
  }
  if (missing.size) throw new SequenceError(`These prayer_ids are not in the CSV: ${[...missing].sort().join(', ')}`);
  return slides;
}
