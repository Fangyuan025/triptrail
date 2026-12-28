/* Soundtracks. The built-in tracks are small scores rendered with WebAudio to
   the exact length of the film, so they always end on a resolved chord. An
   uploaded file is looped and trimmed the same way. Both preview and export
   play the very same AudioBuffer. */
import { clamp } from './util.js';

export const RATE = 48000;
const hz = m => 440 * 2 ** ((m - 69) / 12);

// chords as MIDI notes (root first); `arp` picks chord tones per 8th note
const TRACKS = {
  drift: { bpm: 72, bars: 2, chords: [[50, 57, 62, 66, 69], [47, 54, 59, 62, 69], [43, 50, 59, 62, 66], [45, 52, 57, 61, 64]], home: [50, 57, 62, 66, 69],
    arp: [4, -1, 2, -1, 3, -1, -1, 1], pad: 0.95, cutoff: 900, arpGain: 0.3, arpOct: 12, bass: 0.5, drums: null, wet: 0.55 },
  golden: { bpm: 104, bars: 1, chords: [[48, 55, 60, 64, 67], [55, 59, 62, 67, 71], [45, 52, 57, 60, 64], [53, 57, 60, 65, 69]], home: [48, 55, 60, 64, 67],
    arp: [1, 3, 2, 4, 3, 2, 4, 3], pad: 0.5, cutoff: 1500, arpGain: 0.5, arpOct: 12, bass: 0.75, drums: { kick: [0, 4], clap: [2, 6], hat: [1, 3, 5, 7] }, wet: 0.24 },
  night: { bpm: 84, bars: 1, chords: [[45, 52, 55, 60, 64], [50, 57, 60, 65, 69], [43, 50, 53, 59, 64], [48, 55, 59, 64, 67]], home: [45, 52, 57, 60, 64],
    arp: [-1, 3, -1, 2, 4, -1, 3, -1], pad: 0.72, cutoff: 1050, arpGain: 0.42, arpOct: 0, bass: 0.85, drums: { kick: [0, 5], clap: [2, 6], hat: [0, 1, 2, 3, 4, 5, 6, 7], soft: true }, wet: 0.3, swing: 0.16 },
  summit: { bpm: 96, bars: 2, chords: [[50, 57, 62, 65, 69], [46, 53, 58, 62, 65], [41, 53, 57, 60, 65], [48, 55, 60, 64, 67]], home: [50, 57, 62, 65, 69],
    arp: [0, 2, 1, 2, 3, 2, 1, 2], pad: 0.8, cutoff: 1300, arpGain: 0.42, arpOct: 0, bass: 0.9, drums: { kick: [0, 3, 6], toms: [4, 7], clap: [] }, wet: 0.4, build: true },
};

// deterministic noise: the same track is identical every time
function noise(ctx, seconds, decay) {
  const n = Math.ceil(seconds * RATE), buf = ctx.createBuffer(2, n, RATE);
  let seed = 7;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 1073741823.5 - 1) * (decay ? Math.pow(1 - i / n, decay) : 1); }
  }
  return buf;
}

// Plays part of a score into a four-channel buffer: dry left/right, then what
// goes to the reverb. `from` is where the part starts in the film.
function perform(events, from, seconds) {
  const ctx = new OfflineAudioContext(4, Math.ceil(seconds * RATE), RATE), hiss = noise(ctx, 1, 0);
  const merge = ctx.createChannelMerger(4), stem = at => { const g = ctx.createGain(), sp = ctx.createChannelSplitter(2); g.channelCount = 2; g.channelCountMode = 'explicit'; g.connect(sp); sp.connect(merge, 0, at); sp.connect(merge, 1, at + 1); return g; };
  const dry = stem(0), send = stem(2);
  ctx.destination.channelInterpretation = 'discrete'; merge.connect(ctx.destination);
  const bus = (node, wet) => { node.connect(dry); if (wet) { const g = ctx.createGain(); g.gain.value = wet; node.connect(g).connect(send); } };
  for (const e of events) {
    const t0 = e.t0 - from, g = ctx.createGain();
    g.gain.value = 0;      // a start between two samples must not leak one at full level
    if (e.noise) {
      const b = ctx.createBufferSource(), fl = ctx.createBiquadFilter(); b.buffer = hiss; fl.type = e.type; fl.frequency.value = e.f; fl.Q.value = 0.8;
      g.gain.setValueAtTime(e.peak, t0); g.gain.exponentialRampToValueAtTime(0.0008, t0 + e.len);
      b.connect(fl).connect(g); bus(g, e.wet); b.start(t0, (e.t0 * 7.3) % 0.7); b.stop(t0 + e.len + 0.02);
      continue;
    }
    const { a, r, cut, len } = e, o = ctx.createOscillator(); o.type = e.type; o.frequency.setValueAtTime(e.f, t0); o.detune.value = e.detune;
    if (e.fall) o.frequency.exponentialRampToValueAtTime(e.fall, t0 + len);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(e.peak, t0 + a);
    g.gain.setTargetAtTime(0, t0 + Math.max(a, len - r), r / 2.5);
    let n = o;
    if (cut) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(cut, t0); lp.frequency.linearRampToValueAtTime(cut * 1.5, t0 + len * 0.5); lp.frequency.linearRampToValueAtTime(cut * 0.8, t0 + len); lp.Q.value = 0.5; n = n.connect(lp); }
    const pan = ctx.createStereoPanner(); pan.pan.value = e.pan;
    n.connect(g).connect(pan); bus(pan, e.wet);
    o.start(t0); o.stop(t0 + len + r * 3);
  }
  return ctx.startRendering();
}

const PART = 10;   // seconds; a long score is played in parts, side by side
async function render(events, dur, wet) {
  const parts = [];
  for (let from = 0; from < dur; from += PART) {
    const mine = events.filter(e => e.t0 >= from && e.t0 < Math.min(dur, from + PART));
    if (mine.length) parts.push({ from, seconds: Math.min(dur - from, Math.max(...mine.map(e => e.t0 + e.len + (e.r || 0) * 3)) - from + 0.05), mine });
  }
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * RATE), RATE), dry = ctx.createBuffer(2, ctx.length, RATE), send = ctx.createBuffer(2, ctx.length, RATE);
  await Promise.all(parts.map(async ({ from, seconds, mine }) => {
    const buf = await perform(mine, from, seconds), at = Math.round(from * RATE);
    for (let c = 0; c < 4; c++) {
      const to = (c < 2 ? dry : send).getChannelData(c % 2), d = buf.getChannelData(c), n = Math.min(d.length, to.length - at);
      for (let i = 0; i < n; i++) to[at + i] += d[i];
    }
  }));
  const comp = (threshold, ratio, attack, release, knee) => { const c = ctx.createDynamicsCompressor(); Object.entries({ threshold, ratio, attack, release, knee }).forEach(([k, v]) => { c[k].value = v; }); return c; };
  const glue = comp(-16, 3, 0.008, 0.22, 30), limit = comp(-10, 20, 0.001, 0.09, 3), verb = ctx.createConvolver(), level = ctx.createGain();
  verb.buffer = noise(ctx, 2.6, 3.2); level.gain.value = wet;
  const play = buffer => { const b = ctx.createBufferSource(); b.buffer = buffer; b.start(); return b; };
  play(dry).connect(glue); play(send).connect(level).connect(verb).connect(glue);
  glue.connect(limit).connect(ctx.destination);
  return ctx.startRendering();
}

// Integrated loudness (LUFS, ungated) after the usual K-weighting.
async function loudness(src) {
  const ctx = new OfflineAudioContext(2, src.length, RATE), b = ctx.createBufferSource(), shelf = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter();
  b.buffer = src; shelf.type = 'highshelf'; shelf.frequency.value = 1500; shelf.gain.value = 4; hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = -6;
  b.connect(shelf).connect(hp).connect(ctx.destination); b.start();
  const out = await ctx.startRendering();
  let sum = 0;
  for (let c = 0; c < 2; c++) for (const v of out.getChannelData(c)) sum += v * v;
  return -0.691 + 10 * Math.log10(sum / out.length + 1e-12);
}

function compose(id, dur) {
  const tr = TRACKS[id], events = [];
  const voice = (type, f, t0, len, peak, { a = 0.01, r = 0.1, cut = 0, pan = 0, detune = 0, wet = 1, fall = 0 } = {}) => { if (t0 < dur) events.push({ type, f, t0, len, peak, a, r, cut, pan, detune, wet, fall }); };
  const burst = (t0, len, peak, type, f, wet = 0.4) => { if (t0 < dur) events.push({ noise: true, type, f, t0, len, peak, wet }); };

  const beat = 60 / tr.bpm, eighth = beat / 2, barLen = beat * 4, step = barLen * tr.bars;
  // leave the last ~2 bars (at most 5 s) for the home chord to ring out
  const tail = clamp(barLen, 2.4, Math.min(5, dur * 0.35)), endAt = Math.max(barLen, Math.floor((dur - tail) / barLen) * barLen);
  const chordPad = (notes, t0, len, gain) => notes.forEach((n, i) => {
    for (const d of [-6, 6]) voice(i < 2 ? 'triangle' : 'sawtooth', hz(n), t0, len, 0.034 * gain * (i < 2 ? 1.5 : 0.7), { a: Math.min(1.1, len * 0.3), r: 1, cut: tr.cutoff, pan: (i / 4 - 0.5) * 0.9 * (d > 0 ? 1 : -1), detune: d });
  });
  for (let t0 = 0, c = 0; t0 < endAt - 0.01; t0 += step, c++) {
    const ch = tr.chords[c % 4], len = Math.min(step, endAt - t0), grow = clamp(0.45 + t0 / Math.min(endAt, 24), 0.45, 1), on = !tr.build || t0 >= barLen * 2;
    chordPad(ch, t0, len + 0.3, tr.pad);
    for (let e = 0; e * eighth < len - 0.01; e++) {
      const at = t0 + e * eighth + (e % 2 ? (tr.swing || 0) * eighth : 0), k = e % 8, pick = tr.arp[k];
      if (pick >= 0) {
        const f = hz(ch[pick] + tr.arpOct), g = 0.1 * tr.arpGain * grow * (k % 4 === 0 ? 1.2 : 0.9);
        voice('triangle', f, at, 0.5, g, { a: 0.006, r: 0.42, pan: (pick - 2) * 0.24 }); voice('sine', f * 2, at, 0.24, g * 0.35, { a: 0.004, r: 0.2, pan: (pick - 2) * 0.3 });
      }
      if (tr.bass && (k === 0 || (tr.drums && k === 5))) voice('sine', hz(ch[0] - 12), at, k === 0 ? beat * 2.2 : beat, 0.2 * tr.bass, { a: 0.012, r: 0.16, wet: 0.08 });
      const d = tr.drums; if (!d || t0 < barLen * (tr.build ? 0 : 1)) continue;
      const lvl = d.soft ? 0.72 : 1;
      if (d.kick.includes(k)) voice('sine', 128, at, 0.2, 0.42 * lvl * (on ? 1 : 0.6), { a: 0.002, r: 0.1, wet: 0.05, fall: 44 });
      if (on && d.clap.includes(k)) { burst(at, 0.15, 0.12 * lvl, 'bandpass', 1500); burst(at + 0.012, 0.1, 0.07 * lvl, 'bandpass', 2300); }
      if (d.hat?.includes(k)) burst(at, 0.045, (k % 2 ? 0.05 : 0.032) * lvl, 'highpass', 7800, 0.1);
      if (on && d.toms?.includes(k)) voice('sine', 170, at, 0.3, 0.2, { a: 0.003, r: 0.16, wet: 0.6, fall: 82 });
    }
  }
  chordPad(tr.home, endAt, dur - endAt + 0.5, tr.pad * 1.1);
  voice('sine', hz(tr.home[0] - 12), endAt, dur - endAt, 0.2 * tr.bass, { a: 0.02, r: 1.2, wet: 0.1 });
  tr.home.slice(1).forEach((n, i) => voice('triangle', hz(n + 12), endAt + i * 0.09, 1.6, 0.05 * tr.arpGain, { a: 0.006, r: 1.2, pan: (i - 1.5) * 0.35 }));
  return render(events, dur, tr.wet);
}

let decoded = { blob: null, buf: null };
async function decodeFile(blob) {
  if (decoded.blob !== blob) decoded = { blob, buf: await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer()) };
  return decoded.buf;
}
export const canDecode = blob => decodeFile(blob).then(() => true, () => false);

const memo = new Map();
// The finished soundtrack for a film of `ms` at full volume, or null when silent.
export async function soundtrack({ music }, file, ms) {
  if (music === 'none' || (music === 'file' && !file?.blob)) return null;
  const dur = ms / 1000, key = `${music}|${dur.toFixed(2)}`;
  const old = memo.get(key);
  if (old && old.blob === (music === 'file' ? file.blob : null)) return old.buf;
  const src = music === 'file' ? await decodeFile(file.blob) : await compose(music, dur);
  // built-in scores are levelled to the same loudness; uploads stay as mastered
  let gain = 1;
  if (music !== 'file') {
    let peak = 0;
    for (let c = 0; c < src.numberOfChannels; c++) for (const v of src.getChannelData(c)) if (v > peak) peak = v; else if (-v > peak) peak = -v;
    gain *= Math.min(10 ** ((-14 - await loudness(src)) / 20), 0.89 / Math.max(peak, 0.05));
  }
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * RATE), RATE), node = ctx.createBufferSource(), g = ctx.createGain(), out = Math.min(1.6, dur / 4);
  node.buffer = src; node.loop = music === 'file';
  g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(gain, music === 'file' ? 0.25 : 0.04);
  g.gain.setValueAtTime(gain, dur - out); g.gain.linearRampToValueAtTime(0, dur);
  node.connect(g).connect(ctx.destination); node.start();
  const buf = await ctx.startRendering();
  memo.clear(); memo.set(key, { buf, blob: music === 'file' ? file.blob : null });
  return buf;
}

/* ---- playback ---- */
let live = null, playing = null, knob = null;
export const audioContext = () => (live ||= new AudioContext({ sampleRate: RATE }));
export function playBuffer(buf, offsetMs = 0, onEnd, volume = 1) {
  stopBuffer();
  if (!buf || offsetMs / 1000 >= buf.duration) return;
  const ctx = audioContext(); ctx.resume();
  const node = ctx.createBufferSource(); node.buffer = buf;
  const g = ctx.createGain(); g.gain.setValueAtTime(offsetMs ? 0 : volume, ctx.currentTime); if (offsetMs) g.gain.setTargetAtTime(volume, ctx.currentTime, 0.012);
  node.connect(g).connect(ctx.destination); knob = g;
  node.onended = () => { if (playing === node) { playing = null; onEnd?.(); } };
  node.start(0, offsetMs / 1000); playing = node;
}
// fades over a few milliseconds: cutting a waveform short is heard as a click
export function stopBuffer() {
  const n = playing, g = knob; playing = knob = null; if (!n) return;
  try { g.gain.cancelScheduledValues(live.currentTime); g.gain.setTargetAtTime(0, live.currentTime, 0.012); n.stop(live.currentTime + 0.08); } catch { /* already ended */ }
}
export function setVolume(v) { if (knob) knob.gain.setTargetAtTime(v, live.currentTime, 0.02); }
