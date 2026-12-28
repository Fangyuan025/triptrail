// One self-drawn popover for every dropdown, plus toasts and status lines.
import { $, esc } from './util.js';
import { svgIcon } from './icons.js';
import { t } from './strings.js';

let owner = null;   // { key, anchor: () => Element, pick }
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
  menu.onclick = e => {
    const it = e.target.closest('.menu-item'); if (!it || !owner) return;
    const o = owner; closeMenu(true); o.pick(it.dataset.value);
  };
  menu.onkeydown = e => {
    e.stopPropagation();
    const items = [...menu.querySelectorAll('.menu-item')], i = items.indexOf(document.activeElement);
    const go = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (go !== undefined) { e.preventDefault(); items[go].focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(true); }
  };
  document.addEventListener('pointerdown', e => { if (owner && !e.target.closest('#menu, [aria-haspopup="listbox"]')) closeMenu(); });
  document.addEventListener('scroll', e => { if (e.target !== menu) closeMenu(); }, true);
  addEventListener('resize', () => closeMenu());
}

let timer = 0;
export function toast(msg, { action, run, ms = 3200 } = {}) {
  const el = $('#toast');
  el.textContent = ''; el.append(Object.assign(document.createElement('span'), { textContent: msg }));
  if (action) { const b = Object.assign(document.createElement('button'), { textContent: action }); b.onclick = () => { el.classList.remove('show'); run(); }; el.append(b); ms = Math.max(ms, 6000); }
  el.classList.add('show');
  clearTimeout(timer); timer = setTimeout(() => el.classList.remove('show'), ms);
}
export function status(key, vars) {
  const el = $('#status');
  el.hidden = !key;
  if (key) el.firstElementChild.textContent = t(key, vars);
}
