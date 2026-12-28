// A small colour picker of our own: shade, hue and hex, right by the swatch.
import { $, clamp } from './util.js';
import { closeMenu } from './menu.js';

export function toHSV(hex) {
  const n = parseInt(hex.slice(1), 16), [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(v => v / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max];
}
export function toHex([h, s, v]) {
  const f = n => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255); };
  return '#' + [f(5), f(3), f(1)].map(x => x.toString(16).padStart(2, '0')).join('');
}

let hsv = [0, 0, 1], use = null, anchor = null, stood = 0;
const show = (skipText) => {
  const box = $('#picker'), hex = toHex(hsv);
  box.style.setProperty('--h', `hsl(${hsv[0]} 100% 50%)`); box.style.setProperty('--now', hex);
  $('#shade i').style.cssText = `left:${hsv[1] * 100}%;top:${(1 - hsv[2]) * 100}%`;
  $('#hue').value = hsv[0];
  if (!skipText) $('#hex').value = hex.toUpperCase();
};
const apply = skipText => { show(skipText); use?.(toHex(hsv)); };
export function openPicker(el, hex, fn) {
  const box = $('#picker');
  if (!box.hidden) return closePicker();
  closeMenu();
  const next = toHSV(hex); hsv = next[1] ? next : [hsv[0], next[1], next[2]]; use = fn; anchor = el;     // greys keep the last hue
  box.hidden = false; show(); $('#shade').focus({ preventScroll: true });
  const r = el.getBoundingClientRect(); stood = r.top;
  const w = box.offsetWidth, h = box.offsetHeight, below = r.bottom + 10 + h < innerHeight - 8;
  box.classList.toggle('up', !below);
  box.style.left = `${clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8)}px`; box.style.top = `${below ? r.bottom + 10 : Math.max(8, r.top - 10 - h)}px`;
}
export function closePicker() { $('#picker').hidden = true; use = null; }
export function initPicker() {
  const box = $('#picker'), shade = $('#shade'), hex = $('#hex');
  const pick = e => { const r = shade.getBoundingClientRect(); hsv = [hsv[0], clamp((e.clientX - r.left) / r.width, 0, 1), 1 - clamp((e.clientY - r.top) / r.height, 0, 1)]; apply(); };
  shade.onpointerdown = e => { shade.setPointerCapture(e.pointerId); pick(e); shade.onpointermove = pick; };
  shade.onpointerup = shade.onpointercancel = () => { shade.onpointermove = null; };
  shade.onkeydown = e => {
    const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation(); hsv = [hsv[0], clamp(hsv[1] + d[0], 0, 1), clamp(hsv[2] + d[1], 0, 1)]; apply();
  };
  $('#hue').oninput = e => { hsv = [+e.target.value, hsv[1], hsv[2]]; apply(); };
  hex.oninput = () => { const m = hex.value.trim().match(/^#?([0-9a-f]{6})$/i); if (m) { const n = toHSV('#' + m[1].toLowerCase()); hsv = n[1] ? n : [hsv[0], n[1], n[2]]; apply(true); } };
  hex.onfocus = () => hex.select(); hex.onblur = () => show();
  box.onkeydown = e => { if (e.key === 'Escape' || (e.key === 'Enter' && e.target === hex)) { e.stopPropagation(); closePicker(); anchor?.focus(); } };
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !anchor?.contains(e.target)) closePicker(); }, true);
  document.addEventListener('scroll', () => { if (use && Math.abs(anchor.getBoundingClientRect().top - stood) > 3) closePicker(); }, true); addEventListener('resize', closePicker);
}
