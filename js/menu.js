// One self-drawn popover for every dropdown, plus toasts and status lines.
import { $, esc } from './util.js';
import { svgIcon } from './icons.js';
import { glide } from './motion.js';
import { t } from './strings.js';

let owner = null;   // { key, anchor: () => Element, pick }
let typed = '', typedAt = 0;
/* items: { value, label, icon?, hint?, on?, danger? } | { head } | { sep } */
export function openMenu(next, items) {
  if (owner?.key === next.key) return closeMenu(true);
  closeMenu();
  const el = next.anchor(); if (!el) return;
  const menu = $('#menu'), ticks = items.some(i => i.on !== undefined);
  menu.innerHTML = items.map(it => it.sep ? '<div class="menu-sep"></div>' : it.head ? `<div class="menu-head">${esc(it.head)}</div>` : `
    <button class="menu-item ${it.on ? 'on' : ''} ${it.danger ? 'danger' : ''}" role="option" aria-selected="${!!it.on}" data-value="${esc(it.value)}" tabindex="-1">
      ${it.icon ? svgIcon(it.icon) : ''}<span class="menu-label">${esc(it.label)}</span>${it.hint ? `<span class="menu-hint">${esc(it.hint)}</span>` : ''}${ticks ? `<span class="tick">${it.on ? svgIcon('check') : ''}</span>` : ''}
    </button>`).join('');
  menu.hidden = false;
  const r = el.getBoundingClientRect();
  menu.style.minWidth = `${Math.max(180, r.width)}px`;
  const h = menu.offsetHeight, w = menu.offsetWidth, below = r.bottom + 6 + h <= innerHeight - 8;
  menu.classList.toggle('up', !below);
  menu.style.left = `${Math.max(8, Math.min(next.end ? r.right - w : r.left, innerWidth - w - 8))}px`;
  menu.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - 6 - h)}px`;
  owner = next;
  el.setAttribute('aria-expanded', 'true');
  (menu.querySelector('.on') || menu.querySelector('.menu-item'))?.focus({ preventScroll: true });
}
export function closeMenu(refocus) {
  if (!owner) return;
  const el = owner.anchor(); owner = null;
  if (el) { el.setAttribute('aria-expanded', 'false'); if (refocus) el.focus({ preventScroll: true }); }
  $('#menu').hidden = true;
}
export function initMenu() {
  const menu = $('#menu');
  menu.onpointermove = e => { const it = e.target.closest('.menu-item'); if (it && it !== document.activeElement) it.focus({ preventScroll: true }); };
  menu.onclick = e => {
    const it = e.target.closest('.menu-item'); if (!it || !owner) return;
    const o = owner; closeMenu(true); o.pick(it.dataset.value);
  };
  menu.onkeydown = e => {
    e.stopPropagation();
    const items = [...menu.querySelectorAll('.menu-item')], i = items.indexOf(document.activeElement);
    const go = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (go !== undefined) { e.preventDefault(); items[go].focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(true); }
    else if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey) {      // type to find
      typed = e.timeStamp - typedAt < 700 ? typed + e.key.toLowerCase() : e.key.toLowerCase(); typedAt = e.timeStamp;
      const from = typed.length > 1 ? i : i + 1;
      [...items.slice(from), ...items.slice(0, from)].find(it => it.querySelector('.menu-label').textContent.toLowerCase().startsWith(typed))?.focus();
    }
  };
  document.addEventListener('pointerdown', e => { if (owner && !e.target.closest('#menu, [aria-haspopup="listbox"]')) closeMenu(); }, true);
  document.addEventListener('scroll', e => { if (e.target !== menu) closeMenu(); }, true);
  addEventListener('resize', () => closeMenu());
  const bar = $('#toast'); bar.onpointerenter = () => { over = true; }; bar.onpointerleave = () => { over = false; };
}

/* ---- tooltips: drawn here so they can appear quickly and show the shortcut ---- */
const KEYS = {};
export const setTipKey = (id, keys) => { KEYS[id] = keys; };
export function initTips() {
  const tip = $('#tip'); let at = null, wait = 0, last = -1e4, x = 0, y = 0;
  const hide = () => { clearTimeout(wait); if (!tip.hidden) last = performance.now(); tip.hidden = true; at = null; };
  const show = el => {
    if (!el.isConnected || el.getAttribute('aria-expanded') === 'true') return;
    tip.innerHTML = esc(el.dataset.tip) + (KEYS[el.id] ? `<kbd>${KEYS[el.id]}</kbd>` : '');
    tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, below = r.bottom + 8 + h < innerHeight;
    tip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`;
    tip.style.top = `${below ? r.bottom + 8 : r.top - 8 - h}px`;
  };
  document.addEventListener('pointerover', e => {
    // the page moving under a resting pointer (a dialog closing, say) is not a question
    if (e.clientX === x && e.clientY === y) return;
    const el = e.pointerType === 'mouse' && e.target.closest?.('[data-tip]');
    if (el === at) return;
    hide(); if (!el || e.buttons) return;
    at = el; wait = setTimeout(show, performance.now() - last < 300 ? 0 : 520, el);
  });
  for (const ev of ['pointerdown', 'pointermove']) document.addEventListener(ev, e => { x = e.clientX; y = e.clientY; }, { capture: true, passive: true });
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'wheel']) document.addEventListener(ev, hide, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', hide);
}

let timer = 0, over = false;
export function toast(msg, { action, run, ms = 3200 } = {}) {
  const el = $('#toast');
  el.textContent = ''; el.append(Object.assign(document.createElement('span'), { textContent: msg }));
  if (action) { const b = Object.assign(document.createElement('button'), { textContent: action }); b.onclick = () => { el.classList.remove('show'); run(); }; el.append(b); ms = Math.max(ms, 6000); }
  // a new message while one is up gives a small nudge, so it is not missed
  if (el.classList.contains('show')) glide(el, [{ transform: 'translate(-50%, 5px)' }, { transform: 'translate(-50%, 0)' }], 240);
  el.classList.add('show');
  const close = () => { if (over) timer = setTimeout(close, 1200); else el.classList.remove('show'); };
  clearTimeout(timer); timer = setTimeout(close, ms);
}
export function status(key, vars) {
  const el = $('#status');
  el.hidden = !key;
  if (key) el.firstElementChild.textContent = t(key, vars);
}
