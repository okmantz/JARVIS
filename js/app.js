import { h, fmtWhen } from './util.js';
import { state, save, subscribe, uid, setSecret } from './store.js';
import * as ai from './ai.js';
import * as voice from './voice.js';
import * as skills from './skills.js';
import * as views from './views.js';
import * as remoteView from './remoteView.js';
import { createOrb } from './orb.js';

const $ = s => document.querySelector(s);
const NAV = [['home', '◉', 'Core'], ['tasks', '☑', 'Tasks'], ['calendar', '▦', 'Schedule'], ['documents', '▤', 'Docs'], ['tables', '▥', 'Tables'], ['research', '⌕', 'Research'], ['remote', '▣', 'Remote'], ['settings', '⚙', 'Settings']];
let current = 'home', busy = 0, progressText = '', queue = Promise.resolve(), audio;

/* ---------- UI services used by skills ---------- */
function toast(msg, ms = 6000) { const el = h('div', { class: 'toast' }, msg); $('#toasts').append(el); setTimeout(() => el.remove(), ms); }
function openUrl(url) {
  const w = window.open('about:blank', '_blank'); // returns null when the pop-up blocker steps in
  if (!w) return false;
  w.opener = null; w.location.replace(url); return true;
}
function dialog(...kids) { const d = $('#dialog'); d.replaceChildren(...kids); d.showModal(); return d; }
function confirmBox(message) {
  return new Promise(resolve => {
    const done = v => { d.onclose = null; d.close(); resolve(v); };
    const d = dialog(h('p', {}, message), h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: () => done(true) }, 'Yes, do it'), h('button', { onclick: () => done(false) }, 'Cancel')));
    d.onclose = () => resolve(false);
  });
}
function beep() {
  try { audio ||= new AudioContext(); [0, .25, .5].forEach(t => { const o = audio.createOscillator(), g = audio.createGain(); o.connect(g).connect(audio.destination); o.frequency.value = 880; g.gain.setValueAtTime(.15, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + t + .2); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .2); }); } catch { /* audio unavailable */ }
}
function alertUser(title) {
  beep(); toast(`⏰ ${title}`, 20000); voice.speak(`Reminder: ${title}`);
  if (globalThis.Notification?.permission === 'granted') navigator.serviceWorker?.ready.then(r => r.showNotification('JARVIS', { body: title, icon: 'icons/icon-192.png' })).catch(() => {});
}
const askNotify = () => { if (globalThis.Notification?.permission === 'default') Notification.requestPermission(); };
// Timers are stored so they survive a reload.
function addTimer(ms, label) { state.timers = [...(state.timers || []), { id: uid(), label, end: Date.now() + ms }]; save(true); askNotify(); drawTimers(); }
function drawTimers() {
  $('#timers').replaceChildren(...(state.timers || []).map(t => {
    const s = Math.max(0, Math.round((t.end - Date.now()) / 1000));
    return h('button', { class: 'timer small', title: 'Cancel timer', onclick: () => { state.timers = state.timers.filter(x => x !== t); save(true); drawTimers(); } },
      `${t.label} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ✕`);
  }));
}
setInterval(() => {
  const now = Date.now();
  const due = (state.timers || []).filter(t => t.end <= now);
  if (due.length) { state.timers = state.timers.filter(t => t.end > now); save(true); due.forEach(t => alertUser(`${t.label} finished`)); }
  if (due.length || state.timers?.length) drawTimers();
  let changed = false;
  for (const e of state.events) if (!e.notified && e.at <= now) { e.notified = true; changed = true; if (now - e.at < 864e5) alertUser(e.title); }
  if (changed) save();
  const clock = $('#clock'); if (clock) clock.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}, 1000);

/* ---------- Conversation ---------- */
const orbState = () => voice.isSpeaking() ? 'speaking' : busy ? 'thinking' : voice.listening() === 'once' ? 'listening' : 'idle';
function statusLine(interim) {
  const el = $('#orb-status'); if (!el) return;
  el.textContent = interim || (voice.isSpeaking() ? 'Speaking · tap to stop' : busy ? 'Working' : voice.listening() === 'once' ? 'Listening' : voice.listening() === 'wake' ? 'Say “Jarvis…”' : 'Tap to talk');
}
function progress(text) { progressText = text; const el = $('#pending'); if (el) { el.textContent = text || 'Working…'; el.scrollIntoView({ block: 'nearest' }); } }

function bubble(m) {
  const el = h('div', { class: `msg ${m.who}` }, m.text);
  if (m.list) el.append(h('ul', {}, m.list.map(x => h('li', {}, x))));
  const actions = [];
  for (const l of m.links || []) {
    if (l.view) actions.push(h('button', { class: 'small', onclick: () => go(l.view) }, l.name));
    else if (/^(https?:|mailto:|tel:|sms:)/.test(l.url)) actions.push(h('a', { href: l.url, ...(l.same ? {} : { target: '_blank', rel: 'noopener noreferrer' }) }, h('button', { class: 'small primary', type: 'button' }, l.name)));
  }
  if (m.copy) actions.push(h('code', {}, m.copy), h('button', { class: 'small', onclick: () => navigator.clipboard.writeText(m.copy) }, 'Copy'));
  if (actions.length) el.append(h('div', { class: 'actions' }, actions));
  return el;
}
const ephemeral = []; // replies never written to storage (passwords)
function drawChat() {
  const c = $('#chat'); if (!c) return;
  const all = [...state.chat, ...ephemeral];
  c.replaceChildren(...(all.length ? all.map(bubble) : [bubble({ who: 'jarvis', text: `Good to see you${state.settings.name ? `, ${state.settings.name}` : ''}. Tap the core and speak, or type below. Say “help” to see what I can do.` })]));
  if (busy) c.append(h('div', { class: 'msg jarvis', id: 'pending' }, progressText || 'Working…'));
  c.scrollTop = c.scrollHeight;
}
function command(text) {
  text = text.trim(); if (!text) return;
  state.chat.push({ who: 'me', text }); save(true);
  const exec = async () => {
    busy++; progressText = ''; drawChat(); statusLine();
    let replies;
    try { replies = await skills.run(text); } catch (e) { replies = [{ say: `Something went wrong: ${e.message}` }]; }
    busy--;
    for (const r of replies) {
      if (!r.say) continue;
      const m = { who: 'jarvis', text: r.say, list: r.list, links: r.links, copy: r.copy };
      (r.ephemeral ? ephemeral : state.chat).push(m);
      // Confirm out loud even when the user is on another screen.
      if (current !== 'home') toast(r.say.slice(0, 240));
    }
    save(true); drawChat(); statusLine();
    voice.speak(replies.map(r => r.say).join(' '));
  };
  // Run immediately when idle so the browser still counts it as a tap (needed to open tabs).
  queue = busy ? queue.then(exec) : exec();
}

/* ---------- Views ---------- */
function home() {
  const orb = h('canvas', { id: 'orb', role: 'button', 'aria-label': 'Talk to Jarvis', tabindex: 0, onclick: talk, onkeydown: e => { if (e.key === 'Enter') talk(); } });
  createOrb(orb, orbState);
  const open = state.tasks.filter(t => !t.done), up = skills.upcoming();
  const chips = ['Good morning', 'Help', 'What’s the weather', 'Work mode', 'Research AI agents', 'Set a timer for 5 minutes'];
  return h('div', { class: 'home' },
    h('div', { class: 'stage' },
      h('div', { class: 'orb-wrap' }, orb, h('div', { class: 'orb-status', id: 'orb-status' })),
      h('div', { class: 'chips' }, chips.map(c => h('button', { onclick: () => command(c.replace('’', "'")) }, c))),
      h('div', { id: 'chat', 'aria-live': 'polite' })),
    h('div', { class: 'side' },
      h('section', { class: 'card' }, h('div', { class: 'clock', id: 'clock' }, new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
        h('div', { class: 'muted' }, new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })),
        h('div', { class: 'stats' }, [[open.length, 'Tasks'], [up.length, 'Upcoming'], [state.docs.length, 'Docs']].map(([n, l]) => h('div', {}, h('b', {}, String(n)), h('small', {}, l))))),
      h('section', { class: 'card' }, h('h2', {}, 'Next up'), up.length ? up.slice(0, 4).map(e => h('div', { class: 'row' }, h('span', { class: 'grow' }, e.title, h('div', { class: 'muted' }, fmtWhen(e.at))))) : h('p', { class: 'muted' }, 'A clear horizon.')),
      h('section', { class: 'card' }, h('h2', {}, 'Priority tasks'), open.length ? open.slice(0, 5).map(t => h('div', { class: 'row' }, h('input', { type: 'checkbox', 'aria-label': t.title, onchange: () => { t.done = true; save(); } }), h('span', { class: 'grow' }, t.title))) : h('p', { class: 'muted' }, 'Nothing pending.'))));
}
const env = { command, toast, refresh: () => render(), checkAI };
function render() {
  if (current !== 'remote') remoteView.stopStream();
  const v = $('#view'), scroll = v.scrollTop;
  v.replaceChildren(current === 'home' ? home() : current === 'remote' ? remoteView.view(env) : views[current](env));
  v.scrollTop = scroll;
  drawChat(); statusLine();
  for (const b of $('#nav').children) b.toggleAttribute('aria-current', false), b.dataset.view === current && b.setAttribute('aria-current', 'page');
}
function go(view, id) {
  if (!NAV.some(n => n[0] === view)) return;
  if (id && view in views.selected) views.selected[view] = id;
  current = view; $('#view').scrollTop = 0; render();
  history.replaceState(null, '', `#${view}`);
}

/* ---------- Voice and chrome ---------- */
function talk() {
  if (voice.isSpeaking()) return voice.hush();
  voice.toggleTalk();
}
function chrome() {
  const w = $('#wake-btn'); w.textContent = state.settings.wake ? 'Wake on' : 'Wake off'; w.classList.toggle('on', state.settings.wake); w.setAttribute('aria-pressed', state.settings.wake);
  $('#mute-btn').textContent = state.settings.speak ? '🔊' : '🔇';
  $('#mic').classList.toggle('live', voice.listening() === 'once');
  const p = $('#ai-pill'); p.textContent = state.settings.provider === 'none' ? 'AI off' : ai.status.online ? ai.status.detail : 'No AI'; p.classList.toggle('on', ai.status.online); p.title = ai.status.detail;
  statusLine();
}
async function checkAI() { await ai.probe(); save(true); chrome(); }
function palette() {
  const examples = ['good morning', 'show my tasks', 'show my calendar', 'research ', 'search youtube for ', 'remind me to ', 'schedule ', 'create a table called ', 'write a proposal for ', 'set a timer for 10 minutes', 'work mode', 'lock my computer', 'help'];
  const d = dialog(h('h3', {}, 'Commands'), h('div', { class: 'list' }, examples.map(x => h('button', { onclick: () => {
    d.close(); if (x.endsWith(' ')) { $('#input').value = x; $('#input').focus(); } else { go('home'); command(x); } } }, x.trim() + (x.endsWith(' ') ? ' …' : '')))));
  d.onclick = e => { if (e.target === d) d.close(); };
}

skills.setUI({ openUrl, go, progress, toast, addTimer, askNotify, confirm: confirmBox, stop: () => voice.hush() });
voice.init({
  command, state: chrome, interim: statusLine,
  awake: () => { beep(); statusLine('Yes?'); },
  error: m => { toast(m); chrome(); },
  voices: () => { if (current === 'settings') render(); },
});

$('#nav').append(...NAV.map(([id, icon, label]) => h('button', { 'data-view': id, class: id === 'settings' ? 'last' : '', onclick: () => go(id) }, h('span', { 'aria-hidden': 'true' }, icon), label)));
$('#composer').addEventListener('submit', e => { e.preventDefault(); const i = $('#input'); if (i.value.trim()) { voice.hush(); command(i.value); i.value = ''; } });
$('#mic').addEventListener('click', talk);
$('#wake-btn').addEventListener('click', () => {
  if (!voice.canListen) return toast('This browser has no speech recognition. Try Chrome, Edge, or Safari.');
  voice.setWake(!state.settings.wake); save(true); chrome();
});
$('#mute-btn').addEventListener('click', () => { state.settings.speak = !state.settings.speak; if (!state.settings.speak) voice.hush(); save(true); chrome(); });
$('#ai-pill').addEventListener('click', () => go('settings'));
$('#palette-btn').addEventListener('click', palette);
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); }
  else if (e.key === 'Escape') voice.hush();
});
addEventListener('visibilitychange', () => { if (!document.hidden) voice.resume(); });
// Re-render after data changes, but never while someone is typing in the view.
subscribe(() => {
  const a = document.activeElement;
  if (a && $('#view').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox' && a.value) return drawChat();
  if (current !== 'remote' && current !== 'settings') render();
});

// Pairing link printed by the companion: https://<computer>/#pair=<token>. Only trusted for the origin that served this page.
async function pairFromLink() {
  const m = location.hash.match(/^#pair=([\w-]{20,})$/);
  if (!m) return;
  history.replaceState(null, '', '#remote');
  try {
    const r = await fetch('api/status', { headers: { Authorization: `Bearer ${m[1]}` } });
    if (!r.ok) throw new Error();
    state.settings.remoteUrl = location.origin + location.pathname.replace(/\/[^/]*$/, '');
    state.settings.urls.ollama = `${state.settings.remoteUrl}/ollama`;
    setSecret('remote', m[1]); save(true); toast('Paired with your computer.'); go('remote'); checkAI();
  } catch { toast('That pairing link did not work.'); }
}
await pairFromLink();
go(location.hash.slice(1) || 'home'); if (!$('#view').firstChild) render();
chrome(); drawTimers(); checkAI();
if (state.settings.wake) voice.setWake(true);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
