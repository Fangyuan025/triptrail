// Finding places: autocomplete (Photon), full search and reverse lookup
// (Nominatim, kept to its one-request-per-second policy).
import { sleep } from './util.js';

let lastCall = 0, queue = Promise.resolve();
const polite = fn => (queue = queue.catch(() => {}).then(async () => {
  await sleep(Math.max(0, lastCall + 1050 - Date.now()));
  lastCall = Date.now();
  return fn();
}));
const NOMINATIM = 'https://nominatim.openstreetmap.org/';

const fromNominatim = r => {
  const parts = r.display_name.split(',').map(x => x.trim());
  return { name: r.name || parts[0], sub: parts.slice(1).filter((p, i, a) => a.indexOf(p) === i && !/^\d/.test(p)).slice(-3).join(', '), lat: +r.lat, lng: +r.lon };
};
export const searchFull = (q, limit = 6) => polite(async () => {
  const r = await fetch(`${NOMINATIM}search?format=jsonv2&limit=${limit}&accept-language=en&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`search ${r.status}`);
  return (await r.json()).map(fromNominatim);
});

// Photon ranks by spelling alone, so "flor" would offer a hamlet called Flower
// before Florence. Bigger places move up; its own order breaks the ties.
const WEIGHT = { city: 0, country: 0, state: 1, region: 1, island: 1, town: 1, attraction: 1.2, museum: 1.4, aerodrome: 1.4, national_park: 1.2, peak: 1.6, village: 2, county: 2, archipelago: 1 };
export const rankPlaces = features => features.map((f, i) => {
  const p = f.properties, w = WEIGHT[p.osm_value] ?? WEIGHT[p.type] ?? (p.osm_key === 'place' ? 3 : p.osm_key === 'highway' ? 5 : 2.6);
  return [w + i * 0.32, f];
}).sort((a, b) => a[0] - b[0]).map(x => x[1]);

const recent = new Map();
export async function suggest(q, near, signal) {
  const key = q.toLowerCase(), old = recent.get(key);
  if (old) return old;
  const bias = near ? `&lat=${near[1].toFixed(2)}&lon=${near[0].toFixed(2)}&zoom=4&location_bias_scale=0.1` : '';
  const r = await fetch(`https://photon.komoot.io/api/?limit=12&lang=en&q=${encodeURIComponent(q)}${bias}`, { signal });
  if (!r.ok) throw new Error(`suggest ${r.status}`);
  const seen = new Set();
  const found = rankPlaces((await r.json()).features.filter(f => f.properties.name)).map(({ properties: p, geometry: g }) => ({
    name: p.name, sub: [p.city, p.state, p.country].filter((x, i, a) => x && x !== p.name && a.indexOf(x) === i).join(', '), lng: g.coordinates[0], lat: g.coordinates[1],
  })).filter(p => { const k = p.name + p.sub; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 7);
  recent.set(key, found);
  return found;
}

export const reverse = (lng, lat, zoom = 10) => polite(async () => {
  const r = await fetch(`${NOMINATIM}reverse?format=jsonv2&zoom=${zoom}&accept-language=en&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`, { signal: AbortSignal.timeout(12_000) });
  const j = await r.json(), a = j.address || {};
  return a.city || a.town || a.village || a.municipality || a.island || j.name || a.county || a.state || a.country || null;
});
