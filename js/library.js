// Prayer library: the CSV as a lookup table. Every column other than
// prayer_id, category and title is a language, so a new language is a new column.
import { parseCSV, toCSV } from './csv.js';

const REQUIRED = ['prayer_id', 'category', 'title'];

export class LibraryError extends Error {}

export class Library {
  constructor() {
    this.rows = new Map();
    this.order = [];
    this.languages = [];
    this.raw = '';
  }

  static fromCSV(text) {
    const table = parseCSV(text);
    if (!table.length) throw new LibraryError('The CSV file is empty.');
    const header = table[0].map((h) => h.trim());
    const missing = REQUIRED.filter((c) => !header.includes(c));
    if (missing.length) throw new LibraryError(`Missing column(s): ${missing.join(', ')}`);
    const lib = new Library();
    lib.raw = text;
    lib.languages = header.filter((h) => h && !REQUIRED.includes(h));
    if (!lib.languages.length) throw new LibraryError('The CSV has no language columns.');
    table.slice(1).forEach((cells, i) => {
      const row = {};
      header.forEach((h, k) => { if (h) row[h] = (cells[k] ?? '').trim(); });
      const pid = row.prayer_id;
      if (!pid) return;
      if (lib.rows.has(pid)) throw new LibraryError(`Duplicate prayer_id "${pid}" on line ${i + 2}.`);
      lib.rows.set(pid, row);
      lib.order.push(pid);
    });
    if (!lib.rows.size) throw new LibraryError('The CSV contains no prayers.');
    return lib;
  }

  has(pid) { return this.rows.has(pid); }
  title(pid) { return this.rows.get(pid)?.title ?? pid; }
  category(pid) { return this.rows.get(pid)?.category ?? ''; }
  allIds() { return [...this.order]; }

  /** [text, languageUsed]; falls back to English, then the first language that has text. */
  text(pid, lang) {
    const row = this.rows.get(pid) ?? {};
    if (row[lang]) return [row[lang], lang];
    for (const other of [this.defaultLanguage, ...this.languages]) if (row[other]) return [row[other], other];
    return [`[no text for ${pid}]`, lang];
  }

  /** Ids with this prefix, all in the category of the first match, so 'litany_*'
   *  never swallows 'litany_saints_*'. */
  idsWithPrefix(prefix) {
    const found = this.order.filter((p) => p.startsWith(prefix));
    if (!found.length) return [];
    const cat = this.category(found[0]);
    return found.filter((p) => this.category(p) === cat);
  }

  /** { joyful: [ids], ... } from categories "mystery_<set>". */
  mysterySets() {
    const sets = {};
    for (const pid of this.order) {
      const cat = this.category(pid);
      if (cat.startsWith('mystery_')) (sets[cat.slice(8)] ??= []).push(pid);
    }
    return sets;
  }

  /** Unused id for a new custom prayer, based on its title. */
  newCustomId(title) {
    const base = 'custom_' + (title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'slide');
    let id = base, n = 2;
    while (this.rows.has(id)) id = `${base}_${n++}`;
    return id;
  }

  /** A new Library with one more prayer (text goes in `lang`; other languages stay empty
   *  and fall back to English). The CSV text is rewritten so it can be saved and exported. */
  withPrayer(pid, category, title, lang, text) {
    const table = parseCSV(this.raw);
    const header = table[0].map((h) => h.trim());
    const row = header.map((h) => (h === 'prayer_id' ? pid : h === 'category' ? category : h === 'title' ? title : h === lang ? text : ''));
    return Library.fromCSV(toCSV([...table, row]));
  }

  get defaultLanguage() {
    return this.languages.includes('english') ? 'english' : this.languages[0];
  }
}
