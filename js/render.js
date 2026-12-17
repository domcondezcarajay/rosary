// Turns a slide into styled text segments: [{tag, text}].
// Tags: title, caption, body, response, fruit, note.

// Written without lookbehind so older iPhones (Safari before 16.4) can run it.
const SENTENCE_BREAK = /([.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])/g;
const VERSICLE = /\s+(?=[VR]\. )/g;
const CAPTION = /^\(([^)]*)\)\s*([\s\S]+)$/;

export function compose(slide, lib, lang) {
  const segs = [];
  const fallback = new Set();
  const fetchText = (pid) => {
    const [text, used] = lib.text(pid, lang);
    if (used !== lang) fallback.add(used);
    return text;
  };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  if (slide.kind === 'custom') {
    if (slide.title) segs.push({ tag: 'title', text: slide.title });
    segs.push({ tag: 'body', text: slide.text });
  } else if (slide.kind === 'group') {
    if (slide.title) segs.push({ tag: 'title', text: slide.title });
    segs.push({ tag: 'body', text: slide.ids.map(fetchText).join('\n') });
  } else if (slide.kind === 'mystery') {
    const text = fetchText(slide.ids[0]);
    const parts = text.replace(SENTENCE_BREAK, '$1\u0001').split('\u0001');
    if (parts.length >= 3) {
      segs.push({ tag: 'title', text: parts[0].replace(/\.$/, '') });
      segs.push({ tag: 'body', text: parts.slice(1, -1).join(' ') });
      segs.push({ tag: 'fruit', text: parts[parts.length - 1] });
    } else {
      segs.push({ tag: 'title', text: lib.title(slide.ids[0]) });
      segs.push({ tag: 'body', text });
    }
  } else {
    const pid = slide.ids[0];
    let text = fetchText(pid);
    segs.push({ tag: 'title', text: lib.title(pid) });
    const m = CAPTION.exec(text);
    if (m) { segs.push({ tag: 'caption', text: m[1] }); text = m[2]; }
    for (const line of text.replace(VERSICLE, '\n').split('\n')) {
      segs.push({ tag: line.startsWith('R.') ? 'response' : 'body', text: line });
    }
  }
  if (fallback.size) {
    segs.push({ tag: 'note', text: `No ${cap(lang)} text yet. Showing ${[...fallback].map(cap).sort().join(', ')}.` });
  }
  return segs;
}
