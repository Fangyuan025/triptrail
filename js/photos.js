// Attached photos: decoded, downscaled once, and treated as immutable after
// that ({ id, blob, url, img }), so undo snapshots can share them freely.
import { uid } from './util.js';

const MAX_SIDE = 2048;

async function decode(blob) {
  const url = URL.createObjectURL(blob), img = new Image();
  img.src = url;
  try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw e; }
  return { url, img };
}

export async function photoFromBlob(blob, { asIs = false } = {}) {
  const first = await decode(blob);
  if (asIs) return { id: uid(), blob, ...first };
  const { naturalWidth: w0, naturalHeight: h0 } = first.img, sc = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w0 * sc)); c.height = Math.max(1, Math.round(h0 * sc));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // flatten transparency for JPEG
  g.imageSmoothingQuality = 'high';
  g.drawImage(first.img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(first.url);
  // re-encoding also drops EXIF, so exported trip files never leak metadata
  const small = await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.88));
  return { id: uid(), blob: small, ...await decode(small) };
}

export const photoFromDataURL = async url => photoFromBlob(await (await fetch(url)).blob());

export const toDataURL = blob => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result); r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});
