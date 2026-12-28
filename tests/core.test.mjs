// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as geo from '../js/geo.js';
import * as model from '../js/model.js';
import { clusterPhotos, readExif } from '../js/importers.js';
import { toHSV, toHex } from '../js/color.js';
import { rankPlaces } from '../js/places.js';
import { labelSides } from '../js/scene.js';
import { STRINGS, t } from '../js/strings.js';
import { balanceLines, wrapLines } from '../js/text.js';
import { fileSlug, timecode, titleFromFile } from '../js/util.js';
import { readFileSync, readdirSync } from 'node:fs';

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test('haversine matches a known distance', () => near(geo.haversine([-9.1393, 38.7223], [-3.7038, 40.4168]), 502, 3));

test('routes cross the antimeridian the short way', () => {
  assert.equal(geo.shortestDelta(170, -170), 20);
  const c = geo.greatCircle([139.7, 35.7], [-118.2, 34], 0);
  near(c.at(-1)[0], 241.8, 1e-6);
  for (let i = 1; i < c.length; i++) assert.ok(Math.abs(c[i][0] - c[i - 1][0]) < 10);
});

test('mercator round-trips', () => { const [x, y] = geo.fromMerc(geo.mercX(12.5), geo.mercY(41.9)); near(x, 12.5, 1e-9); near(y, 41.9, 1e-9); });

test('simplify keeps the ends, the shape and the budget', () => {
  const pts = Array.from({ length: 5000 }, (_, i) => [i / 500, 45 + Math.sin(i / 120)]);
  const s = geo.simplify(pts, 300);
  assert.ok(s.length <= 300 && s.length > 20);
  assert.deepEqual([s[0], s.at(-1)], [pts[0], pts.at(-1)]);
  near(geo.pathKm(s), geo.pathKm(pts), geo.pathKm(pts) * 0.02);
});

test('fitCoords fills the padded frame and shifts for uneven padding', () => {
  const box = [[0, 40], [10, 50]], pad = { l: 100, r: 100, t: 50, b: 150 };
  const f = geo.fitCoords(box, 1000, 700, pad), world = 512 * 2 ** f.zoom;
  const y = lat => (geo.mercY(lat) - geo.mercY(f.center[1])) * world + 350;
  assert.ok(y(50) >= 49.9 && y(40) <= 550.1);
  assert.ok(Math.abs(y(50) - 50) < 0.5 || Math.abs((geo.mercX(10) - geo.mercX(0)) * world - 800) < 0.5);
});

test('trail fractions are monotonic and hit each stop', () => {
  const legs = [{ coords: [[0, 0], [5, 5]] }, { coords: [[5, 5], [179, 10]] }, { coords: [[179, 10], [-170, 0]] }];
  const tr = geo.buildTrail(legs);
  near(tr.legs[2].f1, 1, 1e-12);
  assert.deepEqual(geo.trailPoint(tr, tr.legs[0].f1).map(v => +v.toFixed(6)), [5, 5]);
  near(geo.trailPoint(tr, 1)[0], 190, 1e-6);
  near(geo.sampleTable(tr.legs[1].heading, 0.5), 87, 8);
});

test('settings: v1 fields migrate, junk is dropped', () => {
  const s = model.normalizeSettings({ style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json', pitch: true, quality: 2, accent: 'red;x', pace: 99, aspect: '4:3', title: 'x'.repeat(999), globe: 'yes' });
  assert.deepEqual([s.style, s.camera, s.fps, s.accent, s.pace, s.aspect, s.title.length, s.globe], ['dark', 'tilt', 60, '#ff5a3c', 2.2, '16:9', 120, false]);
  assert.equal(model.normalizeSettings({ style: 'javascript:alert(1)' }).style, 'satellite');
  assert.equal(model.toMode('constructor'), null);
});

test('GeoJSON round-trips, v1 files still open, unsafe photos are refused', () => {
  const stops = [model.makeStop({ name: 'Kraków', lng: 19.94, lat: 50.06, mode: 'train', note: '备注', date: '12 May' })];
  const settings = model.normalizeSettings({ title: 'T', camera: 'chase', music: 'file' });
  const back = model.fromGeoJSON(JSON.stringify(model.toGeoJSON(stops, settings, new Map([[stops[0].id, ['data:image/png;base64,AAAA']]]))));
  const { id, rawPhotos, ...rest } = back.points[0], { id: _, ...orig } = stops[0];
  assert.deepEqual(rest, orig); assert.equal(rawPhotos.length, 1);
  assert.equal(back.settings.camera, 'chase'); assert.equal(back.settings.music, 'none');
  const v1 = model.fromGeoJSON(JSON.stringify({ type: 'FeatureCollection', triptrail: { version: 1, settings: { title: 'Old' } }, features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: { name: 'A', photo: 'data:image/jpeg;base64,AAAA' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [3, 4] }, properties: { name: 'B', photo: 'https://evil.example/x.png' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: ['x', null] }, properties: {} }] }));
  assert.deepEqual(v1.points.map(p => p.rawPhotos.length), [1, 0]); assert.equal(v1.settings.title, 'Old');
});

test('a bare track becomes sampled stops', () => {
  const g = { type: 'Feature', geometry: { type: 'LineString', coordinates: Array.from({ length: 500 }, (_, i) => [i / 100, 45]) } };
  assert.equal(model.fromGeoJSON(JSON.stringify(g)).points.length, 24);
});

test('share links survive a round trip and reject garbage', async () => {
  const stops = [model.makeStop({ name: '东京', lng: 139.69171, lat: 35.6895, mode: 'plane' }), model.makeStop({ name: 'Kyoto', lng: 135.76, lat: 35.01, mode: 'train', note: 'n', date: 'd' })];
  const code = await model.encodeShare(model.toCompact(stops, model.normalizeSettings({ title: 'Japan', globe: true })));
  assert.match(code, /^[\w-]+$/);
  const back = model.fromCompact(await model.decodeShare(code));
  assert.deepEqual(back.points.map(p => [p.name, p.mode, p.note, p.date]), [['东京', 'plane', '', ''], ['Kyoto', 'train', 'n', 'd']]);
  assert.equal(back.settings.globe, true);
  await assert.rejects(model.decodeShare('<script>'));
  assert.throws(() => model.fromCompact({ p: [] }));
});

test('plain-language trips', () => {
  const p = s => model.parseTrip(s).map(x => `${x.place}|${x.mode || ''}`);
  assert.deepEqual(p('Lisbon to Madrid by train, then Barcelona by car'), ['Lisbon|', 'Madrid|train', 'Barcelona|car']);
  assert.deepEqual(p('from Oslo to Bergen by the ferry'), ['Oslo|', 'Bergen|boat']);
  assert.deepEqual(p('东京坐新干线到京都，然后坐巴士到奈良'), ['东京|', '京都|train', '奈良|bus']);
  assert.deepEqual(p('东京 → 大阪 by train → 京都'), ['东京|', '大阪|train', '京都|']);
  assert.deepEqual(p('Toronto, Port Hope, Toledo'), ['Toronto|', 'Port Hope|', 'Toledo|']);
});

test('photos cluster by place in time order', () => {
  const ph = (lat, lng, time) => ({ lat, lng, time });
  const c = clusterPhotos([ph(48.86, 2.35, 5), ph(41.9, 12.5, 9), ph(48.85, 2.29, 4), ph(null, null, 1), ph(48.86, 2.33, 20)]);
  assert.deepEqual(c.map(x => x.items.length), [2, 1, 1]);
});

test('EXIF position and time, big and little endian', () => {
  for (const le of [true, false]) {
    const b = new ArrayBuffer(400), d = new DataView(b), B = 12;
    [0xff, 0xd8, 0xff, 0xe1, 0, 0, 0x45, 0x78, 0x69, 0x66, 0, 0].forEach((v, i) => d.setUint8(i, v));
    const w16 = (o, v) => d.setUint16(B + o, v, le), w32 = (o, v) => d.setUint32(B + o, v, le);
    d.setUint8(B, le ? 0x49 : 0x4d); d.setUint8(B + 1, le ? 0x49 : 0x4d); w16(2, 42); w32(4, 8);
    const entry = (o, tag, type, n, v) => { w16(o, tag); w16(o + 2, type); w32(o + 4, n); if (typeof v === 'string') d.setUint8(B + o + 8, v.charCodeAt(0)); else w32(o + 8, v); };
    w16(8, 2); entry(10, 0x8769, 4, 1, 50); entry(22, 0x8825, 4, 1, 70);
    w16(50, 1); entry(52, 0x9003, 2, 20, 200); [...'2026:05:12 09:30:00'].forEach((c, i) => d.setUint8(B + 200 + i, c.charCodeAt(0)));
    w16(70, 4); entry(72, 1, 2, 2, 'S'); entry(84, 2, 5, 3, 240); entry(96, 3, 2, 2, 'E'); entry(108, 4, 5, 3, 270);
    [[33, 1], [51, 1], [30, 1]].forEach(([n, q], i) => { w32(240 + i * 8, n); w32(244 + i * 8, q); });
    [[151, 1], [12, 1], [0, 1]].forEach(([n, q], i) => { w32(270 + i * 8, n); w32(274 + i * 8, q); });
    const x = readExif(b);
    near(x.lat, -33.8583, 1e-3); near(x.lng, 151.2, 1e-3);
    assert.equal(new Date(x.time).getMonth(), 4);
  }
  assert.equal(readExif(new ArrayBuffer(50)), null);
});

test('interface text is English, complete, and every key in use exists', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const dir = new URL('../js/', import.meta.url), files = await Promise.all((await readdir(dir)).map(f => readFile(new URL(f, dir), 'utf8')));
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8'), cjk = /[\u2e80-\u9fff]/;
  for (const [k, v] of Object.entries(STRINGS)) assert.ok(v && !cjk.test(v), k);
  assert.ok(!cjk.test(html));
  const used = [...html.matchAll(/data-t(?:-ph|-title)?="(\w+)"/g), ...files.flatMap(f => [...f.matchAll(/\b(?:t|status|progress|info)\('(\w+)'[,)]/g)])].map(m => m[1]);
  for (const k of used) assert.ok(k in STRINGS, `missing text: ${k}`);
});
test('formatting helpers', () => { assert.equal(timecode(65250, true), '1:05.2'); assert.equal(timecode(9999), '0:09'); assert.equal(fileSlug('My Trip · 2026!'), 'my-trip-2026'); assert.equal(fileSlug('日本 之旅'), '日本-之旅'); });

test('countries: inland, harbour and open-sea points', async () => {
  const { readFile } = await import('node:fs/promises');
  const topo = JSON.parse(await readFile(new URL('../data/countries-50m.json', import.meta.url)));
  globalThis.fetch = async () => ({ json: async () => topo });
  const c = await import('../js/countries.js');
  await c.loadCountries();
  const at = (lng, lat) => c.countryAt(lng, lat)?.name ?? null;
  assert.equal(at(-3.7038, 40.4168), 'Spain'); assert.equal(at(5.3698, 43.2965), 'France'); assert.equal(at(103.8198, 1.3521), 'Singapore');
  assert.equal(at(139.7671, 35.6812), 'Japan'); assert.equal(at(-30, 40), null); assert.equal(at(-157.8583, 21.3069), 'United States of America');
  const v = c.visited([[-9.1393, 38.7223], [-3.7, 40.4], [2.17, 41.38], [5.37, 43.3]].map(([lng, lat]) => ({ lng, lat })));
  assert.deepEqual(v.map(x => x.name + x.stop), ['Portugal0', 'Spain1', 'France3']);
});

const { buildTimeline, frameAt, chapterTimes } = await import('../js/timeline.js');
const demo = over => {
  const st = [['Lisbon', -9.14, 38.72], ['Madrid', -3.7, 40.42], ['Tokyo', 139.77, 35.68], ['LA', -118.24, 34.05]].map(([name, lng, lat], i) => model.makeStop({ name, lng, lat, mode: i > 1 ? 'plane' : 'car' }));
  st[1].note = 'A note'; st[2].photos = [{}, {}, {}];
  const legs = []; let lng = st[0].lng;
  for (let i = 1; i < st.length; i++) { const c = geo.greatCircle([lng, st[i - 1].lat], [st[i].lng, st[i].lat]); lng = c.at(-1)[0]; legs.push({ coords: c, km: geo.pathKm(c), mode: st[i].mode }); }
  return buildTimeline({ stops: st, legs, settings: model.normalizeSettings({ title: 'T', ...over }) });
};
test('the camera never jumps between frames, in every camera and frame shape', () => {
  for (const camera of ['follow', 'tilt', 'chase', 'overview']) for (const aspect of ['16:9', '9:16']) for (const globe of [false, true]) {
    const tl = demo({ camera, aspect, globe });
    let prev = frameAt(tl, 0).cam;
    for (let ms = 1000 / 60; ms < tl.total; ms += 1000 / 60) {
      const c = frameAt(tl, ms).cam, tag = `${camera} ${aspect} globe=${globe} @${ms | 0} ${frameAt(tl, ms).seg}`;
      const px = Math.hypot(geo.shortestDelta(prev.center[0], c.center[0]) / 360, geo.mercY(prev.center[1]) - geo.mercY(c.center[1])) * 512 * 2 ** c.zoom;
      assert.ok(px < 90, `${tag}: moved ${px}px`);
      assert.ok(Math.abs(c.zoom - prev.zoom) < 0.12, `${tag}: zoom ${prev.zoom}→${c.zoom}`);
      assert.ok(Math.abs(geo.shortestDelta(prev.bearing, c.bearing)) < 4.5, `${tag}: bearing ${prev.bearing}→${c.bearing}`);
      assert.ok(Math.abs(c.pitch - prev.pitch) < 3 && c.pitch <= 60.01, `${tag}: pitch`);
      prev = c;
    }
  }
});
test('distance and reveal only ever grow, and end complete', () => {
  const tl = demo({ camera: 'chase' });
  let km = -1, rv = -1;
  for (let ms = 0; ms < tl.total; ms += 50) { const f = frameAt(tl, ms); assert.ok(f.km >= km - 1e-6 && f.reveal >= rv - 1e-9); km = f.km; rv = f.reveal; }
  near(rv, 1, 1e-9); near(km, tl.km.at(-1), 1e-6);
});
test('frames are a pure function of time; every photo and note gets its turn', () => {
  const tl = demo(), seen = new Set();
  assert.deepEqual(JSON.stringify(frameAt(tl, 9000)), (frameAt(tl, 20000), JSON.stringify(frameAt(tl, 9000))));
  for (let ms = 0; ms < tl.total; ms += 40) { const f = frameAt(tl, ms); if (f.photos) seen.add('p' + f.photos.k); if (f.note) seen.add('note'); if (f.stats) seen.add('stats'); }
  assert.deepEqual([...seen].sort(), ['note', 'p0', 'p1', 'p2', 'stats']);
  const ch = chapterTimes(tl);
  assert.equal(ch.length, 4); ch.forEach((c, i) => assert.equal(frameAt(tl, c).place.stop, i));
});

// a stand-in canvas where every character is 10 wide
const ctx = { font: 'test', measureText: s => ({ width: s.length * 10 }) };

test('captions wrap at words and break Chinese between characters', () => {
  assert.deepEqual(wrapLines(ctx, 'one two three', 80), ['one two', 'three']);
  assert.deepEqual(wrapLines(ctx, '在老市场待了两小时，然后', 50), ['在老市场待', '了两小时，', '然后']);
  assert.deepEqual(wrapLines(ctx, 'a\nb', 80), ['a', 'b']);
  assert.equal(wrapLines(ctx, 'one two three four five', 50, 2).at(-1).endsWith('…'), true);
});

test('balanced captions keep the line count and leave no orphan', () => {
  const text = 'Vermouth on a roof while the light went gold.', plain = wrapLines(ctx, text, 400), even = balanceLines(ctx, text, 400);
  assert.equal(plain.at(-1), 'gold.');
  assert.equal(even.length, plain.length);
  assert.equal(even.join(' '), text);
  assert.ok(even.at(-1).length > 15, even.at(-1));
});

test('a file name becomes a readable title', () => {
  assert.equal(titleFromFile('demo-journey_2.gpx'), 'Demo journey 2');
  assert.equal(titleFromFile('Été 2026.geojson'), 'Été 2026');
});

test('the page preloads every module, and only modules that exist', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const listed = [...html.matchAll(/modulepreload" href="js\/([^"]+)"/g)].map(m => m[1]).sort();
  assert.deepEqual(listed, readdirSync(new URL('../js', import.meta.url)).filter(f => f.endsWith('.js')).sort());
});

test('ships leave the lane at its closest point to port, at sea and across the date line', () => {
  // the lane runs past the port and on to a node further south
  assert.deepEqual(geo.leaveLane([[0, 4], [0, 2], [0, -2]], [1, 0]), [[0, 4], [0, 2], [0, 0]]);
  // already ends at the closest point
  assert.deepEqual(geo.leaveLane([[0, 4], [0, 2]], [1, 0]), [[0, 4], [0, 2]]);
  // an earlier pass on the far side of a headland does not count
  const round = [[2, 0], [2, 9], [-4, 9], [-4, 0]];
  assert.deepEqual(geo.leaveLane(round, [0, 0]), round);
  assert.deepEqual(geo.leaveLane([[178, 0], [-178, 0]], [180, 1]).at(-1).map(Math.abs), [180, 0]);
});

test('search puts places people mean first, and keeps ties in order', () => {
  const f = (name, osm_value, osm_key = 'place') => ({ properties: { name, osm_value, osm_key } });
  const order = list => rankPlaces(list).map(x => x.properties.name).join();
  assert.equal(order([f('Flower', 'locality'), f('Florida', 'state'), f('Floru', 'suburb'), f('Florence', 'city')]).split(',').slice(0, 2).sort().join(), 'Florence,Florida');
  assert.equal(order([f('Par', 'village'), f('Paris', 'city')]), 'Paris,Par');
  assert.equal(order([f('Rue de Rome', 'residential', 'highway'), f('Rome', 'city')]), 'Rome,Rue de Rome');
  assert.equal(order([f('A', 'city'), f('B', 'city')]), 'A,B');
});

test('wording follows the number', () => {
  assert.equal(t('cleared', { n: 1 }), 'Removed 1 stop'); assert.equal(t('cleared', { n: 4 }), 'Removed 4 stops');
  assert.equal(t('photos_built', { n: 1, p: 1 }), 'Built 1 stop from 1 photo');
});

test('colours survive the picker both ways', () => {
  for (const hex of ['#ff5a3c', '#37a7d8', '#58c27d', '#000000', '#ffffff', '#8d7bf0', '#7f7f7f']) assert.equal(toHex(toHSV(hex)), hex);
});

test('names keep off the route and off each other', () => {
  const tl = { stops: [{}, {}] }, along = dir => Array.from({ length: 14 }, (_, i) => [100 + dir * (10 + i * 7), 100]);
  const far = [[100, 100], [900, 500]], none = { at: [900, 500], near: [] };
  assert.equal(labelSides(tl, far, [{ at: [100, 100], near: along(1) }, none])[0], 'left');
  assert.equal(labelSides(tl, far, [{ at: [100, 100], near: along(-1) }, none])[0], 'right');
  assert.deepEqual(labelSides(tl, [[100, 100], [160, 104]]), ['left', 'right']);
});
