// Helpers shared by the built-in skills and the AI's tools.
import { state, save, uid } from './store.js';
import * as google from './google.js';
import { fmtWhen } from './util.js';

export let ui = {}; // injected by app.js
export const setUI = u => { ui = u; };

export const reply = (say, extra = {}) => ({ say, ...extra });
export const pick = a => a[Math.floor(Math.random() * a.length)];
export const find = (arr, query, key) => {
  const s = String(query).toLowerCase().trim();
  if (!s) return undefined;
  return arr.find(x => x[key].toLowerCase() === s) || arr.find(x => x[key].toLowerCase().includes(s));
};
export const openReply = (say, url, label) => ui.openUrl(url) ? reply(say) : reply(`${say}. Your browser blocked the new tab, so tap the button.`, { links: [{ name: label || 'Open', url }] });
export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const money = n => n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
export const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

export function addDoc(title, body) {
  const d = { id: uid(), title, body, updated: Date.now() };
  state.docs.unshift(d); save(); return d;
}
export const upcoming = () => state.events.filter(e => e.at > Date.now() - 6e4).sort((a, b) => a.at - b.at);

export function nextOccurrence(at, repeat, now = Date.now()) {
  const d = new Date(at), start = d.getDate();
  let months = 0;
  do {
    if (repeat === 'week') d.setDate(d.getDate() + 7);
    else if (repeat === 'month') { months++; const b = new Date(at); b.setDate(1); b.setMonth(b.getMonth() + months); b.setDate(Math.min(start, new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate())); d.setTime(b.getTime()); }
    else do d.setDate(d.getDate() + 1); while (repeat === 'weekday' && (d.getDay() === 0 || d.getDay() === 6));
  } while (d.getTime() <= now);
  return d.getTime();
}

export async function schedule({ title, at, kind, duration = 36e5, repeat }) {
  if (!at) return reply(`When? Try "${kind === 'event' ? 'schedule' : 'remind me to'} ${title} tomorrow at 3pm".`);
  if (at < Date.now() - 6e4) { if (!repeat) return reply('That time has already passed.'); at = nextOccurrence(at, repeat); }
  if (repeat === 'weekday' && [0, 6].includes(new Date(at).getDay())) at = nextOccurrence(at, repeat);
  const e = { id: uid(), title, at, duration, kind, notified: false, ...(repeat ? { repeat } : {}) };
  state.events.push(e); save(); ui.askNotify?.();
  let note = '';
  if (kind === 'event' && state.settings.syncCalendar && google.connected('calendar')) {
    try { await google.addEvent(e); note = ' It’s on your Google Calendar too.'; }
    catch (x) { note = ` Google Calendar didn't take it: ${x.message}`; }
  }
  const every = repeat ? `, repeating every ${repeat === 'weekday' ? 'weekday' : repeat}` : '';
  return reply(`${kind === 'event' ? 'Scheduled' : "I'll remind you"}: ${title}, ${fmtWhen(at)}${every}.${note}`, { links: [{ name: 'View schedule', view: 'calendar' }] });
}

export const human = ms => {
  const s = Math.round(ms / 1000), hrs = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return [hrs && `${hrs} hour${hrs > 1 ? 's' : ''}`, m && `${m} minute${m > 1 ? 's' : ''}`, sec && `${sec} seconds`].filter(Boolean).join(' ') || '0 seconds';
};
export function habitStreak(h, today = Date.now()) {
  const d = new Date(today); d.setHours(12, 0, 0, 0);
  if (!h.log.includes(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (h.log.includes(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export function spending(span = 'this month', on = '') {
  const from = new Date(); from.setHours(0, 0, 0, 0);
  if (span === 'this week') from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
  if (span === 'this month') from.setDate(1);
  if (span === 'this year') from.setMonth(0, 1);
  const items = state.expenses.filter(e => e.at >= from.getTime() && (!on || e.what.toLowerCase().includes(on.toLowerCase())));
  return { items, total: items.reduce((n, e) => n + e.amount, 0) };
}
