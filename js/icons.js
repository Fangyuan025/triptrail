/* All glyphs are hand-drawn 24×24 stroke/fill primitives (no emoji anywhere).
   The same source feeds inline SVG in the UI and the canvas compositor
   (rasterized through data-URL images, tinted per color). */
const st = (d, w = 1.8) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const ICONS = {
  plane: '<path fill="currentColor" stroke="currentColor" stroke-linejoin="round" stroke-width="1.2" d="M12 2 L12.9 3 12.9 9 20.5 13.4 20.5 15.2 12.9 12.8 12.9 17.6 15 19.2 15 20.8 12 19.9 9 20.8 9 19.2 11.1 17.6 11.1 12.8 3.5 15.2 3.5 13.4 11.1 9 11.1 3 Z"/>',
  car: '<path d="M5.4 10.8 6.8 6.9 C7 6.35 7.5 6 8.1 6 H15.9 C16.5 6 17 6.35 17.2 6.9 L18.6 10.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="3.4" y="10.8" width="17.2" height="5.2" rx="1.7" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="7.4" cy="17.3" r="1.8" fill="currentColor"/><circle cx="16.6" cy="17.3" r="1.8" fill="currentColor"/>',
  train: '<rect x="6" y="3" width="12" height="13" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="8.2" y="5.6" width="7.6" height="3.6" rx="1" fill="currentColor"/><circle cx="9.2" cy="12.9" r="1.25" fill="currentColor"/><circle cx="14.8" cy="12.9" r="1.25" fill="currentColor"/><path d="M8.5 16.5 6.6 20.4 M15.5 16.5 17.4 20.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  bus: '<rect x="4.2" y="3.5" width="15.6" height="13" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4.2 9.6 H19.8" stroke="currentColor" stroke-width="1.8"/><path d="M7.2 13.2 H8.4 M15.6 13.2 H16.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="18.4" r="1.8" fill="currentColor"/><circle cx="16" cy="18.4" r="1.8" fill="currentColor"/>',
  boat: '<path d="M4 14.6 H20 L17.2 19 H6.8 Z" fill="currentColor"/><path d="M12 3 V14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12.9 4.4 C16.3 6 17.8 8.6 18 12.2 L12.9 12.2 Z" fill="currentColor"/><path d="M11.1 5.4 C8.7 7 7.7 9.4 7.5 12.2 L11.1 12.2 Z" fill="currentColor"/>',
  bike: '<circle cx="6" cy="16" r="3.6" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="18" cy="16" r="3.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M6 16 10 8 15 8 18 16 M10 8 12.8 16 6 16 M15 8 14.2 6.2 M12.9 6.2 H15.5 M8.9 8 H11.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  walk: '<circle cx="13" cy="4.4" r="2" fill="currentColor"/><path d="M13 7.4 12.2 12.2 9.4 20.6 M12.2 12.2 14.6 15 15 20.6 M12.8 8.4 9.6 10.8 M12.8 8.4 16.2 10.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  camper: '<path d="M3 15.4 V8.2 C3 7.3 3.7 6.6 4.6 6.6 H13.6 L20.6 11.2 C20.9 11.4 21 11.7 21 12 V15.4 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M13.6 6.6 V11.2 H20.6 M3 11.2 H13.6" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="7.4" cy="16.9" r="1.8" fill="currentColor"/><circle cx="16.6" cy="16.9" r="1.8" fill="currentColor"/>',
  motorcycle: '<circle cx="5.6" cy="16.4" r="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="18.4" cy="16.4" r="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5.6 16.4 9.6 12.6 H13.6 L16 9.4 H18.2 L18.4 16.4 M13.6 12.6 15.2 16.4 M9.4 9.4 H12.4 L13.6 12.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  tuktuk: '<path d="M4.6 15.2 V9.4 C4.6 6.9 6.6 5 9.1 5 H14.2 C15.1 5 15.9 5.5 16.3 6.3 L18.2 10 H19.4 C20 10 20.4 10.4 20.4 11 V15.2 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.5 5 V10 H18.2 M9.5 10 H4.6" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="7.6" cy="16.9" r="1.8" fill="currentColor"/><circle cx="15.8" cy="16.9" r="1.8" fill="currentColor"/>',
  camera: '<path d="M4 7.6 H7.4 L9 5.6 H15 L16.6 7.6 H20 C20.66 7.6 21.2 8.14 21.2 8.8 V18 C21.2 18.66 20.66 19.2 20 19.2 H4 C3.34 19.2 2.8 18.66 2.8 18 V8.8 C2.8 8.14 3.34 7.6 4 7.6 Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13.2" r="3.3" fill="none" stroke="currentColor" stroke-width="1.7"/>',
  up: '<path d="M6 14.5 12 8.5 18 14.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  down: '<path d="M6 9.5 12 15.5 18 9.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  x: '<path d="M7 7 17 17 M17 7 7 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  chev: '<path d="M7 10 12 15 17 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  check: '<path d="M5.5 12.5 10 17 18.5 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  note: '<path d="M6 4 H14.5 L18.5 8 V20 H6 Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 11.5 H15.5 M9 15 H15.5 M9 18 H12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  plus: st('M12 5.5 V18.5 M5.5 12 H18.5', 2),
  play: '<path d="M8 5.2 18.6 12 8 18.8 Z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  pause: '<rect x="6.6" y="5" width="3.8" height="14" rx="1.1" fill="currentColor"/><rect x="13.6" y="5" width="3.8" height="14" rx="1.1" fill="currentColor"/>',
  undo: st('M8.5 5 4.5 9 8.5 13 M4.8 9 H14 C17.3 9 19.5 11.2 19.5 14 C19.5 16.8 17.3 19 14 19 H9'),
  redo: st('M15.5 5 19.5 9 15.5 13 M19.2 9 H10 C6.7 9 4.5 11.2 4.5 14 C4.5 16.8 6.7 19 10 19 H15'),
  link: st('M10.2 13.8 C8.6 12.2 8.6 9.9 10.2 8.3 L13 5.5 C14.6 3.9 17 3.9 18.5 5.5 C20.1 7 20.1 9.4 18.5 11 L17.2 12.3 M13.8 10.2 C15.4 11.8 15.4 14.1 13.8 15.7 L11 18.5 C9.4 20.1 7 20.1 5.5 18.5 C3.9 17 3.9 14.6 5.5 13 L6.8 11.7'),
  panel: '<rect x="3.5" y="5" width="17" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9.5 5.5 V18.5" stroke="currentColor" stroke-width="1.7"/>',
  search: '<circle cx="11" cy="11" r="6.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15.8 15.8 20 20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  images: '<rect x="3.5" y="7" width="13.5" height="12.5" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M7.5 7 V6 C7.5 5.1 8.2 4.4 9.1 4.4 H18.9 C19.8 4.4 20.5 5.1 20.5 6 V14.4 C20.5 15.3 19.8 16 18.9 16 H17" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 16.6 7.6 12.8 10.6 15.8 12.4 14 16.6 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  text: st('M5 6.5 H19 M5 11 H19 M5 15.5 H13'),
  file: st('M12 15 V4.5 M7.8 8.7 12 4.5 16.2 8.7 M5 14.5 V18 C5 19.1 5.9 20 7 20 H17 C18.1 20 19 19.1 19 18 V14.5'),
  download: st('M12 4.5 V15 M7.8 10.8 12 15 16.2 10.8 M5 14.5 V18 C5 19.1 5.9 20 7 20 H17 C18.1 20 19 19.1 19 18 V14.5'),
  loop: st('M5 12 C5 8.5 7.6 6.5 10.5 6.5 H18.5 M15.5 3.5 18.5 6.5 15.5 9.5 M19 12 C19 15.5 16.4 17.5 13.5 17.5 H5.5 M8.5 14.5 5.5 17.5 8.5 20.5'),
  music: '<path d="M9 17.2 V6.2 L19 4 v11.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.8" cy="17.4" r="2.3" fill="currentColor"/><circle cx="16.8" cy="15.4" r="2.3" fill="currentColor"/>',
  trash: st('M4.5 7 H19.5 M9.5 7 V5 H14.5 V7 M6.5 7 7.3 19.5 H16.7 L17.5 7 M10.2 10.5 V16 M13.8 10.5 V16', 1.7),
  help: '<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="1.7"/>' + st('M9.7 9.6 C9.8 8.2 10.8 7.4 12.1 7.4 C13.5 7.4 14.5 8.3 14.5 9.5 C14.5 11.4 12.1 11.4 12.1 13.4', 1.7) + '<circle cx="12.1" cy="16.4" r="1.05" fill="currentColor"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/>' + st('M4 10 H20 M8.4 3.5 V7 M15.6 3.5 V7', 1.7),
  dots: '<circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18" cy="12" r="1.6" fill="currentColor"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/>' + st('M15.5 8.5 V6.2 C15.5 5 14.5 4 13.3 4 H6.2 C5 4 4 5 4 6.2 V13.3 C4 14.5 5 15.5 6.2 15.5 H8.5', 1.7),
};

export const svgIcon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const cache = {};
// Rasterized large: vehicles reach ~200 device px in a 4K export.
export function iconImage(name, color, px = 384) {
  const key = `${name}|${color}`;
  if (cache[key]) return cache[key];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${px}" height="${px}">${ICONS[name].split('currentColor').join(color)}</svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
  return (cache[key] = img);
}
// The glyph's cast shadow, blurred inside the SVG itself: canvas filters are
// slow and missing in some browsers. Covers 1.5× the glyph's box.
export function iconShadow(name) {
  const key = `${name}|shadow`;
  if (cache[key]) return cache[key];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 36 36" width="384" height="384"><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.25"/></filter><g filter="url(#b)">${ICONS[name].split('currentColor').join('#000')}</g></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
  return (cache[key] = img);
}
export const preloadIcons = (names, colors) =>
  Promise.all(names.flatMap(n => [iconShadow(n), ...colors.map(c => iconImage(n, c))].map(i => i.decode().catch(() => {}))));
