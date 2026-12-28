// The Trip tab: title, search, the stop list and its editors.
import { $, $$, clamp, debounce, esc, sleep, titleFromFile } from './util.js';
import { flip, glide, leave, unfold } from './motion.js';
import { S, SAMPLES, change, emit, on, openBlank, openGeoJSON, openSample, openTrip, loadTrip, undo } from './store.js';
import { MODES, NOTE_MAX, PHOTO_MAX, makeStop, normalizeSettings, parseTrip, sample, toGeoJSON } from './model.js';
import { countryAt, countryName } from './countries.js';
import { haversine } from './geo.js';
import { legsNow } from './routing.js';
import { distance } from './scene.js';
import { svgIcon } from './icons.js';
import { t } from './strings.js';
import { openMenu, status, toast } from './menu.js';
import { clusterPhotos, parseGPX, parseKML, readExif } from './importers.js';
import { photoFromBlob, toDataURL } from './photos.js';
import { fileSlug, downloadBlob } from './util.js';
import * as places from './places.js';
import * as M from './map.js';
import * as db from './db.js';
import { canDecode } from './audio.js';

let open = null, photoTarget = null;
// While a row is being dragged or renamed the list must not be rebuilt under
// the pointer (routes and place names arrive at any moment).
let held = false;
const find = id => S.stops.find(s => s.id === id);
const kmText = km => { const d = distance(km, S.settings.units); return `${d.n} ${d.u}`; };

/* ---- list ---- */
// Rows are kept and only their changed parts replaced, so whatever is being
// typed, hovered or dragged stays exactly as it is while the rest updates.
const PARTS = ['leg', 'row', 'more'];
const partOf = (li, name) => li.querySelector(`:scope > [data-part="${name}"]`);
function patch(li, name, html) {
  li.parts ||= {};
  if (li.parts[name] === html) return null;
  li.parts[name] = html;
  const old = partOf(li, name);
  if (!html) { old?.remove(); return null; }
  const box = document.createElement('template'); box.innerHTML = html;
  const el = box.content.firstElementChild; el.dataset.part = name;
  if (!old) { li.insertBefore(el, PARTS.slice(PARTS.indexOf(name) + 1).map(n => partOf(li, n)).find(Boolean) || null); return el; }
  const act = old.contains(document.activeElement) && document.activeElement.closest('[data-act]')?.dataset.act;
  old.replaceWith(el);
  if (act) (el.matches(`[data-act="${act}"]`) ? el : el.querySelector(`[data-act="${act}"]`))?.focus({ preventScroll: true });
  return null;
}
function legHTML(s, leg) {
  if (!leg) return '';
  return `<button class="leg" data-act="mode" aria-haspopup="listbox" aria-expanded="false" data-tip="${esc(t('transport_to', { name: s.name.split(',')[0] }))}"><span class="leg-ic">${svgIcon(s.mode)}</span><span>${t('m_' + s.mode)}</span><span class="chev">${svgIcon('chev')}</span><span class="km">${kmText(leg.km)}</span></button>`;
}
function rowHTML(s) {
  const c = countryAt(s.lng, s.lat), country = c ? countryName(c) : '';
  const [head, ...rest] = s.name.split(',').map(x => x.trim()), sub = [s.date, country && country !== head ? country : rest[0], s.note.replace(/\s+/g, ' ')].filter(Boolean).join(' · ');
  return `<div class="stop-row">
    <button class="badge" data-act="drag" data-tip="${t('drag')}"></button>
    <div class="stop-main" data-act="open"><div class="stop-name">${esc(s.name)}</div>${sub ? `<div class="stop-sub">${esc(sub)}</div>` : ''}</div>
    ${s.photos.length && open !== s.id ? `<div class="thumbs" data-act="open">${s.photos.slice(0, 3).map(p => `<img src="${p.url}" alt="">`).join('')}</div>` : ''}
    <button class="icon-btn" data-act="more" aria-haspopup="listbox" aria-expanded="false" data-tip="${t('more')}" aria-label="${t('more')}">${svgIcon('dots')}</button>
  </div>`;
}
function moreHTML(s) {
  if (open !== s.id) return '';
  return `<div class="stop-more">
    <textarea data-f="note" rows="2" maxlength="${NOTE_MAX}" placeholder="${esc(t('note_ph'))}" aria-label="${t('note')}"></textarea>
    <label class="two">${svgIcon('calendar')}<input data-f="date" maxlength="40" placeholder="${esc(t('date_ph'))}" aria-label="${t('date')}"></label>
    <div class="photos">${s.photos.map((p, k) => `<div><img src="${p.url}" alt=""><button class="kill" data-act="kill" data-k="${k}" data-tip="${t('remove_photo')}" aria-label="${t('remove_photo')}">${svgIcon('trash')}</button></div>`).join('')}
    ${s.photos.length < PHOTO_MAX ? `<button class="add" data-act="photo" data-tip="${t('add_photo')}" aria-label="${t('add_photo')}">${svgIcon('camera')}</button>` : ''}</div>
  </div>`;
}
function number(ol) {
  $$('.stop', ol).forEach((li, i) => { const b = $('.badge', li), n = String(i + 1); if (b.textContent !== n) { b.textContent = n; b.setAttribute('aria-label', `${n}. ${t('drag')}`); } });
}
// what slides when the list changes: every row, and everything below the list
function movers() {
  const ol = $('#stops'), rows = $$(':scope > .stop', ol).map(li => [li.dataset.id, li, $('.stop-row', li)]);
  let el = ol; const below = [];
  while ((el = el.nextElementSibling)) if (!el.hidden) below.push([el.id || el.className || el.dataset.t, el]);
  return [...rows, ...below];
}
let settle = null;                    // set by a drag: what to put back before the rows slide home
export function renderStops() {
  if (held) return;                   // whoever holds it renders when done
  const ol = $('#stops'), legs = legsNow(), had = new Map($$(':scope > .stop', ol).map(li => [li.dataset.id, li]));
  const same = S.stops.some(s => had.has(s.id)), fresh = S.stops.length > 0 && !same;
  const draw = () => {
    settle?.(); settle = null;
    for (const [id, li] of had) if (!S.stops.some(s => s.id === id)) { if (!fresh) leave(li, ol); li.remove(); }
    let at = ol.querySelector(':scope > .stop');
    S.stops.forEach((s, i) => {
      let li = had.get(s.id); const born = !li;
      if (born) { li = document.createElement('li'); li.className = 'stop'; li.dataset.id = s.id; }
      if (li === at) at = at.nextElementSibling; else ol.insertBefore(li, at);
      const old = open !== s.id && partOf(li, 'more');
      if (old) leave(old, ol, { fold: true, ms: 280 });
      patch(li, 'leg', legHTML(s, legs[i - 1])); patch(li, 'row', rowHTML(s));
      const more = patch(li, 'more', moreHTML(s));
      if (more && !born) unfold(more);
      for (const f of $$('[data-f]', li)) if (f !== document.activeElement && f.value !== s[f.dataset.f]) f.value = s[f.dataset.f];
      if (born && same) glide(li, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], 300);
    });
    number(ol);
    $('#stops-empty').hidden = S.stops.length > 0;
    $('#stops-foot').hidden = S.stops.length < 2;
    const a = S.stops[0], z = S.stops[S.stops.length - 1];
    $('#btn-return').hidden = S.stops.length < 2 || haversine([a.lng, a.lat], [z.lng, z.lat]) < 1;
    $('#btn-save-file').hidden = !S.stops.length;
  };
  if (fresh) { draw(); glide(ol, [{ opacity: 0 }, { opacity: 1 }], 240); } else flip(movers, draw);
}

function rename(id) {
  const box = $(`.stop[data-id="${id}"] .stop-name`); if (!box) return;
  const input = Object.assign(document.createElement('input'), { value: find(id).name, maxLength: 120 });
  const li = box.closest('.stop');
  held = true; box.replaceWith(input); input.focus(); input.select();
  let done = false;
  const end = ok => {
    if (done) return; done = true; held = false; li.parts.row = null;
    const v = input.value.trim(), s = find(id);
    if (ok && v && s && v !== s.name) change(() => { s.name = v; s.auto = false; }); else renderStops();
  };
  input.onblur = () => end(true);
  input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) end(true); if (e.key === 'Escape') end(false); };
}

function stopMenu(id) {
  const i = S.stops.findIndex(s => s.id === id), s = S.stops[i];
  const swap = d => change(() => { S.stops.splice(i, 1); S.stops.splice(i + d, 0, s); });
  openMenu({ key: 'stop' + id, end: true, anchor: () => $(`.stop[data-id="${id}"] [data-act="more"]`), pick: v => ({
    rename: () => rename(id), photo: () => pickPhotos(id), up: () => swap(-1), down: () => swap(1),
    dup: () => change(() => S.stops.splice(i + 1, 0, makeStop({ ...s, id: undefined, photos: [...s.photos] }))),
    remove: () => { change(() => S.stops.splice(i, 1), { fit: true }); toast(t('removed', { name: s.name.split(',')[0] }), { action: t('undo'), run: undo }); },
  })[v]() }, [
    { value: 'rename', label: t('rename'), icon: 'text' }, { value: 'photo', label: t('add_photo'), icon: 'camera' },
    ...(i > 0 ? [{ value: 'up', label: t('move_up'), icon: 'up' }] : []), ...(i < S.stops.length - 1 ? [{ value: 'down', label: t('move_down'), icon: 'down' }] : []),
    { value: 'dup', label: t('duplicate'), icon: 'copy' }, { sep: 1 }, { value: 'remove', label: t('remove'), icon: 'trash', danger: true },
  ]);
}
function modeMenu(id) {
  const s = find(id);
  openMenu({ key: 'mode' + id, anchor: () => $(`.stop[data-id="${id}"] [data-act="mode"]`), pick: v => { if (v !== s.mode) change(() => { find(id).mode = v; }); } },
    Object.keys(MODES).map(m => ({ value: m, label: t('m_' + m), icon: m, on: m === s.mode })));
}
const pickPhotos = id => { photoTarget = id; $('#file-stop').click(); };

// Picking up a row: it follows the pointer, the others make way, numbers keep
// count, and the list scrolls when the row is held near an edge.
function startDrag(e, li) {
  const ol = li.parentNode, pane = ol.closest('.scroll'), badge = $('.badge', li), y0 = e.clientY, home = $$('.stop', ol);
  let y = y0, grab = 0, moved = false, raf = 0;
  const others = () => movers().filter(([, el]) => el !== li);
  const middle = el => { const r = $('.stop-row', el); return el.offsetTop + r.offsetTop + r.offsetHeight / 2; };
  const follow = () => {
    li.style.transform = '';
    li.style.transform = `translateY(${y - grab - badge.getBoundingClientRect().top}px)`;
  };
  const sort = () => {
    follow();
    const at = y - grab + badge.offsetHeight / 2 - ol.getBoundingClientRect().top;
    for (let n = 0; n < home.length; n++) {
      const prev = li.previousElementSibling, next = li.nextElementSibling;
      if (prev && at < middle(prev)) flip(others, () => ol.insertBefore(li, prev), 200);
      else if (next?.classList.contains('stop') && at > middle(next)) flip(others, () => ol.insertBefore(next, li), 200);
      else break;
    }
    number(ol); follow();
  };
  const scroll = () => {
    const r = pane.getBoundingClientRect(), up = r.top + 44 - y, down = y - (r.bottom - 44), v = up > 0 ? -up : down > 0 ? down : 0, was = pane.scrollTop;
    if (v) { pane.scrollTop += clamp(v * 0.22, -13, 13); if (pane.scrollTop !== was) sort(); }
    raf = requestAnimationFrame(scroll);
  };
  const move = ev => {
    y = ev.clientY;
    if (!moved) {
      if (Math.abs(y - y0) < 4) return;
      moved = held = true; emit('hover', { stop: li.dataset.id }); grab = y0 - badge.getBoundingClientRect().top;
      flip(others, () => { document.body.classList.add('sorting'); li.classList.add('dragging'); });
      raf = requestAnimationFrame(scroll);
    }
    sort();
  };
  const end = (keep = true) => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', drop); removeEventListener('keydown', key, true);
    cancelAnimationFrame(raf);
    if (!moved) return keep && M.focusStop(find(li.dataset.id));
    if (!keep) home.forEach(x => ol.append(x));
    held = false;
    settle = () => {
      li.style.transform = ''; document.body.classList.remove('sorting');
      li.classList.replace('dragging', 'landing'); setTimeout(() => li.classList.remove('landing'), 300);
    };
    const order = $$('.stop', ol).map(x => x.dataset.id);
    if (order.length !== S.stops.length || order.every((id, i) => S.stops[i].id === id)) return renderStops();
    change(() => S.stops.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
  };
  const up = () => end(), drop = () => end(false), key = ev => { if (ev.key === 'Escape' && moved) { ev.preventDefault(); ev.stopPropagation(); end(false); } };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', drop); addEventListener('keydown', key, true);
}

/* ---- adding ---- */
function guessMode(p) {
  const last = S.stops[S.stops.length - 1]; if (!last) return 'plane';
  const d = haversine([last.lng, last.lat], [p.lng, p.lat]);
  return d > 1200 ? 'plane' : S.stops.length > 1 && d > 3 && !['plane', 'boat', 'walk'].includes(last.mode) ? last.mode : d < 3 ? 'walk' : 'car';
}
export function addStop(p, { fit = true } = {}) {
  const s = makeStop({ mode: guessMode(p), ...p });
  change(() => S.stops.push(s), { fit });
  requestAnimationFrame(() => $(`.stop[data-id="${s.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  return s;
}
async function nameFromMap(id) {
  const s = find(id); if (!s) return;
  try { const name = await places.reverse(s.lng, s.lat); const now = find(id); if (name && now?.auto) { now.name = name; emit('change', { what: 'stops' }); } } catch { /* keep the coordinates */ }
}
export function addFromMap(lng, lat) {
  const s = addStop({ lng, lat, name: `${lat.toFixed(3)}, ${lng.toFixed(3)}`, auto: true }, { fit: false });
  nameFromMap(s.id);
}

function initSearch() {
  const input = $('#search'), ul = $('#results'), box = input.parentNode; let items = [], at = -1, ctl = null, wait = 0;
  const show = html => { if (html) ul.innerHTML = html; ul.hidden = !html; input.setAttribute('aria-expanded', String(!!html)); };
  const busy = on => { clearTimeout(wait); if (on) wait = setTimeout(() => box.classList.add('waiting'), 160); else box.classList.remove('waiting'); };
  const mark = name => { const q = input.value.trim(), i = name.toLowerCase().indexOf(q.toLowerCase()); return i < 0 || !q ? esc(name) : `${esc(name.slice(0, i))}<mark>${esc(name.slice(i, i + q.length))}</mark>${esc(name.slice(i + q.length))}`; };
  const point = i => { at = i; $$('li', ul).forEach((li, k) => li.classList.toggle('on', k === i)); };
  const info = key => show(`<li class="info">${esc(t(key))}</li>`);
  const list = found => {
    items = found; at = found.length ? 0 : -1;
    found.length ? show(found.map((p, i) => `<li role="option" data-i="${i}" class="${i ? '' : 'on'}"><b>${mark(p.name)}</b><span>${esc(p.sub)}</span></li>`).join('')) : info('search_none');
  };
  const pick = i => { const p = items[i]; if (!p) return; input.value = ''; show(''); items = []; addStop({ name: p.name, lng: p.lng, lat: p.lat, auto: true }); input.focus(); };
  const live = debounce(async () => {
    const q = input.value.trim(); ctl?.abort(); busy(false);
    if (q.length < 2 && !/[\u2e80-\u9fff]/.test(q)) return show('');
    if (/[\u2e80-\u9fff]/.test(q)) { items = []; return info('search_enter'); }   // autocomplete has no CJK index
    ctl = new AbortController(); busy(true);
    try { const c = M.map.getCenter(), found = await suggest(q, [c.lng, c.lat], ctl.signal); if (input.value.trim() === q) list(found); } catch (e) { if (e.name === 'AbortError') return; info('search_enter'); }
    busy(false);
  }, 160);
  const { suggest } = places;
  input.oninput = () => { items = []; live(); };
  input.onkeydown = async e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
      e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      point(at); ul.children[at].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Escape') { if (input.value) { input.value = ''; items = []; ctl?.abort(); busy(false); show(''); } else input.blur(); }
    else if (e.key === 'Enter' && input.value.trim()) {
      if (items.length) return pick(at);
      ctl?.abort(); busy(true);
      try { list(await places.searchFull(input.value.trim())); } catch { info('search_fail'); }
      busy(false);
    }
  };
  ul.onpointerdown = e => { e.preventDefault(); const li = e.target.closest('[data-i]'); if (li) pick(+li.dataset.i); };
  ul.onpointermove = e => { const li = e.target.closest('[data-i]'); if (li && +li.dataset.i !== at) point(+li.dataset.i); };
  $('#search-clear').onpointerdown = e => { e.preventDefault(); input.value = ''; items = []; ctl?.abort(); busy(false); show(''); input.focus(); };
  input.onblur = () => show('');
  input.onfocus = () => { if (input.value.trim()) live(); };
}

/* ---- building from text, photos, files ---- */
async function buildFromText(raw) {
  const wanted = parseTrip(raw);
  if (wanted.length < 2) return toast(t('need_two_places'));
  const stops = [], missing = [];
  for (const { place, mode } of wanted) {
    status('geocoding', { name: place });
    try {
      const [hit] = await places.searchFull(place, 1);
      if (hit) {
        const prev = stops[stops.length - 1], d = prev ? haversine([prev.lng, prev.lat], [hit.lng, hit.lat]) : 0;
        stops.push(makeStop({ name: hit.name, lng: hit.lng, lat: hit.lat, mode: mode || (d > 900 ? 'plane' : d < 3 ? 'walk' : 'car'), auto: true }));
      } else missing.push(place);
    } catch { status(); return toast(t('search_fail')); }
  }
  status();
  if (stops.length < 2) return toast(t('not_found', { name: missing[0] || raw }));
  change(() => { S.stops = stops; }, { fit: true });
  $('#text-form').hidden = true; $('#start-text').setAttribute('aria-expanded', 'false');
  toast(missing.length ? t('not_found', { name: missing.join(', ') }) : t('built_text', { n: stops.length }), { action: t('undo'), run: undo });
}

export async function addPhotos(files, id) {
  const s = find(id); if (!s) return;
  const room = PHOTO_MAX - s.photos.length, added = [];
  for (const f of [...files].slice(0, room)) { try { added.push(await photoFromBlob(f)); } catch { toast(t('photo_bad')); } }
  if (files.length > room) toast(t('photo_max', { n: PHOTO_MAX }));
  if (added.length && find(id)) { open = id; change(() => find(id).photos.push(...added)); }
}

export async function tripFromPhotos(files) {
  const list = [...files], read = [];
  for (const [i, file] of list.entries()) {
    status('photos_reading', { a: i + 1, b: list.length });
    const x = readExif(await file.arrayBuffer());
    if (x?.lat != null) read.push({ ...x, file });
    if (i % 4 === 0) await sleep(0);
  }
  if (!read.length) { status(); return toast(t('photos_nogps')); }
  const stops = [], day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
  for (const c of clusterPhotos(read).slice(0, 60)) {
    const prev = stops[stops.length - 1], d = prev ? haversine([prev.lng, prev.lat], [c.lng, c.lat]) : 0;
    const photos = (await Promise.all(sample(c.items, 5).map(p => photoFromBlob(p.file).catch(() => null)))).filter(Boolean);
    stops.push(makeStop({ lng: c.lng, lat: c.lat, name: `${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`, mode: d > 700 ? 'plane' : 'car', date: c.time ? day.format(c.time) : '', photos, auto: true }));
  }
  status();
  openTrip({ stops, settings: normalizeSettings({ title: '' }) });
  const skipped = list.length - read.length;
  toast(t('photos_built', { n: stops.length, p: read.length }) + (skipped ? ` · ${t('photos_skipped', { n: skipped })}` : ''));
  for (const s of stops) await nameFromMap(s.id);      // names arrive one by one
  const id = S.id; if (stops.length && S.id === id) emit('change', { what: 'stops' });
}

export async function openFile(file) {
  try {
    const text = await file.text(), name = titleFromFile(file.name), kind = /\.gpx$/i.test(file.name) ? parseGPX : /\.kml$/i.test(file.name) ? parseKML : null;
    let n;
    if (kind) { const pts = kind(text); n = pts.length; if (n) openTrip({ stops: pts, settings: normalizeSettings({ title: name }) }); } else n = await openGeoJSON(text, name);
    toast(n ? t('opened_file', { name: file.name, n }) : t('no_points'));
  } catch (e) { console.warn(e); toast(t('bad_file')); }
}
async function saveFile() {
  const urls = new Map();
  for (const s of S.stops) if (s.photos.length) urls.set(s.id, await Promise.all(s.photos.map(p => toDataURL(p.blob))));
  downloadBlob(new Blob([JSON.stringify(toGeoJSON(S.stops, S.settings, urls), null, 1)], { type: 'application/geo+json' }), `${fileSlug(S.settings.title)}.geojson`);
  toast(t('file_saved'));
}

export async function setMusic(file) {
  if (!await canDecode(file)) return toast(t('music_bad'));
  change(() => { S.music = { name: file.name, blob: file }; S.settings.music = 'file'; }, { what: 'look' });
}

export function dropFiles(files) {
  const list = [...files], img = list.filter(f => /^image\//.test(f.type) || /\.hei[cf]$/i.test(f.name)), trip = list.find(f => /\.(gpx|kml|geojson|json)$/i.test(f.name)), song = list.find(f => /^audio\//.test(f.type));
  if (trip) openFile(trip); else if (img.length) (open && find(open) ? addPhotos(img, open) : tripFromPhotos(img)); else if (song) setMusic(song); else toast(t('bad_file'));
}

/* ---- the trip switcher ---- */
async function tripsMenu() {
  const all = (await db.allTrips()).sort((a, b) => b.updated - a.updated);
  if (!all.some(r => r.id === S.id)) all.unshift({ id: S.id, name: S.settings.title, stops: S.stops });
  openMenu({ key: 'trips', anchor: () => $('#btn-trips'), pick: async v => {
    const [kind, arg] = v.split(':');
    if (kind === 'open' && arg !== S.id) await loadTrip(arg);
    else if (kind === 'new') { openBlank(); $('#search').focus(); }
    else if (kind === 'sample') openSample(arg);
    else if (kind === 'copy') openTrip({ stops: S.stops.map(s => ({ ...s, photos: [...s.photos] })), settings: { ...S.settings }, music: S.music });
    else if (kind === 'delete') {
      const gone = { id: S.id, stops: S.stops, settings: S.settings, music: S.music }, next = all.find(r => r.id !== gone.id);
      if (next) await loadTrip(next.id); else openBlank();
      await db.deleteTrip(gone.id);
      toast(t('trip_deleted'), { action: t('undo'), run: () => openTrip(gone) });
    }
  } }, [
    { head: t('my_trips') }, ...all.slice(0, 12).map(r => ({ value: `open:${r.id}`, label: r.name || t('untitled'), hint: t('n_stops', { n: r.stops.length }), on: r.id === S.id })), { sep: 1 },
    { value: 'new', label: t('new_trip'), icon: 'plus' }, { value: 'copy', label: t('duplicate'), icon: 'copy' }, { value: 'delete', label: t('delete_trip'), icon: 'trash', danger: true },
    { head: t('samples') }, ...Object.entries(SAMPLES).map(([k, f]) => ({ value: `sample:${k}`, label: f().settings.title })),
  ]);
}

/* ---- wiring ---- */
export function initTripPanel() {
  initSearch();
  $('#btn-trips').onclick = tripsMenu;
  const grow = el => { if (!CSS.supports('field-sizing', 'content')) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } };
  const title = $('#title'), sub = $('#subtitle');
  title.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); title.blur(); } };
  title.oninput = () => { grow(title); change(() => { S.settings.title = title.value.replace(/\n/g, ' '); }, { key: 'title', what: 'look' }); };
  sub.oninput = () => change(() => { S.settings.subtitle = sub.value; }, { key: 'subtitle', what: 'look' });
  on('change', () => { if (document.activeElement !== title) { title.value = S.settings.title; grow(title); } if (document.activeElement !== sub) sub.value = S.settings.subtitle; });

  const ol = $('#stops');
  ol.onclick = e => {
    const b = e.target.closest('[data-act]'), li = e.target.closest('.stop'); if (!b || !li) return;
    const id = li.dataset.id;
    ({ mode: () => modeMenu(id), more: () => stopMenu(id), photo: () => pickPhotos(id), kill: () => change(() => find(id).photos.splice(+b.dataset.k, 1)),
      open: () => { if (e.target.closest('input')) return; if (e.target.closest('.stop-name') && open === id) return rename(id); open = open === id ? null : id; renderStops(); } })[b.dataset.act]?.();
  };
  ol.ondblclick = e => { const li = e.target.closest('.stop'); if (li && e.target.closest('.stop-name')) rename(li.dataset.id); };
  ol.onpointerdown = e => { const b = e.target.closest('.badge'); if (b && e.button === 0) startDrag(e, b.closest('.stop')); };
  ol.oninput = e => {
    const f = e.target.dataset.f, id = e.target.closest('.stop')?.dataset.id; if (!f || !id) return;
    change(() => { find(id)[f] = e.target.value; }, { key: f + id });
  };
  // a stop under the pointer lights up here, on the map and in the film strip
  const under = e => { const li = e.target.closest?.('.stop'); return !li ? null : e.target.closest('.leg') ? { leg: li.dataset.id } : { stop: li.dataset.id }; };
  ol.onpointerover = e => { if (e.pointerType === 'mouse' && !held) emit('hover', under(e)); };
  ol.onpointerleave = () => emit('hover', null);
  on('hover', h => { for (const li of $$('.stop', ol)) li.classList.toggle('lit', !!h?.far && h.stop === li.dataset.id); });
  on('pin', id => { open = id; emit('tab', 'trip'); renderStops(); $(`.stop[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  on('moved', nameFromMap);

  $('#btn-return').onclick = () => { const a = S.stops[0]; addStop({ name: a.name, lng: a.lng, lat: a.lat }); };
  $('#btn-clear').onclick = () => { const n = S.stops.length; change(() => { S.stops = []; }); toast(t('cleared', { n }), { action: t('undo'), run: undo }); };
  $('#start-photos').onclick = () => $('#file-photos').click();
  $('#start-file').onclick = () => $('#file-trip').click();
  $('#start-text').onclick = e => { const f = $('#text-form'); f.hidden = !f.hidden; e.currentTarget.setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('#trip-text').focus(); };
  $('#text-form').onsubmit = e => { e.preventDefault(); buildFromText($('#trip-text').value); };
  $('#btn-save-file').onclick = saveFile;
  const take = (sel, fn) => { $(sel).onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) fn(files); }; };
  take('#file-photos', tripFromPhotos); take('#file-stop', f => addPhotos(f, photoTarget)); take('#file-trip', ([f]) => openFile(f)); take('#file-music', ([f]) => setMusic(f));
}
