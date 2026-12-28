// How things move. Rows slide to their new places, editors unfold, and views
// dissolve into each other. All of it stands still under "reduce motion".
export const EASE = 'cubic-bezier(.2, .75, .25, 1)';
const quiet = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const calm = () => !!quiet?.matches || document.hidden;

const running = new WeakMap();
const rest = el => { running.get(el)?.cancel(); running.delete(el); };
export function glide(el, frames, ms = 260, options = {}) {
  if (calm()) return null;
  rest(el);
  const a = el.animate(frames, { duration: ms, easing: EASE, ...options });
  running.set(el, a);
  return a;
}

// Changes a layout, then slides every row from where it was to where it is.
// `rows()` lists [key, element, mark]; the mark is the part whose position counts.
export function flip(rows, change, ms = 280) {
  if (calm()) return change();
  const top = ([, el, mark]) => (mark || el).getBoundingClientRect().top;
  const before = new Map(rows().map(r => [r[0], top(r)]));
  change();
  const now = rows();
  now.forEach(r => rest(r[1]));
  const after = now.map(top);         // measured together, so nothing reflows twice
  now.forEach(([key, el], i) => {
    const d = before.get(key) - after[i];
    if (Math.abs(d) > 0.5) glide(el, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], ms);
  });
}

// Unfolds an element at the pace its neighbours make room for it.
export const unfold = (el, ms = 280) => glide(el, [{ clipPath: 'inset(0 0 100% 0)', opacity: 0.2 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }], ms);

// Leaves a copy behind that fades (or folds) away while the original is gone.
export function leave(el, box, { fold = false, ms = 220 } = {}) {
  if (calm()) return;
  const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(), ghost = el.cloneNode(true);
  if (!r.height) return;
  ghost.classList.remove('stop'); ghost.classList.add('ghost'); ghost.removeAttribute('data-id'); ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
  Object.assign(ghost.style, { top: `${r.top - b.top}px`, left: `${r.left - b.left}px`, width: `${r.width}px`, transform: 'none' });
  box.append(ghost);
  const a = ghost.animate(fold ? [{ clipPath: 'inset(0 0 0 0)', opacity: 1 }, { clipPath: 'inset(0 0 100% 0)', opacity: 0 }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }], { duration: ms, easing: EASE, fill: 'forwards' });
  a.onfinish = a.oncancel = () => ghost.remove();
}

// A still picture of `layers` (canvases) laid over `box`, fading out to reveal
// whatever changed underneath. Returns a function that starts the fade.
export function still(layers, box, { after, cls = 'still' } = {}) {
  if (calm()) return () => {};
  const b = box.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2), c = document.createElement('canvas');
  c.className = cls; c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  if (!c.width || !c.height) return () => {};
  const ctx = c.getContext('2d');
  for (const el of layers) {
    const r = el.getBoundingClientRect();
    if (el.width > 2 && r.width) ctx.drawImage(el, (r.left - b.left) * k, (r.top - b.top) * k, r.width * k, r.height * k);
  }
  after ? after.after(c) : box.append(c);
  let gone = false;
  return (ms = 320) => {
    if (gone) return; gone = true;
    const a = c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in-out', fill: 'forwards' });
    a.onfinish = a.oncancel = () => c.remove();
  };
}
