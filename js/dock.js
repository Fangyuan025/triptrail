// The film strip: the trip laid out by screen time. It is always there, so
// the length and rhythm of the film are visible while editing; dragging along
// it scrubs the film.
import { $, clamp, esc, timecode } from './util.js';
import { S, emit, on } from './store.js';
import { P, chapters, hold, plan, release, seek, toggle } from './player.js';
import { svgIcon } from './icons.js';
import { t } from './strings.js';
import { status } from './menu.js';
import { distance } from './scene.js';
import { syncEstimate } from './controls.js';

let width = 0;
export function renderStrip() {
  if (!P.on || !P.tl) plan();
  const tl = P.tl, cells = $('#cells'), names = $('#names');
  $('#btn-play').disabled = !tl;
  $('#total').textContent = timecode(tl ? tl.total : 0);
  syncEstimate();
  if (!tl) { cells.innerHTML = names.innerHTML = ''; return sync(); }
  width = $('#strip').clientWidth;
  const pct = v => (v / tl.total * 100).toFixed(3), cell = (a, b, cls, html = '', style = '', link = '') => `<div class="cell ${cls}" ${link} style="left:${pct(a)}%;width:${pct(b - a)}%;${style}">${html}</div>`;
  const px = (a, b) => (b - a) / tl.total * width;
  let html = cell(0, tl.places[0].start, 'edge');
  tl.places.forEach((p, i) => {
    const end = tl.captions[i]?.start ?? p.end, photo = S.stops[p.stop]?.photos[0];
    html += cell(p.start, end, 'stop-cell', '', photo ? `background-image:url(${photo.url})` : '', `data-stop="${S.stops[p.stop]?.id}"`);
    const c = tl.captions[i]; if (!c) return;
    const leg = tl.legs[c.leg], next = tl.places[i + 1].start, room = px(c.start, next), d = distance(leg.km, S.settings.units);
    html += cell(c.start, next, 'leg-cell', (room > 22 ? svgIcon(leg.mode) : '') + (room > 86 ? `<small>${d.n} ${d.u}</small>` : ''), '', `data-leg="${S.stops[tl.places[i + 1].stop]?.id}"`);
  });
  html += cell(tl.places[tl.places.length - 1].end, tl.total, 'edge');
  cells.innerHTML = html;
  // names under their stops, skipping any that would run into the last one
  let edge = -Infinity; const out = [];
  tl.places.forEach((p, i) => {
    const mid = (p.start + (tl.captions[i]?.start ?? p.end)) / 2 / tl.total * width, name = S.stops[p.stop]?.name.split(',')[0] || '', half = Math.min(name.length * (/[\u2e80-\u9fff]/.test(name) ? 11.5 : 6.2), 120) / 2;
    const x = clamp(mid, half, width - half);
    if (x - half < edge + 10) return;
    edge = x + half; out.push(`<span data-i="${i}" style="left:${(x / width * 100).toFixed(2)}%">${esc(name)}</span>`);
  });
  names.innerHTML = out.join('');
  sync();
}
export function sync() {
  const tl = P.tl, k = tl && P.on ? clamp(P.t / tl.total, 0, 1) : 0;
  $('#now').textContent = timecode(P.on ? P.t : 0, true);
  $('#elapsed').style.clipPath = `inset(0 ${(1 - k) * 100}% 0 0)`;
  $('#head').style.left = `${k * 100}%`; $('#head').hidden = !P.on;
  if (tl && P.on) { let cur = -1; tl.places.forEach((p, i) => { if (P.t >= p.start) cur = i; }); for (const n of $('#names').children) n.classList.toggle('on', +n.dataset.i === cur); }
  const strip = $('#strip');
  strip.setAttribute('aria-valuemax', tl ? Math.round(tl.total / 1000) : 0); strip.setAttribute('aria-valuenow', Math.round(P.t / 1000)); strip.setAttribute('aria-valuetext', timecode(P.t));
}
export function jump(dir) {
  const list = chapters(); if (!list.length) return;
  const next = dir > 0 ? list.find(c => c > P.t + 200) : [...list].reverse().find(c => c < P.t - 900);
  seek(next ?? (dir > 0 ? P.tl.total - 40 : 0), status).then(() => status());
}
// what is on screen at `ms`, in words
function describe(ms) {
  const tl = P.tl; let i = -1;
  tl.places.forEach((p, k) => { if (ms >= p.start) i = k; });
  const name = k => S.stops[tl.places[k]?.stop]?.name.split(',')[0] || '';
  if (i < 0) return t('opening');
  const c = tl.captions[i];
  if (c && ms >= c.start) return t('on_the_way', { mode: t('m_' + tl.legs[c.leg].mode), name: name(i + 1) });
  return !c && ms > tl.places[i].end ? t('closing') : name(i);
}
export function initDock() {
  const strip = $('#strip'), ghost = $('#ghost'), label = $('#ghost-label');
  let hot = null;
  const peek = e => {                // the time and place under the pointer
    const r = strip.getBoundingClientRect(), x = clamp(e.clientX - r.left, 0, r.width), ms = x / r.width * P.tl.total;
    ghost.hidden = false; ghost.style.transform = `translateX(${x}px)`;
    label.innerHTML = `${esc(describe(ms))}<b>${timecode(ms)}</b>`;
    const half = label.offsetWidth / 2; label.style.transform = `translateX(${clamp(x, half - 8, r.width - half + 8) - x - half}px)`;
    const cell = e.target.closest?.('.cell'), stop = cell?.dataset.stop, leg = cell?.dataset.leg, key = stop || leg;
    if (key !== hot) { hot = key; emit('hover', stop ? { stop, far: true } : leg ? { leg, far: true } : null); }
  };
  const away = () => { ghost.hidden = true; if (hot) { hot = null; emit('hover', null); } };
  strip.addEventListener('pointermove', e => { if (P.tl && !P.exporting && (e.pointerType === 'mouse' || strip.classList.contains('scrubbing'))) peek(e); });
  strip.addEventListener('pointerleave', () => { if (!strip.classList.contains('scrubbing')) away(); });
  on('hover', h => { for (const c of $('#cells').children) c.classList.toggle('lit', !!h && ((h.stop && c.dataset.stop === h.stop) || (h.leg && c.dataset.leg === h.leg))); });
  let pending = null, busy = false;
  const go = async t => {           // coalesce fast drags into the latest position
    pending = t; if (busy) return; busy = true;
    while (pending !== null) { const v = pending; pending = null; await seek(v, status); }
    busy = false; status();
  };
  strip.onpointerdown = e => {
    if (!P.tl || e.button) return;
    strip.setPointerCapture(e.pointerId); strip.classList.add('scrubbing'); hold(); peek(e);
    const r = strip.getBoundingClientRect(), at = x => clamp((x - r.left) / r.width, 0, 1) * P.tl.total;
    go(at(e.clientX));
    strip.onpointermove = ev => go(at(ev.clientX));
    strip.onpointerup = strip.onpointercancel = ev => {
      strip.onpointermove = strip.onpointerup = strip.onpointercancel = null; strip.classList.remove('scrubbing');
      if (ev.pointerType !== 'mouse' || !strip.matches(':hover')) away();
      release();
    };
  };
  $('#btn-play').onclick = () => toggle(status);
  on('time', sync);
  on('player', () => {
    const b = $('#btn-play'), playing = P.playing;
    if (b.dataset.s !== String(playing)) { b.dataset.s = playing; b.dataset.tip = t(playing ? 'pause' : 'play'); b.setAttribute('aria-label', b.dataset.tip); }
    document.body.classList.toggle('busy', P.busy); document.body.classList.toggle('exporting', P.exporting);
    if (!P.busy) { status(); renderStrip(); }
  });
  new ResizeObserver(() => { if (Math.abs(strip.clientWidth - width) > 2) renderStrip(); }).observe(strip);
}
