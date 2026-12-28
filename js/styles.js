// Basemaps. "Atlas" styles (paper, midnight, sage) are our own, drawn on the
// free OpenFreeMap planet tiles; the rest are hosted styles used as they come.

const PLANET = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const DEM_TILES = ['s3.amazonaws.com/elevation-tiles-prod', 'elevation-tiles-prod.s3.amazonaws.com'].map(h => `https://${h}/terrarium/{z}/{x}/{y}.png`);
export const dem = (tileSize = 256) => ({ type: 'raster-dem', tiles: DEM_TILES, encoding: 'terrarium', tileSize, maxzoom: 12, attribution: 'Terrain: Mapzen, AWS' });

const HOSTED = {
  voyager: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
  positron: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  fiord: 'https://tiles.openfreemap.org/styles/fiord',
};
export const STYLE_NAMES = {
  satellite: 'Satellite', paper: 'Paper', midnight: 'Midnight', sage: 'Sage', terracotta: 'Terracotta', lagoon: 'Lagoon', voyager: 'Voyager',
  liberty: 'Liberty', positron: 'Positron', fiord: 'Fiord', eclipse: 'Eclipse', dark: 'Dark matter',
};
export const DARK_STYLES = new Set(['satellite', 'midnight', 'lagoon', 'fiord', 'eclipse', 'dark']);

// the colour of empty space around a globe; light maps float on light paper
const SPACE = { paper: '#f7f1e6', sage: '#eef2e9', terracotta: '#f9ecdc', voyager: '#f3f0ea', liberty: '#eef1f4', positron: '#f0f1f1', lagoon: '#061a1f', fiord: '#1c2233' };
export const spaceOf = id => SPACE[id] || '#05080d';

// what sits behind the map: space on a globe, sky above a tilted horizon
export const SKY = {
  light: { 'sky-color': '#a9c4d6', 'horizon-color': '#e9ede8', 'fog-color': '#e6e6dc', 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75 },
  dark: { 'sky-color': '#0b1522', 'horizon-color': '#2a4258', 'fog-color': '#101820', 'sky-horizon-blend': 0.75, 'horizon-fog-blend': 0.55, 'fog-ground-blend': 0.8 },
  satellite: { 'sky-color': '#3f77b0', 'horizon-color': '#c3d8e6', 'fog-color': '#a9bfcd', 'sky-horizon-blend': 0.85, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 },
};

const ATLAS = {
  paper: { land: '#efe7d8', water: '#b4cbd0', shore: '#8fb0b7', wood: '#dfe0c3', ice: '#f8f5ee', urban: '#e4d8c4', road: '#ffffff', roadEdge: '#d8c9ae', border: '#a58d74', text: '#5a4d3c', soft: '#8b7a63', halo: '#f3ecdf', sea: '#6c919a', shade: '#8a7458', light: '#fffaf0', relief: 0.32 },
  sage: { land: '#e5eadf', water: '#a5c5c3', shore: '#83aaa7', wood: '#cdd9c1', ice: '#f6f8f3', urban: '#d9dfd0', road: '#ffffff', roadEdge: '#c3ceb9', border: '#7f917c', text: '#37463a', soft: '#6c7d6c', halo: '#ebefe6', sea: '#5b8683', shade: '#6d8068', light: '#ffffff', relief: 0.34 },
  terracotta: { land: '#e3b394', water: '#f4e6d3', shore: '#c98f6e', wood: '#d9a585', ice: '#f3dfca', urban: '#d79f7e', road: '#f8e9d6', roadEdge: '#c78e6d', border: '#96583c', text: '#5a2c1b', soft: '#8a4f36', halo: '#ecc7ab', sea: '#b97f5f', shade: '#8f4a2e', light: '#fbdcc0', relief: 0.4 },
  lagoon: { land: '#17474b', water: '#0c2b33', shore: '#2b666a', wood: '#1a5150', ice: '#2c6266', urban: '#1f5357', road: '#3f7f7f', roadEdge: '#1b4c50', border: '#7bb3ab', text: '#d3ebe3', soft: '#96c2b9', halo: '#0f363a', sea: '#548a8e', shade: '#07262a', light: '#3f8482', relief: 0.42 },
  midnight: { land: '#232a33', water: '#111924', shore: '#33404e', wood: '#242e2e', ice: '#303a45', urban: '#2b333d', road: '#424e5d', roadEdge: '#2a333d', border: '#66758a', text: '#aeb9c6', soft: '#76828f', halo: '#171c23', sea: '#5a6c80', shade: '#0b0f14', light: '#4a5868', relief: 0.42 },
  eclipse: { land: '#1f1a21', water: '#09070b', shore: '#7a5438', wood: '#211c22', ice: '#30282f', urban: '#2c232b', road: '#614638', roadEdge: '#2c222a', border: '#c08a58', text: '#f3dfc4', soft: '#b39478', halo: '#120e14', sea: '#6d5550', shade: '#000000', light: '#66493e', relief: 0.5 },
};

const zoomed = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
// some towns carry an English name that is just the local one plus "City"
const NAME = ['case', ['any', ['==', ['get', 'name:en'], ['concat', ['get', 'name'], ' City']], ['==', ['get', 'name:en'], ['concat', ['get', 'name'], ' city']]], ['get', 'name'],
  ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]];
const font = f => ({ 'text-font': [`Noto Sans ${f}`] });

function borders(c, width = 1) {
  return [
    { id: 'border-state', type: 'line', source: 'planet', 'source-layer': 'boundary', minzoom: 4, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': c.border, 'line-opacity': 0.4, 'line-width': zoomed(4, 0.4 * width, 10, 1.1 * width), 'line-dasharray': [3, 2.4] } },
    { id: 'border-country', type: 'line', source: 'planet', 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': c.border, 'line-opacity': 0.85, 'line-width': zoomed(1, 0.5 * width, 5, 1.1 * width, 10, 2.2 * width) } },
  ];
}
function placeNames(c, halo = 1.3) {
  const paint = color => ({ 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': halo, 'text-halo-blur': 0.15 });
  return [
    { id: 'name-sea', type: 'symbol', source: 'planet', 'source-layer': 'water_name', filter: ['match', ['get', 'class'], ['ocean', 'sea'], true, false],
      layout: { 'text-field': NAME, ...font('Italic'), 'text-size': zoomed(1, 10, 6, 15), 'text-letter-spacing': 0.14, 'text-max-width': 7 }, paint: { ...paint(c.sea), 'text-halo-width': 0 } },
    { id: 'name-town', type: 'symbol', source: 'planet', 'source-layer': 'place', minzoom: 7.5, filter: ['==', ['get', 'class'], 'town'],
      layout: { 'text-field': NAME, ...font('Regular'), 'text-size': zoomed(8, 11.5, 13, 16), 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20] }, paint: paint(c.soft) },
    { id: 'name-city', type: 'symbol', source: 'planet', 'source-layer': 'place', minzoom: 3.6, filter: ['==', ['get', 'class'], 'city'],
      layout: { 'text-field': NAME, ...font('Regular'), 'text-size': zoomed(4, 11.5, 8, 15.5, 12, 20), 'text-max-width': 8, 'text-padding': 5, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20] }, paint: paint(c.text) },
    { id: 'name-country', type: 'symbol', source: 'planet', 'source-layer': 'place', minzoom: 1.6, maxzoom: 7, filter: ['==', ['get', 'class'], 'country'],
      layout: { 'text-field': NAME, ...font('Bold'), 'text-size': ['interpolate', ['linear'], ['zoom'], 2, ['case', ['<=', ['coalesce', ['get', 'rank'], 9], 2], 11, 8.5], 6, ['case', ['<=', ['coalesce', ['get', 'rank'], 9], 2], 19, 14]],
        'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 6, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 9] }, paint: { ...paint(c.soft), 'text-opacity': 0.9 } },
  ];
}

function atlas(id) {
  const c = ATLAS[id];
  const fill = (lid, layer, color, filter, extra = {}) => ({ id: lid, type: 'fill', source: 'planet', 'source-layer': layer, ...(filter && { filter }), paint: { 'fill-color': color, 'fill-antialias': false, ...extra } });
  const road = (lid, classes, minzoom, w0, w1, color, opacity = 1) => ({ id: lid, type: 'line', source: 'planet', 'source-layer': 'transportation', minzoom, filter: ['match', ['get', 'class'], classes, true, false],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-opacity': opacity, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], minzoom, w0, 14, w1] } });
  return {
    version: 8, glyphs: GLYPHS,
    sources: { planet: PLANET, relief: dem(512) },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.land } },
      fill('wood', 'landcover', c.wood, ['match', ['get', 'class'], ['wood', 'grass', 'farmland'], true, false], { 'fill-opacity': 0.7 }),
      fill('ice', 'landcover', c.ice, ['==', ['get', 'class'], 'ice']),
      fill('urban', 'landuse', c.urban, ['match', ['get', 'class'], ['residential', 'commercial', 'industrial', 'suburb', 'neighbourhood'], true, false], { 'fill-opacity': 0.8 }),
      { id: 'relief', type: 'hillshade', source: 'relief', paint: { 'hillshade-exaggeration': zoomed(2, c.relief * 0.7, 6, c.relief, 12, c.relief * 0.8), 'hillshade-shadow-color': c.shade, 'hillshade-highlight-color': c.light, 'hillshade-accent-color': c.shade, 'hillshade-illumination-anchor': 'map' } },
      fill('water', 'water', c.water, ['!=', ['get', 'brunnel'], 'tunnel'], { 'fill-antialias': true, 'fill-outline-color': zoomed(3.2, c.water, 4.2, c.shore) }),
      { id: 'river', type: 'line', source: 'planet', 'source-layer': 'waterway', minzoom: 5, filter: ['==', ['get', 'class'], 'river'], paint: { 'line-color': c.water, 'line-width': zoomed(5, 0.5, 12, 3) } },
      road('road-minor', ['secondary', 'tertiary', 'minor'], 9.5, 0.2, 3, c.road, 0.75),
      road('rail', ['rail'], 8, 0.3, 1.4, c.border, 0.45),
      road('road-edge', ['motorway', 'trunk', 'primary'], 6, 0.8, 8, c.roadEdge),
      road('road-major', ['motorway', 'trunk', 'primary'], 6, 0.4, 5.6, c.road),
      ...borders(c), ...placeNames(c),
    ],
  };
}

// Imagery with quiet borders and names on top, so the viewer knows where they are.
function satellite() {
  const c = { border: '#ffffff', text: '#ffffff', soft: '#eef2f3', halo: 'rgba(8,16,24,.82)', sea: '#bcd3de' };
  return {
    version: 8, glyphs: GLYPHS,
    sources: { imagery: imagery(256), planet: PLANET },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0a1a2c' } },
      { id: 'imagery', type: 'raster', source: 'imagery', paint: { 'raster-fade-duration': 0, 'raster-saturation': 0.06, 'raster-contrast': 0.04 } },
      ...borders(c, 0.8).map(l => ({ ...l, paint: { ...l.paint, 'line-opacity': l.id === 'border-country' ? 0.42 : 0.18 } })),
      ...placeNames(c, 1.1),
    ],
  };
}
// two names for one server: browsers open six connections to each
export const imagery = tileSize => ({
  type: 'raster', tiles: ['server', 'services'].map(h => `https://${h}.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`), tileSize, maxzoom: 18,
  attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
});

export const styleSpec = id => (id === 'satellite' ? satellite() : ATLAS[id] ? atlas(id) : HOSTED[id]);

// The short credit baked into the closing shot, as the data licences ask.
export const creditLine = (id, terrain) => [
  id === 'satellite' ? 'Imagery © Esri, Maxar' : ['voyager', 'positron', 'dark'].includes(id) ? '© CARTO' : '© OpenFreeMap',
  '© OpenStreetMap contributors', terrain || ATLAS[id] ? 'Terrain © Mapzen' : '',
].filter(Boolean).join('   ');
