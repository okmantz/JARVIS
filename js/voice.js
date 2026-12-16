// Speech in and out using the browser's built-in engines.
import { state } from './store.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = !!SR;
export const canSpeak = 'speechSynthesis' in window;

let rec = null, mode = 'off', speaking = false, awaitingUntil = 0, handlers = {}, restartTimer;

export function init(h) { handlers = h; if (canSpeak) speechSynthesis.onvoiceschanged = () => handlers.voices?.(); }
// iPhones only allow speech after it has been started once from a tap.
if (canSpeak) addEventListener('pointerdown', () => speechSynthesis.speak(new SpeechSynthesisUtterance('')), { once: true });

export const voices = () => canSpeak ? speechSynthesis.getVoices() : [];

function pickVoice() {
  const all = voices();
  return all.find(v => v.name === state.settings.voice)
    || ['Google UK English Male', 'Microsoft Ryan', 'Daniel', 'Arthur'].map(n => all.find(v => v.name.includes(n))).find(Boolean)
    || all.find(v => v.lang === 'en-GB') || all.find(v => v.lang.startsWith('en'));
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
    if (mode === 'wake') restartTimer = setTimeout(() => { if (mode === 'wake' && !document.hidden && !speaking) start('wake'); }, 400);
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
export function resume() { if (state.settings.wake && !speaking && !document.hidden) start('wake'); }
export function hush() { if (canSpeak) speechSynthesis.cancel(); speaking = false; handlers.state?.(); }
export const isSpeaking = () => speaking;

export function speak(text) {
  if (!canSpeak || !state.settings.speak || !text) return;
  speechSynthesis.cancel();
  const plain = text.replace(/https?:\/\/\S+/g, 'link').replace(/[*_#`>|]/g, '').slice(0, 900);
  // Short chunks: some browsers cut long utterances off.
  const chunks = plain.match(/[^.!?\n]+[.!?]*\s*/g) || [plain];
  const voice = pickVoice();
  if (rec) { stopRec(); mode = 'off'; } // never listen to ourselves
  speaking = true; handlers.state?.();
  let left = chunks.length;
  const done = () => { if (--left <= 0) { speaking = false; handlers.state?.(); resume(); } };
  for (const c of chunks) {
    const u = new SpeechSynthesisUtterance(c);
    if (voice) u.voice = voice;
    u.rate = state.settings.rate; u.pitch = 0.95;
    u.onend = done; u.onerror = done;
    speechSynthesis.speak(u);
  }
}
