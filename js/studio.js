// Studio listening (optional). The browser's own speech engine still hears the wake word and decides when you have finished; this adds a second
// opinion: the audio of that sentence is levelled (so a whisper is as loud as a shout), sent to OpenAI's speech-to-text with a list of your
// words (cities, brokers, Freight Signal terms) as a hint, and that text replaces the browser's guess. It needs an OpenAI key and is off
// until you turn it on in Settings. The pure helpers here are tested; the recorder needs a microphone.
import { getSecret } from './store.js';

export const RATE = 16000;

/** Average neighbouring samples down to `to` Hz. */
export function downsample(buf, from, to = RATE) {
  if (to >= from) return Float32Array.from(buf);
  const ratio = from / to, out = new Float32Array(Math.floor(buf.length / ratio));
  for (let i = 0, at = 0; i < out.length; i++) {
    const end = Math.min(buf.length, Math.round((i + 1) * ratio));
    let sum = 0, n = 0;
    for (; at < end; at++) { sum += buf[at]; n++; }
    out[i] = n ? sum / n : 0;
  }
  return out;
}
export const rms = s => { let t = 0; for (let i = 0; i < s.length; i++) t += s[i] * s[i]; return s.length ? Math.sqrt(t / s.length) : 0; };

/** Makes quiet speech loud: scales so the loudest part reaches `target`, but never lifts pure hiss (gain is capped). */
export function normalize(samples, { target = .9, maxGain = 40, floor = .003 } = {}) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
  if (peak < floor) return Float32Array.from(samples);
  const gain = Math.min(maxGain, target / peak), out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = Math.max(-1, Math.min(1, samples[i] * gain));
  return out;
}

/** 16-bit mono WAV. */
export function toWav(samples, rate = RATE) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return new Uint8Array(buf);
}

/** The hint that goes with the audio: your words, once each, most useful first, short enough to be read. */
export function promptFor(vocab = [], limit = 700) {
  const seen = new Set(), out = [];
  for (const w of vocab) { const t = String(w || '').trim(), k = t.toLowerCase(); if (t && !seen.has(k)) { seen.add(k); out.push(t); } }
  let text = 'Jarvis, Freight Signal, load board, carrier database. ';
  for (const w of out) { if ((text + w).length + 2 > limit) break; text += `${w}, `; }
  return text.replace(/, $/, '.');
}

// What a speech model writes when it was given silence or noise.
const GHOSTS = /^(?:thank you[.!]?|thanks for watching[.!]?|you|bye[.!]?|\.+|subtitles by .*|please subscribe.*)$/i;
export const isGhost = t => !String(t || '').trim() || GHOSTS.test(String(t).trim());

/** The last few seconds of what the microphone heard, at 16 kHz. */
export class Ring {
  constructor(seconds = 20, rate = RATE) { this.rate = rate; this.buf = new Float32Array(seconds * rate); this.at = 0; this.filled = 0; }
  push(chunk) {
    for (let i = 0; i < chunk.length; i++) { this.buf[this.at] = chunk[i]; this.at = (this.at + 1) % this.buf.length; }
    this.filled = Math.min(this.buf.length, this.filled + chunk.length);
  }
  last(ms) {
    const n = Math.min(this.filled, Math.round(ms / 1000 * this.rate)), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.buf[(this.at - n + i + this.buf.length * 2) % this.buf.length];
    return out;
  }
}

let ring = null, ctx = null, stream = null, node = null;
export const recording = () => !!ring;
export async function start() {
  if (ring || !navigator.mediaDevices?.getUserMedia) return false;
  try {
    // Echo cancellation and automatic gain make a whisper usable.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    ctx = new AC();
    const src = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(4096, 1, 1);
    ring = new Ring(25, RATE);
    node.onaudioprocess = e => ring?.push(downsample(e.inputBuffer.getChannelData(0), ctx.sampleRate));
    src.connect(node); node.connect(ctx.destination);
    return true;
  } catch { stop(); return false; }
}
export function stop() {
  try { node?.disconnect(); } catch { /* already gone */ }
  stream?.getTracks().forEach(t => t.stop());
  ctx?.close?.().catch(() => {});
  ring = null; ctx = null; stream = null; node = null;
}
/** How loud was the last stretch (0..1)? */
export const level = ms => (ring ? rms(ring.last(ms)) : 0);

/** The last `ms` milliseconds, as text. Throws with a plain reason; returns '' for silence. */
export async function hear(ms, vocab = []) {
  const key = getSecret('openai');
  if (!key) throw new Error('add an OpenAI key under Connections to use studio listening');
  if (!ring) throw new Error('the microphone is not open for studio listening');
  const raw = ring.last(Math.min(24000, ms));
  if (raw.length < RATE * .3 || rms(raw) < .0008) return '';
  const wav = toWav(normalize(raw));
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', 'whisper-1'); form.append('language', 'en'); form.append('temperature', '0'); form.append('response_format', 'text');
  form.append('prompt', promptFor(vocab));
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!res.ok) throw new Error(res.status === 401 ? 'the OpenAI key was rejected' : `speech service error ${res.status}`);
  const text = (await res.text()).trim();
  return isGhost(text) ? '' : text;
}
