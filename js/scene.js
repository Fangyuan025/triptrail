/* Everything drawn over the map: pins, names, the vehicle, title, captions,
   photos, the closing summary. One function, drawScene(), used for preview and
   export alike. All sizes are in design units, scaled by `s`. */
import { clamp, easeOutBack, easeOutCubic, hexA, lerp } from './util.js';
import { iconImage, iconShadow } from './icons.js';
import { MODES } from './model.js';
import { balanceLines, ellipsize } from './text.js';
import { DARK_STYLES, creditLine, spaceOf } from './styles.js';
import { t } from './strings.js';

const CJK_SANS = '"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
const CJK_SERIF = '"Songti SC","Noto Serif CJK SC","STSong","SimSun",serif';
// each typeface set: display face for titles and places, text face for the rest
export const FACES = {
  modern: { display: (px, w = 700) => `${w} ${px}px "Bricolage Grotesque",${CJK_SANS}`, text: (px, w = 500) => `${w} ${px}px "Instrument Sans",${CJK_SANS}`, scale: 1, track: '-0.02em', caps: false },
  editorial: { display: px => `400 ${px}px "Instrument Serif",${CJK_SERIF}`, text: (px, w = 500) => `${w} ${px}px "Instrument Sans",${CJK_SANS}`, scale: 1.16, track: '-0.01em', caps: false },
  expedition: { display: px => `700 ${px}px "Barlow Condensed",${CJK_SANS}`, text: (px, w = 500) => `${w > 500 ? 600 : 500} ${px}px "Barlow",${CJK_SANS}`, scale: 1.12, track: '0.015em', caps: true },
};
export const FONT_LOADS = ['700 20px "Bricolage Grotesque"', '500 20px "Instrument Sans"', '600 20px "Instrument Sans"', '400 20px "Instrument Serif"', '700 20px "Barlow Condensed"', '500 20px "Barlow"', '600 20px "Barlow"'];
export const loadFonts = () => Promise.all(FONT_LOADS.map(f => document.fonts.load(f, 'Aéł').catch(() => {})));

// text and veils follow the basemap: light ink on dark maps, dark on light
const TONES = {
  dark: { ink: '#ffffff', soft: a => `rgba(255,255,255,${a})`, veil: a => `rgba(6,8,10,${a})`, halo: a => `rgba(0,0,0,${a})`, card: 'rgba(12,14,16,.8)', rim: 'rgba(255,255,255,.13)', edge: 'rgba(8,11,14,.72)' },
  light: { ink: '#211d18', soft: a => `rgba(33,29,24,${a})`, veil: a => `rgba(247,243,235,${Math.min(1, a * 1.32)})`, halo: a => `rgba(255,252,245,${a})`, card: 'rgba(253,251,246,.94)', edge: 'rgba(255,253,248,.88)' },
};
const toneOf = settings => TONES[DARK_STYLES.has(settings.style) ? 'dark' : 'light'];
const MI = 0.621371;
export const distance = (km, units) => {
  const v = units === 'mi' ? km * MI : km;
  return { n: v < 9.95 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US'), u: t(units) };
};

function rounded(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function shadow(ctx, color, blur, dy = 0) { ctx.shadowColor = color; ctx.shadowBlur = blur; ctx.shadowOffsetY = dy; }
const noShadow = ctx => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };
function icon(ctx, name, color, x, y, size) {
  const img = iconImage(name, color);
  if (img.complete && img.naturalWidth) ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
}

/* env: { W, H, s, settings, stops, project(lng,lat)→[x,y] in canvas px, occluded, bearing, pitch } */
export function drawScene(ctx, tl, f, env) {
  const { W, H, s, settings } = env, face = FACES[settings.typeface], T = (env.tone = toneOf(settings));
  const tall = H > W * 1.15, m = (tall ? 34 : 38) * s;
  const title = str => (face.caps ? str.toUpperCase() : str);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';

  // the frame's own chrome fades while a full-screen card is up
  const card = Math.max(f.title?.a || 0, f.stats?.a || 0);
  drawPins(ctx, tl, f, env, face, 1 - card * 0.85);
  if (f.pulse) drawPulse(ctx, f, env, tl);
  if (f.vehicle) drawVehicle(ctx, f.vehicle, env);

  if (f.photos) drawPhotos(ctx, tl, f.photos, env, face, m, tall);

  // a soft floor under the captions, so they read on any basemap
  const foot = Math.max(f.caption?.a || 0, f.place?.a || 0);
  if (foot > 0.01) {
    const h = H * (tall ? 0.24 : 0.34), g = ctx.createLinearGradient(0, H - h, 0, H);
    g.addColorStop(0, T.veil(0)); g.addColorStop(1, T.veil(0.62 * foot));
    ctx.fillStyle = g; ctx.fillRect(0, H - h, W, h);
    ctx.save(); ctx.translate(m + 150 * s, H - m - 14 * s); ctx.scale(1, 0.3);
    const r = 330 * s, spot = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    spot.addColorStop(0, T.veil(0.66 * foot)); spot.addColorStop(0.5, T.veil(0.5 * foot)); spot.addColorStop(1, T.veil(0));
    ctx.fillStyle = spot; ctx.fillRect(-r, -r, r * 2, r * 2); ctx.restore();
  }
  if (settings.counter && tl.legs.length) drawCounter(ctx, f, env, face, m, 1 - Math.max(card, f.photos?.a || 0));
  if (f.caption) drawCaption(ctx, tl, f.caption, env, face, m);
  if (f.place) drawPlace(ctx, tl, f.place, env, face, m, title, !!(f.photos || f.note));
  if (f.note) drawNote(ctx, tl.stops[f.note.stop], f.note.a, env, face, m);
  if (f.title) drawTitle(ctx, f.title, env, face, m, title);
  if (f.stats) drawStats(ctx, tl, f.stats, env, face, m, title, tall);

  if (settings.watermark.trim()) {
    ctx.font = face.text(13.5 * s, 600); ctx.textAlign = 'right';
    ctx.globalAlpha = 0.85; ctx.fillStyle = T.ink; shadow(ctx, T.halo(0.5), 6 * s);
    ctx.fillText(settings.watermark.trim(), W - m, m + 11 * s);
    noShadow(ctx); ctx.textAlign = 'left';
  }
  if (f.credit > 0.01) {
    ctx.globalAlpha = 0.62 * f.credit; ctx.font = face.text(9 * s, 500); ctx.fillStyle = T.ink; ctx.textAlign = 'center';
    shadow(ctx, T.halo(0.7), 4 * s);
    ctx.fillText(creditLine(settings.style, settings.terrain), W / 2, H - 11 * s);
    noShadow(ctx);
  }
  ctx.restore();
}

/* ---- behind the globe: empty space, with a few faint stars on dark maps that
   drift as the planet turns ---- */
const STARS = Array.from({ length: 170 }, (_, i) => { const r = k => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }; return [r(1), r(2), 0.4 + r(3) ** 3 * 1.1, 0.12 + r(4) * 0.5]; });
export function drawSpace(ctx, W, H, s, settings, lng) {
  ctx.fillStyle = spaceOf(settings.style); ctx.fillRect(0, 0, W, H);
  if (!settings.globe || !DARK_STYLES.has(settings.style)) return;
  ctx.fillStyle = '#dfe8f2';
  for (const [x, y, r, a] of STARS) {
    ctx.globalAlpha = a;
    ctx.beginPath(); ctx.arc((((x - lng * 0.0011 * r) % 1) + 1) % 1 * W, y * H, r * s, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/* ---- pins and names ---- */
// Names sit on whichever side stays clear of the other stops, decided once
// from the overview so they never hop about mid-shot.
// They also keep off the route: `routes` holds, per stop, its screen position
// as seen while the film is there, and the points of the route around it.
export function labelSides(tl, pts, routes = []) {
  return pts.map(([x, y], i) => {
    let left = 0, right = 0;
    for (const [u, v] of routes[i]?.near || []) { const dx = u - routes[i].at[0]; if (Math.abs(v - routes[i].at[1]) < 12 && Math.abs(dx) > 8 && Math.abs(dx) < 110) dx > 0 ? right += 0.006 : left += 0.006; }
    pts.forEach(([u, v], j) => { if (j !== i && Math.abs(v - y) < 34 && Math.hypot(u - x, v - y) > 3) { if (u > x && u - x < 170) right += 1 / (u - x); if (u < x && x - u < 170) left += 1 / (x - u); } });
    return right > left ? 'left' : 'right';
  });
}
// The space each pin and its name will take: [lng, lat, left, right], in stage pixels.
export function labelBoxes(tl, sides, settings) {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d'); ctx.font = FACES[settings.typeface].text(14, 600);
  return tl.stops.map((st, i) => {
    const w = settings.labels ? 18 + ctx.measureText(ellipsize(ctx, st.name.split(',')[0], 190)).width : 0;
    return [st.lng, st.lat, sides[i] === 'left' && w ? -w : -10, sides[i] === 'left' || !w ? 10 : w];
  });
}
function drawPins(ctx, tl, f, env, face, alpha) {
  const { W, H, s, settings, stops, tone: T } = env, accent = settings.accent, drawn = new Set(), boxes = [];
  // latest arrivals claim label space first
  for (let i = Math.min(f.reached, stops.length) - 1; i >= 0; i--) {
    const st = stops[i], key = `${st.lng.toFixed(3)},${st.lat.toFixed(3)}`;
    if (drawn.has(key) || env.occluded(st.lng, st.lat)) continue;
    drawn.add(key);
    const [x, y] = env.project(st.lng, st.lat);
    if (x < -60 || x > W + 60 || y < -60 || y > H + 60) continue;
    const k = f.pop(i), r = 6.2 * s * (i === f.reached - 1 ? easeOutBack(k) : 1);
    ctx.globalAlpha = alpha * Math.min(1, k * 3);
    shadow(ctx, 'rgba(0,0,0,.45)', 7 * s, 2 * s);
    ctx.beginPath(); ctx.arc(x, y, Math.max(0, r + 2.6 * s), 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
    noShadow(ctx);
    ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, 7); ctx.fillStyle = accent; ctx.fill();
    // the current stop is already named by the place title
    if (!settings.labels || (f.place && f.place.stop === i && f.place.a > 0.4 && !f.stats)) continue;
    const fs = 14 * s;
    ctx.font = face.text(fs, 600);
    const text = ellipsize(ctx, st.name.split(',')[0], 190 * s), w = ctx.measureText(text).width, gap = 14 * s + makeWay(f, env, x, y) * 13 * s;
    let side = env.sides?.[i] || 'right';
    if (side === 'right' && x + gap + w > W - 8 * s) side = 'left'; else if (side === 'left' && x - gap - w < 8 * s) side = 'right';
    const lx = side === 'right' ? x + gap : x - gap - w, box = [lx - 3 * s, y - fs * 0.8, lx + w + 3 * s, y + fs * 0.8];
    if (boxes.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    ctx.lineJoin = 'round'; ctx.lineWidth = 3.6 * s; ctx.strokeStyle = T.edge;
    ctx.strokeText(text, lx, y + fs * 0.35);
    ctx.fillStyle = T.ink; ctx.fillText(text, lx, y + fs * 0.35);
  }
  ctx.globalAlpha = 1;
}
// a name steps aside while the vehicle stands on its pin
function makeWay(f, env, x, y) {
  if (!f.vehicle) return 0;
  const [vx, vy] = env.project(f.vehicle.at[0], f.vehicle.at[1]), k = clamp(1.35 - Math.hypot(vx - x, vy - y) / (26 * env.s), 0, 1);
  return k * k * (3 - 2 * k) * (f.vehicle.fade ?? 1);
}
function drawPulse(ctx, f, env, tl) {
  const st = tl.stops[f.pulse.stop]; if (env.occluded(st.lng, st.lat)) return;
  const [x, y] = env.project(st.lng, st.lat), { s } = env, k = f.pulse.k;
  ctx.beginPath(); ctx.ellipse(x, y, (10 + 46 * k) * s, (10 + 46 * k) * s * Math.max(0.35, Math.cos(env.pitch * Math.PI / 180)), 0, 0, 7);
  ctx.strokeStyle = hexA(env.settings.accent, 0.7 * (1 - k)); ctx.lineWidth = 3 * s * (1 - k * 0.6); ctx.stroke();
}

/* ---- the vehicle: a clean white glyph with a rim and a cast shadow.
   Planes rise off their shadow as they climb, turn with the route, and are
   foreshortened when the camera tilts; ground vehicles stay upright. ---- */
function drawVehicle(ctx, v, env) {
  if (env.occluded(v.at[0], v.at[1])) return;
  const { s } = env, air = !!MODES[v.mode].directional, alt = air ? v.alt : 0, [x, y0] = env.project(v.at[0], v.at[1]);
  const size = (air ? 42 : 36) * s * (1 + 0.42 * alt), squash = air ? lerp(1, Math.cos(env.pitch * Math.PI / 180), 0.75) : 1;
  const rot = air ? (v.heading - env.bearing) * Math.PI / 180 : 0, lift = (air ? 4 + 16 * alt : 0) * s, y = y0 - lift * Math.sin(env.pitch * Math.PI / 180);
  const place = (dx, dy, draw) => { ctx.save(); ctx.translate(x + dx, y + dy); ctx.scale(1, squash); ctx.rotate(rot); draw(); ctx.restore(); };
  const stamp = (color, dx, dy) => place(dx, dy, () => icon(ctx, v.mode, color, 0, 0, size));
  const a = v.fade ?? 1;
  const drop = (3 + 15 * alt) * s;
  ctx.save();
  ctx.globalAlpha = (0.55 - 0.25 * alt) * a;
  const cast = iconShadow(v.mode), cs = size * 1.5 * (1 + 0.12 * alt);
  if (cast.complete && cast.naturalWidth) place(drop * 0.45, drop, () => ctx.drawImage(cast, -cs / 2, -cs / 2, cs, cs));
  ctx.globalAlpha = 0.9 * a;
  const o = 1.4 * s;
  for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o]]) stamp('#1d2730', dx, dy);
  ctx.globalAlpha = a;
  stamp('#ffffff', 0, 0);
  ctx.restore();
}

/* ---- lower third ---- */
function drawCaption(ctx, tl, c, env, face, m) {
  const { W, H, s, settings, tone: T } = env, leg = tl.legs[c.leg], short = n => n.split(',')[0];
  const y = H - m, rise = (1 - easeOutCubic(c.a)) * 10 * s, maxW = Math.min(W - m * 2, 460 * s);
  ctx.save(); ctx.globalAlpha = c.a; ctx.translate(0, rise);
  const chip = 42 * s;
  rounded(ctx, m, y - chip, chip, chip, 10 * s); ctx.fillStyle = settings.accent; ctx.fill();
  icon(ctx, leg.mode, '#ffffff', m + chip / 2, y - chip / 2, 26 * s);
  const x = m + chip + 13 * s, d = distance(leg.km, settings.units);
  shadow(ctx, T.halo(0.6), 7 * s, 1 * s);
  ctx.font = face.text(14 * s, 600); ctx.fillStyle = T.soft(0.9);
  ctx.fillText(`${t('m_' + leg.mode)}  ·  ${d.n} ${d.u}`, x, y - 24 * s);
  ctx.font = face.text(20 * s, 600); ctx.fillStyle = T.ink;
  const room = maxW - chip - 13 * s, arrow = 27 * s, half = (room - arrow) / 2;
  const na = ctx.measureText(short(leg.from.name)).width, nb = ctx.measureText(short(leg.to.name)).width;
  const from = ellipsize(ctx, short(leg.from.name), Math.max(half, room - arrow - nb)), to = ellipsize(ctx, short(leg.to.name), Math.max(half, room - arrow - na));
  ctx.fillText(from, x, y - 2.5 * s);
  const ax = x + ctx.measureText(from).width + 8 * s, ay = y - 9 * s;
  ctx.strokeStyle = T.soft(0.85); ctx.lineWidth = 1.9 * s; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + 11 * s, ay); ctx.moveTo(ax + 7.2 * s, ay - 3.6 * s); ctx.lineTo(ax + 11 * s, ay); ctx.lineTo(ax + 7.2 * s, ay + 3.6 * s); ctx.stroke();
  ctx.fillText(to, ax + arrow - 8 * s, y - 2.5 * s);
  noShadow(ctx);
  // leg progress, ruled under the whole block
  const ruleY = y + 11 * s, ruleW = Math.max(chip + 13 * s + ctx.measureText(from).width + arrow + ctx.measureText(to).width, 190 * s);
  ctx.fillStyle = T.soft(0.25); ctx.fillRect(m, ruleY, ruleW, 2 * s);
  ctx.fillStyle = settings.accent; ctx.fillRect(m, ruleY, ruleW * c.p, 2 * s);
  ctx.restore();
}
function drawPlace(ctx, tl, p, env, face, m, title, busy) {
  const { W, H, s, settings, stops, tone: T } = env, st = stops[p.stop], k = easeOutCubic(p.k);
  const [head, ...rest] = st.name.split(',').map(x => x.trim());
  const country = env.countryOf?.(st), sub = [st.date.trim(), country && country !== head ? country : rest[0]].filter(Boolean).join('  ·  ');
  ctx.save(); ctx.globalAlpha = p.a;
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  let fs = (busy ? 34 : 50) * s * face.scale;
  ctx.font = face.display(fs); ctx.letterSpacing = face.track;
  const maxW = W - m * 2 - 14 * s, w0 = ctx.measureText(title(head)).width;
  if (w0 > maxW) { fs *= Math.max(0.5, maxW / w0); ctx.font = face.display(fs); }
  const name = ellipsize(ctx, title(head), maxW), base = H - m - (sub ? 27 * s : 2 * s);
  shadow(ctx, T.halo(0.45), 16 * s, 2 * s);
  ctx.fillStyle = T.ink; ctx.fillText(name, m + 14 * s, base + (1 - k) * 16 * s);
  ctx.letterSpacing = '0px';
  if (sub) { shadow(ctx, T.halo(0.6), 7 * s, 1 * s); ctx.font = face.text(17 * s, 600); ctx.fillStyle = T.soft(0.94); ctx.fillText(ellipsize(ctx, sub, maxW), m + 14 * s, H - m + (1 - k) * 10 * s); }
  noShadow(ctx);
  const top = base - fs * 0.74, h = (H - m + 3 * s - top) * k;
  ctx.fillStyle = settings.accent; ctx.fillRect(m, top, 4 * s, h);
  ctx.restore();
}

function drawCounter(ctx, f, env, face, m, alpha) {
  alpha *= clamp(f.km / 5, 0, 1);
  if (alpha < 0.02) return;
  const { s, settings, tone: T } = env, d = distance(f.km, settings.units);
  ctx.save(); ctx.globalAlpha = alpha;
  shadow(ctx, T.halo(0.55), 10 * s, 1 * s);
  ctx.font = face.display(34 * s * face.scale); ctx.letterSpacing = '0px'; ctx.fillStyle = T.ink; 
  ctx.fillText(d.n, m, m + 26 * s);
  const w = ctx.measureText(d.n).width;
  ctx.font = face.text(16 * s, 600); ctx.fillStyle = T.soft(0.92); ctx.fillText(d.u, m + w + 7 * s, m + 26 * s);
  ctx.restore();
}

/* ---- notes ---- */
function drawNote(ctx, st, a, env, face, m) {
  if (env.occluded(st.lng, st.lat)) return;
  const { W, H, s, tone: T } = env, [x, y] = env.project(st.lng, st.lat), fs = 16 * s, lh = fs * 1.45, pad = 17 * s;
  ctx.save(); ctx.globalAlpha = a;
  ctx.font = face.text(fs, 500);
  const lines = balanceLines(ctx, st.note.trim(), Math.min(320 * s, W - m * 2 - pad * 2), 7);
  const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + pad * 2, h = lines.length * lh + pad * 2 - 6 * s, floor = H - m - 100 * s;
  const spots = [[x + 26 * s, y - h / 2], [x - 26 * s - w, y - h / 2], [x - w / 2, y - 28 * s - h], [x - w / 2, y + 28 * s]];
  let [bx, by] = spots.find(([px, py]) => px >= m && px + w <= W - m && py >= m && py + h <= floor) || spots[2];
  bx = clamp(bx, m, W - m - w); by = clamp(by, m, Math.max(m, floor - h)) + (1 - easeOutCubic(a)) * 8 * s;
  shadow(ctx, 'rgba(0,0,0,.35)', 22 * s, 8 * s);
  rounded(ctx, bx, by, w, h, 12 * s); ctx.fillStyle = T.card; ctx.fill(); noShadow(ctx);
  if (T.rim) { ctx.strokeStyle = T.rim; ctx.lineWidth = s; ctx.stroke(); }
  ctx.fillStyle = T.ink;
  lines.forEach((l, i) => ctx.fillText(l, bx + pad, by + pad + lh * i + fs * 0.86));
  ctx.restore();
}

/* ---- photos: prints dropped onto a pile ---- */
const TILTS = [-2.6, 2.1, -1.2, 3, -3.2, 1.4, -2, 2.6];
function drawPhotos(ctx, tl, p, env, face, m, tall) {
  const { W, H, s, tone: T } = env, st = env.stops[p.stop], note = st.note.trim();
  ctx.save(); ctx.globalAlpha = p.a;
  ctx.fillStyle = T.veil(0.36); ctx.fillRect(0, 0, W, H);
  const top = m, floor = H - m - 96 * s, room = floor - top;
  // the note sits beside the pile on wide frames, under it on tall ones
  let nLines = [], nW = 0, nH = 0;
  const nfs = 17 * s, nlh = nfs * 1.5;
  if (note) {
    ctx.font = face.text(nfs, 500);
    nLines = balanceLines(ctx, note, tall ? W - m * 2 - 20 * s : Math.min(280 * s, W * 0.27), tall ? 4 : 8);
    nW = Math.max(...nLines.map(l => ctx.measureText(l).width)); nH = nLines.length * nlh;
  }
  const boxH = tall && note ? room - nH - 26 * s : room, cx = tall || !note ? W / 2 : W / 2 - (nW + 40 * s) / 2, cy = top + boxH / 2;
  const maxW = tall ? W * 0.8 : Math.min(W * 0.6, W - m * 2 - (note ? nW + 60 * s : 0));
  const b = 11 * s;
  for (let i = 0; i <= p.k; i++) {
    const img = st.photos[i]?.img; if (!img?.naturalWidth) continue;
    const cur = i === p.k, e = cur ? easeOutCubic(p.enter) : 1, sc = Math.min((maxW - b * 2) / img.naturalWidth, (boxH * 0.94 - b * 2) / img.naturalHeight);
    const w = img.naturalWidth * sc, h = img.naturalHeight * sc, tilt = TILTS[i % TILTS.length] * Math.PI / 180, z = cur ? lerp(1.12, 1, e) : 1;
    ctx.save();
    ctx.globalAlpha = p.a * (cur ? Math.min(1, p.enter * 2.2) : 1);
    ctx.translate(cx + (cur ? (1 - e) * 26 * s * (i % 2 ? -1 : 1) : 0), cy + (cur ? (1 - e) * 34 * s : 0));
    ctx.rotate(tilt * (cur ? lerp(2.2, 1, e) : 1)); ctx.scale(z, z);
    shadow(ctx, 'rgba(0,0,0,.5)', 26 * s, 10 * s);
    ctx.fillStyle = '#fbfaf6'; ctx.fillRect(-w / 2 - b, -h / 2 - b, w + b * 2, h + b * 2); noShadow(ctx);
    // a slow push inside the frame keeps still photos alive
    ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
    const push = 1 + 0.045 * (cur ? p.lt : 1);
    ctx.drawImage(img, -w / 2 * push, -h / 2 * push, w * push, h * push);
    ctx.restore();
  }
  if (nLines.length) {
    const first = st.photos[0]?.img, pw = first ? Math.min(maxW, (boxH * 0.94) / first.naturalHeight * first.naturalWidth) : 0;
    const nx = tall ? m + 10 * s : cx + pw / 2 + 40 * s, ny = tall ? top + boxH + 20 * s : cy - nH / 2;
    ctx.font = face.text(nfs, 500); ctx.fillStyle = T.ink; shadow(ctx, T.halo(0.6), 10 * s, 1 * s);
    nLines.forEach((l, i) => ctx.fillText(l, nx, ny + nlh * i + nfs));
    noShadow(ctx);
  }
  ctx.restore();
}

/* ---- opening title ---- */
function drawTitle(ctx, tt, env, face, m, title) {
  const { W, H, s, settings, tone: T } = env, k = easeOutCubic(tt.k), head = title(settings.title.trim()), sub = settings.subtitle.trim();
  ctx.save(); ctx.globalAlpha = tt.a;
  ctx.fillStyle = T.veil(0.44); ctx.fillRect(0, 0, W, H);
  let fs = (H > W ? 62 : 82) * s * face.scale, lines = [];
  ctx.letterSpacing = face.track;
  for (; head; fs *= 0.92) {
    ctx.font = face.display(fs, 700); lines = balanceLines(ctx, head, W - m * 2.4);
    if (lines.length <= (H > W ? 4 : 2) || fs < 26 * s) break;
  }
  const lh = fs * 1.02, blockH = lines.length * lh + (sub ? 40 * s : 0), y0 = H / 2 - blockH / 2;
  ctx.textAlign = 'center'; ctx.fillStyle = T.ink; shadow(ctx, T.halo(0.4), 26 * s, 3 * s);
  lines.forEach((l, i) => {
    const li = clamp(tt.k * 1.5 - i * 0.18, 0, 1);
    ctx.globalAlpha = tt.a * li;
    ctx.fillText(l, W / 2, y0 + lh * i + fs * 0.8 + (1 - easeOutCubic(li)) * 22 * s);
  });
  ctx.letterSpacing = '0px'; ctx.globalAlpha = tt.a * clamp(tt.k * 1.8 - 0.6, 0, 1);
  const ruleY = y0 + lines.length * lh + 9 * s;
  noShadow(ctx);
  if (lines.length) { ctx.fillStyle = settings.accent; ctx.fillRect(W / 2 - 28 * s * k, ruleY, 56 * s * k, 3 * s); }
  if (sub) { ctx.font = face.text(20 * s, 500); ctx.fillStyle = T.soft(0.9); shadow(ctx, T.halo(0.5), 10 * s); ctx.fillText(ellipsize(ctx, sub, W - m * 2), W / 2, ruleY + 35 * s); }
  ctx.restore();
}

/* ---- closing summary ---- */
function drawStats(ctx, tl, st, env, face, m, title, tall) {
  const { W, H, s, settings, tone: T } = env, k = easeOutCubic(st.k), total = tl.km[tl.km.length - 1], d = distance(total * k, settings.units);
  ctx.save(); ctx.globalAlpha = st.a;
  const g = ctx.createLinearGradient(0, tall ? H * 0.35 : H * 0.2, 0, H);
  g.addColorStop(0, T.veil(0)); g.addColorStop(0.55, T.veil(0.62)); g.addColorStop(1, T.veil(0.86));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const byMode = new Map(); tl.legs.forEach(l => byMode.set(l.mode, (byMode.get(l.mode) || 0) + l.km));
  const modes = [...byMode].sort((a, b) => b[1] - a[1]), places = new Set(tl.stops.map(x => `${x.lng.toFixed(2)},${x.lat.toFixed(2)}`)).size;
  const base = H - m - 22 * s, barY = base - 40 * s;

  // distance by transport, as one proportional bar with its key underneath
  const barW = W - m * 2, gap = 3 * s, floorW = 10 * s;
  const raw = modes.map(([, km]) => Math.max(floorW, km / total * barW)), scale = (barW - gap * (modes.length - 1)) / raw.reduce((a, b) => a + b, 0);
  let x = m;
  modes.forEach(([mode], i) => {
    const w = raw[i] * scale;
    ctx.fillStyle = i ? T.soft(Math.max(0.2, 0.62 - i * 0.14)) : settings.accent;
    rounded(ctx, x, barY, w * k, 6 * s, 3 * s); ctx.fill();
    x += w + gap;
  });
  x = m;
  modes.forEach(([mode, km], i) => {
    const e = distance(km, settings.units), label = `${e.n} ${e.u}`;
    ctx.font = face.text(13.5 * s, 600);
    const w = 23 * s + ctx.measureText(label).width;
    if (x + w > W - m) return;
    icon(ctx, mode, T.ink, x + 8 * s, base - 5 * s, 17 * s);
    ctx.fillStyle = T.soft(0.9); ctx.fillText(label, x + 23 * s, base);
    x += w + 20 * s;
  });

  // the headline: total distance, then stops and countries
  const big = (tall ? 78 : 92) * s * face.scale, hy = barY - 28 * s;
  const facts = [[places, t('s_stops')], tl.countries.length ? [tl.countries.length, t(tl.countries.length === 1 ? 's_country' : 's_countries')] : null].filter(Boolean);
  const factsW = facts.length * 100 * s;
  let numY = hy;
  if (tall) numY = hy - 58 * s;
  let bfs = big; ctx.font = face.display(bfs); ctx.letterSpacing = face.track;
  const full = distance(total, settings.units).n, avail = W - m * 2 - (tall ? 0 : factsW + 30 * s) - 50 * s;
  while (ctx.measureText(full).width > avail && bfs > 30 * s) { bfs *= 0.94; ctx.font = face.display(bfs); }
  ctx.fillStyle = T.ink; ctx.fillText(d.n, m - 3 * s, numY);
  const nw = ctx.measureText(d.n).width; ctx.letterSpacing = '0px';
  ctx.font = face.text(20 * s, 600); ctx.fillStyle = T.soft(0.8); ctx.fillText(d.u, m + nw + 8 * s, numY);
  if (settings.title.trim()) { ctx.font = face.text(16 * s, 600); ctx.fillStyle = T.soft(0.82); ctx.fillText(ellipsize(ctx, settings.title.trim(), W - m * 2), m, numY - bfs * 0.78 - 14 * s); }
  let fx = tall ? m : W - m - factsW;
  for (const [n, label] of facts) {
    ctx.font = face.display(38 * s * face.scale); ctx.fillStyle = T.ink; const v = String(Math.round(n * k)); ctx.fillText(v, fx, tall ? hy : hy);
    if (tall) { const vw = ctx.measureText(v).width; ctx.font = face.text(14 * s, 500); ctx.fillStyle = T.soft(0.78); ctx.fillText(label, fx + vw + 7 * s, hy); fx += vw + 30 * s + ctx.measureText(label).width; }
    else { ctx.font = face.text(13.5 * s, 500); ctx.fillStyle = T.soft(0.78); ctx.fillText(label, fx, hy - 38 * s * face.scale * 0.95); fx += 100 * s; }
  }
  ctx.restore();
}
