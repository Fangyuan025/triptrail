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

export async function suggest(q, near, signal) {
  const bias = near ? `&lat=${near[1].toFixed(2)}&lon=${near[0].toFixed(2)}&zoom=4&location_bias_scale=0.1` : '';
  const r = await fetch(`https://photon.komoot.io/api/?limit=7&lang=en&q=${encodeURIComponent(q)}${bias}`, { signal });
  if (!r.ok) throw new Error(`suggest ${r.status}`);
  const seen = new Set();
  return (await r.json()).features.filter(f => f.properties.name).map(({ properties: p, geometry: g }) => ({
    name: p.name, sub: [p.city, p.state, p.country].filter((x, i, a) => x && x !== p.name && a.indexOf(x) === i).join(', '), lng: g.coordinates[0], lat: g.coordinates[1],
  })).filter(p => { const k = p.name + p.sub; if (seen.has(k)) return false; seen.add(k); return true; });
}

export const reverse = (lng, lat, zoom = 10) => polite(async () => {
  const r = await fetch(`${NOMINATIM}reverse?format=jsonv2&zoom=${zoom}&accept-language=en&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`, { signal: AbortSignal.timeout(12_000) });
  const j = await r.json(), a = j.address || {};
  return a.city || a.town || a.village || a.municipality || a.island || j.name || a.county || a.state || a.country || null;
});
