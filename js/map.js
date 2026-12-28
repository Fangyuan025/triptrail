// Owns the MapLibre instance: basemap, trip layers, edit-mode pins, and the
// small set of calls the player and exporter need to drive a frame.
import { S, change, emit } from './store.js';
import { DARK_STYLES, SKY, dem, imagery, spaceOf, styleSpec } from './styles.js';
import { fitCoords, haversine, mercX, mercY, wrapLng } from './geo.js';
import { clamp, nap } from './util.js';
import { legsNow } from './routing.js';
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
  map.once('load', () => { applyStyle(); if (innerWidth <= 820) document.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'); });
  map.on('move', placePinNames);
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
  const layers = map.getStyle().layers.filter(l => !l.source || !['countries', 'plan', 'trail'].includes(l.source));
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
  src('trail', { type: 'geojson', data: trailData, lineMetrics: true, tolerance: 0.2 });
  add({ id: 'country-fill', type: 'fill', source: 'countries', paint: { 'fill-opacity': 0 } });
  add({ id: 'country-line', type: 'line', source: 'countries', layout: round, paint: { 'line-color': '#fff', 'line-width': 1.3, 'line-opacity': 0 } });
  add({ id: 'plan-casing', type: 'line', source: 'plan', layout: round, paint: { 'line-color': 'rgba(0,0,0,.35)', 'line-width': 5 } });
  add({ id: 'plan', type: 'line', source: 'plan', layout: round, paint: { 'line-width': 2.6, 'line-opacity': ['case', ['get', 'soft'], 0.5, 1] } });
  add({ id: 'trail-glow', type: 'line', source: 'trail', layout: round, paint: { 'line-width': 16, 'line-opacity': 0.34, 'line-blur': 9 } });
  add({ id: 'trail-casing', type: 'line', source: 'trail', layout: round, paint: { 'line-width': 7, 'line-opacity': 0.42, 'line-blur': 1 } });
  add({ id: 'trail-core', type: 'line', source: 'trail', layout: round, paint: { 'line-width': 4 } });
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
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && !hiddenByStyle.has(l.id)) map.setLayoutProperty(l.id, 'visibility', s.mapLabels ? 'visible' : 'none');
  setMode(filming);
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
  if (!film) lightAll();
}

/* ---- edit mode ---- */
let pins = [], pinKey = '', litIds = [];
export function refreshTrip() {
  if (!ready || !map.getSource('plan')) return;
  const legs = legsNow();
  map.getSource('plan').setData({ type: 'FeatureCollection', features: legs.map(l => line(l.coords, { soft: l.pending || l.failed })) });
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

function drawPins() {
  // rebuilt only when a stop really changed, so a pin being dragged survives
  // routes arriving in the background
  const key = S.stops.map(s => `${s.id}@${s.lng},${s.lat}`).join('|');
  if (key === pinKey) { pins.forEach((p, i) => { p.getElement().lastChild.textContent = pinName(S.stops[i]); }); return placePinNames(); }
  pinKey = key;
  pins.forEach(p => p.remove());
  const seen = new Map();
  pins = S.stops.map((s, i) => {
    const el = document.createElement('div');
    el.className = 'pin'; el.dataset.id = s.id;
    const spot = `${s.lng.toFixed(3)},${s.lat.toFixed(3)}`, twin = seen.get(spot);
    if (twin) { twin.firstChild.textContent += ` · ${i + 1}`; el.style.display = 'none'; } else seen.set(spot, el);
    el.innerHTML = `<b>${i + 1}</b><span></span>`; el.lastChild.textContent = pinName(s);
    const m = new gl.Marker({ element: el, draggable: true, opacityWhenCovered: '0' }).setLngLat([s.lng, s.lat]).addTo(map);
    el.addEventListener('click', e => { e.stopPropagation(); emit('pin', s.id); });
    m.on('dragend', () => {
      const to = m.getLngLat(), far = haversine([s.lng, s.lat], [to.lng, to.lat]) > 15;
      change(() => { const st = S.stops.find(x => x.id === s.id); st.lng = wrapLng(to.lng); st.lat = clamp(to.lat, -85, 85); });
      if (far && s.auto) emit('moved', s.id);
    });
    return m;
  });
  placePinNames();
}
const pinName = s => s.name.split(',')[0].trim();
// each name goes right of its pin, else left, else stays hidden until there is room
function placePinNames() {
  if (filming) return;
  const shown = pins.filter(p => p.getElement().style.display !== 'none').map(p => {
    const el = p.getElement(), { x, y } = map.project(p.getLngLat());
    return { el, x, y, r: el.offsetWidth / 2, w: el.lastChild.offsetWidth };
  });
  const taken = shown.map(p => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]);
  const free = b => !taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
  for (const p of shown) {
    const right = [p.x + p.r + 2, p.y - 9, p.x + p.r + 8 + p.w, p.y + 9], left = [p.x - p.r - 8 - p.w, p.y - 9, p.x - p.r - 2, p.y + 9];
    const side = free(right) ? 'right' : free(left) ? 'left' : '';
    p.el.dataset.side = side;
    if (side) taken.push(side === 'right' ? right : left);
  }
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
