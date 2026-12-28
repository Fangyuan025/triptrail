// Which country each stop is in, offline: Natural Earth 50m polygons
// (world-atlas TopoJSON), loaded once on demand.
import { haversine, pointInRings } from './geo.js';

// ISO 3166-1 numeric → alpha-2, so the browser supplies current country names
const ISO = '004AF008AL010AQ012DZ016AS020AD024AO028AG031AZ032AR036AU040AT044BS048BH050BD051AM052BB056BE060BM064BT068BO070BA072BW074BV076BR084BZ086IO090SB092VG096BN100BG104MM108BI112BY116KH120CM124CA132CV136KY140CF144LK148TD152CL156CN158TW162CX166CC170CO174KM175YT178CG180CD184CK188CR191HR192CU196CY203CZ204BJ208DK212DM214DO218EC222SV226GQ231ET232ER233EE234FO238FK239GS242FJ246FI248AX250FR254GF258PF260TF262DJ266GA268GE270GM275PS276DE288GH292GI296KI300GR304GL308GD312GP316GU320GT324GN328GY332HT334HM336VA340HN344HK348HU352IS356IN360ID364IR368IQ372IE376IL380IT384CI388JM392JP398KZ400JO404KE408KP410KR414KW417KG418LA422LB426LS428LV430LR434LY438LI440LT442LU446MO450MG454MW458MY462MV466ML470MT474MQ478MR480MU484MX492MC496MN498MD499ME500MS504MA508MZ512OM516NA520NR524NP528NL531CW533AW534SX535BQ540NC548VU554NZ558NI562NE566NG570NU574NF578NO580MP581UM583FM584MH585PW586PK591PA598PG600PY604PE608PH612PN616PL620PT624GW626TL630PR634QA638RE642RO643RU646RW652BL654SH659KN660AI662LC663MF666PM670VC674SM678ST682SA686SN688RS690SC694SL702SG703SK704VN705SI706SO710ZA716ZW724ES728SS729SD732EH740SR744SJ748SZ752SE756CH760SY762TJ764TH768TG772TK776TO780TT784AE788TN792TR795TM796TC798TV800UG804UA807MK818EG826GB831GG832JE833IM834TZ840US850VI854BF858UY860UZ862VE876WF882WS887YE894ZM';
const alpha2 = n => { for (let i = 0; i < ISO.length; i += 5) if (ISO.startsWith(n, i)) return ISO.slice(i + 3, i + 5); return null; };
let namer = null;
export function countryName(c) {
  if (!c) return '';
  try { return (c.a2 && (namer ||= new Intl.DisplayNames(['en'], { type: 'region' })).of(c.a2)) || c.name; } catch { return c.name; }
}

let list = null, loading = null;
export const countriesReady = () => !!list;

export function decodeTopo(topo, name = 'countries') {
  const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
  const arcs = topo.arcs.map(arc => { let x = 0, y = 0; return arc.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]); });
  const ring = ids => ids.flatMap((i, n) => { const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]; return n ? a.slice(1) : a; });
  return topo.objects[name].geometries.map((g, i) => {
    const polys = (g.type === 'Polygon' ? [g.arcs] : g.arcs || []).map(p => p.map(ring));
    let box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of polys) for (const [x, y] of p[0]) box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    return { id: i + 1, a2: g.id ? alpha2(String(g.id).padStart(3, '0')) : null, name: g.properties?.name || '', polys, box };
  });
}

export function loadCountries() {
  return (loading ||= fetch('data/countries-50m.json').then(r => r.json()).then(j => (list = decodeTopo(j)))
    .catch(e => { loading = null; console.warn('countries:', e?.message || e); return null; }));
}

const memo = new Map();
export function countryAt(lng, lat) {
  if (!list) return null;
  const key = `${lng.toFixed(3)},${lat.toFixed(3)}`;
  if (memo.has(key)) return memo.get(key);
  const p = [lng, lat];
  const boxed = list.filter(c => lng > c.box[0] - 1.5 && lng < c.box[2] + 1.5 && lat > c.box[1] - 1 && lat < c.box[3] + 1);
  let hit = boxed.find(c => c.polys.some(poly => pointInRings(p, poly)));
  if (!hit) {
    // harbour towns fall just off the simplified coast: take the nearest shore
    let bd = 60;
    for (const c of boxed) for (const poly of c.polys) for (const v of poly[0]) {
      if (Math.abs(v[1] - lat) > 0.6) continue;
      const d = haversine(p, v);
      if (d < bd) { bd = d; hit = c; }
    }
  }
  memo.set(key, hit || null);
  return hit || null;
}

// Visited countries in order of first arrival: [{ id, name, stop, feature }]
export function visited(stops) {
  const out = [], seen = new Set();
  stops.forEach((s, i) => {
    const c = countryAt(s.lng, s.lat);
    if (!c || seen.has(c.id)) return;
    seen.add(c.id);
    out.push({ id: c.id, a2: c.a2, name: c.name, stop: i, feature: { type: 'Feature', id: c.id, properties: {}, geometry: { type: 'MultiPolygon', coordinates: c.polys } } });
  });
  return out;
}
