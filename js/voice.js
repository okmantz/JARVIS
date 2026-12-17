// Speech in and out using the browser's built-in engines.
import { state } from './store.js';
import { matchVoice, VOICES } from './voices.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = !!SR;
export const canSpeak = 'speechSynthesis' in window;

let rec = null, mode = 'off', speaking = false, awaitingUntil = 0, handlers = {}, restartTimer;
let generation = 0, fakeTimers = [], pinned = false;
const hidden = () => document.hidden && !pinned && !state.settings.keepListening; // the floating widget keeps the wake word alive

export function init(h) {
  handlers = h; if (canSpeak) speechSynthesis.onvoiceschanged = () => handlers.voices?.();
  // Browsers end speech sessions on their own; if Jarvis should be listening and is not, start again.
  setInterval(() => { if (SR && state.settings.wake && mode === 'off' && !speaking && !hidden()) start('wake'); }, 4000);
}
// iPhones only allow speech after it has been started once from a tap.
if (canSpeak) addEventListener('pointerdown', () => speechSynthesis.speak(new SpeechSynthesisUtterance('')), { once: true });

export const voices = () => canSpeak ? speechSynthesis.getVoices() : [];
export function setPinned(on) { pinned = on; }

function pickVoice() {
  const all = voices();
  return all.find(v => v.name === state.settings.voice) || matchVoice(all, state.settings.voicePreset);
}

function start(newMode) {
  stopRec();
  if (!SR) return handlers.error?.('Voice input is not supported in this browser. Use Chrome, Edge, or Safari.');
  mode = newMode;
  rec = new SR();
  rec.lang = 'en-US';
  rec.continuous = newMode === 'wake';
  rec.interimResults = true;
  rec.onresult = e => {
    let interim = '';
    handlers.heard?.();
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i], t = r[0].transcript.trim();
      if (!r.isFinal) { interim += t; continue; }
      if (speaking) continue;
      if (mode === 'wake') {
        const m = t.match(/\b(?:jarvis|jervis|travis)\b[ ,.!?]*(.*)$/i);
        if (m && m[1]) handlers.command(m[1]);
        else if (m) { awaitingUntil = Date.now() + 8000; handlers.awake(); }
        else if (Date.now() < awaitingUntil) { awaitingUntil = 0; handlers.command(t); }
      } else handlers.command(t);
    }
    handlers.interim?.(interim);
  };
  rec.onerror = e => {
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) {
      mode = 'off'; state.settings.wake = false;
      handlers.error?.('I need microphone permission. Check your browser settings.');
    } else if (e.error === 'network') handlers.error?.('Speech recognition needs an internet connection.');
  };
  rec.onend = () => {
    handlers.interim?.('');
    if (mode === 'wake') restartTimer = setTimeout(() => { if (mode === 'wake' && !hidden() && !speaking) start('wake'); }, 400);
    else { mode = 'off'; rec = null; if (state.settings.wake && !speaking) restartTimer = setTimeout(() => start('wake'), 400); }
    handlers.state?.();
  };
  try { rec.start(); } catch { /* already starting */ }
  handlers.state?.();
}
function stopRec() {
  clearTimeout(restartTimer);
  if (rec) { rec.onend = rec.onresult = rec.onerror = null; try { rec.abort(); } catch { /* ignore */ } rec = null; }
}
export const listening = () => mode;
export function toggleTalk() {
  if (mode === 'once') { stopRec(); mode = 'off'; if (state.settings.wake) start('wake'); handlers.state?.(); return; }
  hush(); start('once');
}
export function setWake(on) { state.settings.wake = on; if (on) start('wake'); else { stopRec(); mode = 'off'; handlers.state?.(); } }
export function resume() { if (state.settings.wake && !speaking && !hidden()) start('wake'); }
function clearFake() { fakeTimers.forEach(clearTimeout); fakeTimers = []; }
export function hush() {
  generation++; clearFake();
  if (canSpeak) speechSynthesis.cancel();
  speaking = false; handlers.caption?.(null); handlers.state?.();
}
export const isSpeaking = () => speaking;

const strength = w => Math.min(1, .42 + w.length * .075);
// Some voices never report word boundaries, so estimate the rhythm from the text.
function estimate(chunk, rate) {
  let at = 0;
  for (const m of chunk.matchAll(/\S+/g)) {
    const word = m[0], index = m.index;
    fakeTimers.push(setTimeout(() => { handlers.word?.(strength(word)); handlers.caption?.(chunk, index, word.length); }, at));
    at += (90 + word.length * 58 + (/[,;:.!?]$/.test(word) ? 220 : 0)) / rate;
  }
}

/** Reads a phrase in another language, after whatever is already being said. */
export function say(text, lang) {
  if (!canSpeak || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  const voice = speechSynthesis.getVoices().find(v => v.lang.replace('_', '-') === lang) || speechSynthesis.getVoices().find(v => v.lang.startsWith(lang.slice(0, 2)));
  u.lang = lang; if (voice) u.voice = voice; u.rate = .85;
  speechSynthesis.speak(u);
}
export function speak(text, { force = false } = {}) {
  if (!canSpeak || (!state.settings.speak && !force) || !text) return;
  hush();
  const plain = text.replace(/https?:\/\/\S+/g, 'link').replace(/\[(\d+)\]/g, '').replace(/[*_#`>|]/g, '').slice(0, 900);
  // Short chunks: some browsers cut long utterances off.
  const chunks = (plain.match(/[^.!?\n]+[.!?]*\s*/g) || [plain]).filter(c => c.trim());
  if (!chunks.length) return;
  const voice = pickVoice();
  if (rec) { stopRec(); mode = 'off'; } // never listen to ourselves
  speaking = true; handlers.state?.();
  const mine = generation;
  let left = chunks.length;
  const done = () => { if (mine !== generation) return; if (--left <= 0) { clearFake(); speaking = false; handlers.caption?.(null); handlers.state?.(); resume(); } };
  for (const c of chunks) {
    const u = new SpeechSynthesisUtterance(c);
    if (voice) u.voice = voice;
    u.rate = state.settings.rate; u.pitch = state.settings.pitch ?? VOICES[state.settings.voicePreset]?.pitch ?? .95;
    let bounded = false, wait;
    u.onstart = () => { if (mine !== generation) return; clearFake(); handlers.caption?.(c, 0, 0); wait = setTimeout(() => { if (!bounded && mine === generation) estimate(c, u.rate); }, 350); fakeTimers.push(wait); };
    u.onboundary = e => {
      if (mine !== generation || (e.name && e.name !== 'word')) return;
      if (!bounded) { bounded = true; clearTimeout(wait); }
      const word = c.slice(e.charIndex).match(/^\S+/)?.[0] || '';
      handlers.word?.(strength(word)); handlers.caption?.(c, e.charIndex, word.length);
    };
    u.onend = done; u.onerror = done;
    speechSynthesis.speak(u);
  }
}
