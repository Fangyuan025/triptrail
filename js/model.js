// The trip model: transport modes, settings, and the validation every trip
// goes through on its way in (files, share links and saved data are all
// treated as untrusted).
import { clamp, uid } from './util.js';
import { wrapLng } from './geo.js';

/* `route` picks how a leg is traced when real routes are on: 'air' flies a
   great circle, 'sea' follows shipping lanes, the rest name an OSRM profile.
   Rail corridors track roads closely, so trains use the car profile. */
export const MODES = {
  plane:      { route: 'air', bend: 0.18, directional: true },
  car:        { route: 'car',  maxKm: 1800, bend: 0.07 },
  train:      { route: 'car',  maxKm: 3000, bend: 0.05 },
  bus:        { route: 'car',  maxKm: 1800, bend: 0.07 },
  boat:       { route: 'sea', bend: 0.14 },
  bike:       { route: 'bike', maxKm: 900,  bend: 0.05 },
  walk:       { route: 'foot', maxKm: 400,  bend: 0.04 },
  camper:     { route: 'car',  maxKm: 1800, bend: 0.07 },
  motorcycle: { route: 'car',  maxKm: 1800, bend: 0.07 },
  tuktuk:     { route: 'car',  maxKm: 600,  bend: 0.07 },
};
export const MODE_ALIASES = {
  flight: 'plane', fly: 'plane', flying: 'plane', airplane: 'plane', air: 'plane', 飞机: 'plane', 航班: 'plane', 飞: 'plane',
  drive: 'car', driving: 'car', taxi: 'car', 汽车: 'car', 自驾: 'car', 开车: 'car', 打车: 'car',
  rail: 'train', railway: 'train', 火车: 'train', 高铁: 'train', 动车: 'train', 新干线: 'train', 列车: 'train',
  coach: 'bus', 巴士: 'bus', 大巴: 'bus', 公交: 'bus', 客车: 'bus',
  ferry: 'boat', ship: 'boat', cruise: 'boat', sea: 'boat', 船: 'boat', 轮船: 'boat', 轮渡: 'boat', 渡轮: 'boat', 邮轮: 'boat',
  bicycle: 'bike', cycle: 'bike', cycling: 'bike', 单车: 'bike', 自行车: 'bike', 骑行: 'bike', 骑车: 'bike',
  walking: 'walk', hike: 'walk', hiking: 'walk', foot: 'walk', 步行: 'walk', 徒步: 'walk', 走路: 'walk',
  campervan: 'camper', rv: 'camper', motorhome: 'camper', 房车: 'camper',
  motorbike: 'motorcycle', moto: 'motorcycle', 摩托: 'motorcycle', 摩托车: 'motorcycle',
  'tuk-tuk': 'tuktuk', rickshaw: 'tuktuk', 嘟嘟车: 'tuktuk',
};
export const toMode = v => {
  const k = String(v ?? '').trim().toLowerCase();
  return Object.hasOwn(MODES, k) ? k : Object.hasOwn(MODE_ALIASES, k) ? MODE_ALIASES[k] : null;
};

export const STYLE_IDS = ['satellite', 'paper', 'midnight', 'sage', 'terracotta', 'lagoon', 'voyager', 'liberty', 'positron', 'fiord', 'eclipse', 'dark'];
// v1 trips stored the style URL itself
const LEGACY_STYLE = [[/voyager/, 'voyager'], [/dark-matter/, 'dark'], [/eclipse/, 'eclipse'], [/liberty/, 'liberty'], [/fiord/, 'fiord'], [/positron/, 'positron']];

export const ASPECTS = { '16:9': [1152, 648], '9:16': [540, 960], '1:1': [720, 720], '4:5': [648, 810] };
export const DEFAULTS = Object.freeze({
  title: '', subtitle: '', watermark: '',
  style: 'satellite', accent: '#ff5a3c', typeface: 'modern',
  globe: false, terrain: false, roads: true, mapLabels: true,
  camera: 'follow', pace: 1,
  labels: true, glow: true, counter: false, countries: true, stats: true, units: 'km',
  aspect: '16:9', res: 1080, fps: 30, format: 'mp4',
  music: 'none', volume: 0.8,
});
const ENUMS = {
  style: STYLE_IDS, typeface: ['modern', 'editorial', 'expedition'], camera: ['follow', 'tilt', 'chase', 'overview'], units: ['km', 'mi'],
  aspect: Object.keys(ASPECTS), res: [720, 1080, 2160], fps: [30, 60], format: ['mp4', 'webm'], music: ['none', 'drift', 'golden', 'night', 'summit', 'file'],
};

export function normalizeSettings(src, base = DEFAULTS) {
  const out = { ...base };
  if (!src || typeof src !== 'object') return out;
  for (const k of Object.keys(DEFAULTS)) if (Object.hasOwn(src, k) && typeof src[k] === typeof DEFAULTS[k]) out[k] = src[k];
  // fields that changed shape since v1
  if (typeof src.style === 'string' && !STYLE_IDS.includes(src.style)) out.style = (LEGACY_STYLE.find(([re]) => re.test(src.style)) || [0, base.style])[1];
  if (src.pitch === true && !src.camera) out.camera = 'tilt';
  if (src.quality === 2 && !src.fps) out.fps = 60;
  for (const [k, allowed] of Object.entries(ENUMS)) if (!allowed.includes(out[k])) out[k] = base[k];
  if (!/^#[0-9a-f]{6}$/i.test(out.accent)) out.accent = base.accent;
  out.pace = clamp(out.pace, 0.4, 2.2) || 1;
  out.volume = Number.isFinite(out.volume) ? clamp(out.volume, 0, 1) : base.volume;
  for (const k of ['title', 'subtitle', 'watermark']) out[k] = out[k].slice(0, 120);
  return out;
}

export const NOTE_MAX = 500, PHOTO_MAX = 8, STOP_MAX = 200;
export const makeStop = p => ({ id: uid(), name: '', lng: 0, lat: 0, mode: 'plane', note: '', date: '', photos: [], ...p });

// One raw stop to a clean one, or null when it has no usable position.
export function normalizeStop(p, fallbackMode = 'plane') {
  const lng = Number(p?.lng), lat = Number(p?.lat);
  if (p?.lng == null || p?.lat == null || !Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 540) return null;
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  return makeStop({
    lng: wrapLng(lng), lat: clamp(lat, -85, 85),
    name: str(p.name, 120) || `${lat.toFixed(3)}, ${wrapLng(lng).toFixed(3)}`,
    mode: toMode(p.mode) || fallbackMode, note: str(p.note, NOTE_MAX), date: str(p.date, 40),
  });
}

/* ---- the trip as GeoJSON: one Point per stop, settings in a `triptrail` member ---- */
const r6 = v => Math.round(v * 1e6) / 1e6;
export function toGeoJSON(stops, settings, photoUrls = new Map()) {
  return {
    type: 'FeatureCollection', name: settings.title,
    triptrail: { version: 2, settings: { ...settings, music: settings.music === 'file' ? 'none' : settings.music } },
    features: stops.map(s => {
      const properties = { name: s.name, mode: s.mode };
      if (s.note.trim()) properties.note = s.note;
      if (s.date.trim()) properties.date = s.date;
      const photos = photoUrls.get(s.id);
      if (photos?.length) properties.photos = photos;
      return { type: 'Feature', properties, geometry: { type: 'Point', coordinates: [r6(s.lng), r6(s.lat)] } };
    }),
  };
}

// Only inline raster images are accepted: a remote URL would make the page
// fetch from an arbitrary host.
const SAFE_PHOTO = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

// → { points: [stop + rawPhotos], settings|null }
export function fromGeoJSON(text) {
  const j = JSON.parse(text);
  const feats = j?.type === 'FeatureCollection' && Array.isArray(j.features) ? j.features : [j];
  const meta = j && typeof j.triptrail === 'object' ? j.triptrail : null;
  const points = [], track = [];
  for (const f of feats) {
    const g = f?.geometry || f, p = f?.properties || {};
    if (!g || !Array.isArray(g.coordinates)) continue;
    const base = { name: String(p.name || p.title || ''), mode: p.mode || p.transport, note: p.note ?? p.description, date: p.date };
    const add = (c, extra) => {
      const s = normalizeStop({ lng: c?.[0], lat: c?.[1], ...extra }, meta ? 'plane' : 'car');
      if (s) { s.rawPhotos = []; points.push(s); }
      return s;
    };
    if (g.type === 'Point') {
      const s = add(g.coordinates, base);
      if (s) s.rawPhotos = [...(Array.isArray(p.photos) ? p.photos : []), p.photo].filter(u => typeof u === 'string' && SAFE_PHOTO.test(u)).slice(0, PHOTO_MAX);
    } else if (g.type === 'MultiPoint') g.coordinates.forEach(c => add(c, base));
    else if (g.type === 'LineString') track.push(...g.coordinates);
  }
  // a file that is only a track becomes stops sampled along it
  if (!points.length) for (const c of sample(track, 24)) { const s = normalizeStop({ lng: c?.[0], lat: c?.[1] }, 'car'); if (s) { s.rawPhotos = []; points.push(s); } }
  return { points: points.slice(0, STOP_MAX), settings: meta ? normalizeSettings(meta.settings) : null };
}

export function sample(list, max) {
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.round(i * (list.length - 1) / (max - 1))]);
}

/* ---- share links: the trip packed into the URL hash ---- */
export function toCompact(stops, settings) {
  const diff = {};
  for (const k of Object.keys(DEFAULTS)) if (settings[k] !== DEFAULTS[k]) diff[k] = settings[k];
  if (diff.music === 'file') delete diff.music;
  const r5 = v => Math.round(v * 1e5) / 1e5;
  return { v: 2, s: diff, p: stops.map(s => {
    const row = [r5(s.lng), r5(s.lat), s.name, s.mode, s.note, s.date];
    while (row.length > 4 && !row[row.length - 1]) row.pop();
    return row;
  }) };
}
export function fromCompact(j) {
  if (!j || !Array.isArray(j.p)) throw new Error('not a trip');
  const points = j.p.slice(0, STOP_MAX).map(r => Array.isArray(r) ? normalizeStop({ lng: r[0], lat: r[1], name: r[2], mode: r[3], note: r[4], date: r[5] }) : null).filter(Boolean);
  if (!points.length) throw new Error('empty trip');
  return { points, settings: normalizeSettings(j.s) };
}
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
export async function encodeShare(obj) {
  const z = await pipe(new TextEncoder().encode(JSON.stringify(obj)), new CompressionStream('deflate-raw'));
  let s = '';
  for (const b of z) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function decodeShare(str) {
  if (!/^[\w-]{4,200000}$/.test(str)) throw new Error('bad link');
  const raw = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = await pipe(Uint8Array.from(raw, c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/* ---- plain-language trips ---- */
const aliasKeys = [...Object.keys(MODE_ALIASES), ...Object.keys(MODES)].sort((a, b) => b.length - a.length);
const cjkAlias = aliasKeys.filter(k => /[\u4e00-\u9fff]/.test(k)).join('|');
const CJK_BY = new RegExp(`(?:坐|乘坐|乘|搭乘|搭)?\\s*(${cjkAlias})`);

// "Lisbon to Madrid by train, then Barcelona by car" or "东京坐新干线到京都"
// → [{ place, mode }]. English modes follow their place; Chinese ones come
// before the destination, so they carry over to the next place.
export function parseTrip(raw) {
  const parts = String(raw).split(/[\n,;，、；。]|→|->|—>|\b(?:and\s+)?then\b|\bto\b|再到|然后|接着|最后|到达|到|去|至/i).map(s => s.trim()).filter(Boolean);
  const out = [];
  let carry = null;
  for (let part of parts) {
    let mode = null, next = null;
    const en = part.match(/\b(?:by|on|via)\s+(?:an?\s+|the\s+)?([a-z-]+)\b\.?/i);
    if (en && toMode(en[1])) { mode = toMode(en[1]); part = part.replace(en[0], ''); }
    const zh = part.match(CJK_BY);
    if (zh) { next = toMode(zh[1]); part = part.replace(zh[0], ''); }
    const place = part.replace(/^(?:from|and|从|由)\s*/i, '').replace(/\s{2,}/g, ' ').trim();
    if (!place) { if (next) carry = next; continue; }
    out.push({ place, mode: mode || carry });
    carry = next;
  }
  return out;
}
