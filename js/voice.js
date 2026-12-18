// Speech in and out. Listening keeps a running transcript and waits for you to finish before acting.
import { state } from './store.js';
import { matchVoice, VOICES, speakable, chunk, cloudVoice } from './voices.js';
import { later, cancel, every } from './timers.js';
import * as studio from './studio.js';
import { findWake, stripWake, joinSegments, pauseFor, correct, bestGuess, soundsLikeAsk, SEND_NOW, VOCABULARY } from './listen.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = !!SR;
export const canSpeak = 'speechSynthesis' in window;

let rec = null, mode = 'off', speaking = false, handlers = {}, restartTimer, silenceTimer;
let generation = 0, fakeTimers = [], pinned = false, player = null;
let carried = [], segments = [], interimText = '', capturing = false, followUntil = 0, startedAt = 0, failures = 0;
let announced = false, firstHeardAt = 0, studioWarned = 0;
const phone = /Android|iPhone|iPad|iPod/i.test(globalThis.navigator?.userAgent || '');
const studioOn = () => !!state.settings.studio && !phone && studio.recording();
const hidden = () => document.hidden && !pinned && !state.settings.keepListening; // the floating widget keeps the wake word alive
const basePause = () => Math.max(.8, Number(state.settings.pause) || 1.8) * 1000;

export function init(h) {
  handlers = h; if (canSpeak) speechSynthesis.onvoiceschanged = () => handlers.voices?.();
  // Browsers end speech sessions on their own; if Jarvis should be listening and is not, start again.
  every(() => { if (SR && state.settings.wake && (mode === 'off' || !rec) && !speaking && !hidden() && !yielded) begin('wake'); }, 2500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) takeOver(); });
  addEventListener('focus', takeOver);
}
// iPhones only allow speech after it has been started once from a tap.
if (canSpeak) addEventListener('pointerdown', () => speechSynthesis.speak(new SpeechSynthesisUtterance('')), { once: true });

export const voices = () => canSpeak ? speechSynthesis.getVoices() : [];
export function setPinned(on) { pinned = on; }

function pickVoice() {
  const all = voices();
  return all.find(v => v.name === state.settings.voice) || matchVoice(all, state.settings.voicePreset);
}

// Your own words, your contacts, and the cities and brokers on your Freight Signal board, so "Madera" is not heard as "Madeira".
const words = () => [...(state.settings.myWords || []), ...state.contacts.map(c => c.name.split(' ')[0]), ...(handlers.words?.() || [])];
const tune = text => correct(text, { fixes: state.settings.fixes || {}, words: words() });
const heardSoFar = () => joinSegments([...carried, ...segments, interimText]);

function reset() { cancel(silenceTimer); carried = []; segments = []; interimText = ''; capturing = false; announced = false; firstHeardAt = 0; }

/** The studio's second opinion on the same sentence, or '' when it has none (then the browser's hearing stands). */
async function studioText(since) {
  if (!studioOn()) return '';
  try { return await studio.hear(Date.now() - (since || Date.now() - 4000) + 1300, words()); }
  catch (e) { if (studioWarned++ < 2) handlers.error?.(`Studio listening: ${e.message}. Using the browser’s hearing for now.`); return ''; }
}

/** Called after you have been quiet long enough: act on everything heard. */
function finish() {
  const heard = heardSoFar(), wasTap = mode === 'once', invited = capturing, since = firstHeardAt, already = announced;
  reset(); handlers.interim?.('');
  if (wasTap) { stopRec(); mode = 'off'; if (state.settings.wake) restartTimer = later(() => begin('wake'), 600); handlers.state?.(); }
  else restart(); // a fresh session, so this sentence can't be heard twice
  if (!heard) return;
  let text = tune(heard).replace(SEND_NOW, '').trim();
  const wake = findWake(text);
  if (wake) text = wake.rest;
  const style = state.settings.listenStyle || 'smart';
  // `named` means the words were plainly meant for Jarvis (a tap, or its name). Anything that posts or deletes can insist on that.
  const named = wasTap || !!wake;
  // An answer to a question Jarvis just asked ("2400", "post it") doesn't need its name again.
  const allowed = named || invited || style === 'open' || handlers.expects?.(text) || (style === 'smart' && soundsLikeAsk(text) && handlers.understands?.(text));
  if (!allowed) return;
  if (!text) { followUntil = Date.now() + 12000; if (!already) handlers.awake?.(); return; }
  followUntil = 0;
  if (!studioOn()) return handlers.command(text, { named, spoken: heard });
  handlers.interim?.(text);
  studioText(since).then(better => {
    let t = text;
    if (better) { const w = findWake(tune(better)); const b = (w ? w.rest : tune(better)).trim(); if (b) t = b; }
    handlers.command(t, { named, spoken: t === text ? heard : better });
  });
}

function onResult(e) {
  if (speaking) return;
  const vocab = [...VOCABULARY, ...words()];
  let done = [], live = '';
  for (let i = 0; i < e.results.length; i++) {
    const r = e.results[i];
    if (r.isFinal) done.push(bestGuess(Array.from(r), vocab)); else live += r[0].transcript;
  }
  segments = done; interimText = live.trim(); failures = 0;
  const heard = heardSoFar();
  if (!heard) return;
  handlers.heard?.();
  if (!firstHeardAt) firstHeardAt = Date.now();
  const woke = !!findWake(heard);
  // The name is heard: answer at once (a chime), don't wait for the end of the sentence. That is what made it feel like saying "Jarvis" twice.
  if (woke && !capturing && mode === 'wake') { capturing = true; handlers.hearing?.(); }
  if (woke && !announced && mode === 'wake') { announced = true; handlers.awake?.(); }
  if (mode === 'wake' && Date.now() < followUntil) capturing = true;
  const shown = tune(heard);
  handlers.interim?.(capturing || mode === 'once' ? stripWake(shown) || 'Yes?' : shown);
  cancel(silenceTimer);
  if (SEND_NOW.test(heard)) return finish();
  const said = stripWake(shown);
  // "Jarvis" on its own: give time to say the rest.
  silenceTimer = later(finish, woke && !said ? Math.max(7000, basePause() * 2.5) : pauseFor(said, basePause()));
}

function open() {
  const r = new SR();
  r.lang = state.settings.listenLang || 'en-US';
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 5;
  // Chrome can lean toward your own words (cities, brokers, Freight Signal terms) when the browser supports it.
  try { if (globalThis.SpeechRecognitionPhrase && 'phrases' in r) r.phrases = [...new Set([...VOCABULARY, ...words()])].slice(0, 400).map(w => new globalThis.SpeechRecognitionPhrase(w, 4)); } catch { /* not supported here */ }
  r.onresult = onResult;
  r.onerror = e => {
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) {
      reset(); mode = 'off'; state.settings.wake = false; releaseMic();
      handlers.error?.('I need microphone permission. Open Setup, then Microphone, to fix it.');
    } else if (e.error === 'network' && failures++ === 0) handlers.error?.('Speech recognition needs an internet connection.');
  };
  r.onend = () => {
    if (rec !== r) return;
    rec = null;
    // The browser closed the session mid-sentence: keep what was said and carry on.
    carried = [joinSegments([...carried, ...segments, interimText])].filter(Boolean); segments = []; interimText = '';
    const quickFail = Date.now() - startedAt < 800;
    if (mode === 'wake' && !hidden() && !speaking) restartTimer = later(() => mode === 'wake' && !rec && open(), quickFail ? 1200 : 80);
    else if (mode === 'once' && !speaking) {
      if (carried.length || Date.now() - startedAt < 8000) restartTimer = later(() => mode === 'once' && open(), 80);
      else { reset(); mode = 'off'; if (state.settings.wake) begin('wake'); }
    }
    handlers.state?.();
  };
  rec = r;
  startedAt = Date.now();
  try { r.start(); } catch { rec = null; /* the previous session is still closing; the watchdog retries */ }
}
function begin(newMode) {
  stopRec(); reset();
  if (state.settings.studio && !phone && !studio.recording()) studio.start();
  if (!SR) return handlers.error?.('Voice input is not supported in this browser. Use Chrome, Edge, or Safari.');
  mode = newMode;
  open();
  if (newMode === 'once') silenceTimer = later(finish, 9000); // nothing said at all
  handlers.state?.();
}
function restart() { if (mode !== 'wake') return; stopRec(); restartTimer = later(() => mode === 'wake' && !speaking && !rec && open(), 60); }
function stopRec() {
  cancel(restartTimer);
  if (rec) { rec.onend = rec.onresult = rec.onerror = null; try { rec.abort(); } catch { /* ignore */ } rec = null; }
}
export const listening = () => mode;
/** Tap to talk. Tapping again sends what you've said straight away. */
export function toggleTalk() {
  if (mode === 'once') return finish();
  hush(); begin('once');
}
export function setWake(on) {
  state.settings.wake = on;
  if (on) { yielded = false; claim(); holdMic(); begin('wake'); }
  else { releaseMic(); studio.stop(); stopRec(); reset(); mode = 'off'; handlers.state?.(); }
}
export function resume() { if (state.settings.wake && !speaking && !hidden() && !rec && !yielded) begin('wake'); }

// While the wake word is on, a computer keeps the microphone open. The tab shows the recording dot, and the browser
// won't put it to sleep or unload it while you work elsewhere. Phones allow only one user of the mic, so not there.
let micStream = null, micWanted = false;
async function holdMic() {
  if (micWanted || !state.settings.keepListening || !navigator.mediaDevices?.getUserMedia || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
  micWanted = true;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!micWanted) return s.getTracks().forEach(t => t.stop());
    micStream = s;
  } catch { micWanted = false; /* speech recognition reports the permission problem itself */ }
}
function releaseMic() { studio.stop(); micWanted = false; micStream?.getTracks().forEach(t => t.stop()); micStream = null; }

// Only one Jarvis tab listens at a time, so one sentence is never acted on twice. The tab you used last wins.
let yielded = false;
const others = globalThis.document && 'BroadcastChannel' in globalThis ? new BroadcastChannel('jarvis-mic') : null;
const claim = () => others?.postMessage('mine');
if (others) others.onmessage = () => { if (!state.settings.wake) return; yielded = true; releaseMic(); stopRec(); reset(); mode = 'off'; handlers.state?.(); };
export function takeOver() { if (!state.settings.wake) return; if (yielded) { yielded = false; holdMic(); } claim(); resume(); }
let speakGuard = null;
function clearFake() { fakeTimers.forEach(clearTimeout); fakeTimers = []; }
export function hush() {
  generation++; cancel(speakGuard); clearFake();
  if (canSpeak) speechSynthesis.cancel();
  if (player) { player.pause(); player = null; }
  speaking = false; handlers.caption?.(null); handlers.state?.();
}
export const isSpeaking = () => speaking;

const strength = w => Math.min(1, .42 + w.length * .075);
// Some voices never report word boundaries, so estimate the rhythm from the text.
function estimate(text, rate) {
  let at = 0;
  for (const m of text.matchAll(/\S+/g)) {
    const word = m[0], index = m.index;
    fakeTimers.push(setTimeout(() => { handlers.word?.(strength(word)); handlers.caption?.(text, index, word.length); }, at));
    at += (90 + word.length * 58 + (/[,;:.!?]$/.test(word) ? 220 : 0)) / rate;
  }
}

/** Reads a phrase in another language, after whatever is already being said. */
export function say(text, lang) {
  if (!canSpeak || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  const all = speechSynthesis.getVoices();
  const voice = matchVoice(all.filter(v => v.lang.replace('_', '-').startsWith(lang.slice(0, 2))), null, lang);
  u.lang = lang; if (voice) u.voice = voice; u.rate = .88;
  speechSynthesis.speak(u);
}

function after(mine) {
  if (mine !== generation) return;
  cancel(speakGuard); clearFake(); speaking = false; player = null; handlers.caption?.(null);
  // A short window to reply without saying "Jarvis" again.
  if (state.settings.followUp !== false) followUntil = Date.now() + 10000;
  handlers.state?.(); resume();
}

export function speak(text, { force = false } = {}) {
  if ((!state.settings.speak && !force) || !text) return;
  hush();
  const plain = speakable(text).slice(0, 1400);
  if (!plain) return;
  if (rec) { stopRec(); reset(); mode = 'off'; } // never listen to ourselves
  speaking = true; handlers.state?.();
  const mine = generation;
  // Some browsers never report that speech ended, mostly in background tabs. Don't stay deaf because of it.
  cancel(speakGuard); speakGuard = later(() => { if (mine === generation && speaking) { if (canSpeak) speechSynthesis.cancel(); after(mine); } }, 8000 + plain.length * 110 / (state.settings.rate || 1));
  if (state.settings.voiceEngine === 'openai') {
    cloudVoice(plain, state.settings.voicePreset, state.settings.rate).then(url => {
      if (mine !== generation) return URL.revokeObjectURL(url);
      player = new Audio(url);
      player.onplay = () => estimate(plain, state.settings.rate || 1);
      player.onended = player.onerror = () => { URL.revokeObjectURL(url); after(mine); };
      return player.play();
    }).catch(e => { if (mine !== generation) return; handlers.error?.(`Studio voice unavailable (${e.message}). Using your device voice.`); device(plain, mine); });
    return;
  }
  device(plain, mine);
}
function device(plain, mine) {
  if (!canSpeak) return after(mine);
  const chunks = chunk(plain);
  const voice = pickVoice();
  let left = chunks.length;
  if (!left) return after(mine);
  const done = () => { if (mine !== generation) return; if (--left <= 0) after(mine); };
  for (const c of chunks) {
    const u = new SpeechSynthesisUtterance(c);
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    u.rate = state.settings.rate || 1; u.pitch = state.settings.pitch ?? VOICES[state.settings.voicePreset]?.pitch ?? 1;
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
