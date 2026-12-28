// Pure geometry: no DOM, no map instance. Everything here is unit-tested.
import { clamp } from './util.js';

const RAD = Math.PI / 180, DEG = 180 / Math.PI;
export const EARTH_KM = 6371;

export function haversine(a, b) { // [lng,lat] -> km
  const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const wrapLng = l => (l >= -180 && l <= 180 ? l : ((l % 360) + 540) % 360 - 180);

// Shortest longitudinal delta, so routes never take the long way around the
// antimeridian (Tokyo → LA crosses the Pacific, not Eurasia).
export function shortestDelta(from, to) {
  const d = (to - from) % 360;
  return d > 180 ? d - 360 : d < -180 ? d + 360 : d;
}

// Longitudes made continuous along a polyline, optionally anchored at `lng0`.
export function unwrap(coords, lng0 = coords.length ? coords[0][0] : 0) {
  let prev = lng0;
  return coords.map(c => { prev += shortestDelta(prev, c[0]); return [prev, c[1]]; });
}

export const mercX = lng => (180 + lng) / 360;
export const mercY = lat => (180 - DEG * Math.log(Math.tan(Math.PI / 4 + clamp(lat, -85.05, 85.05) * RAD / 2))) / 360;
export const fromMerc = (x, y) => [x * 360 - 180, 2 * DEG * Math.atan(Math.exp((180 - y * 360) * RAD)) - 90];

const vec = p => {
  const la = p[1] * RAD, lo = p[0] * RAD;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
};

// spherical interpolation of a [lng,lat] pair (shortest arc, wrap-safe)
export function slerpLL(a, b, t) {
  const p0 = vec(a), p1 = vec(b);
  const th = Math.acos(clamp(p0[0] * p1[0] + p0[1] * p1[1] + p0[2] * p1[2], -1, 1));
  if (th < 1e-5) return [a[0] + shortestDelta(a[0], b[0]) * t, a[1] + (b[1] - a[1]) * t];
  const s = Math.sin(th), w0 = Math.sin((1 - t) * th) / s, w1 = Math.sin(t * th) / s;
  const x = w0 * p0[0] + w1 * p1[0], y = w0 * p0[1] + w1 * p1[1], z = w0 * p0[2] + w1 * p1[2];
  return [Math.atan2(y, x) * DEG, Math.atan2(z, Math.hypot(x, y)) * DEG];
}

// Great circle from a to b. `damp` blends toward the straight chord: pure
// geodesics on very long hops hug the pole and look wrong on a flat map, so
// Mercator uses 0.45; the globe shows the true arc.
export function greatCircle(a, b, damp = 0.45, n = 128) {
  const end = [a[0] + shortestDelta(a[0], b[0]), b[1]];
  let pts = [];
  for (let i = 0; i <= n; i++) pts.push(slerpLL(a, end, i / n));
  pts = unwrap(pts, a[0]);
  return pts.map((p, i) => {
    const t = i / n;
    return [p[0] * (1 - damp) + (a[0] + (end[0] - a[0]) * t) * damp, p[1] * (1 - damp) + (a[1] + (end[1] - a[1]) * t) * damp];
  });
}

// decorative bezier arc for short hops with no real route
export function arcLine(a, b, bend, n = 72) {
  const end = [a[0] + shortestDelta(a[0], b[0]), b[1]];
  const dx = end[0] - a[0], dy = end[1] - a[1];
  const ctrl = [(a[0] + end[0]) / 2 - dy * bend, (a[1] + end[1]) / 2 + dx * bend];
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([u * u * a[0] + 2 * u * t * ctrl[0] + t * t * end[0], u * u * a[1] + 2 * u * t * ctrl[1] + t * t * end[1]]);
  }
  return pts;
}

export function bearing(a, b) {
  const la1 = a[1] * RAD, la2 = b[1] * RAD, dl = (b[0] - a[0]) * RAD;
  return Math.atan2(Math.sin(dl) * Math.cos(la2), Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl)) * DEG;
}

export function pathKm(coords) {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1], coords[i]);
  return d;
}

// Reduce a polyline to at most `max` points while keeping its shape:
// Douglas–Peucker in Mercator space, loosening the tolerance until it fits.
// The trail is re-projected every frame, so its vertex count must stay low.
export function simplify(coords, max) {
  if (coords.length <= max) return coords;
  const pts = coords.map(c => [mercX(c[0]), mercY(c[1])]);
  let xs = Infinity, xe = -Infinity, ys = Infinity, ye = -Infinity;
  for (const [x, y] of pts) { xs = Math.min(xs, x); xe = Math.max(xe, x); ys = Math.min(ys, y); ye = Math.max(ye, y); }
  let tol = Math.max(xe - xs, ye - ys) / 6000, out = coords;
  for (let pass = 0; pass < 24; pass++, tol *= 1.7) {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop();
      const ax = pts[s][0], ay = pts[s][1], dx = pts[e][0] - ax, dy = pts[e][1] - ay, len = Math.hypot(dx, dy);
      let best = -1, bd = tol;
      for (let i = s + 1; i < e; i++) {
        const px = pts[i][0] - ax, py = pts[i][1] - ay;
        const d = len > 1e-15 ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
        if (d > bd) { bd = d; best = i; }
      }
      if (best > 0) { keep[best] = 1; stack.push([s, best], [best, e]); }
    }
    out = coords.filter((_, i) => keep[i]);
    if (out.length <= max) return out;
  }
  return out;
}

// Center and zoom that fit coords into a w×h viewport, with uneven padding
// { l, r, t, b } so the frame can keep clear of the caption strip.
export function fitCoords(coords, w, h, pad) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of coords) {
    const x = mercX(c[0]), y = mercY(c[1]);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const zoom = Math.log2(Math.min((w - pad.l - pad.r) / Math.max(x1 - x0, 1e-7), (h - pad.t - pad.b) / Math.max(y1 - y0, 1e-7)) / 512);
  const world = 512 * Math.pow(2, zoom);
  const center = fromMerc((x0 + x1) / 2 + (pad.r - pad.l) / 2 / world, (y0 + y1) / 2 + (pad.b - pad.t) / 2 / world);
  return { center, zoom, spanLng: (x1 - x0) * 360 };
}

// Round the corners of a coarse polyline (Chaikin), ends fixed.
// Where a ship leaves its lane for port: the lane is followed to its closest
// point, never past it and back. Only the last approach counts, so a lane that
// also passes on the far side of a headland is left alone.
export function leaveLane(line, port) {
  const kx = Math.cos(port[1] * Math.PI / 180), at = c => [shortestDelta(port[0], c[0]) * kx, c[1] - port[1]];
  let best = Math.hypot(...at(line.at(-1))), cut = line.length - 1, exit = line.at(-1);
  for (let i = line.length - 1; i > 0; i--) {
    const [ax, ay] = at(line[i - 1]), [bx, by] = at(line[i]), dx = bx - ax, dy = by - ay;
    const f = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * f, ay + dy * f);
    if (d > best * 1.1) break;
    if (d < best) { best = d; cut = i; exit = [line[i - 1][0] + shortestDelta(line[i - 1][0], line[i][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f]; }
  }
  return [...line.slice(0, cut), exit];
}

export function soften(coords, passes = 2) {
  let c = unwrap(coords);
  for (let n = 0; n < passes && c.length > 2; n++) {
    const out = [c[0]];
    for (let i = 0; i < c.length - 1; i++) {
      const [a, b] = [c[i], c[i + 1]], mix = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (i) out.push(mix(0.25)); if (i < c.length - 2) out.push(mix(0.75));
    }
    out.push(c[c.length - 1]); c = out;
  }
  return c;
}

/* ---- the trail: every leg joined into one polyline, addressed 0..1 ---- */
// Fractions use the same Mercator metric as MapLibre's line-progress, so the
// gradient head and the vehicle stay locked together at every latitude.
export function buildTrail(legs) {
  const maxPerLeg = clamp(Math.floor(3600 / Math.max(1, legs.length)), 90, 700);
  const coords = [], spans = [];
  let anchor = legs.length ? legs[0].coords[0][0] : 0;
  for (const leg of legs) {
    const c = unwrap(simplify(leg.coords, maxPerLeg), anchor);
    anchor = c[c.length - 1][0];
    spans.push([coords.length, coords.length + c.length - 1]);
    coords.push(...c);
  }
  const merc = coords.map(c => [mercX(c[0]), mercY(c[1])]);
  const cum = [0];
  for (let i = 1; i < merc.length; i++) cum.push(cum[i - 1] + Math.hypot(merc[i][0] - merc[i - 1][0], merc[i][1] - merc[i - 1][1]));
  const total = cum[cum.length - 1] || 1;
  const trail = { coords, merc, cum, total, legs: spans.map(([s, e]) => ({ f0: cum[s] / total, f1: cum[e] / total })) };
  trail.legs.forEach(l => { l.heading = headingTable(trail, l, 0.012, 3); l.chase = headingTable(trail, l, 0.06, 9); });
  return trail;
}

export function trailPoint(trail, frac) {
  const { cum, merc, total } = trail, d = clamp(frac, 0, 1) * total;
  let lo = 1, hi = cum.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < d) lo = mid + 1; else hi = mid; }
  const t = clamp((d - cum[lo - 1]) / (cum[lo] - cum[lo - 1] || 1), 0, 1), a = merc[lo - 1], b = merc[lo];
  return fromMerc(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
}

// Heading along a leg, sampled once and smoothed, so it is a pure function of
// position: scrubbing, previewing and exporting all see the same value.
const HEADING_N = 180;
function headingTable(trail, leg, win, sigma) {
  const span = leg.f1 - leg.f0, vx = [], vy = [];
  for (let i = 0; i <= HEADING_N; i++) {
    const u = i / HEADING_N;
    const a = trailPoint(trail, leg.f0 + span * Math.max(0, u - win)), b = trailPoint(trail, leg.f0 + span * Math.min(1, u + win));
    const h = bearing(a, b) * RAD;
    vx.push(Math.cos(h)); vy.push(Math.sin(h));
  }
  const out = [];
  for (let i = 0; i <= HEADING_N; i++) {
    let x = 0, y = 0;
    for (let k = -sigma * 3; k <= sigma * 3; k++) {
      const j = clamp(i + k, 0, HEADING_N), w = Math.exp(-(k * k) / (2 * sigma * sigma));
      x += vx[j] * w; y += vy[j] * w;
    }
    const h = Math.atan2(y, x) * DEG;
    out.push(i ? out[i - 1] + shortestDelta(out[i - 1], h) : h);
  }
  return out;
}
export function sampleTable(tab, u) {
  const x = clamp(u, 0, 1) * (tab.length - 1), i = Math.min(tab.length - 2, Math.floor(x));
  return tab[i] + (tab[i + 1] - tab[i]) * (x - i);
}

/* ---- polygons ---- */
export function pointInRings(p, rings) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
