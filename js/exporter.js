/* Export. Every frame is posed, waited on until its tiles are in, painted and
   encoded, so the file is smooth however slow the machine or network is, and
   its size never depends on the window. Falls back to live capture only when
   the browser has no WebCodecs. */
import { S, emit } from './store.js';
import { ASPECTS } from './model.js';
import { clamp, nap } from './util.js';
import * as M from './map.js';
import * as pl from './player.js';
import { RATE, audioContext } from './audio.js';
import { drawSpace } from './scene.js';

const { P } = pl;
const even = v => Math.round(v / 2) * 2;
export function outputSize({ aspect, res } = S.settings) {
  const [w, h] = ASPECTS[aspect], k = res / Math.min(w, h);
  return [even(w * k), even(h * k)];
}
/* Lettering over moving imagery is the first thing a tight bitrate smears, so
   the encoder is asked for a constant quality and spends what each frame needs.
   Browsers that cannot do that get a generous bitrate instead. */
const quantizerFor = (codec, W, H) => (codec.startsWith('vp09') ? 54 : 23) + (Math.min(W, H) > 1500 ? 2 : 0);
const bitrateFor = (W, H, fps) => clamp(Math.round(W * H * (fps > 30 ? 45 : 30) * 0.3), 10_000_000, 80_000_000);
// bits per pixel as measured: imagery is several times busier than a drawn map
const BUSY = { 720: 0.365, 1080: 0.32, 2160: 0.15 };
export const estimateMB = (ms, s = S.settings) => {
  const [W, H] = outputSize(s), bits = W * H * s.fps * BUSY[s.res] * (s.fps > 30 ? 0.88 : 1) * (s.style === 'satellite' ? 1 : 0.28) * (s.format === 'webm' ? 1.5 : 1);
  return Math.max(1, Math.round((bits + 160_000) * ms / 8e9));
};

const VIDEO = {
  mp4: ['avc1.64002A', 'avc1.640033', 'avc1.640034', 'avc1.4D0033', 'avc1.640028', 'avc1.42E01F'],
  webm: ['vp09.00.41.08', 'vp09.00.51.08', 'vp8'],
};
// some drivers claim constant quality and then fail, so one frame is tried for real
async function holdsQuality(cfg, W, H) {
  let enc = null;
  try {
    if (!(await VideoEncoder.isConfigSupported(cfg)).supported) return false;
    let bytes = 0, err = null;
    enc = new VideoEncoder({ output: c => { bytes += c.byteLength; }, error: e => { err = e; } });
    enc.configure(cfg);
    const c = new OffscreenCanvas(W, H); c.getContext('2d').fillRect(0, 0, W, H);
    const frame = new VideoFrame(c, { timestamp: 0 });
    enc.encode(frame, { keyFrame: true, ...quality(cfg, W, H) }); frame.close();
    await enc.flush();
    return !err && bytes > 0;
  } catch { return false; } finally { if (enc && enc.state !== 'closed') enc.close(); }
}
const quality = (cfg, W, H) => (cfg.bitrateMode === 'quantizer' ? { [cfg.codec.startsWith('vp09') ? 'vp9' : 'avc']: { quantizer: quantizerFor(cfg.codec, W, H) } } : {});
async function pickVideo(format, W, H, fps) {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const codec of VIDEO[format].filter(c => /^(avc1|vp09)/.test(c)).slice(0, 3)) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
      const cfg = { codec, width: W, height: H, framerate: fps, bitrateMode: 'quantizer', hardwareAcceleration, latencyMode: 'quality' };
      if (await holdsQuality(cfg, W, H)) return cfg;
    }
  }
  for (const codec of VIDEO[format]) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
      const cfg = { codec, width: W, height: H, framerate: fps, bitrate: bitrateFor(W, H, fps), hardwareAcceleration, latencyMode: 'quality' };
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch { /* next */ }
    }
  }
  return null;
}
async function pickAudio(format) {
  if (typeof AudioEncoder === 'undefined') return null;
  for (const codec of format === 'mp4' ? ['mp4a.40.2', 'opus'] : ['opus']) {
    const cfg = { codec, sampleRate: RATE, numberOfChannels: 2, bitrate: 160_000 };
    try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return cfg; } catch { /* next */ }
  }
  return null;
}
async function encodeAudio(buf, volume, cfg, sink) {
  let err = null;
  const enc = new AudioEncoder({ output: sink, error: e => { err = e; } });
  enc.configure(cfg);
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L, step = 4800;
  for (let o = 0; o < buf.length; o += step) {
    const n = Math.min(step, buf.length - o), data = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { data[i] = L[o + i] * volume; data[n + i] = R[o + i] * volume; }
    const ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(o / RATE * 1e6), data });
    enc.encode(ad); ad.close();
  }
  await enc.flush(); enc.close();
  if (err) throw err;
}

let abort = null;
export const cancelExport = () => abort?.abort();

// → { blob, ext, W, H } or null when cancelled
export async function exportVideo(progress) {
  if (P.exporting) return null;
  pl.pause();
  if (!await pl.enter(0, progress)) return null;
  abort = new AbortController();
  const { signal } = abort, s = S.settings, [W, H] = outputSize(), at = P.t;
  P.exporting = true; emit('player');
  const area = document.getElementById('output'), ctx = area.getContext('2d', { alpha: true });
  let lock = null;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
  try {
    const track = s.volume > 0 ? await pl.getTrack(progress) : null;
    let format = s.format, video = await pickVideo(format, W, H, s.fps);
    if (!video && format === 'mp4') { video = await pickVideo('webm', W, H, s.fps); if (video) format = 'webm'; }
    if (signal.aborted) return null;
    progress('prep_map');
    M.map.setPixelRatio(W / P.tl.size[0]); pl.size(W, H);
    if (!video) return await recordLive({ track, W, H, ctx, progress, signal });

    const mod = await import(format === 'mp4' ? '../vendor/mp4-muxer.mjs' : '../vendor/webm-muxer.mjs');
    const audio = track && await pickAudio(format);
    const target = new mod.ArrayBufferTarget();
    const muxer = new mod.Muxer(format === 'mp4'
      ? { target, fastStart: 'in-memory', video: { codec: 'avc', width: W, height: H, frameRate: s.fps }, ...(audio && { audio: { codec: audio.codec === 'opus' ? 'opus' : 'aac', sampleRate: RATE, numberOfChannels: 2 } }) }
      : { target, video: { codec: video.codec === 'vp8' ? 'V_VP8' : 'V_VP9', width: W, height: H, frameRate: s.fps }, ...(audio && { audio: { codec: 'A_OPUS', sampleRate: RATE, numberOfChannels: 2 } }) });
    let err = null;
    const enc = new VideoEncoder({ output: (c, m) => { try { muxer.addVideoChunk(c, m); } catch (e) { err ||= e; } }, error: e => { err ||= e; } });
    enc.configure(video);
    M.setDetail(W / P.tl.size[0]);
    if (audio) await encodeAudio(track, s.volume, audio, (c, m) => muxer.addAudioChunk(c, m));

    const total = Math.max(2, Math.round(P.tl.total / 1000 * s.fps)), us = 1e6 / s.fps, t0 = performance.now();
    let misses = 0, ahead = -1;
    M.startClock();
    try {
      // two passes before the first frame, so its place names are already up
      pl.pose(0); await M.settle(20_000); M.setClock(-500); await M.settle(5_000);
      for (let i = 0; i < total; i++) {
        if (signal.aborted) return null;
        if (err) throw err;
        const t = i * 1000 / s.fps;
        P.t = t;
        M.setClock(t);
        const f = pl.pose(t);
        // wait for this frame's tiles; stop insisting if the network is gone
        const ok = await M.settle(misses > 6 ? 400 : 8_000);
        misses = ok ? 0 : misses + 1;
        drawSpace(ctx, W, H, W / P.tl.size[0], s, f.cam.center[0]);
        ctx.drawImage(M.map.getCanvas(), 0, 0, W, H);
        pl.overlay(ctx, f, W, H);
        const frame = new VideoFrame(area, { timestamp: Math.round(i * us), duration: Math.round(us) });
        enc.encode(frame, { keyFrame: i % (s.fps * 2) === 0, ...quality(video, W, H) }); frame.close();
        while (enc.encodeQueueSize > 6 && !err) await nap(3);
        if (i % 4 === 0) {
          const el = performance.now() - t0, p = (i + 1) / total;
          progress('rendering', { p: Math.round(p * 100) }, p, i > s.fps ? el / p - el : null);
          emit('time');
          await nap(0);                        // let the page breathe and Cancel work
        }
        // load what the next seconds need while this one encodes
        if (t - ahead > 900) { ahead = t; const next = []; for (let k = 1; k < 17; k++) next.push(pl.camAt(t + k * 400)); M.prefetch(next, 0); }
      }
      progress('finishing', {}, 1);
      await enc.flush();
      if (err) throw err;
    } finally { M.stopClock(); if (enc.state !== 'closed') enc.close(); }
    muxer.finalize();
    return { blob: new Blob([target.buffer], { type: `video/${format}` }), ext: format, W, H };
  } finally {
    lock?.release?.();
    abort = null; P.exporting = false; P.t = at;
    M.setDetail();
    pl.layout(); emit('player');
  }
}

// Last resort: capture the stage as it plays.
async function recordLive({ track, W, H, ctx, progress, signal }) {
  const type = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(m => window.MediaRecorder?.isTypeSupported(m));
  if (!type) throw new Error('no video encoder in this browser');
  const fps = S.settings.fps, stream = ctx.canvas.captureStream(fps);
  let node = null;
  if (track) {
    const ac = audioContext(), dest = ac.createMediaStreamDestination();
    node = ac.createBufferSource(); node.buffer = track; const g = ac.createGain(); g.gain.value = S.settings.volume; node.connect(g).connect(dest); dest.stream.getAudioTracks().forEach(a => stream.addTrack(a));
  }
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitrateFor(W, H, fps) }), chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise(r => { rec.onstop = r; });
  await M.prefetch(Array.from({ length: 60 }, (_, i) => pl.camAt(P.tl.total * i / 60)), 8000);
  pl.pose(0); await M.settle(6000);
  rec.start(500); node?.start();
  const t0 = performance.now();
  await new Promise(res => {
    const step = now => {
      const t = now - t0;
      if (signal.aborted || t >= P.tl.total) return res();
      const f = pl.pose(t); M.map.redraw();
      drawSpace(ctx, W, H, W / P.tl.size[0], S.settings, f.cam.center[0]); ctx.drawImage(M.map.getCanvas(), 0, 0, W, H); pl.overlay(ctx, f, W, H);
      P.t = t; progress('recording_live', {}, t / P.tl.total, P.tl.total - t); emit('time');
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  node?.stop(); rec.stop(); await done;
  return signal.aborted ? null : { blob: new Blob(chunks, { type: type.split(';')[0] }), ext: type.includes('mp4') ? 'mp4' : 'webm', W, H };
}
