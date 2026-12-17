// The working sequence that the editor changes and the player plays.
// Pure logic (no DOM). A port of the desktop model, plus undo.
import { FLAG_SHORT, isBlock, isHidden, mysterySlot, nbeads, resolveId } from './sequence.js';

let counter = 0;
const newUid = () => `u${++counter}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const fresh = (item) => ({ ...clone(item), _uid: newUid() });

export class SequenceModel {
  constructor() {
    this.items = [];
    this.flags = {};
    this.splitUids = [];     // the two halves produced by the last split
    this.undoStack = [];
  }

  // ------------------------------------------------------------- load / save
  load(items, flags) {
    this.items = items.map(fresh);
    this.flags = { ...flags };
    this.splitUids = [];
    this.undoStack = [];
  }

  /** Plain copy without the private _uid fields (what gets saved). */
  blueprint() {
    return this.items.map(({ _uid, ...rest }) => clone(rest));
  }

  // ----------------------------------------------------------------- helpers
  index(uid) {
    const i = this.items.findIndex((it) => it._uid === uid);
    if (i < 0) throw new Error(`Unknown step ${uid}`);
    return i;
  }
  has(uid) { return this.items.some((it) => it._uid === uid); }
  get canUndo() { return this.undoStack.length > 0; }

  _push() {
    this.undoStack.push(this.items.map(clone));
    if (this.undoStack.length > 50) this.undoStack.shift();
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.items = prev;
    this.splitUids = [];
    return true;
  }

  // -------------------------------------------------------------- edit ops
  move(uid, delta) {
    const i = this.index(uid), j = i + delta;
    if (j < 0 || j >= this.items.length) return false;
    this._push();
    [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
    return true;
  }

  duplicate(uid) {
    const i = this.index(uid);
    this._push();
    const { _uid, ...rest } = this.items[i];
    const copy = fresh(rest);
    this.items.splice(i + 1, 0, copy);
    return copy._uid;
  }

  remove(uid) {
    const i = this.index(uid);
    this._push();
    this.items.splice(i, 1);
    this._normalise();
    return true;
  }

  /** Insert below `uid` (or at the end). If `bead` is given and that step is a block,
   *  the block is split after that bead and bead numbers are kept ("4 of 10"). */
  insertAfter(uid, item, bead = null) {
    this._push();
    const added = fresh(item);
    this.splitUids = [];
    if (uid == null || !this.items.length) this.items.push(added);
    else {
      const i = this.index(uid);
      const target = this.items[i];
      if (bead && isBlock(target) && bead < nbeads(target)) {
        const [first, second] = SequenceModel._split(target, bead);
        this.items.splice(i, 1, first, added, second);
        this.splitUids = [first._uid, second._uid];
      } else this.items.splice(i + 1, 0, added);
    }
    this._normalise();
    return added._uid;
  }

  // ------------------------------------------------------------ block logic
  static _split(item, k) {
    const total = nbeads(item);
    const start = Number(item.start ?? 1);
    const of = Number(item.of ?? total);
    const first = clone(item), second = clone(item);
    second._uid = newUid();
    if ('ids' in item) { first.ids = item.ids.slice(0, k); second.ids = item.ids.slice(k); }
    else { first.repeat = k; second.repeat = total - k; }
    first.start = start; second.start = start + k;
    first.of = second.of = of;
    return [first, second];
  }

  static _mergeable(a, b) {
    if (!('of' in a) || !('of' in b) || ('ids' in a) !== ('ids' in b)) return false;
    for (const key of ['if', 'unless', 'label']) if (a[key] !== b[key]) return false;
    if (!('ids' in a) && a.id !== b.id) return false;
    return a.of === b.of && Number(a.start ?? 1) + nbeads(a) === Number(b.start ?? 1);
  }

  /** Re-join the halves of a split block once nothing sits between them. */
  _normalise() {
    const merged = [];
    for (const item of this.items) {
      const prev = merged[merged.length - 1];
      if (prev && SequenceModel._mergeable(prev, item)) {
        if ('ids' in prev) prev.ids = prev.ids.concat(item.ids);
        else prev.repeat = nbeads(prev) + nbeads(item);
        if (Number(prev.start ?? 1) === 1 && nbeads(prev) === prev.of) { delete prev.start; delete prev.of; }
      } else merged.push(item);
    }
    this.items = merged;
  }

  // ---------------------------------------------------------------- display
  rows(lib, mysterySet) {
    return this.items.map((it) => this._describe(it, lib, mysterySet));
  }

  _describe(it, lib, mysterySet) {
    const row = { uid: it._uid, label: '', note: '', kind: 'prayer', off: isHidden(it, this.flags), children: [] };
    if ('section' in it) { row.label = it.section; row.kind = 'section'; }
    else if ('custom' in it) {
      row.label = it.title || it.custom.slice(0, 40);
      row.kind = 'custom'; row.note = 'custom slide';
    } else if ('ids' in it || Number(it.repeat ?? 1) > 1) {
      const n = nbeads(it), start = Number(it.start ?? 1), of = Number(it.of ?? n);
      let noun;
      if ('ids' in it) { noun = it.label || 'Prayer'; row.children = it.ids.map((p) => lib.title(p)); }
      else { noun = lib.title(it.id); row.children = Array.from({ length: n }, (_, k) => `${noun} ${start + k} of ${of}`); }
      row.label = n === of ? `${n} ${noun}s` : `${noun}s ${start} to ${start + n - 1} of ${of}`;
      row.kind = 'block';
    } else {
      const pid = it.id ?? '';
      const real = resolveId(pid, lib, mysterySet);
      if (pid.endsWith('*')) { row.label = `${it.title || pid} (all invocations)`; row.kind = 'group'; row.note = 'grouped slides'; }
      else if (!lib.has(real)) row.label = `${pid} (missing from CSV)`;
      else {
        row.label = lib.title(real);
        if (lib.category(real).startsWith('mystery_')) {
          row.kind = 'mystery';
          const slot = mysterySlot(pid);
          row.note = slot ? `Mystery slot ${slot}` : '';
        }
      }
    }
    for (const [key, fmt] of [['if', (t) => `${t} toggle`], ['unless', (t) => `when ${t} is off`]]) {
      if (key in it) {
        const extra = fmt((FLAG_SHORT[it[key]] ?? it[key]).split(' (')[0]);
        row.note = row.note ? `${row.note}; ${extra}` : extra;
      }
    }
    return row;
  }
}
