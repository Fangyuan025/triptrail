// Small helpers shared by every module.
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const uid = () => Math.random().toString(36).slice(2, 9);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// A pause that keeps its pace in background tabs, where page timers are slowed
// to one a second: the waiting happens in a worker.
let timers = null, napId = 0;
const napping = new Map();
export function nap(ms) {
  if (typeof Worker === 'undefined') return sleep(ms);
  if (!timers) {
    timers = new Worker(URL.createObjectURL(new Blob(['onmessage = e => setTimeout(() => postMessage(e.data[0]), e.data[1])'], { type: 'text/javascript' })));
    timers.onmessage = e => { napping.get(e.data)?.(); napping.delete(e.data); };
  }
  return new Promise(r => { napping.set(++napId, r); timers.postMessage([napId, ms]); });
}

export const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
export const easeOutBack = t => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

export function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// m:ss, or m:ss.d with a tenth
export function timecode(ms, tenth = false) {
  const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60), r = s - m * 60;
  return tenth ? `${m}:${(Math.floor(r * 10) / 10).toFixed(1).padStart(4, '0')}` : `${m}:${String(Math.floor(r)).padStart(2, '0')}`;
}

export function fileSlug(name) {
  return (name || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'triptrail';
}

// 'demo-journey_2.gpx' → 'Demo journey 2'
export const titleFromFile = name => { const s = name.replace(/\.[^.]+$/, '').replace(/[-_\s]+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
export function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
