// The calendar: a month at a glance, a day in detail, and reminders that fire before things start.
import { h, download, slug, ics, gcalLink } from './util.js';
import { state, save, uid } from './store.js';
import { nextOccurrence } from './core.js';
import { icon } from './icons.js';
import * as google from './google.js';

let cursor = new Date(), picked = new Date(), mode = 'month', editing = null, remote = { at: 0, list: [] };
const day = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const time = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const LEADS = [[0, 'At start time'], [5, '5 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [1440, '1 day before']];

/** Every appearance of each event between two moments, including repeats. */
export function occurrences(events, from, to) {
  const out = [];
  for (const e of events) {
    let at = e.at, n = 0;
    while (at < to && n++ < 400) {
      if (at >= from) out.push({ ...e, at, source: e });
      if (!e.repeat) break;
      at = nextOccurrence(at, e.repeat, at);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
export function monthGrid(d) {
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  return Array.from({ length: 42 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), 1 - first.getDay() + i));
}

export function calendar({ command, refresh, toast, askNotify }) {
  const days = mode === 'month' ? monthGrid(cursor) : Array.from({ length: 7 }, (_, i) => new Date(picked.getFullYear(), picked.getMonth(), picked.getDate() - picked.getDay() + i));
  const from = +days[0], to = +days.at(-1) + 864e5;
  if (google.connected('calendar') && Date.now() - remote.at > 3e5) {
    remote.at = Date.now();
    google.events(45).then(list => { remote.list = list; refresh(); }).catch(() => {});
  }
  const mine = occurrences(state.events, from, to);
  const tasks = state.tasks.filter(t => t.due && !t.done && t.due >= from && t.due < to && !state.events.some(e => e.title === t.title)).map(t => ({ title: t.title, at: t.due, kind: 'task' }));
  const all = [...mine, ...tasks, ...remote.list.filter(e => e.at >= from && e.at < to && !mine.some(m => m.title === e.title && Math.abs(m.at - e.at) < 6e4)).map(e => ({ ...e, kind: 'google' }))].sort((a, b) => a.at - b.at);
  const byDay = new Map(); for (const e of all) { const k = day(new Date(e.at)); byDay.set(k, [...(byDay.get(k) || []), e]); }
  const step = n => { if (mode === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() + n, 1); else { picked = new Date(+picked + n * 7 * 864e5); cursor = new Date(picked); } refresh(); };

  const cell = d => {
    const list = byDay.get(day(d)) || [];
    return h('button', { class: `cal-day${d.getMonth() !== cursor.getMonth() && mode === 'month' ? ' other' : ''}${day(d) === day(new Date()) ? ' today' : ''}${day(d) === day(picked) ? ' picked' : ''}`,
      'aria-label': `${d.toDateString()}, ${list.length} items`, onclick: () => { picked = d; editing = null; if (mode === 'month') cursor = new Date(d.getFullYear(), d.getMonth(), 1); refresh(); } },
    h('span', { class: 'num' }, String(d.getDate())),
    list.slice(0, mode === 'month' ? 3 : 8).map(e => h('span', { class: `chip-ev ${e.kind}` }, h('em', {}, time(e.at).replace(':00', '')), ` ${e.title}`)),
    list.length > (mode === 'month' ? 3 : 8) ? h('span', { class: 'more' }, `+${list.length - (mode === 'month' ? 3 : 8)} more`) : null);
  };

  const form = e => {
    const start = e ? new Date(e.at) : new Date(picked.getFullYear(), picked.getMonth(), picked.getDate(), Math.min(22, new Date().getHours() + 1));
    const pad = n => String(n).padStart(2, '0');
    const f = h('form', { class: 'cal-form', onsubmit: ev => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      if (!v.title.trim()) return toast('Give it a title first.');
      const at = +new Date(`${v.date}T${v.time || '09:00'}`);
      if (!at) return toast('Pick a date.');
      const item = e || { id: uid() };
      Object.assign(item, { title: v.title.trim(), at, duration: +v.duration * 6e4, kind: v.kind, lead: +v.lead, repeat: v.repeat || undefined, notes: v.notes.trim(), notified: at <= Date.now() && !v.repeat, warned: false });
      if (!e) state.events.push(item);
      picked = new Date(at); cursor = new Date(at); editing = null; save(); askNotify?.(); refresh();
    } },
    h('input', { name: 'title', placeholder: 'What’s happening?', 'aria-label': 'Title', value: e?.title || '' }),
    h('div', { class: 'two' }, h('input', { type: 'date', name: 'date', 'aria-label': 'Date', value: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}` }),
      h('input', { type: 'time', name: 'time', 'aria-label': 'Time', value: `${pad(start.getHours())}:${pad(e ? start.getMinutes() : 0)}` })),
    h('div', { class: 'two' },
      h('select', { name: 'kind', 'aria-label': 'Type' }, [['event', 'Event'], ['reminder', 'Reminder'], ['focus', 'Focus block']].map(([v, l]) => h('option', { value: v, selected: e?.kind === v }, l))),
      h('select', { name: 'duration', 'aria-label': 'Length' }, [15, 30, 60, 90, 120, 240].map(m => h('option', { value: m, selected: (e ? (e.duration || 36e5) / 6e4 : 60) === m }, m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`)))),
    h('div', { class: 'two' },
      h('select', { name: 'lead', 'aria-label': 'Alert' }, LEADS.map(([v, l]) => h('option', { value: v, selected: (e?.lead ?? 15) === v }, `Alert: ${l.toLowerCase()}`))),
      h('select', { name: 'repeat', 'aria-label': 'Repeat' }, [['', 'Does not repeat'], ['day', 'Daily'], ['weekday', 'Weekdays'], ['week', 'Weekly'], ['month', 'Monthly']].map(([v, l]) => h('option', { value: v, selected: (e?.repeat || '') === v }, l)))),
    h('textarea', { name: 'notes', rows: 2, placeholder: 'Notes', 'aria-label': 'Notes', value: e?.notes || '' }),
    h('div', { class: 'bar' }, h('button', { class: 'primary' }, e ? 'Save changes' : 'Add to calendar'), e ? h('button', { type: 'button', onclick: () => { editing = null; refresh(); } }, 'Cancel') : null));
    return f;
  };

  const list = byDay.get(day(picked)) || [];
  const agenda = h('section', { class: 'card cal-side' },
    h('h2', {}, picked.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })),
    list.length ? list.map(e => h('div', { class: `cal-item ${e.kind}` },
      h('div', { class: 'grow' }, h('strong', {}, e.title), h('div', { class: 'muted' }, `${time(e.at)} · ${e.kind}${e.repeat ? ` · every ${e.repeat}` : ''}`), e.notes ? h('div', { class: 'muted' }, e.notes) : null),
      e.source ? h('div', { class: 'bar' },
        h('button', { class: 'small', onclick: () => { editing = e.source.id; refresh(); } }, 'Edit'),
        h('a', { class: 'btn small', href: gcalLink(e), target: '_blank', rel: 'noopener noreferrer' }, 'Google'),
        h('button', { class: 'small', title: 'Add to your phone calendar', onclick: () => download(`${slug(e.title)}.ics`, ics([e]), 'text/calendar') }, 'Phone'),
        h('button', { class: 'icon-btn danger', 'aria-label': `Delete ${e.title}`, onclick: () => { if (confirm(`Delete “${e.title}”?`)) { state.events = state.events.filter(x => x !== e.source); save(); refresh(); } } }, icon('trash'))) : null))
      : h('p', { class: 'muted' }, 'Nothing on this day.'),
    h('h3', {}, editing ? 'Edit' : 'Add'), form(state.events.find(x => x.id === editing)));

  const quick = h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); const i = e.target.elements.q; if (i.value.trim()) command(/^(?:remind|schedule)/i.test(i.value) ? i.value.trim() : `schedule ${i.value.trim()}`); i.value = ''; } },
    h('input', { name: 'q', class: 'grow', placeholder: 'Type it naturally: lunch with Ana Friday at noon', 'aria-label': 'Quick add' }), h('button', { class: 'primary' }, 'Add'));

  return h('div', { class: 'page wide-page' }, h('h1', {}, 'Calendar'), quick,
    h('div', { class: 'bar cal-head' },
      h('button', { 'aria-label': 'Previous', onclick: () => step(-1) }, '‹'), h('button', { onclick: () => { cursor = new Date(); picked = new Date(); refresh(); } }, 'Today'), h('button', { 'aria-label': 'Next', onclick: () => step(1) }, '›'),
      h('h2', { class: 'grow' }, cursor.toLocaleDateString([], { month: 'long', year: 'numeric' })),
      h('div', { class: 'segmented' }, ['month', 'week'].map(m => h('button', { 'aria-selected': String(m === mode), onclick: () => { mode = m; refresh(); } }, m[0].toUpperCase() + m.slice(1))))),
    h('div', { class: 'cal-layout' },
      h('section', { class: 'card cal' }, h('div', { class: 'cal-grid dow' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => h('b', {}, d))), h('div', { class: `cal-grid ${mode}` }, days.map(cell))),
      agenda),
    h('div', { class: 'bar' }, h('button', { disabled: !state.events.length, onclick: () => download('jarvis-calendar.ics', ics(state.events), 'text/calendar') }, 'Export to phone calendar (.ics)')),
    h('p', { class: 'muted' }, 'Alerts fire while JARVIS is open. For alerts with it closed, export to your phone calendar or connect ntfy.'));
}
