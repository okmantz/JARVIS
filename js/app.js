import { h, fmtWhen, slug } from './util.js';
import { state, save, subscribe, uid, setSecret } from './store.js';
import * as ai from './ai.js';
import * as voice from './voice.js';
import * as skills from './skills.js';
import * as views from './views.js';
import * as remoteView from './remoteView.js';
import * as google from './google.js';
import * as widget from './widget.js';
import { nextOccurrence } from './core.js';
import { icon } from './icons.js';
import { createOrb, pulse } from './orb.js';

const $ = s => document.querySelector(s);
const VIEWS = ['home', 'calendar', 'tasks', 'trackers', 'documents', 'tables', 'research', 'connect', 'remote', 'settings'];
const GROUPS = { plan: [['calendar', 'Schedule'], ['tasks', 'Tasks'], ['trackers', 'Trackers']], library: [['documents', 'Docs'], ['tables', 'Tables'], ['research', 'Research']] };
const groupOf = v => Object.keys(GROUPS).find(g => GROUPS[g].some(([id]) => id === v));
let current = 'home', busy = 0, progressText = '', queue = Promise.resolve(), audio, lastGroup = { plan: 'calendar', library: 'documents' };
const params = new URLSearchParams(location.search);
if (params.has('widget')) document.body.classList.add('mini');

/* ---------- UI services used by skills ---------- */
function toast(msg, ms = 6000) { const el = h('div', { class: 'toast', onclick: () => el.remove() }, msg); $('#toasts').append(el); setTimeout(() => el.remove(), ms); }
function openUrl(url) {
  const w = window.open('about:blank', '_blank'); // returns null when the pop-up blocker steps in
  if (!w) return false;
  w.opener = null; w.location.replace(url); return true;
}
let asking = Promise.resolve();
function confirmBox(message) {
  const ask = () => new Promise(resolve => {
    const doc = widget.floatingDocument() || document; // ask wherever the user is looking
    const d = doc.createElement('dialog');
    d.className = 'sheet';
    let answer = false;
    d.append(h('h3', {}, 'Confirm'), h('p', {}, message), h('div', { class: 'bar end' },
      h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: () => { answer = true; d.close(); } }, 'Yes, do it')));
    d.addEventListener('close', () => { d.remove(); resolve(answer); });
    doc.body.append(d); d.showModal();
  });
  return (asking = asking.then(ask, ask));
}
function sheet(title, ...kids) {
  const d = $('#dialog');
  d.replaceChildren(h('h3', {}, title), ...kids.flat());
  d.onclick = e => { if (e.target === d) d.close(); };
  d.showModal(); return d;
}
function beep() {
  try { audio ||= new AudioContext(); [0, .18, .36].forEach((t, i) => { const o = audio.createOscillator(), g = audio.createGain(); o.connect(g).connect(audio.destination); o.frequency.value = [660, 880, 1320][i]; g.gain.setValueAtTime(.12, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + t + .25); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .25); }); } catch { /* audio unavailable */ }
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
    return h('button', { class: 'timer', title: 'Cancel timer', onclick: () => { state.timers = state.timers.filter(x => x !== t); save(true); drawTimers(); } },
      h('span', {}, t.label), h('b', {}, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`), '✕');
  }));
}
const clockText = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
setInterval(() => {
  const now = Date.now();
  const due = (state.timers || []).filter(t => t.end <= now);
  if (due.length) { state.timers = state.timers.filter(t => t.end > now); save(true); due.forEach(t => alertUser(`${t.label} finished`)); }
  if (due.length || state.timers?.length) drawTimers();
  let changed = false;
  for (const e of state.events) {
    if (e.notified || e.at > now) continue;
    changed = true; if (now - e.at < 864e5) alertUser(e.title);
    if (e.repeat) e.at = nextOccurrence(e.at, e.repeat, now); else e.notified = true;
  }
  if (changed) save();
  const clock = $('#clock'); if (clock) clock.textContent = clockText();
}, 1000);

/* ---------- Conversation ---------- */
const orbState = () => voice.isSpeaking() ? 'speaking' : busy ? 'thinking' : voice.listening() === 'once' ? 'listening' : 'idle';
const statusText = () => voice.isSpeaking() ? 'Speaking · tap to stop' : busy ? 'Working' : voice.listening() === 'once' ? 'Listening' : voice.listening() === 'wake' ? 'Say “Jarvis…”' : 'Tap to talk';
function statusLine(interim) {
  widget.update({ status: interim || statusText() });
  const el = $('#orb-status'); if (!el) return;
  el.textContent = interim ? 'Listening' : statusText();
  $('.stage')?.setAttribute('data-state', orbState());
  if (interim !== undefined) { const c = $('#caption'); c.replaceChildren(interim); }
}
// The line under the orb follows the voice, word by word.
function caption(chunk, at = 0, length = 0) {
  const el = $('#caption'); if (!el) return;
  if (chunk == null) return el.replaceChildren();
  const from = Math.max(0, chunk.lastIndexOf(' ', Math.max(0, at - 60)) + 1);
  el.replaceChildren(chunk.slice(from, at), h('mark', {}, chunk.slice(at, at + length)), chunk.slice(at + length, at + 50));
}
function progress(text) {
  progressText = text; widget.update({ last: text || 'Working…' });
  const el = $('#pending'); if (el) { el.lastChild.textContent = text || 'Working…'; el.scrollIntoView({ block: 'nearest' }); }
}

function bubble(m) {
  const el = h('div', { class: `msg ${m.who}` });
  if (m.steps?.length) el.append(h('div', { class: 'steps' }, m.steps.map(s => h('span', {}, icon('check'), s))));
  el.append(h('div', { class: 'text' }, m.text));
  if (m.list) el.append(h('ul', {}, m.list.map(x => h('li', {}, x))));
  const actions = [];
  for (const l of m.links || []) {
    if (l.view) actions.push(h('button', { class: 'small', onclick: () => go(l.view, l.id) }, l.name));
    else if (l.act === 'widget') actions.push(h('button', { class: 'small primary', onclick: float }, l.name));
    else if (/^(https?:|mailto:|tel:|sms:)/.test(l.url)) actions.push(h('a', { class: 'btn small', href: l.url, ...(l.same ? {} : { target: '_blank', rel: 'noopener noreferrer' }) }, l.name));
  }
  if (m.copy) actions.push(h('code', {}, m.copy), h('button', { class: 'small', onclick: () => navigator.clipboard.writeText(m.copy) }, 'Copy'));
  if (actions.length) el.append(h('div', { class: 'actions' }, actions));
  return el;
}
const ephemeral = []; // replies never written to storage (passwords)
function drawChat() {
  const c = $('#chat'); if (!c) return;
  const all = [...state.chat, ...ephemeral];
  $('.home').classList.toggle('chatting', all.length > 0 || busy > 0);
  c.replaceChildren(...all.map(bubble));
  if (busy) c.append(h('div', { class: 'msg jarvis pending', id: 'pending' }, h('i', {}), h('i', {}), h('i', {}), h('span', {}, progressText || 'Working…')));
  c.scrollTop = c.scrollHeight;
}
function command(text) {
  text = text.trim(); if (!text) return;
  state.chat.push({ who: 'me', text }); save(true);
  const exec = async () => {
    busy++; progressText = ''; drawChat(); statusLine(); widget.update({ last: 'Working…' });
    let replies;
    try { replies = await skills.run(text); } catch (e) { replies = [{ say: `Something went wrong: ${e.message}` }]; }
    busy--;
    for (const r of replies) {
      if (!r.say) continue;
      const m = { who: 'jarvis', text: r.say, list: r.list, links: r.links, copy: r.copy, steps: r.steps };
      (r.ephemeral ? ephemeral : state.chat).push(m);
      // Confirm out loud even when the user is on another screen.
      if (current !== 'home') toast(r.say.slice(0, 240));
    }
    const said = replies.map(r => r.say).filter(Boolean).join(' ');
    save(true); drawChat(); widget.update({ last: said }); voice.speak(said); statusLine();
  };
  // Run immediately when idle so the browser still counts it as a tap (needed to open tabs).
  queue = busy ? queue.then(exec) : exec();
}

/* ---------- Views ---------- */
const orb = h('canvas', { id: 'orb', class: 'orb', role: 'button', 'aria-label': 'Talk to Jarvis', tabindex: 0, onclick: () => talk(), onkeydown: e => { if (e.key === 'Enter') talk(); } });
createOrb(orb, orbState, { persist: true });
const greeting = () => { const hr = new Date().getHours(); return `Good ${hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening'}${state.settings.name ? `, ${state.settings.name}` : ''}`; };

function home() {
  const open = state.tasks.filter(t => !t.done), up = skills.upcoming();
  const chips = ['Good morning', 'Plan my day', google.connected('gmail') ? 'Check my email' : 'News', 'What’s the weather', 'Work mode', 'Help'];
  const tile = (n, label, view) => h('button', { class: 'tile', onclick: () => go(view) }, h('b', {}, String(n)), h('small', {}, label));
  return h('div', { class: 'home' },
    h('div', { class: 'stage', 'data-state': orbState() },
      h('div', { class: 'hello' }, h('h1', {}, greeting()), h('p', {}, 'How can I help?')),
      h('div', { class: 'orb-wrap' }, orb),
      h('div', { class: 'orb-status', id: 'orb-status' }),
      h('div', { class: 'caption', id: 'caption', 'aria-hidden': 'true' }),
      h('div', { class: 'glance' }, tile(open.length, 'Open tasks', 'tasks'), tile(up.length, 'Upcoming', 'calendar'), tile(state.docs.length, 'Documents', 'documents')),
      h('div', { id: 'chat', 'aria-live': 'polite' }),
      h('div', { class: 'chips' }, chips.map(c => h('button', { onclick: () => command(c.replace('’', "'")) }, c)),
        state.chat.length ? h('button', { class: 'quiet', onclick: () => command('clear chat') }, 'Clear chat') : null)),
    h('aside', { class: 'side' },
      h('section', { class: 'card' }, h('div', { class: 'clock', id: 'clock' }, clockText()),
        h('div', { class: 'muted' }, new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))),
      h('section', { class: 'card' }, h('h2', {}, 'Next up'), up.length ? up.slice(0, 4).map(e => h('div', { class: 'row' }, h('span', { class: 'grow' }, e.title, h('div', { class: 'muted' }, fmtWhen(e.at))))) : h('p', { class: 'muted' }, 'A clear horizon.')),
      h('section', { class: 'card' }, h('h2', {}, 'Priority tasks'), open.length ? open.slice(0, 5).map(t => h('label', { class: 'row' }, h('input', { type: 'checkbox', onchange: () => { t.done = true; save(); } }), h('span', { class: 'grow' }, t.title))) : h('p', { class: 'muted' }, 'Nothing pending.'))));
}
const env = { command, toast, refresh: () => render(), checkAI, float };
function segmented(group) {
  return h('div', { class: 'segmented', role: 'tablist' }, GROUPS[group].map(([id, label]) => h('button', { role: 'tab', 'aria-selected': String(id === current), onclick: () => go(id) }, label)));
}
function render() {
  if (current !== 'remote') remoteView.stopStream();
  const v = $('#view'), scroll = v.scrollTop, group = groupOf(current);
  const body = current === 'home' ? home() : current === 'remote' ? remoteView.view(env) : views[current](env);
  if (group) body.prepend(segmented(group));
  v.replaceChildren(body);
  v.scrollTop = scroll;
  document.body.dataset.view = current;
  drawChat(); statusLine();
  for (const b of $('#nav').children) {
    const on = b.dataset.view === current || b.dataset.view === group || (b.dataset.view === 'more' && ['connect', 'remote', 'settings'].includes(current));
    on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  }
}
function go(view, id) {
  if (GROUPS[view]) view = lastGroup[view];
  if (!VIEWS.includes(view)) return;
  if (id && view in views.selected) views.selected[view] = id;
  const group = groupOf(view); if (group) lastGroup[group] = view;
  current = view; $('#view').scrollTop = 0; render();
  history.replaceState(null, '', `${location.pathname}${location.search}#${view}`);
}

/* ---------- Voice and chrome ---------- */
function talk() {
  if (voice.isSpeaking()) return voice.hush();
  if (!voice.canListen) return toast('This browser has no speech recognition. Try Chrome, Edge, or Safari.');
  pulse(1); navigator.vibrate?.(12);
  voice.toggleTalk();
}
function float() {
  if (widget.isPhone()) {
    sheet('Floating JARVIS on a phone',
      h('p', {}, 'Phones don’t let websites float over other apps. The closest thing is a one-tap shortcut that opens straight into listening:'),
      h('ul', {}, h('li', {}, 'Android: add JARVIS to your Home Screen, then press and hold the icon and drag “Talk” out on its own.'),
        h('li', {}, 'iPhone: in the Shortcuts app, make an “Open URL” shortcut with the address below, then assign it to Back Tap or the Action button.')),
      h('code', {}, `${location.origin}${location.pathname}?talk=1`),
      h('div', { class: 'bar end' }, h('button', { class: 'primary', onclick: () => { navigator.clipboard.writeText(`${location.origin}${location.pathname}?talk=1`); toast('Copied.'); $('#dialog').close(); } }, 'Copy address')));
    return;
  }
  const ok = widget.open({ command, talk, state: orbState, pinned: on => { voice.setPinned(on); if (!on) chrome(); },
    last: () => [...state.chat].reverse().find(m => m.who === 'jarvis')?.text || 'Ready when you are.' });
  if (!ok) toast('Your browser blocked the window. Allow pop-ups for this site.');
}
function chrome() {
  const w = $('#wake-btn'); w.classList.toggle('on', state.settings.wake); w.setAttribute('aria-pressed', state.settings.wake); w.title = state.settings.wake ? 'Wake word on: say “Jarvis”' : 'Wake word off';
  const m = $('#mute-btn'); m.replaceChildren(icon(state.settings.speak ? 'sound' : 'mute')); m.setAttribute('aria-pressed', !state.settings.speak);
  for (const b of document.querySelectorAll('.mic')) b.classList.toggle('live', voice.listening() === 'once');
  const p = $('#ai-pill');
  p.querySelector('span').textContent = state.settings.provider === 'none' ? 'AI off' : ai.status.online ? ai.status.detail : 'Built-in';
  p.classList.toggle('on', ai.status.online); p.title = ai.status.detail;
  statusLine();
}
async function checkAI() { await ai.probe(); save(true); chrome(); }
function palette() {
  const groups = {
    'Every day': ['good morning', 'plan my day', 'remind me to ', 'schedule ', 'add task ', 'set a timer for 10 minutes', 'log habit ', 'spent $ on '],
    'Find out': ['research ', 'summarize ', 'who is ', 'what’s the weather', 'news', 'translate  to spanish', 'bitcoin price', 'search my stuff for '],
    Create: ['write a proposal for ', 'create a table called ', 'create a google doc about ', 'create a canva presentation'],
    'Connected apps': ['check my email', 'search my drive for ', 'search notion for ', 'show my github repos', 'slack: ', 'trigger '],
  };
  sheet('What should I do?', Object.entries(groups).map(([title, list]) => [h('h4', {}, title), h('div', { class: 'chips wrap' }, list.map(x => h('button', { onclick: () => {
    $('#dialog').close();
    if (/ $|\$|  /.test(x)) { go('home'); const i = $('#input'); i.value = x; i.focus(); const at = x.includes('  ') ? x.indexOf('  ') + 1 : x.includes('$') ? x.indexOf('$') + 1 : x.length; i.setSelectionRange(at, at); typed(); }
    else { go('home'); command(x.replace('’', "'")); } } }, x.trim().replace(/\s+/g, ' ') + (/ $|\$|  /.test(x) ? ' …' : ''))))]));
}
function moreSheet() {
  const item = (name, label, run) => h('button', { onclick: () => { $('#dialog').close(); run(); } }, icon(name), h('span', {}, label));
  sheet('More', h('div', { class: 'grid' }, item('connect', 'Connect apps', () => go('connect')), item('remote', 'Remote desktop', () => go('remote')), item('settings', 'Settings', () => go('settings')),
    item('command', 'Commands', palette), item('float', 'Floating widget', float), item('wake', 'Wake word', toggleWake)));
}
function toggleWake() {
  if (!voice.canListen) return toast('This browser has no speech recognition. Try Chrome, Edge, or Safari.');
  voice.setWake(!state.settings.wake); save(true); chrome(); toast(state.settings.wake ? 'Wake word on. Say “Jarvis…” while I’m open.' : 'Wake word off.', 3000);
}
async function attach(file) {
  if (!file) return;
  if (file.size > 400000) return toast('That file is too big. Keep it under 400 KB.');
  const text = await file.text(), name = file.name.replace(/\.[^.]+$/, '');
  if (/\.csv$/i.test(file.name)) {
    const rows = parseCSV(text);
    if (!rows.length) return toast('That file is empty.');
    const t = { id: uid(), name, columns: rows[0], rows: rows.slice(1, 1001) };
    state.tables.unshift(t); save(); go('tables', t.id); toast(`Imported ${t.rows.length} rows.`);
  } else {
    const d = skills.addDoc(name || slug(file.name), text); go('documents', d.id); toast('Imported as a document.');
  }
}
function parseCSV(src) {
  const out = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x)) out.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x)) out.push(row);
  return out;
}

skills.setUI({ openUrl, go, progress, toast, addTimer, askNotify, confirm: confirmBox, stop: () => voice.hush(), widget: () => { if (!widget.canFloat() || !navigator.userActivation?.isActive || widget.isPhone()) return false; float(); return true; } });
voice.init({
  command, state: chrome, interim: statusLine, caption, word: pulse,
  heard: () => pulse(.55 + Math.random() * .3),
  awake: () => { beep(); pulse(1.2); statusLine('Yes?'); },
  error: m => { toast(m); chrome(); },
  voices: () => { if (current === 'settings') render(); },
});

const NAV = [['home', 'home', 'Home'], ['plan', 'plan', 'Plan'], ['mic', 'mic', 'Talk'], ['library', 'library', 'Library'], ['connect', 'connect', 'Connect'], ['remote', 'remote', 'Remote'], ['settings', 'settings', 'Settings'], ['more', 'more', 'More']];
$('#nav').append(...NAV.map(([id, ic, label]) => h('button', { 'data-view': id, class: `nav-${id}${id === 'mic' ? ' mic' : ''}`, 'aria-label': id === 'mic' ? 'Talk to Jarvis' : label,
  onclick: () => id === 'mic' ? talk() : id === 'more' ? moreSheet() : go(id) }, icon(ic), h('span', {}, label))));
for (const [sel, name] of [['#attach', 'plus'], ['#composer .mic', 'mic'], ['#composer .send', 'send'], ['#wake-btn', 'wake'], ['#float-btn', 'float'], ['#palette-btn', 'command']]) $(sel).append(icon(name));
const typed = () => $('#composer').classList.toggle('typing', !!$('#input').value.trim());
$('#input').addEventListener('input', typed);
$('#composer').addEventListener('submit', e => { e.preventDefault(); const i = $('#input'); if (i.value.trim()) { voice.hush(); if (current !== 'home') go('home'); command(i.value); i.value = ''; typed(); } });
$('#composer .mic').addEventListener('click', talk);
$('#attach').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', e => { attach(e.target.files[0]).catch(x => toast(x.message)); e.target.value = ''; });
$('#wake-btn').addEventListener('click', toggleWake);
$('#mute-btn').addEventListener('click', () => { state.settings.speak = !state.settings.speak; if (!state.settings.speak) voice.hush(); save(true); chrome(); });
$('#float-btn').addEventListener('click', float);
$('#ai-pill').addEventListener('click', () => go('connect'));
$('#palette-btn').addEventListener('click', palette);
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); }
  else if (e.key === 'Escape') voice.hush();
  else if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); talk(); }
});
addEventListener('visibilitychange', () => { if (!document.hidden) voice.resume(); });
// Re-render after data changes, but never while someone is typing in the view.
subscribe(() => {
  const a = document.activeElement;
  if (a && $('#view').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox' && a.value) return drawChat();
  if (!['remote', 'settings', 'connect'].includes(current)) render();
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
const signedIn = google.finishRedirect();
if (signedIn) toast(signedIn === true ? 'Google connected.' : signedIn);
await pairFromLink();
go(location.hash.slice(1) || 'home'); if (!$('#view').firstChild) go('home');
chrome(); drawTimers(); checkAI();
if (state.settings.wake) voice.setWake(true);
if (params.has('talk')) { go('home'); toast('Tap the orb and speak.', 4000); if (voice.canListen) voice.toggleTalk(); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
