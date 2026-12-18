import { h, fmtWhen, slug, plain } from './util.js';
import { state, save, subscribe, uid, setSecret } from './store.js';
import * as ai from './ai.js';
import * as voice from './voice.js';
import * as skills from './skills.js';
import * as views from './views.js';
import * as remoteView from './remoteView.js';
import * as browserView from './browserView.js';
import * as google from './google.js';
import * as widget from './widget.js';
import { nextOccurrence } from './core.js';
import { icon } from './icons.js';
import { createOrb, pulse } from './orb.js';
import * as auth from './auth.js';
import * as pages from './pages.js';
import * as apps from './apps.js';
import * as ledger from './ledger.js';
import * as jobs from './jobs.js';
import { gate, avatar } from './account.js';
import { autoSetup, renewGoogle } from './autosetup.js';
import { applyTheme } from './theme.js';
import { suggestions, took, dismiss } from './suggest.js';
import { draftReplies } from './power.js';
import { cardEl } from './cards.js';
import { mailCard } from './pro.js';
import * as media from './media.js';
import * as learn from './learn.js';
import * as speechlearn from './speechlearn.js';
import { loadPlaces } from './places.js';
import * as hands from './hands.js';
import { freight } from './freightapp.js';
import { looksLikeLoad } from './freighttext.js';
import * as screen from './screen.js';
import { chime } from './voices.js';
import * as screens from './screens.js';
import { chessView } from './chessView.js';
import * as calendarView from './calendarView.js';
import * as library from './library.js';
import * as guide from './guide.js';
import { parse } from './nlu.js';
import * as alerts from './alerts.js';
import * as feeds from './feeds.js';
import { readPage } from './research.js';

// Nothing below runs until someone is signed in and has answered the short questionnaire.
const account = await gate();
if (!state.settings.name && !account.guest) { state.settings.name = account.username; save(true); }
await autoSetup();
applyTheme();

const $ = s => document.querySelector(s);
const VIEWS = ['home', 'apps', 'ventures', 'memory', 'autopilot', 'profile', 'calendar', 'tasks', 'trackers', 'documents', 'tables', 'research', 'connect', 'remote', 'browser', 'settings', 'live', 'alerts', 'chess', 'languages', 'bible', 'setup', 'outputs', 'knowledge'];
// Related screens share one page with tabs. The bar, the More menu and the tabs are all built from this.
const GROUPS = {
  plan: [['calendar', 'Schedule'], ['tasks', 'Tasks'], ['trackers', 'Trackers']],
  library: [['outputs', 'Outputs'], ['documents', 'Docs'], ['tables', 'Tables'], ['research', 'Research'], ['memory', 'Memory']],
  live: [['live', 'Live'], ['alerts', 'Alerts']],
  study: [['knowledge', 'Knowledge'], ['chess', 'Chess'], ['languages', 'Languages'], ['bible', 'Bible']],
  work: [['apps', 'Apps'], ['ventures', 'Businesses'], ['autopilot', 'Autopilot']],
  wire: [['setup', 'Setup'], ['connect', 'Connections'], ['remote', 'Computer'], ['browser', 'Browser']],
  you: [['settings', 'Settings'], ['profile', 'Profile']],
};
const groupOf = v => Object.keys(GROUPS).find(g => GROUPS[g].some(([id]) => id === v));
let current = 'home', busy = 0, progressText = '', queue = Promise.resolve(), audio, lastGroup = Object.fromEntries(Object.entries(GROUPS).map(([g, tabs]) => [g, tabs[0][0]]));
const params = new URLSearchParams(location.search);
if (params.has('widget')) document.body.classList.add('mini');

/* ---------- UI services used by skills ---------- */
function toast(msg, ms = 6000) { const el = h('div', { class: 'toast', onclick: () => el.remove() }, msg); $('#toasts').append(el); setTimeout(() => el.remove(), ms); }
function openUrl(url) {
  const w = window.open('about:blank', '_blank'); // returns null when the pop-up blocker steps in
  if (!w) { if (!hands.available()) return false; hands.hands('open', { url }).catch(() => {}); return true; }
  w.opener = null; w.location.replace(url); return true;
}
let asking = Promise.resolve();
// While an autopilot job runs there may be nobody watching: questions become approvals instead of dialogs.
let background = null, history_ = [];
function confirmBox(message) {
  if (background) {
    if (!state.approvals.some(a => a.title === message)) { state.approvals.push({ id: uid(), title: message, command: background, t: Date.now() }); state.approvals = state.approvals.slice(-20); save(true); }
    return Promise.resolve(false);
  }
  if (document.hidden && hands.available()) hands.hands('focus').catch(() => {}); // bring the question to you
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
  beep(); toast(`Reminder: ${title}`, 20000); voice.speak(`Reminder: ${title}`);
  if (globalThis.Notification?.permission === 'granted') navigator.serviceWorker?.ready.then(r => r.showNotification('JARVIS', { body: title, icon: 'icons/icon-192.png' })).catch(() => {});
}
const askNotify = () => { if (globalThis.Notification?.permission === 'default') Notification.requestPermission(); };

// Timers are stored so they survive a reload.
function addTimer(ms, label) { state.timers = [...(state.timers || []), { id: uid(), label, end: Date.now() + ms }]; save(true); askNotify(); drawTimers(); }
function drawTimers() {
  $('#timers').replaceChildren(...(state.timers || []).map(t => {
    const s = Math.max(0, Math.round((t.end - Date.now()) / 1000));
    return h('button', { class: 'timer', title: 'Cancel timer', onclick: () => { state.timers = state.timers.filter(x => x !== t); save(true); drawTimers(); } },
      h('span', {}, t.label), h('b', {}, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`), icon('close'));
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
    if (e.lead && !e.warned && !e.notified && e.at > now && e.at - e.lead * 6e4 <= now) {
      e.warned = changed = true; alertUser(`${e.title}, ${e.lead >= 1440 ? 'tomorrow' : e.lead >= 60 ? `in ${Math.round(e.lead / 60)} hour${e.lead >= 120 ? 's' : ''}` : `in ${e.lead} minutes`}`);
    }
    if (e.notified || e.at > now) continue;
    changed = true; if (now - e.at < 864e5) alertUser(e.title);
    if (e.repeat) { e.at = nextOccurrence(e.at, e.repeat, now); e.warned = false; } else e.notified = true;
  }
  if (changed) save();
  const clock = $('#clock'); if (clock) clock.textContent = clockText();
}, 1000);

/** Keep the difference between what was heard and what was meant, so that mishearing is fixed next time. */
function learnWords(heard, meant) {
  const fresh = speechlearn.remember(state.settings.fixes ||= {}, speechlearn.learnFrom(heard, meant));
  if (!fresh.length) return;
  state.settings.myWords = [...new Set([...(state.settings.myWords || []), ...fresh.map(f => f.right).filter(w => !/\s/.test(w))])].slice(-400);
  save(true); toast(`Learned: “${fresh[0].wrong}” means “${fresh[0].right}”.`, 3500);
}

/* ---------- Conversation ---------- */
const orbState = () => voice.isSpeaking() ? 'speaking' : busy ? 'thinking' : voice.listening() === 'once' ? 'listening' : 'idle';
const statusText = () => voice.isSpeaking() ? 'Speaking · tap to stop' : busy ? 'Working' : voice.listening() === 'once' ? 'Listening' : voice.listening() === 'wake' ? 'Say “Jarvis…”' : 'Tap to talk';
let sent = '';
function statusLine(interim) {
  widget.update({ status: interim || statusText() });
  const now = interim ? 'Listening' : statusText();
  if (now !== sent) { sent = now; hands.emit({ type: 'status', text: now }); }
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
  el.append(h('div', { class: 'text' }, m.who === 'me' ? m.text : plain(m.text)));
  if (m.list) el.append(h('ul', {}, m.list.map(x => h('li', {}, m.who === 'me' ? x : plain(x)))));
  if (m.image) el.append(h('img', { class: 'shot', src: m.image, alt: 'What Jarvis saw' }));
  if (m.cards?.length) { el.classList.add('wide'); el.append(h('div', { class: 'results' }, m.cards.map(c => cardEl(c, cardActions)))); }
  const actions = [];
  for (const l of m.links || []) {
    if (l.say) actions.push(h('button', { class: 'small', onclick: e => { e.currentTarget.replaceWith(h('strong', {}, l.say)); } }, l.name));
    else if (l.cmd) actions.push(h('button', { class: 'small', onclick: () => { if (l.learn) learn.alias(l.learn, l.cmd); if (l.cmd === 'share my screen') shareScreen(); else command(l.cmd); } }, l.name));
    else if (l.act === 'video') actions.push(h('button', { class: 'small primary', onclick: () => $('#file').click() }, l.name));
    else if (l.view) actions.push(h('button', { class: 'small', onclick: () => go(l.view, l.id) }, l.name));
    else if (l.act === 'widget') actions.push(h('button', { class: 'small primary', onclick: float }, l.name));
    else if (/^(https?:|mailto:|tel:|sms:)/.test(l.url)) actions.push(h('a', { class: 'btn small', href: l.url, ...(l.same ? {} : { target: '_blank', rel: 'noopener noreferrer' }) }, l.name));
  }
  if (m.copy) actions.push(h('code', {}, m.copy), h('button', { class: 'small', onclick: () => navigator.clipboard.writeText(m.copy) }, 'Copy'));
  if (actions.length) el.append(h('div', { class: 'actions' }, actions));
  return el;
}
const cardActions = {
  command: t => command(t),
  open: v => go(v),
  rate: (kind, id, up) => { media.rate(kind, id, up); toast(up ? 'Noted. More like that.' : 'Noted. I won’t suggest it again.', 2500); },
  track: (id, q) => media.playTrack(id, q).catch(e => toast(e.message)),
};
/** Screen sharing has to start straight from a tap, so it can't wait in the command queue. */
function shareScreen() { screen.share().then(() => toast('I can see your screen until you stop sharing. Ask me about it.'), e => toast(e.name === 'NotAllowedError' ? 'Screen sharing cancelled.' : e.message)); }
const ephemeral = []; // replies never written to storage (passwords)
function drawChat() {
  const c = $('#chat'); if (!c) return;
  const all = [...state.chat, ...ephemeral];
  $('.home').classList.toggle('chatting', all.length > 0 || busy > 0);
  c.replaceChildren(...all.map(bubble));
  if (busy) c.append(h('div', { class: 'msg jarvis pending', id: 'pending' }, h('i', {}), h('i', {}), h('i', {}), h('span', {}, progressText || 'Working…')));
  c.scrollTop = c.scrollHeight;
}
// A long answer should be read from its top, not its bottom.
function scrollToAnswer() {
  const c = $('#chat'), last = c?.lastElementChild;
  if (last?.classList.contains('wide')) c.scrollTop = last.offsetTop - c.offsetTop - 8;
}
// What was heard last, so a correction ("no, I said ...", or typing what you meant) teaches the speech fixes.
let lastSpoken = null;
const FAILED = /not sure what you meant|don[’']t know that one|couldn[’']t match|don[’']t see .* on your board|don[’']t have a (?:board|broker)|couldn[’']t understand|something went wrong|I don[’']t see a .* button/i;
function command(text, { auto = false, named = true, spoken = '' } = {}) {
  text = text.trim(); if (!text) return Promise.resolve();
  if (!auto) {
    const fix = speechlearn.correctionOf(text);
    const before = lastSpoken && Date.now() - lastSpoken.at < 120000 ? lastSpoken : null;
    if (fix && before) { learnWords(before.text, fix); text = fix; }
    else if (!spoken && before?.failed && text.split(/\s+/).length >= 2) learnWords(before.text, text);
    lastSpoken = spoken ? { text: spoken, at: Date.now(), failed: false } : null;
  }
  state.chat.push({ who: 'me', text: auto ? `Autopilot: ${text}` : text }); save(true);
  const exec = async () => {
    background = auto ? text : null;
    const known = new Set(state.memory.map(m => m.id));
    busy++; progressText = ''; drawChat(); statusLine(); widget.update({ last: 'Working…' });
    let replies;
    let slow;
    // One stuck step must never leave everything typed or said after it waiting forever.
    const limit = new Promise((_, no) => { slow = setTimeout(() => no(new Error('that took too long, so I stopped waiting. Try again.')), 1800000); });
    try { replies = await Promise.race([skills.run(text, { named: named && !auto }), limit]); clearTimeout(slow); } catch (e) { replies = [{ say: `Something went wrong: ${e.message}` }]; }
    busy--; background = null;
    // Permanent memory: what you asked and what you asked to be remembered. Never replies that hold secrets.
    if (!replies.some(r => r.ephemeral)) {
      if (!auto) await ledger.record('command', text).catch(() => {});
      for (const m of state.memory) if (!known.has(m.id)) await ledger.record('memory', m.text).catch(() => {});
      history_ = await ledger.all().catch(() => history_);
    }
    for (const r of replies) {
      if (!r.say) continue;
      const m = { who: 'jarvis', text: r.say, list: r.cards?.length ? undefined : r.list, links: r.links, copy: r.copy, steps: r.steps, cards: r.cards };
      if (r.image) Object.defineProperty(m, 'image', { value: r.image }); // shown now, never written to storage
      (r.ephemeral ? ephemeral : state.chat).push(m);
      // Confirm out loud even when the user is on another screen.
      if (current !== 'home') toast(r.say.slice(0, 240));
    }
    const said = replies.map(r => r.say).filter(Boolean).join(' ');
    if (lastSpoken && !auto) lastSpoken.failed = FAILED.test(said);
    const phrases = replies.flatMap(r => r.speech || []);
    // Keep storage light: only recent replies keep their cards.
    state.chat.filter(m => m.cards).slice(0, -8).forEach(m => delete m.cards);
    save(true); drawChat(); scrollToAnswer(); widget.update({ last: said }); if (document.hidden) notify(said); voice.speak(said); if (state.settings.speak) phrases.forEach(x => voice.say(x.text, x.lang)); statusLine();
    hands.emit({ type: 'reply', text: [said, ...replies.flatMap(r => r.cards?.length ? [] : (r.list || []).slice(0, 6).map(x => `• ${x}`))].join('\n'), cards: replies.flatMap(r => r.cards || []).slice(0, 4).map(c => ({ title: c.title, sub: c.sub, image: c.image })) });
  };
  // Run immediately when idle so the browser still counts it as a tap (needed to open tabs).
  queue = busy ? queue.then(exec) : exec();
}

// Working in another tab: show the answer (or the question) as a notification too.
function notify(text) {
  if (!text || globalThis.Notification?.permission !== 'granted') return;
  navigator.serviceWorker?.ready.then(r => r.showNotification('JARVIS', { body: text.slice(0, 180), icon: 'icons/icon-192.png', tag: 'jarvis-reply' })).catch(() => {});
}

/* ---------- Views ---------- */
const orb = h('canvas', { id: 'orb', class: 'orb', role: 'button', 'aria-label': 'Talk to Jarvis', tabindex: 0, onclick: () => talk(), onkeydown: e => { if (e.key === 'Enter') talk(); } });
createOrb(orb, orbState, { persist: true });
const greeting = () => { const hr = new Date().getHours(); return `Good ${hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening'}${state.settings.name ? `, ${state.settings.name}` : ''}`; };

function home() {
  const open = state.tasks.filter(t => !t.done), up = skills.upcoming();
  const mine = { business: 'Create a business', work: 'Draft replies', trading: 'Show my trades', health: 'What should I make for dinner', learning: 'Deep research', content: 'Edit a video', home: 'What should we watch' };
  const chips = ['Good morning', 'What should I watch', 'What’s on my screen', 'Plan my day', ...(auth.me()?.uses || []).map(u => mine[u]).slice(0, 3), google.connected('gmail') ? 'Check my email' : 'News', 'Help'];
  const ideas = state.settings.hands === 'quiet' ? [] : suggestions(history_, new Date(), 2);
  const suggest = h('div', { class: 'suggest', 'aria-label': 'Suggested' }, ideas.map(s => h('div', { class: 'item' },
    h('button', { class: 'go', onclick: () => { took(s.id); if (/ $/.test(s.command)) { const i = $('#input'); i.value = s.command; i.focus(); typed(); } else command(s.command); } }, h('span', {}, s.title), h('small', {}, s.why)),
    h('button', { class: 'icon-btn', 'aria-label': `Dismiss ${s.title}`, onclick: () => { dismiss(s.id); render(); } }, icon('close')))));
  const tile = (n, label, view) => h('button', { class: 'tile', onclick: () => go(view) }, h('b', {}, String(n)), h('small', {}, label));
  // Jarvis sits in the middle; a panel of equal width on each side keeps it there.
  const speaking = state.settings.wake && voice.canListen;
  const meter = (title, value, level, view, symbol) => h('button', { class: 'hud', onclick: () => view === 'wake' ? toggleWake() : go(view) },
    h('span', { class: 'hud-title' }, icon(symbol), title), h('span', { class: 'hud-value' }, value),
    h('span', { class: 'hud-bars', 'aria-hidden': 'true' }, Array.from({ length: 16 }, (_, i) => h('i', { style: `--h:${Math.round(22 + 78 * Math.abs(Math.sin(i * 1.7 + title.length)) * level)}%;--d:${(i % 7) * .14}s` }))));
  const known = history_.length, links = [google.connected(), hands.available(), ai.status.online].filter(Boolean).length;
  return h('div', { class: 'home' },
    h('aside', { class: 'side left', 'aria-label': 'System status' },
      meter('Voice', speaking ? 'Listening for “Jarvis”' : 'Tap to talk', speaking ? 1 : .45, 'wake', 'mic'),
      meter('Memory', known ? `${known} ${known === 1 ? 'entry' : 'entries'}` : 'Learning as you go', Math.min(1, .3 + known / 200), 'memory', 'library'),
      meter('Tools', links ? `${links} connected, 10 apps` : '10 apps ready', Math.min(1, .55 + links / 6), 'connect', 'apps'),
      suggest),
    h('div', { class: 'stage', 'data-state': orbState() },
      h('div', { class: 'hello' }, h('h1', {}, greeting()), h('p', {}, 'How can I help?')),
      h('div', { class: 'orb-wrap' }, orb),
      h('div', { class: 'orb-status', id: 'orb-status' }),
      h('div', { class: 'caption', id: 'caption', 'aria-hidden': 'true' })),
    h('div', { class: 'rail' },
      h('aside', { class: 'side right' },
        h('section', { class: 'card' }, h('div', { class: 'clock', id: 'clock' }, clockText()),
          h('div', { class: 'muted' }, new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))),
        h('section', { class: 'card' }, h('h2', {}, 'Next up'), up.length ? up.slice(0, 3).map(e => h('div', { class: 'row' }, h('span', { class: 'grow' }, e.title, h('div', { class: 'muted' }, fmtWhen(e.at))))) : h('p', { class: 'muted' }, 'A clear horizon.')),
        h('section', { class: 'card' }, h('h2', {}, 'Priority tasks'), open.length ? open.slice(0, 4).map(t => h('label', { class: 'row' }, h('input', { type: 'checkbox', onchange: () => { t.done = true; save(); } }), h('span', { class: 'grow' }, t.title))) : h('p', { class: 'muted' }, 'Nothing pending.'))),
      h('div', { id: 'chat', 'aria-live': 'polite' })),
    h('div', { class: 'chips' }, chips.slice(0, 7).map(c => h('button', { onclick: () => c === 'Deep research' ? prefill('deep research ') : command(c.replace('’', "'")) }, c)),
      state.chat.length ? h('button', { class: 'quiet', onclick: () => command('clear chat') }, 'Clear chat') : null));
}
function prefill(text) { go('home'); const i = $('#input'); i.value = text; i.focus(); typed(); }
const approve = a => { state.approvals = state.approvals.filter(x => x !== a); save(true); go('home'); command(a.command); };
const env = { command, toast, askNotify, refresh: () => render(), checkAI, float, go, sheet, confirmBox, approve, render: () => { chromeAvatar(); applyTheme(); render(); } };
const extraViews = { calendar: calendarView.calendar, outputs: library.outputs, knowledge: library.knowledge, live: screens.live, alerts: screens.alertsView, research: screens.research, chess: chessView, languages: screens.languages, bible: screens.bibleView, setup: screens.setup, apps: pages.appsView, ventures: pages.venturesView, memory: pages.memoryView, autopilot: pages.autopilotView, profile: pages.profile };
function segmented(group) {
  return h('div', { class: 'segmented', role: 'tablist' }, GROUPS[group].map(([id, label]) => h('button', { role: 'tab', 'aria-selected': String(id === current), onclick: () => go(id) }, label)));
}
function render() {
  if (current !== 'remote') remoteView.stopStream();
  if (current !== 'browser') browserView.stopStream();
  const v = $('#view'), scroll = v.scrollTop, group = groupOf(current);
  const body = current === 'home' ? home() : current === 'remote' ? remoteView.view(env) : current === 'browser' ? browserView.view(env) : (extraViews[current] || views[current])(env);
  if (group) body.prepend(segmented(group));
  v.replaceChildren(body);
  v.scrollTop = scroll;
  document.body.dataset.view = current;
  drawChat(); statusLine();
  const tab = { wire: 'connect', you: 'settings' }[group] || group;
  for (const b of $('#nav').children) {
    const on = b.dataset.view === current || b.dataset.view === tab || (b.dataset.view === 'more' && ['live', 'study', 'work', 'wire', 'you'].includes(group));
    on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  }
  $('.segmented [aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function go(view, id) {
  if (view.startsWith('apps:')) { const app = view.slice(5); if (!apps.show(app)) toast(`Open ${apps.APPS[app].name} from the Apps screen.`); return; }
  apps.hide();
  if (GROUPS[view] && !VIEWS.includes(view)) view = lastGroup[view];
  if (!VIEWS.includes(view)) return;
  if (id && view in views.selected) views.selected[view] = id;
  if (id && view === 'outputs') library.showOutput(id);
  const group = groupOf(view); if (group) lastGroup[group] = view;
  current = view; $('#view').scrollTop = 0; render();
  history.replaceState(null, '', `${location.pathname}${location.search}#${view}`);
  if (view === 'setup' && id) setTimeout(() => document.getElementById(`step-${id}`)?.scrollIntoView({ behavior: 'smooth' }), 80);
}

/* ---------- Alerts ---------- */
alerts.onNotify(n => {
  chime(state.settings.chime); toast(`${n.title}${n.body ? `: ${n.body}` : ''}`, 20000); voice.speak(n.title);
  if (globalThis.Notification?.permission === 'granted') navigator.serviceWorker?.ready.then(r => r.showNotification(n.title, { body: n.body, icon: 'icons/icon-192.png', tag: n.id })).catch(() => {});
});
const alertEnv = {
  readPage,
  briefing: async () => (await skills.run('brief me'))[0]?.say || '',
};
const checkAlerts = () => { if (state.alerts.some(a => a.on)) alerts.tick(alertEnv).catch(() => {}); };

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
function chromeAvatar() { $('#avatar-btn').replaceChildren(avatar()); }
function chrome() {
  chromeAvatar();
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
    'Your apps': ['what should I make for dinner', 'make a meal plan', 'show my shopping list', 'what should we watch', 'play ', 'create 3 businesses', 'create a business for ', 'edit a video'],
    Screen: ['share my screen', 'what’s on my screen', 'stop sharing my screen'],
    'Memory and autopilot': ['log decision:  because ', 'show my decisions', 'every weekday at 8am run good morning', 'draft replies', 'suggest something', 'list tabs'],
    'Connected apps': ['check my email', 'search my drive for ', 'search notion for ', 'show my github repos', 'slack: ', 'trigger '],
  };
  sheet('What should I do?', Object.entries(groups).map(([title, list]) => [h('h4', {}, title), h('div', { class: 'chips wrap' }, list.map(x => h('button', { onclick: () => {
    $('#dialog').close();
    if (/ $|\$|  /.test(x)) { go('home'); const i = $('#input'); i.value = x; i.focus(); const at = x.includes('  ') ? x.indexOf('  ') + 1 : x.includes('$') ? x.indexOf('$') + 1 : x.length; i.setSelectionRange(at, at); typed(); }
    else if (x === 'share my screen') { go('home'); shareScreen(); } else { go('home'); command(x.replace('’', "'")); } } }, x.trim().replace(/\s+/g, ' ') + (/ $|\$|  /.test(x) ? ' …' : ''))))]));
}
// One tile per page, not one per tab, in three plain sections.
const MORE = [
  ['Everyday', [['plan', 'plan', 'Plan', 'Schedule, tasks, trackers'], ['library', 'library', 'Library', 'Outputs, docs, tables, research, memory'], ['live', 'live', 'Live', 'News, markets, scores, alerts'], ['study', 'study', 'Study', 'Knowledge, chess, languages, Bible']]],
  ['Work', [['work', 'apps', 'Apps & business', 'Apps, businesses, autopilot']]],
  ['System', [['wire', 'connect', 'Connect', 'Setup, accounts, your computer'], ['you', 'settings', 'Settings', 'Look, voice, your profile']]],
];
function moreSheet() {
  const tile = (name, label, sub, run) => h('button', { onclick: () => { $('#dialog').close(); run(); } }, icon(name), h('span', {}, h('strong', {}, label), h('small', {}, sub)));
  sheet('More', h('div', { class: 'menu' },
    MORE.map(([title, items]) => h('section', {}, h('h4', {}, title), h('div', {}, items.map(([g, ic, label, sub]) => tile(ic, label, sub, () => go(g)))))),
    h('section', {}, h('h4', {}, 'Quick actions'), h('div', {}, tile('command', 'Commands', 'Everything you can say', palette), tile('float', 'Floating widget', 'Keep Jarvis on top', float),
      tile('wake', 'Wake word', state.settings.wake ? 'On: say “Jarvis”' : 'Off: tap to turn on', toggleWake)))));
}
function toggleWake() {
  if (!voice.canListen) return toast('This browser has no speech recognition. Try Chrome, Edge, or Safari.');
  voice.setWake(!state.settings.wake); save(true); chrome(); if (state.settings.wake) askNotify(); toast(state.settings.wake ? 'Wake word on. Say “Jarvis…”. On a computer I hear you from other tabs too.' : 'Wake word off.', 4000);
}
async function attach(file) {
  if (!file) return;
  if (file.type.startsWith('video/')) { toast('Opening EDEN Studio…'); return apps.editVideo(file); }
  if (file.type.startsWith('image/')) return askPicture(file);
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
async function askPicture(file) {
  if (!ai.status.online) return toast('Describing a picture needs an AI model that can see. Connect one first.', 8000);
  const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
  go('home');
  const question = $('#input').value.trim() || 'What is in this picture?'; $('#input').value = ''; typed();
  state.chat.push({ who: 'me', text: `Picture: ${question}` }); busy++; drawChat(); statusLine();
  let say; try { say = await ai.see(question, url); } catch (e) { say = `I couldn’t read that picture: ${e.message}`; }
  busy--; const m = { who: 'jarvis', text: say }; Object.defineProperty(m, 'image', { value: url });
  state.chat.push(m); save(true); drawChat(); statusLine(); voice.speak(say);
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

skills.setUI({ openFolder: screens.openFolder, openConnection: views.openConnection, openUrl, go, progress, toast, addTimer, askNotify, confirm: confirmBox, stop: () => voice.hush(), widget: () => { if (!widget.canFloat() || !navigator.userActivation?.isActive || widget.isPhone()) return false; float(); return true; } });
// Speech that didn't start with "Jarvis" only runs harmless things.
const NEEDS_NAME = new Set(['browse', 'browse_continue', 'tab_click', 'tab_type', 'tab_close', 'email', 'slack', 'discord', 'telegram', 'webhook', 'clear', 'lock', 'type', 'click', 'undo', 'fact', 'password']);
loadPlaces().catch(() => {}); // the zip map: every US city, county and zip, loaded once and kept by the service worker
voice.init({
  understands: t => { const p = parse(t); return !!p && !NEEDS_NAME.has(p.intent) && !/\b(?:delete|remove|erase|send|post|pay|buy|clear)\b/i.test(t); },
  hearing: () => { pulse(1.1); },
  command, expects: t => freight.expects(t), words: () => freight.words(), state: chrome, interim: statusLine, caption, word: pulse,
  heard: () => pulse(.55 + Math.random() * .3),
  awake: () => { chime(state.settings.chime); pulse(1.2); statusLine('Yes?'); hands.emit({ type: 'status', text: 'Yes?' }); },
  error: m => { toast(m); chrome(); },
  voices: () => { if (current === 'settings') render(); },
});

const NAV = [['home', 'home', 'Home'], ['plan', 'plan', 'Plan'], ['mic', 'mic', 'Talk'], ['library', 'library', 'Library'], ['live', 'live', 'Live'], ['study', 'study', 'Study'], ['work', 'apps', 'Work'], ['connect', 'connect', 'Connect'], ['settings', 'settings', 'Settings'], ['more', 'more', 'More']];
$('#nav').append(...NAV.map(([id, ic, label]) => h('button', { 'data-view': id, class: `nav-${id}${id === 'mic' ? ' mic' : ''}`, 'aria-label': id === 'mic' ? 'Talk to Jarvis' : label,
  onclick: () => id === 'mic' ? talk() : id === 'more' ? moreSheet() : go(id) }, icon(ic), h('span', {}, label))));
for (const [sel, name] of [['#attach', 'plus'], ['#composer .mic', 'mic'], ['#composer .send', 'send'], ['#wake-btn', 'wake'], ['#float-btn', 'float'], ['#palette-btn', 'command']]) $(sel).append(icon(name));
const typed = () => $('#composer').classList.toggle('typing', !!$('#input').value.trim());
$('#input').addEventListener('input', typed);
// The command box is one line, which would flatten pasted load details, so those go straight to the freight flow.
$('#input').addEventListener('paste', e => {
  const text = e.clipboardData?.getData('text') || '';
  if (!looksLikeLoad(text)) return;
  e.preventDefault(); voice.hush(); if (current !== 'home') go('home'); command(text);
});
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
if (!signedIn) renewGoogle();
go(location.hash.slice(1) || 'home'); if (!$('#view').firstChild) go('home');
chrome(); drawTimers(); checkAI();
if (state.settings.wake) voice.setWake(true);
// The floating overlay (JARVIS Hands) talks to this page: commands typed on other sites run here.
hands.listen(msg => {
  if (msg.event === 'ask' && typeof msg.text === 'string') command(msg.text.slice(0, 2000));
  else if (msg.event === 'talk') talk();
});
if (params.has('talk')) { go('home'); toast('Tap the orb and speak.', 4000); if (voice.canListen) voice.toggleTalk(); }
/* ---------- Autopilot, mail watch and sharing ---------- */
history_ = await ledger.all().catch(() => []);
if (current === 'home') render();
navigator.storage?.persist?.().catch(() => {});
const runJobs = () => jobs.tick(cmd => command(cmd, { auto: true }));
setInterval(runJobs, 30000); setTimeout(runJobs, 2500);
setInterval(checkAlerts, 60000); setTimeout(checkAlerts, 6000);
const seenMail = new Set();
async function watchMail() {
  if (!state.settings.mailWatch || !google.connected('gmail')) return;
  try {
    const unread = await google.mail('is:unread in:inbox category:primary', 15);
    const fresh = unread.filter(m => !seenMail.has(m.id));
    if (seenMail.size && fresh.length) {
      state.chat.push({ who: 'jarvis', text: `New email from ${fresh[0].from}.`, cards: fresh.slice(0, 3).map(mailCard) }); save(true); drawChat();
      hands.emit({ type: 'reply', text: `New email from ${fresh[0].from}: ${fresh[0].subject}` });
    }
    if (seenMail.size && fresh.length) { toast(`New mail from ${fresh[0].from}: ${fresh[0].subject}`); if (globalThis.Notification?.permission === 'granted') navigator.serviceWorker?.ready.then(r => r.showNotification('New mail', { body: `${fresh[0].from}: ${fresh[0].subject}` })).catch(() => {}); }
    unread.forEach(m => seenMail.add(m.id));
    if (state.learn.unread !== unread.length) { state.learn.unread = unread.length; save(); }
    if (state.settings.mailDrafts && fresh.length) { const made = await draftReplies(ai); if (made.length) toast(`Saved ${made.length} reply draft${made.length > 1 ? 's' : ''}.`); }
  } catch { /* try again next round */ }
}
setInterval(watchMail, 5 * 60000); setTimeout(watchMail, 4000);
// Android "Share to Jarvis" and ?text= links land in the box, never run by themselves.
const shared = ['title', 'text', 'url'].map(k => params.get(k)).filter(Boolean).join(' ');
if (shared) { prefill(shared.slice(0, 2000)); history.replaceState(null, '', location.pathname); }
addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== current && !v.startsWith('pair=')) go(v); });
$('#avatar-btn').addEventListener('click', () => go('profile'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Help and the first-run walkthrough ---------- */
$('#help-btn').onclick = () => guide.help(env);
// No pop-up to get through on the first visit: just a pointer to the tour.
if (!state.settings.guided && !params.has('widget')) { state.settings.guided = true; save(true); toast('Ready to go. Just type or tap to talk. The ? button has a one-minute tour.', 9000); }
