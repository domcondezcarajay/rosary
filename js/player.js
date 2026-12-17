// The slideshow: one prayer per slide, tap/swipe/keyboard navigation, bead tracker,
// automatic splitting of long prayers into parts, focus mode and wake lock.
import { buildSlides } from './sequence.js';
import { compose } from './render.js';
import { paginate } from './paginate.js';
import { openJump, closeSheet, sheetOpen } from './sheets.js';

const $ = (id) => document.getElementById(id);

export function initPlayer(ctx) {
  const root = $('player'), body = $('p-body'), text = $('p-text'), measure = $('p-measure');
  const beads = $('p-beads'), dots = $('p-bead-dots'), beadLabel = $('p-bead-label');
  const btnBack = $('p-back'), btnNext = $('p-next');

  let slides = [], index = 0, pages = [[]], page = 0, key = '', active = false, wakeLock = null;

  // ----------------------------------------------------------- rendering
  const fill = (el, segs) => el.replaceChildren(...segs.map((s) => {
    const p = document.createElement('p');
    p.className = `seg ${s.tag}`;
    p.textContent = s.text;
    return p;
  }));

  const layoutKey = () => [body.clientWidth, body.clientHeight, ctx.settings.fontSize, ctx.settings.font,
    ctx.settings.bold, root.classList.contains('focus')].join('|');

  function showBeads(slide) {
    if (!slide || !slide.bead) { beads.hidden = true; return; }
    beads.hidden = false;
    beadLabel.textContent = slide.bead;
    dots.replaceChildren();
    if (slide.beadPos) {
      const [k, n] = slide.beadPos;
      for (let i = 1; i <= n; i++) {
        const d = document.createElement('span');
        d.className = `dot${i < k ? ' done' : i === k ? ' now' : ''}`;
        dots.append(d);
      }
      dots.hidden = false;
    } else dots.hidden = true;
  }

  function show(pageWanted = 0) {
    const slide = slides[index];
    showBeads(slide);                         // changes the available height: do it before measuring
    const cs = getComputedStyle(body);
    const avail = body.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2;
    key = layoutKey();
    const segs = compose(slide, ctx.lib, ctx.state.lang);
    pages = paginate(segs, (candidate) => { fill(measure, candidate); return measure.offsetHeight <= avail; });
    page = pageWanted === -1 ? pages.length - 1 : Math.max(0, Math.min(pageWanted, pages.length - 1));
    renderPage();
  }

  function renderPage() {
    const slide = slides[index];
    $('p-section').textContent = slide.section;
    fill(text, pages[page]);
    text.classList.remove('fade'); void text.offsetWidth; text.classList.add('fade');
    body.scrollTop = 0;
    $('p-counter').textContent = `${index + 1} / ${slides.length}${pages.length > 1 ? `  \u00B7  part ${page + 1} of ${pages.length}` : ''}`;
    btnBack.disabled = index === 0 && page === 0;
    btnNext.disabled = index === slides.length - 1 && page === pages.length - 1;
    $('p-fill').style.width = `${((index + (page + 1) / pages.length) / slides.length) * 100}%`;
  }

  // ---------------------------------------------------------- navigation
  function next() { if (page < pages.length - 1) { page++; renderPage(); } else go(index + 1); }
  function prev() { if (page > 0) { page--; renderPage(); } else go(index - 1, true); }
  function go(i, lastPage = false) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    if (i === index) return;
    index = i;
    show(lastPage ? -1 : 0);
  }

  // Tap: left third = back, rest = next. Swipe left/right also works.
  const stage = $('p-stage');
  let down = null;
  stage.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; });
  stage.addEventListener('pointercancel', () => { down = null; });
  stage.addEventListener('pointerup', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    const start = down; down = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) { dx < 0 ? next() : prev(); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && Date.now() - start.t < 600) {
      const r = stage.getBoundingClientRect();
      (e.clientX - r.left) < r.width * 0.33 ? prev() : next();
    }
  });

  btnBack.addEventListener('click', prev);
  btnNext.addEventListener('click', next);
  $('p-counter').addEventListener('click', () => openJump(slides, index, (i) => { index = i; show(0); }));
  $('p-aa').addEventListener('click', () => ctx.openSettings(false));
  $('p-close').addEventListener('click', () => ctx.closePlayer());
  $('p-focus').addEventListener('click', () => setFocus(true));
  $('p-exit-focus').addEventListener('click', (e) => { e.stopPropagation(); setFocus(false); });

  document.addEventListener('keydown', (e) => {
    if (!active || sheetOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'ArrowDown' || k === 'Enter') next();
    else if (k === 'ArrowLeft' || k === 'Backspace' || k === 'PageUp' || k === 'ArrowUp') prev();
    else if (k === 'Home') { index = 0; show(0); }
    else if (k === 'End') { index = slides.length - 1; show(0); }
    else if (k === 'f' || k === 'F') setFocus(!root.classList.contains('focus'));
    else if (k === '+' || k === '=') ctx.changeFontSize(2);
    else if (k === '-') ctx.changeFontSize(-2);
    else if (k === 'Escape') { if (root.classList.contains('focus')) setFocus(false); else ctx.closePlayer(); }
    else return;
    e.preventDefault();
  });

  // ---------------------------------------------------------- focus mode
  function setFocus(on) {
    root.classList.toggle('focus', on);
    $('p-exit-focus').hidden = !on;
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    relayout();
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && root.classList.contains('focus') && active) { root.classList.remove('focus'); $('p-exit-focus').hidden = true; relayout(); }
  });

  // -------------------------------------------------------- keep awake
  async function acquireWakeLock() {
    try {
      if (ctx.settings.keepAwake && 'wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch { wakeLock = null; }
  }
  const releaseWakeLock = () => { wakeLock?.release?.().catch(() => {}); wakeLock = null; };
  document.addEventListener('visibilitychange', () => { if (active && document.visibilityState === 'visible') acquireWakeLock(); });

  // ------------------------------------------------- re-layout on resize
  function relayout() {
    if (!active || !slides.length) return;
    if (layoutKey() !== key) show(0);
  }
  let raf = 0;
  new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(relayout); }).observe(body);
  window.addEventListener('orientationchange', () => setTimeout(relayout, 200));

  // ----------------------------------------------------------------- API
  return {
    start() {
      const { lib, state, settings, model } = ctx;
      slides = buildSlides(model.items, lib, model.flags, state.mysterySet, settings.litanyOne ? 1 : 6);
      index = 0; page = 0;
      root.classList.remove('focus');
      $('p-exit-focus').hidden = true;
      active = true;
      $('setup').hidden = true;
      root.hidden = false;
      show(0);
      acquireWakeLock();
    },
    stop() {
      active = false;
      closeSheet();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      root.classList.remove('focus');
      root.hidden = true;
      releaseWakeLock();
    },
    /** Settings changed (font, size, theme, language...): re-render the current slide. */
    refresh() { if (active && slides.length) show(page); },
    get active() { return active; },
  };
}
