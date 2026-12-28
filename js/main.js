// Boot and wiring.
import { $, $$, debounce, downloadBlob, fileSlug, timecode } from './util.js';
import { S, boot, canRedo, canUndo, change, on, openTrip, redo, undo } from './store.js';
import { decodeShare, encodeShare, fromCompact, toCompact } from './model.js';
import { svgIcon } from './icons.js';
import { fillText, t } from './strings.js';
import { initMenu, initTips, setTipKey, status, toast } from './menu.js';
import { initPicker } from './color.js';
import { glide } from './motion.js';
import { addFromMap, dropFiles, initTripPanel, renderStops } from './trip-panel.js';
import { initControls, syncControls } from './controls.js';
import { initDock, jump, renderStrip, sync } from './dock.js';
import { loadCountries } from './countries.js';
import { traceAll } from './routing.js';
import { loadFonts } from './scene.js';
import * as player from './player.js';
import * as M from './map.js';
import { cancelExport, exportVideo } from './exporter.js';

const { P } = player;

/* ---- reacting to edits ---- */
let seen = {};
const trace = debounce(async () => { await traceAll(); renderAll(); }, 250);
const refilm = debounce(() => player.rebuild(), 160);
// settings the film can take on without stopping, and those that only reframe it
const EASY = ['title', 'subtitle', 'accent', 'typeface', 'labels', 'counter', 'countries', 'stats', 'glow', 'mapLabels', 'units', 'watermark', 'pace'], CUTS = ['camera', 'aspect'], SILENT = ['volume', 'res', 'fps', 'format'];
function renderAll() { renderStops(); if (!P.on) { M.refreshTrip(); renderStrip(); } }

on('change', ({ what, fit, opened }) => {
  const s = S.settings, moved = k => seen[k] !== s[k];
  const style = moved('style'), shape = moved('globe') || moved('terrain'), look = style || shape || ['mapLabels', 'countries', 'glow', 'labels', 'camera'].some(moved), color = moved('accent'), lines = moved('globe') || moved('roads');
  const all = Object.keys(s).filter(moved), only = (...lists) => what === 'look' && all.every(k => lists.flat().includes(k));
  const quiet = only(SILENT), easy = only(EASY, SILENT), cut = only(EASY, SILENT, CUTS);
  seen = { ...s };
  if (opened && P.on) player.exit();
  syncControls();
  $('#trip-name').textContent = s.title.trim() || t('untitled');
  document.title = `${s.title.trim() || t('untitled')} · TripTrail`;
  $('#btn-undo').disabled = !canUndo(); $('#btn-redo').disabled = !canRedo();
  if (M.map) {
    if ((style || shape) && !opened) M.veil();
    // a new projection can hold the page up for a moment: let the switch start moving first
    if (style) M.applyStyle(); else if (shape && !document.hidden) requestAnimationFrame(() => setTimeout(M.applyLook)); else if (look) M.applyLook(); else if (color) M.tint();
    document.body.classList.toggle('map-loading', !M.isReady());
    if (what !== 'look' || lines) { renderAll(); trace(); } else renderStrip();
    if (moved('units') || what === 'look') renderStops();
    if (fit) M.fitTrip(opened);
  }
  if (P.on && !quiet) { if (cut) player.refresh(!easy); else refilm(); }
});
on('style', () => document.body.classList.remove('map-loading'));
on('hover', h => M.light(h));
on('legs', debounce(() => { if (!P.on) M.refreshTrip(); }, 60));
on('style-failed', id => { toast(t('style_failed')); if (id !== 'satellite') change(s => { s.settings.style = 'satellite'; }, { what: 'look' }); });
on('save', k => { $('#save-state').textContent = t({ saved: 'saved', saving: 'saving', off: 'save_off' }[k]); });

/* ---- export ---- */
async function runExport() {
  if (S.stops.length < 2) return toast(t('need_two'));
  if (P.exporting || P.busy) return;
  const box = $('#render'), label = $('#render-label'), left = $('#render-left'), bar = $('#render .bar i');
  const progress = (key, vars, p = 0, eta = null) => {
    status(); box.hidden = false; label.textContent = t(key, vars); bar.style.transform = `scaleX(${p})`;
    left.textContent = eta === null ? '' : t('left', { t: timecode(eta + 999) });
    document.title = key === 'rendering' ? `${vars.p}% · TripTrail` : document.title;
  };
  try {
    const out = await exportVideo(progress);
    if (out) showResult(out); else toast(t('export_cancel'));
  } catch (e) { console.error(e); toast(t('export_fail', { e: e?.message || e }), { ms: 7000 }); }
  box.hidden = true; document.title = `${S.settings.title.trim() || t('untitled')} · TripTrail`;
}
function showResult({ blob, ext, W, H }) {
  const dlg = $('#dlg-done'), video = $('#done-video'), name = `${fileSlug(S.settings.title)}.${ext}`, file = new File([blob], name, { type: blob.type });
  const url = URL.createObjectURL(blob);
  video.src = url; video.play().catch(() => {});
  $('#done-meta').textContent = `${W}×${H} · ${timecode(P.tl.total)} · ${(blob.size / 1e6).toFixed(1)} MB`;
  $('#done-save').onclick = () => downloadBlob(blob, name);
  $('#done-share').hidden = !navigator.canShare?.({ files: [file] });
  $('#done-share').onclick = () => navigator.share({ files: [file], title: S.settings.title }).catch(() => {});
  dlg.onclose = () => { video.pause(); setTimeout(() => { if (video.src === url) { video.removeAttribute('src'); video.load(); } URL.revokeObjectURL(url); }, 300); };      // once it has faded out
  dlg.showModal(); $('#done-save').focus();
}

/* ---- sharing ---- */
async function share() {
  if (!S.stops.length) return toast(t('need_two'));
  const url = `${location.origin}${location.pathname}#t=${await encodeShare(toCompact(S.stops, S.settings))}`;
  try { await navigator.clipboard.writeText(url); toast(t('link_copied')); }
  catch { $('#link-value').value = url; $('#dlg-link').showModal(); $('#link-value').select(); }
}
async function openShared() {
  const code = location.hash.match(/^#t=(.+)$/)?.[1]; if (!code) return false;
  history.replaceState(null, '', location.pathname + location.search);
  try { const { points, settings } = fromCompact(await decodeShare(code)); openTrip({ stops: points, settings }); toast(t('opened_shared')); return true; }
  catch (e) { console.warn(e); toast(t('bad_link')); return false; }
}

/* ---- chrome ---- */
let tab = null;
const places = {};                    // how far down each tab was
function underline() {
  const b = $('[data-tab][aria-selected=true]'), bar = $('.tabs'); if (!b) return;
  bar.style.setProperty('--x', `${b.offsetLeft}px`); bar.style.setProperty('--w', b.offsetWidth);
}
function selectTab(name) {
  document.body.classList.remove('panel-closed');
  if (tab === name) return;
  const pane = $('#panel .scroll'), order = ['trip', 'look', 'video'], way = tab ? Math.sign(order.indexOf(name) - order.indexOf(tab)) : 0;
  places[tab] = pane.scrollTop; tab = name;
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of $$('[data-pane]')) p.hidden = p.dataset.pane !== name;
  pane.scrollTop = places[name] || 0; underline();
  if (way) glide($(`[data-pane="${name}"]`), [{ opacity: 0, transform: `translateX(${way * 10}px)` }, { opacity: 1, transform: 'none' }], 220);
}
const togglePanel = () => document.body.classList.toggle('panel-closed');
const mod = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl';
function fillPage() {
  fillText();
  for (const [id, keys] of [['btn-undo', `${mod} Z`], ['btn-redo', `${mod} ⇧ Z`], ['btn-panel', `${mod} \\`], ['btn-help', '?'], ['btn-play', 'Space'], ['btn-edit', 'Esc']]) setTipKey(id, keys);
  $('#keys').innerHTML = [['k_space', 'Space'], ['k_arrows', '←', '→'], ['k_jump', '↑', '↓'], ['k_esc', 'Esc'], ['k_undo', `${mod} Z`, `${mod} ⇧ Z`], ['k_export', `${mod} E`], ['k_panel', `${mod} \\`]].map(([k, ...keys]) => `<dt>${t(k)}</dt><dd>${keys.map(x => `<kbd>${x}</kbd>`).join('')}</dd>`).join('');
}
// Space means play, as in any video tool, even right after clicking a button.
// It presses the focused button only when that was reached with the keyboard.
// Focus rings, too, are only for people moving around with Tab.
let byKey = false;
const keys = on => { byKey = on; document.body.classList.toggle('by-key', on); };
addEventListener('pointerdown', () => keys(false), true);
addEventListener('keydown', e => { if (e.key === 'Tab') keys(true); }, true);
function shortcuts(e) {
  const cmd = e.metaKey || e.ctrlKey, typing = e.target.closest?.('input:not([type=checkbox]):not([type=range]), textarea'), k = e.key.toLowerCase();
  if ($('dialog[open]') || P.exporting) return;
  const act = cmd ? { e: runExport, '\\': togglePanel, ...(typing ? {} : { z: e.shiftKey ? redo : undo, y: redo }) }[k]
    : typing ? null : { ' ': () => player.toggle(status), escape: () => player.exit(), arrowup: () => jump(-1), arrowdown: () => jump(1),
      arrowleft: () => player.seek(P.t - (e.shiftKey ? 5000 : 1000), status), arrowright: () => player.seek(P.t + (e.shiftKey ? 5000 : 1000), status), '?': () => $('#dlg-keys').showModal() }[k];
  if (!act || (k === ' ' && byKey && e.target.closest?.('button, input') && e.target.id !== 'btn-play') || (k.startsWith('arrow') && e.target.closest?.('input, .maplibregl-map'))) return;
  if (k === ' ' && e.target.closest?.('button, input')) e.target.blur();
  e.preventDefault(); if (!e.repeat || k !== ' ') act();
}
function dropZone() {
  let depth = 0; const has = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (has(e)) { depth++; $('#drop').hidden = false; } });
  addEventListener('dragleave', e => { if (has(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } });
  addEventListener('dragover', e => { if (has(e)) e.preventDefault(); });
  addEventListener('drop', e => { if (!has(e)) return; e.preventDefault(); depth = 0; $('#drop').hidden = true; if (!P.exporting) dropFiles(e.dataTransfer.files); });
}

async function start() {
  for (const el of $$('[data-i]')) el.innerHTML = svgIcon(el.dataset.i);
  $('#btn-play').innerHTML = svgIcon('play') + svgIcon('pause');
  initControls(); initTripPanel(); initMenu(); initTips(); initPicker(); initDock(); fillPage(); player.initStage(status, on => svgIcon(on ? 'play' : 'pause')); dropZone(); selectTab('trip');
  for (const b of $$('[data-tab]')) b.onclick = () => selectTab(b.dataset.tab);
  on('tab', selectTab);
  $('#btn-panel').onclick = togglePanel; $('#btn-undo').onclick = undo; $('#btn-redo').onclick = redo;
  $('#btn-help').onclick = () => $('#dlg-keys').showModal();
  $('#btn-share').onclick = share; $('#btn-export').onclick = $('#btn-export-2').onclick = runExport;
  $('#btn-edit').onclick = player.exit; $('#btn-cancel').onclick = cancelExport;
  for (const d of $$('dialog')) d.onclick = e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); };
  addEventListener('keydown', shortcuts); addEventListener('hashchange', openShared);
  addEventListener('beforeunload', e => { if (P.exporting) e.preventDefault(); });

  const code = location.hash.startsWith('#t=');
  if (!(code && await openShared())) await boot();
  // the map comes up on the trip it already knows
  const map = M.initMap();
  // the picture follows the window and the panel frame by frame, and sharpens at the end
  const sharpen = debounce(() => player.layout(), 90);
  new ResizeObserver(() => { player.layout(true); if (P.on) sharpen(); }).observe($('#stage-area'));
  // a press that closes a menu or ends some typing does only that
  let busy = false;
  addEventListener('pointerdown', () => { const a = document.activeElement; busy = ['#menu', '#picker', '#results'].some(x => !$(x).hidden) || !!a?.closest?.('#stops input, #stops textarea, .heading-fields'); }, true);
  M.onTap((lng, lat) => { if (!P.on && !busy) addFromMap(lng, lat); });
  renderAll(); M.fitTrip(true); $('#save-state').textContent = t('saved');
  loadFonts().then(underline); addEventListener('resize', underline);
  loadCountries().then(renderAll);
  await M.whenReady(); renderAll(); trace();
}
start();
window.triptrail = { S, P, player, change, map: M, exportVideo, sync };
