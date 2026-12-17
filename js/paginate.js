// Splits a slide into pages that each fit the screen. Pure logic: `fits(segments)`
// is supplied by the caller (the player measures real DOM text).

const SPLITTABLE = new Set(['body', 'response']);

export function tokenize(segments) {
  const tokens = [];
  segments.forEach(({ tag, text }, n) => {
    if (SPLITTABLE.has(tag)) {
      text.split('\n').forEach((line, li) => {
        if (li) tokens.push({ k: 'nl' });
        line.split(/\s+/).filter(Boolean).forEach((w) => tokens.push({ k: 'word', tag, w }));
      });
    } else tokens.push({ k: 'atom', tag, text });
    if (n < segments.length - 1) tokens.push({ k: 'para' });
  });
  return tokens;
}

export function detokenize(tokens) {
  const segs = [];
  let cur = null;
  const flush = () => {
    if (cur && cur.text.trim()) segs.push({ tag: cur.tag, text: cur.text.replace(/[\n ]+$/, '') });
    cur = null;
  };
  for (const t of tokens) {
    if (t.k === 'word') {
      if (cur && cur.tag === t.tag) cur.text += (!cur.text || cur.text.endsWith('\n') ? '' : ' ') + t.w;
      else { flush(); cur = { tag: t.tag, text: t.w }; }
    } else if (t.k === 'nl') { if (cur) cur.text += '\n'; }
    else if (t.k === 'para') flush();
    else { flush(); segs.push({ tag: t.tag, text: t.text }); }
  }
  flush();
  return segs;
}

export function paginate(segments, fits) {
  if (fits(segments)) return [segments];
  const tokens = tokenize(segments);
  const n = tokens.length;
  const hasTitle = segments.length > 0 && segments[0].tag === 'title';
  // Continuation pages carry the heading in a compact style ("title-cont") so that a
  // large font cannot let the heading crowd out the prayer itself.
  const cont = hasTitle ? [{ k: 'atom', tag: 'title-cont', text: segments[0].text }] : [];
  const compactFirst = tokens.map((t, i) => (i === 0 && hasTitle ? { ...t, tag: 'title-cont' } : t));

  // From token `pos`, find how many tokens fit on one page (always at least one word).
  const run = (src, prefix, pos) => {
    const build = (m) => detokenize(prefix.concat(src.slice(pos, pos + m)));
    let j = pos;
    while (j < n && src[j].k !== 'word') j++;
    let lo = Math.min(j - pos + 1, n - pos), hi = n - pos;
    if (fits(build(hi))) lo = hi;
    else {
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (fits(build(mid))) lo = mid; else hi = mid - 1;
      }
    }
    return [lo, build(lo)];
  };

  const pages = [];
  let pos = 0, first = true;
  while (pos < n) {
    while (pos < n && (tokens[pos].k === 'nl' || tokens[pos].k === 'para')) pos++;
    if (pos >= n) break;
    let [k, page] = first ? run(tokens, [], pos) : run(tokens, cont, pos);
    if (first && hasTitle && !fits(page)) [k, page] = run(compactFirst, [], pos);
    pages.push(page);
    pos += k;
    first = false;
  }
  return pages.length ? pages : [segments];
}
