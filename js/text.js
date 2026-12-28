// Canvas text helpers.
// Latin breaks between words, CJK between characters, explicit newlines are
// kept, and closing punctuation (。，」…) sticks to the token before it.
const CLOSE = '[\u3001\u3002\u3009\u300b\u300d\u300f\u3011\u3015\uff01\uff09\uff0c\uff0e\uff1a\uff1b\uff1f\u2026\u2019\u201d]*';
const CJK = '\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef';
const TOKEN = new RegExp(`\\s+|[${CJK}]${CLOSE}|[^\\s${CJK}]+${CLOSE}`, 'g');

export function wrapLines(ctx, text, maxW, maxLines = Infinity) {
  const lines = [], wide = s => ctx.measureText(s).width > maxW;
  for (const para of String(text).split('\n')) {
    let cur = '';
    for (const tok of para.match(TOKEN) || []) {
      if (!wide(cur + tok) || !cur.trim()) { cur += tok; continue; }
      lines.push(cur.trimEnd());
      cur = /^\s+$/.test(tok) ? '' : tok;
    }
    while (wide(cur) && cur.length > 1) {      // one token wider than the line
      let k = cur.length - 1;
      while (k > 1 && wide(cur.slice(0, k))) k--;
      lines.push(cur.slice(0, k)); cur = cur.slice(k);
    }
    lines.push(cur.trimEnd());
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last && wide(last + '…')) last = last.slice(0, -1);
  kept[maxLines - 1] = last + '…';
  return kept;
}

// Same lines, evenly filled: the narrowest width that needs no extra line, so a
// caption never leaves one word alone at the end.
const evened = new Map();
export function balanceLines(ctx, text, maxW, maxLines) {
  const key = `${text}|${ctx.font}|${Math.round(ctx.measureText(text).width)}|${Math.round(maxW)}|${maxLines}`;
  if (evened.has(key)) return evened.get(key);
  let best = wrapLines(ctx, text, maxW, maxLines);
  if (best.length > 1 && best.length < 5 && !best.at(-1).endsWith('…')) {
    const words = Math.max(...text.split(/\s+/).map(w => ctx.measureText(w).width));
    for (let lo = Math.max(words, maxW * 0.4), hi = maxW, i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2, lines = wrapLines(ctx, text, mid, maxLines);
      if (lines.length === best.length) { best = lines; hi = mid; } else lo = mid;
    }
  }
  if (evened.size > 200) evened.clear();
  evened.set(key, best);
  return best;
}

export function ellipsize(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let k = text.length;
  while (k > 1 && ctx.measureText(text.slice(0, k) + '…').width > maxW) k--;
  return text.slice(0, k).trimEnd() + '…';
}
