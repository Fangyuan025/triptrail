// Owns the MapLibre instance: basemap, trip layers, edit-mode pins, and the
// small set of calls the player and exporter need to drive a frame.
import { S, change, emit } from './store.js';
import { DARK_STYLES, SKY, dem, imagery, spaceOf, styleSpec } from './styles.js';
import { fitCoords, haversine, mercX, mercY, shortestDelta, wrapLng } from './geo.js';
import { clamp, nap } from './util.js';
import { legsNow, rough } from './routing.js';
import { still } from './motion.js';
import { countriesReady, visited } from './countries.js';

const gl = window.maplibregl;
export let map;
const EMPTY = { type: 'FeatureCollection', features: [] };
const line = (coords, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: coords } });
export const EXAGGERATION = 1.35;
const TRAIL = ['trail-glow', 'trail-casing', 'trail-core'];
const EDIT = ['plan-casing', 'plan'];
let filming = false, trailData = EMPTY, wantStyle = null, ready = false, hiddenByStyle = new Set();
const later = [];
export const whenReady = () => (ready ? Promise.resolve() : new Promise(r => later.push(r)));

export function initMap() {
  map = new gl.Map({
    container: 'map', center: [8, 44], zoom: 3.4,
    // an inline style passed to the constructor can fail to fire `load`, so
    // boot on a trivial one and switch
    style: { version: 8, sources: {}, layers: [] },
    canvasContextAttributes: { antialias: true, powerPreference: 'high-performance' },
    attributionControl: { compact: true }, maxTileCacheSize: 1500, maxPitch: 75, fadeDuration: 220, trackResize: false /* player.layout() does it */,
  });
  map.addControl(new gl.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
  map.setCenterClampedToGround(false);
  map.on('style.load', onStyle);
  map.once('load', applyStyle);
  // on a phone the credits start folded behind their button
  if (innerWidth <= 820) whenReady().then(() => map.once('idle', () => document.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show')));
  map.on('move', placePinNames);
  map.on('moveend', () => { crowd = null; placePinNames(); });
  map.on('dragstart', () => map.getContainer().classList.add('panning')); map.on('dragend', () => map.getContainer().classList.remove('panning'));
  map.on('styleimagemissing', e => { if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
  map.on('error', e => { if (e?.error?.message && !/abort/i.test(e.error.message)) console.warn('map:', e.error.message); });
  return map;
}

// `ready` is false while a basemap is on its way; whenReady() waits for it.
let styleTimer = 0;
export function applyStyle() {
  wantStyle = S.settings.style; ready = false;
  if (map.getTerrain()) map.setTerrain(null);       // cannot outlive its style
  map.setStyle(styleSpec(wantStyle), { diff: false });
  clearTimeout(styleTimer);
  styleTimer = setTimeout(() => { if (!ready) emit('style-failed', wantStyle); }, 12_000);
}
export const isReady = () => ready;
function onStyle() {
  if (!wantStyle) return;
  try { addLayers(); } catch { map.once('styledata', onStyle); return; }
  hiddenByStyle = new Set(map.getStyle().layers.filter(l => l.layout?.visibility === 'none').map(l => l.id));
  ready = true;
  applyLook();
  refreshTrip();
  later.splice(0).forEach(f => f());
  emit('style');
}

/* ---- our layers ---- */
// Trip lines go under the basemap's names but over everything else.
function nameLayer() {
  const layers = map.getStyle().layers.filter(l => !l.source || !['countries', 'plan', 'trail', 'guard'].includes(l.source));
  let last = -1;
  layers.forEach((l, i) => { if (l.type !== 'symbol') last = i; });
  return layers[last + 1]?.id;
}
function addLayers() {
  const before = nameLayer(), round = { 'line-cap': 'round', 'line-join': 'round' };
  const src = (id, def) => { if (!map.getSource(id)) map.addSource(id, def); };
  const add = def => { if (!map.getLayer(def.id)) map.addLayer(def, before); };
  src('countries', { type: 'geojson', data: EMPTY, tolerance: 0.6 });
  src('plan', { type: 'geojson', data: EMPTY });
  src('guard', { type: 'geojson', data: EMPTY }); boxKey = '';
  src('trail', { type: 'geojson', data: trailData, lineMetrics: true, tolerance: 0.2 });
  add({ id: 'country-fill', type: 'fill', source: 'countries', paint: { 'fill-opacity': 0 } });
  add({ id: 'country-line', type: 'line', source: 'countries', layout: round, paint: { 'line-color': '#fff', 'line-width': 1.3, 'line-opacity': 0 } });
  add({ id: 'plan-casing', type: 'line', source: 'plan', layout: round, paint: { 'line-color': 'rgba(0,0,0,.35)', 'line-width': 5 } });
  add({ id: 'plan', type: 'line', source: 'plan', layout: round, paint: { 'line-width': ['case', ['boolean', ['feature-state', 'hot'], false], 5.2, 2.6], 'line-opacity': ['case', ['get', 'soft'], 0.5, 1] } });
  add({ id: 'trail-glow', type: 'line', source: 'trail', layout: round, paint: { 'line-width': 16, 'line-opacity': 0.34, 'line-blur': 9 } });
  add({ id: 'trail-casing', type: 'line', source: 'trail', layout: round, paint: { 'line-width': 7, 'line-opacity': 0.42, 'line-blur': 1 } });
  add({ id: 'trail-core', type: 'line', source: 'trail', layout: round, paint: { 'line-width': 4 } });
  if (!map.getLayer('guard')) map.addLayer({ id: 'guard', type: 'symbol', source: 'guard', layout: { 'icon-image': ['get', 'box'], 'icon-offset': ['get', 'at'], 'icon-allow-overlap': true, 'icon-padding': 1 } });
}

// Everything that depends on settings but not on the basemap itself.
export function applyLook() {
  if (!ready || !map.getLayer('trail-core')) return;
  const s = S.settings, dark = DARK_STYLES.has(s.style);
  map.setProjection({ type: s.globe ? 'globe' : 'mercator' });
  if (s.terrain) {
    if (!map.getSource('ground')) map.addSource('ground', dem(512));
    map.setTerrain({ source: 'ground', exaggeration: EXAGGERATION });
  } else if (map.getTerrain()) map.setTerrain(null);
  map.getContainer().parentNode.style.background = spaceOf(s.style);
  map.getContainer().dataset.tone = DARK_STYLES.has(s.style) ? 'dark' : 'light';
  map.setSky({ ...SKY[s.style === 'satellite' ? 'satellite' : dark ? 'dark' : 'light'], 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.85, 4, 0.5, 6.5, 0] });
  // on dark maps visited countries brighten; on light ones they take the accent
  const k = max => ['*', max, ['coalesce', ['feature-state', 'k'], 0]];
  // the outlines are coarse, so they bow out before street-level zooms
  const lit = max => ['interpolate', ['linear'], ['zoom'], 5.4, k(max), 7.2, k(0)];
  map.setPaintProperty('country-fill', 'fill-color', dark ? '#ffffff' : s.accent);
  map.setPaintProperty('country-fill', 'fill-opacity', lit(dark ? 0.13 : 0.15));
  map.setPaintProperty('country-line', 'line-opacity', lit(dark ? 0.7 : 0));
  map.setPaintProperty('plan', 'line-color', s.accent);
  map.setPaintProperty('plan-casing', 'line-color', dark ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.9)');
  map.setPaintProperty('trail-glow', 'line-opacity', dark ? 0.34 : 0.2);
  map.setPaintProperty('trail-casing', 'line-opacity', dark ? 0.42 : 0.95);
  evenImagery();
  for (const id of ['country-fill', 'country-line']) map.setLayoutProperty(id, 'visibility', s.countries ? 'visible' : 'none');
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && l.id !== 'guard' && !hiddenByStyle.has(l.id)) map.setLayoutProperty(l.id, 'visibility', s.mapLabels ? 'visible' : 'none');
  setMode(filming);
}

// just the colour: cheap enough to follow a finger across the colour picker
export function tint() {
  if (!ready || !map.getLayer('plan')) return;
  map.setPaintProperty('plan', 'line-color', S.settings.accent, { validate: false });
  if (!DARK_STYLES.has(S.settings.style)) map.setPaintProperty('country-fill', 'fill-color', S.settings.accent, { validate: false });
}

// Basemap names that repeat one of our stops would double up with our labels.
function muteDuplicates() {
  const names = [...new Set(S.stops.flatMap(s => [s.name, s.name.split(',')[0].trim()]))];
  const show = (filming && !S.settings.labels) || !names.length ? 1
    : ['case', ['any', ...['name', 'name:en', 'name_en', 'name:latin', 'name:zh'].map(k => ['in', ['coalesce', ['get', k], ''], ['literal', names]])], 0, 1];
  for (const l of map.getStyle().layers) {
    if (l.type !== 'symbol' || !l.layout?.['text-field']) continue;
    const now = l.paint?.['text-opacity'];
    if (now === undefined || typeof now === 'number' || (Array.isArray(now) && now[0] === 'case' && now[1]?.[0] === 'any')) map.setPaintProperty(l.id, 'text-opacity', show);
  }
}

// edit mode shows the plan and draggable pins; filming shows only the trail
export function setMode(film) {
  filming = film;
  const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  EDIT.forEach(id => vis(id, !film));
  TRAIL.forEach(id => vis(id, film && (id !== 'trail-glow' || S.settings.glow)));
  document.body.classList.toggle('filming', film);
  if (ready) muteDuplicates();
  if (!film) { boxKey = ''; lightAll(); }
}

/* ---- edit mode ---- */
let pins = [], litIds = [], legs = [];
const feature = (l, i) => ({ ...line(l.coords, { soft: l.soft ?? (l.pending || l.failed) }), id: i });
const showPlan = list => map.getSource('plan')?.setData({ type: 'FeatureCollection', features: list.map(feature) });
export function refreshTrip() {
  if (!ready || !map.getSource('plan')) return;
  legs = legsNow();
  showPlan(legs);
  drawPins();
  refreshCountries();
}
export function refreshCountries() {
  if (!ready || !map.getSource('countries') || !countriesReady()) return;
  const list = visited(S.stops);
  litIds = list.map(c => c.id);
  map.getSource('countries').setData({ type: 'FeatureCollection', features: list.map(c => c.feature) });
  if (!filming) lightAll();
}
const lightAll = () => setLit(litIds.map(id => [id, 0.6]));

// One marker per stop, kept for as long as the stop exists: it moves, renumbers
// and renames in place, so nothing blinks and a pin in the hand is never lost.
const markers = new Map();
function makePin(s, i, all) {
  const el = document.createElement('div');
  el.className = 'pin drop'; el.dataset.id = s.id; el.innerHTML = '<b></b><span></span>';
  el.style.setProperty('--wait', `${all ? Math.min(i * 40, 400) : 0}ms`);
  const m = new gl.Marker({ element: el, draggable: true, opacityWhenCovered: '0' }).setLngLat([s.lng, s.lat]).addTo(map), id = s.id;
  el.addEventListener('animationend', e => { if (e.animationName === 'drop') el.classList.remove('drop'); });
  el.addEventListener('click', e => { e.stopPropagation(); emit('pin', id); });
  el.addEventListener('pointerenter', e => e.pointerType === 'mouse' && emit('hover', { stop: id, far: true }));
  el.addEventListener('pointerleave', () => emit('hover', null));
  m.on('dragstart', () => el.classList.add('held'));
  m.on('drag', () => tug(id, m.getLngLat()));
  m.on('dragend', () => {
    el.classList.remove('held');
    const st = S.stops.find(x => x.id === id); if (!st) return;
    const to = m.getLngLat(), far = haversine([st.lng, st.lat], [to.lng, to.lat]) > 15;
    change(() => { st.lng = wrapLng(to.lng); st.lat = clamp(to.lat, -85, 85); });
    if (far && st.auto) emit('moved', id);
  });
  return m;
}
// the two legs of a pin being dragged follow it as loose curves
function tug(id, at) {
  const i = S.stops.findIndex(s => s.id === id), next = legs.slice();
  if (legs.length !== S.stops.length - 1) return;
  if (i > 0) { const a = legs[i - 1].coords[0]; next[i - 1] = { coords: rough(a, [a[0] + shortestDelta(a[0], at.lng), at.lat], S.stops[i].mode), soft: true }; }
  if (legs[i]) { const b = legs[i].coords.at(-1); next[i] = { coords: rough([b[0] + shortestDelta(b[0], at.lng), at.lat], b, S.stops[i + 1].mode), soft: true }; }
  showPlan(next); placePinNames();
}
function drawPins() {
  const all = markers.size === 0 || !S.stops.some(s => markers.has(s.id));
  for (const [id, m] of markers) if (!S.stops.some(s => s.id === id)) { m.remove(); markers.delete(id); }
  const spots = new Map();
  pins = S.stops.map((s, i) => {
    let m = markers.get(s.id);
    if (!m) markers.set(s.id, m = makePin(s, i, all));
    const el = m.getElement(), at = m.getLngLat(), spot = `${s.lng.toFixed(3)},${s.lat.toFixed(3)}`, twin = spots.get(spot);
    if (at.lng !== s.lng || at.lat !== s.lat) m.setLngLat([s.lng, s.lat]);
    el.firstChild.textContent = String(i + 1); el.lastChild.textContent = pinName(s); el.style.display = twin ? 'none' : '';
    if (twin) twin.firstChild.textContent += ` · ${i + 1}`; else spots.set(spot, el);      // the same place twice: one pin, both numbers
    return m;
  });
  crowd = null; placePinNames();
}
const pinName = s => s.name.split(',')[0].trim();
// Each name goes on the side of its pin that is free, preferring the one the
// route leaves clear and that fits on screen, and hides when neither is.
let crowd = null, boxKey = '';
function busySides(shown) {
  crowd = new Map();
  for (const p of shown) {
    const i = S.stops.findIndex(s => s.id === p.el.dataset.id); let n = 0;
    for (const l of [legs[i - 1], legs[i]]) if (l) {
      const end = l === legs[i - 1] ? l.coords.length - 1 : 0, dir = end ? -1 : 1, step = Math.max(1, Math.floor(l.coords.length / 400)) * dir;
      for (let k = end, seen = 0; l.coords[k] && seen < 160; k += step, seen++) {
        const { x, y } = map.project(l.coords[k]), dx = x - p.x;
        if (Math.abs(dx) > 120 || Math.abs(y - p.y) > 120) break;
        if (Math.abs(y - p.y) < 11 && Math.abs(dx) > p.r) n += Math.sign(dx) * Math.abs(x - (map.project(l.coords[k - step] || l.coords[k]).x));
      }
    }
    crowd.set(p.el.dataset.id, n);
  }
}
function placePinNames() {
  if (filming || !map) return;
  const shown = pins.filter(p => p.getElement().style.display !== 'none').map(p => {
    const el = p.getElement(), { x, y } = map.project(p.getLngLat());
    return { el, x, y, r: el.offsetWidth / 2, w: el.lastChild.offsetWidth, at: p.getLngLat() };
  });
  if (!crowd) busySides(shown);
  const taken = shown.map(p => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]);
  const free = b => !taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
  const boxes = [], W = map.getContainer().clientWidth, seen = b => b[0] > 4 && b[2] < W - 4;
  for (const p of shown) {
    const right = [p.x + p.r + 2, p.y - 9, p.x + p.r + 8 + p.w, p.y + 9], left = [p.x - p.r - 8 - p.w, p.y - 9, p.x - p.r - 2, p.y + 9];
    const spot = { left, right }, sides = crowd.get(p.el.dataset.id) > 14 ? ['left', 'right'] : ['right', 'left'];
    const side = sides.find(s => free(spot[s]) && seen(spot[s])) || sides.find(s => free(spot[s])) || '';
    p.el.dataset.side = side;
    if (side) taken.push(spot[side]);
    boxes.push([p.at.lng, p.at.lat, side === 'left' ? -p.r - 8 - p.w : -p.r, side === 'right' ? p.r + 8 + p.w : p.r, side]);
  }
  const key = boxes.map(b => b[4] + Math.round(b[3] - b[2]) + b[0] + b[1]).join('|');
  if (key !== boxKey) { boxKey = key; guard(boxes); }
}
export function light(h) {
  for (const p of pins) { const el = p.getElement(); el.classList.toggle('on', !!h?.stop && el.dataset.id === h.stop); }
  if (!ready || !map.getSource('plan')) return;
  legs.forEach((l, i) => map.setFeatureState({ source: 'plan', id: i }, { hot: !!h?.leg && S.stops[i + 1]?.id === h.leg }));
}

// Basemap names give way to our pins and names: an unseen box of the same size
// sits in the top layer, which gets first pick of the space.
const EMPTY_BOX = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
export function guard(boxes) {
  if (!ready || !map.getSource('guard')) return;
  map.getSource('guard').setData({ type: 'FeatureCollection', features: boxes.map(([lng, lat, x0, x1]) => {
    const w = Math.max(8, Math.ceil((x1 - x0) / 8) * 8), box = `box-${w}`;
    if (!map.hasImage(box)) map.addImage(box, EMPTY_BOX(w, 22));
    return { type: 'Feature', properties: { box, at: [(x0 + x1) / 2, 0] }, geometry: { type: 'Point', coordinates: [lng, lat] } };
  }) });
}

// A tap on the map answers at once with a ring; the stop itself waits a moment,
// in case this is the first half of a double-click to zoom.
let tapped = 0;
export function onTap(fn) {
  map.on('click', e => {
    clearTimeout(tapped);
    if (filming || e.originalEvent.detail > 1) return;
    const ring = document.createElement('i'); ring.className = 'ring'; ring.style.left = `${e.point.x}px`; ring.style.top = `${e.point.y}px`;
    ring.onanimationend = () => ring.remove(); map.getCanvasContainer().append(ring);
    tapped = setTimeout(() => fn(e.lngLat.lng, e.lngLat.lat), 230);
  });
  map.on('dblclick', () => clearTimeout(tapped));
}

// Keeps the present picture up while the basemap, globe or terrain changes.
let lift = null;
export function veil() {
  if (!ready || document.body.classList.contains('exporting')) return;     // already changing: the first picture is the one to keep
  lift?.(120);
  map.redraw();
  const canvas = map.getCanvas(), up = still([canvas], map.getContainer(), { after: canvas }), mine = lift = ms => {
    if (lift === mine) lift = null;
    map.off('idle', settled); map.off('movestart', moved); clearTimeout(cap); up(ms);
  };
  const settled = () => ready && mine(360), moved = e => e.originalEvent && mine(140), cap = setTimeout(() => mine(360), 5000);
  setTimeout(() => { if (lift === mine) { map.on('idle', settled); map.on('movestart', moved); map.triggerRepaint(); } });
}

const EDIT_PITCH = { follow: 0, overview: 0, tilt: 45, chase: 45 };
export function fitTrip(instant = false) {
  const n = S.stops.length;
  if (!n || filming) return;
  const c = map.getContainer(), w = c.clientWidth, h = c.clientHeight, p = clamp(Math.min(w, h) * 0.16, 24, 110);
  const pitch = S.settings.terrain ? EDIT_PITCH[S.settings.camera] : 0;
  let cam;
  if (n === 1) cam = { center: [S.stops[0].lng, S.stops[0].lat], zoom: 8 };
  else {
    const f = fitCoords(legsNow().flatMap(l => l.coords), w, h, { l: p, r: p, t: p, b: p });
    cam = { center: f.center, zoom: clamp(f.zoom, 0.6, 11) };
  }
  cam = { ...cam, pitch, bearing: 0 };
  instant ? map.jumpTo(cam) : map.easeTo({ ...cam, duration: 800 });
}
export const focusStop = s => map.easeTo({ center: [s.lng, s.lat], zoom: Math.max(map.getZoom(), 6.5), duration: 700 });

/* ---- driving frames ---- */
export function setTrail(coords) {
  trailData = line(coords);
  map.getSource('trail')?.setData(trailData);
}
let lastReveal = -1, lastAccent = '';
export function setReveal(p, force) {
  const v = clamp(p, 0.00001, 1);
  if (!force && v === lastReveal && lastAccent === S.settings.accent) return;
  lastReveal = v; lastAccent = S.settings.accent;
  const cut = c => ['step', ['line-progress'], c, v, v >= 1 ? c : 'rgba(0,0,0,0)'], light = !DARK_STYLES.has(S.settings.style);
  for (const id of TRAIL) if (map.getLayer(id)) map.setPaintProperty(id, 'line-gradient', cut(light && id === 'trail-casing' ? '#ffffff' : S.settings.accent), { validate: false });
}
export function setLit(list) {
  if (!ready || !map.getSource('countries')) return;
  for (const [id, k] of list) map.setFeatureState({ source: 'countries', id }, { k });
}
export const setCam = c => map.jumpTo({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing, elevation: c.elevation || 0 });
export const project = (lng, lat) => { const p = map.project([lng, lat]); return [p.x, p.y]; };

// far side of the globe: still projects to the screen, but must not be drawn
export function occluded(lng, lat) {
  if (!S.settings.globe) return false;
  try { return map.transform.isLocationOccluded(new gl.LngLat(wrapLng(lng), lat)); } catch { return false; }
}

// Satellite pictures change character between zoom levels, so a tilted view
// keeps to as few of them as it can. Everything else gets coarser with distance.
const evenImagery = () => { if (map.getSource('imagery')) map.setSourceTileLodParams(1.6, 5, 'imagery'); };

// Imagery for export at `ratio` output pixels per stage pixel: just enough tiles
// for the output size, up to one level deeper than the preview uses.
let ratio = 1;
export function setDetail(r = 1) {
  ratio = r;
  if (S.settings.style !== 'satellite' || !map.getLayer('imagery')) return;
  const next = map.getStyle().layers[map.getStyle().layers.findIndex(l => l.id === 'imagery') + 1]?.id;
  const def = map.getStyle().layers.find(l => l.id === 'imagery');
  map.removeLayer('imagery'); map.removeSource('imagery');
  map.addSource('imagery', imagery(clamp(Math.round(256 / ratio), 128, 256)));
  map.addLayer(def, next); evenImagery();
}

/* ---- film time ----
   While exporting, the map's clock follows the film, so name fades last as long
   on screen as they do live. It has to keep moving forward: the map skips
   laying out names while it believes the last layout is newer than now. */
let epoch = 0;
export function startClock() { epoch = performance.now(); gl.setNow(epoch); }
export const setClock = ms => gl.setNow(epoch + 1000 + ms);
export function stopClock() {
  gl.restoreNow();
  // the film may have run ahead of real time; re-stacking a layer forces a
  // fresh layout instead of waiting for the clock to catch up
  if (map.getLayer('trail-core')) map.moveLayer('trail-core', nameLayer());
}

// Paint synchronously until every tile in view is in (or `cap` ms pass).
// Works in background tabs, where animation frames never fire.
export async function settle(cap, onFrame) {
  const t0 = performance.now();
  for (let wait = 4; ; wait = Math.min(wait * 1.5, 24)) {
    map.redraw();
    if (map.areTilesLoaded() && map.isSourceLoaded('trail')) { map.redraw(); onFrame?.(); return true; }
    if (performance.now() - t0 > cap) { onFrame?.(); return false; }
    await nap(wait);
  }
}

/* ---- prefetch ---- */
// Warm the HTTP cache with the tiles a camera will need, so playback never
// waits on the network. Returns when the batch is in or `cap` ms have passed.
const fetched = new Set();
let templates = null;
async function tileSources() {
  if (templates?.style === S.settings.style && templates.terrain === S.settings.terrain && templates.ratio === ratio) return templates.list;
  const list = [];
  for (const [id, def] of Object.entries(map.getStyle().sources)) {
    if (!['raster', 'vector', 'raster-dem'].includes(def.type)) continue;
    const s = map.getSource(id);
    const tiles = s?.tiles || def.tiles;
    if (tiles?.length) list.push({ urls: tiles, size: def.tileSize || 512, max: s?.maxzoom ?? def.maxzoom ?? 14, round: def.type !== 'vector' && id !== 'ground', id });
  }
  templates = { ratio, style: S.settings.style, terrain: S.settings.terrain, list };
  return list;
}
export async function prefetch(cams, cap = 2500) {
  const sources = await tileSources(), urls = [];
  // ask the map itself what each camera sees, then put it back where it was
  const c = map.getCenter(), here = { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.getCenterElevation() };
  for (const cam of cams) {
    setCam(cam);
    for (const src of sources) for (const { canonical: { x, y, z } } of map.coveringTiles({ tileSize: src.size, minzoom: 0, maxzoom: src.max, roundZoom: src.round, calculateTileZoom: map.getSource(src.id)?.calculateTileZoom })) {
      const url = src.urls[(x + y) % src.urls.length].replace('{z}', z).replace('{x}', x).replace('{y}', y);
      if (!fetched.has(url)) { fetched.add(url); urls.push(url); }
    }
  }
  setCam(here);
  if (!urls.length) return;
  let next = 0;
  const work = async () => { while (next < urls.length) { const u = urls[next++]; try { await (await fetch(u, { priority: 'low' })).arrayBuffer(); } catch { fetched.delete(u); } } };
  await Promise.race([Promise.all(Array.from({ length: 16 }, work)), nap(cap)]);
}

/* ---- elevation of each stop, so terrain flights keep a steady camera ---- */
const elevMemo = new Map();
export async function elevationAt(lng, lat) {
  const z = 9, n = 2 ** z, fx = mercX(wrapLng(lng)) * n, fy = mercY(lat) * n, x = Math.floor(fx), y = Math.floor(fy), key = `${fx.toFixed(3)},${fy.toFixed(3)}`;
  if (elevMemo.has(key)) return elevMemo.get(key);
  try {
    const r = await fetch(dem().tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(5000) });
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    c.drawImage(bmp, -Math.floor((fx - x) * 256), -Math.floor((fy - y) * 256));
    const [R, G, B] = c.getImageData(0, 0, 1, 1).data, v = Math.max(0, R * 256 + G + B / 256 - 32768);
    elevMemo.set(key, v);
    return v;
  } catch { return 0; }
}
