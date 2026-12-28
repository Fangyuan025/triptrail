// How a leg is traced: OSRM for ground, a Dijkstra search over real shipping
// lanes for boats, great circles for flights. Traced routes are cached in
// memory and IndexedDB, so a trip is only ever routed once.
import { MODES } from './model.js';
import { arcLine, greatCircle, haversine, leaveLane, pathKm, shortestDelta, simplify, soften, unwrap, wrapLng } from './geo.js';
import { getRoute, putRoute } from './db.js';
import { S, emit } from './store.js';

const PROFILES = {
  car: ['https://router.project-osrm.org/route/v1/driving/', 'https://routing.openstreetmap.de/routed-car/route/v1/driving/'],
  bike: ['https://routing.openstreetmap.de/routed-bike/route/v1/driving/'],
  foot: ['https://routing.openstreetmap.de/routed-foot/route/v1/driving/'],
};

async function osrm(profile, a, b) {
  const p = c => `${wrapLng(c[0]).toFixed(5)},${c[1].toFixed(5)}`;
  let err;
  for (const base of PROFILES[profile]) {
    try {
      const r = await fetch(`${base}${p(a)};${p(b)}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(14_000) });
      const j = await r.json();
      if (j.code === 'Ok' && j.routes?.[0]) return j.routes[0].geometry.coordinates;
      if (j.code === 'NoRoute' || j.code === 'NoSegment') return null;     // a real answer: no road exists
      err = new Error(j.code);
    } catch (e) { err = e; }
  }
  throw err;
}

/* ---- shipping lanes (Eurostat SeaRoute marine network) ---- */
let sea = null;
const loadSea = () => (sea ||= fetch('data/marnet.json').then(r => r.json()).then(buildSeaGraph).catch(e => { sea = null; throw e; }));

export function buildSeaGraph(geojson) {
  const nodes = new Map();
  // merge ±180 so lanes connect across the antimeridian
  const norm = l => { const x = wrapLng(l); return x === 180 ? -180 : x; };
  const add = c => {
    const k = `${norm(c[0]).toFixed(3)},${c[1].toFixed(3)}`;
    if (!nodes.has(k)) nodes.set(k, { at: [norm(c[0]), c[1]], adj: [] });
    return k;
  };
  for (const { geometry: g } of geojson.features) {
    for (const ln of g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) {
      for (let i = 1; i < ln.length; i++) {
        const a = add(ln[i - 1]), b = add(ln[i]);
        if (a === b) continue;
        const w = haversine(ln[i - 1], ln[i]);
        nodes.get(a).adj.push([b, w]); nodes.get(b).adj.push([a, w]);
      }
    }
  }
  return nodes;
}
function nearestNode(nodes, p) {
  let best = null, bd = Infinity;
  for (const [k, n] of nodes) { const d = haversine(p, n.at); if (d < bd) { bd = d; best = k; } }
  return best;
}
export function shortestPath(nodes, src, dst) {
  const dist = new Map([[src, 0]]), prev = new Map(), done = new Set(), heap = [[0, src]];
  const swap = (i, j) => { [heap[i], heap[j]] = [heap[j], heap[i]]; };
  const push = it => {
    let i = heap.push(it) - 1;
    for (let p; i > 0 && heap[p = (i - 1) >> 1][0] > heap[i][0]; i = p) swap(i, p);
  };
  const pop = () => {
    const top = heap[0], end = heap.pop();
    if (heap.length) {
      heap[0] = end;
      for (let i = 0, m = 0; ; i = m) {
        const l = 2 * i + 1, r = l + 1;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        swap(i, m);
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, k] = pop();
    if (k === dst) break;
    if (done.has(k)) continue;
    done.add(k);
    for (const [to, w] of nodes.get(k).adj) if (d + w < (dist.get(to) ?? Infinity)) { dist.set(to, d + w); prev.set(to, k); push([d + w, to]); }
  }
  if (src !== dst && !prev.has(dst)) return null;
  const path = [dst];
  while (path[path.length - 1] !== src) path.push(prev.get(path[path.length - 1]));
  return path.reverse();
}
async function seaRoute(a, b) {
  const nodes = await loadSea();
  const keys = shortestPath(nodes, nearestNode(nodes, a), nearestNode(nodes, b));
  if (!keys) return null;
  const lane = leaveLane(keys.map(k => nodes.get(k).at), b);
  return [a, ...(lane.length > 1 ? leaveLane(lane.reverse(), a).reverse() : lane), b];
}

/* ---- legs ---- */
const mem = new Map();        // key → { coords, km } | { none: true }
const keyOf = (a, b, mode) => `3|${MODES[mode].route}|${a.lng.toFixed(4)},${a.lat.toFixed(4)}|${b.lng.toFixed(4)},${b.lat.toFixed(4)}`;
const wantsRoute = (a, b, mode) => {
  const m = MODES[mode];
  return S.settings.roads && m.route !== 'air' && (m.route === 'sea' || haversine([a.lng, a.lat], [b.lng, b.lat]) < m.maxKm);
};

// the curve a leg gets until (or unless) a real route is known
export function rough(a, b, mode) {
  const far = haversine(a, b);
  if (far < 0.05) return [a, [b[0] + 1e-4, b[1]]];
  return far > 700 && (MODES[mode].route === 'air' || far > 1500) ? greatCircle(a, b, S.settings.globe ? 0 : 0.45) : arcLine(a, b, MODES[mode].bend);
}
// Every leg right now, from cache where traced and as an arc where not.
export function legsNow() {
  const out = [];
  let lng = S.stops[0]?.lng ?? 0;
  for (let i = 1; i < S.stops.length; i++) {
    const from = S.stops[i - 1], to = S.stops[i], mode = to.mode;
    const a = [lng, from.lat], b = [lng + shortestDelta(lng, to.lng), to.lat];
    const want = wantsRoute(from, to, mode), hit = want ? mem.get(keyOf(from, to, mode)) : null;
    let coords, km;
    if (hit?.coords) { coords = unwrap(hit.coords, a[0]); km = hit.km; }
    else {
      coords = rough(a, b, mode);
      km = MODES[mode].route === 'air' ? haversine(a, b) : pathKm(coords);
    }
    out.push({ i: i - 1, from, to, mode, coords, km, traced: !!hit?.coords, pending: want && !hit, failed: want && !!hit?.none });
    lng = b[0];
  }
  return out;
}

const inflight = new Map();
async function trace(from, to, mode) {
  const key = keyOf(from, to, mode);
  if (mem.has(key)) return;
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const saved = await getRoute(key);
    if (saved) { mem.set(key, saved); return; }
    const a = [from.lng, from.lat], b = [to.lng, to.lat], { route } = MODES[mode];
    try {
      const raw = route === 'sea' ? await seaRoute(a, b).then(r => r && soften(r)) : await osrm(route, a, b);
      if (raw?.length > 1) {
        const hit = { coords: simplify(unwrap(raw), 1400).map(c => [+c[0].toFixed(5), +c[1].toFixed(5)]), km: pathKm(raw) };
        mem.set(key, hit); putRoute(key, hit);
      } else mem.set(key, { none: true });
    } catch (e) {
      console.warn(`route ${from.name} → ${to.name}:`, e?.message || e);
      mem.set(key, { none: true });
      setTimeout(() => mem.delete(key), 60_000);     // network trouble: worth another try later
    }
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

// Trace whatever is missing, three at a time.
export async function traceAll(onStep) {
  const jobs = legsNow().filter(l => l.pending);
  let done = 0, next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const l = jobs[next++];
      await trace(l.from, l.to, l.mode);
      onStep?.(++done, jobs.length);
      emit('legs');
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
