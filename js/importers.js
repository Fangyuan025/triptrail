// GPX / KML parsing and photo metadata. Everything runs on the device.
import { haversine } from './geo.js';
import { normalizeStop, sample } from './model.js';

const xml = text => new DOMParser().parseFromString(text, 'text/xml');
const text = (el, sel) => el.querySelector(sel)?.textContent.trim() || '';

export function parseGPX(src) {
  const doc = xml(src);
  let els = [...doc.querySelectorAll('wpt')];
  const named = els.length > 0;
  if (!els.length) els = [...doc.querySelectorAll('rtept')];
  if (!els.length) els = [...doc.querySelectorAll('trkpt')];
  return sample(els, named ? 200 : 24).map(e => normalizeStop({
    lat: parseFloat(e.getAttribute('lat')), lng: parseFloat(e.getAttribute('lon')), name: text(e, 'name'), note: text(e, 'desc'),
  }, 'car')).filter(Boolean);
}

export function parseKML(src) {
  const pts = [], track = [];
  for (const pm of xml(src).querySelectorAll('Placemark')) {
    const read = s => { const [lng, lat] = s.split(',').map(parseFloat); return { lng, lat }; };
    const point = pm.querySelector('Point > coordinates');
    if (point) pts.push({ ...read(point.textContent.trim()), name: text(pm, 'name') });
    const line = pm.querySelector('LineString > coordinates');
    if (line) track.push(...line.textContent.trim().split(/\s+/).map(read));
  }
  return (pts.length ? pts : sample(track, 24)).map(p => normalizeStop(p, 'car')).filter(Boolean);
}

/* ---- EXIF: position and capture time ----
   Scans for the TIFF header behind an "Exif\0\0" marker rather than walking
   the container, so JPEG and HEIC both work. */
export function readExif(buf) {
  const u8 = new Uint8Array(buf);
  let base = -1;
  for (let i = 0; i < u8.length - 14; i++) {
    if (u8[i] === 0x45 && u8[i + 1] === 0x78 && u8[i + 2] === 0x69 && u8[i + 3] === 0x66 && u8[i + 4] === 0 && u8[i + 5] === 0) {
      const a = u8[i + 6], b = u8[i + 7];
      if ((a === 0x49 && b === 0x49) || (a === 0x4d && b === 0x4d)) { base = i + 6; break; }
    }
  }
  if (base < 0) return null;
  const dv = new DataView(buf, base), le = u8[base] === 0x49;
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8];
  const ifd = off => {
    const tags = new Map();
    if (!off || off + 2 > dv.byteLength) return tags;
    const n = u16(off);
    for (let i = 0; i < n && off + 14 + i * 12 <= dv.byteLength; i++) {
      const e = off + 2 + i * 12, type = u16(e + 2), count = u32(e + 4);
      const at = (SIZE[type] || 1) * count > 4 ? u32(e + 8) : e + 8;
      tags.set(u16(e), { type, count, at });
    }
    return tags;
  };
  const ascii = tag => { let s = ''; for (let i = 0; tag && i < tag.count; i++) { const c = dv.getUint8(tag.at + i); if (c) s += String.fromCharCode(c); } return s.trim(); };
  const degrees = tag => {
    if (!tag || tag.count < 3) return NaN;
    const r = i => { const d = u32(tag.at + i * 8 + 4); return d ? u32(tag.at + i * 8) / d : 0; };
    return r(0) + r(1) / 60 + r(2) / 3600;
  };
  try {
    const root = ifd(u32(4)), exif = ifd(root.has(0x8769) ? u32(root.get(0x8769).at) : 0), gps = ifd(root.has(0x8825) ? u32(root.get(0x8825).at) : 0);
    let lat = degrees(gps.get(2)), lng = degrees(gps.get(4));
    if (/S/i.test(ascii(gps.get(1)))) lat = -lat;
    if (/W/i.test(ascii(gps.get(3)))) lng = -lng;
    const m = (ascii(exif.get(0x9003)) || ascii(root.get(0x0132))).match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
    const time = m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
    const located = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    return { lat: located ? lat : null, lng: located ? lng : null, time };
  } catch { return null; }
}

// Group located photos into stops: in time order, a photo within `radiusKm`
// of the running centre stays, a farther one starts the next stop.
export function clusterPhotos(items, radiusKm = 30) {
  const sorted = items.filter(p => p.lat != null).sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || 0);
  const out = [];
  for (const p of sorted) {
    const c = out[out.length - 1];
    if (c && haversine([c.lng, c.lat], [p.lng, p.lat]) < radiusKm) {
      c.items.push(p);
      const n = c.items.length;
      c.lat += (p.lat - c.lat) / n; c.lng += (p.lng - c.lng) / n;
    } else out.push({ lat: p.lat, lng: p.lng, time: p.time, items: [p] });
  }
  return out;
}
