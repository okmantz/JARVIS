import * as hands from './hands.js';
import * as mcp from './mcp.js';
import { applyTheme, BACKGROUNDS, ACCENTS, ORBS, PATTERNS } from './theme.js';
import { createOrb, pulse, CORES } from './orb.js';
import { VOICES, CHIMES, chime } from './voices.js';
// Screens. Each returns a DOM node; app.js re-renders on data changes.
import { h, fmtWhen, download, slug, markdown, toCSV, ics, gcalLink } from './util.js';
import { state, save, uid, getSecret, setSecret, persistSecrets, exportData, importData, wipe } from './store.js';
import * as ai from './ai.js';
import { builtinAI } from './builtinAI.js';
import * as voice from './voice.js';
import * as remote from './remote.js';
import { upcoming } from './skills.js';
import * as google from './google.js';
import * as apps from './connectors.js';
import { dayKey, money, habitStreak, spending } from './core.js';
import { icon } from './icons.js';
import { APPS_DIRECTORY, categories, searchApps } from './directory.js';
import * as more from './connectors2.js';
import * as alerts from './alerts.js';
import * as downloads from './downloads.js';

export const selected = { documents: null, tables: null, research: null };
const page = (title, ...kids) => h('div', { class: 'page' }, h('h1', {}, title), ...kids);
const card = (title, ...kids) => h('section', { class: 'card' }, title && h('h2', {}, title), ...kids);
const empty = t => h('p', { class: 'muted' }, t);
const del = (arr, item, what) => h('button', { class: 'icon-btn danger', 'aria-label': `Delete ${what}`, onclick: () => {
  if (!confirm(`Delete ${what}?`)) return;
  state[arr] = state[arr].filter(x => x !== item); save(); } }, icon('trash'));
const adder = (placeholder, run, prefix) => h('form', { class: 'bar', onsubmit: e => {
  e.preventDefault(); const i = e.target.elements.q; if (i.value.trim()) run(prefix + i.value.trim()); i.value = ''; } },
  h('input', { name: 'q', class: 'grow', placeholder, 'aria-label': placeholder }), h('button', { class: 'primary' }, 'Add'));

export function tasks({ command }) {
  const rows = state.tasks.map(t => h('div', { class: `row${t.done ? ' done' : ''}` },
    h('input', { type: 'checkbox', checked: t.done, 'aria-label': t.title, onchange: e => { t.done = e.target.checked; save(); } }),
    h('span', { class: 'grow' }, t.title, t.due ? h('div', { class: `muted${!t.done && t.due < Date.now() ? ' late' : ''}` }, `Due ${fmtWhen(t.due)}`) : null), del('tasks', t, 'task')));
  return page('Tasks', adder('New task…', command, 'add task '), card('', ...(rows.length ? rows : [empty('Nothing to do. Say “add eggs to my shopping list”.')])),
    card('Routines', ...state.routines.map(r => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, r.phrase), h('div', { class: 'muted' }, r.commands)),
      h('button', { class: 'small', onclick: () => command(r.phrase) }, 'Run'), del('routines', r, 'routine'))), empty('Create one: “When I say work mode, open gmail and then open calendar”.')));
}

function googleEvents() {
  if (!google.connected('calendar')) return null;
  const box = h('div', {}, empty('Loading…'));
  google.events(14).then(list => box.replaceChildren(...(list.length ? list.map(e => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, e.title), h('div', { class: 'muted' }, fmtWhen(e.at))),
    e.url ? h('a', { class: 'btn small', href: e.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open') : null)) : [empty('Nothing in the next two weeks.')])))
    .catch(x => box.replaceChildren(empty(x.message)));
  return card('Google Calendar', box);
}
export function calendar({ command }) {
  const up = upcoming(), past = state.events.filter(e => !up.includes(e)).sort((a, b) => b.at - a.at).slice(0, 8);
  const row = e => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, e.title), h('div', { class: 'muted' }, `${fmtWhen(e.at)} · ${e.kind}${e.repeat ? ` · every ${e.repeat}` : ''}`)),
    h('a', { class: 'btn small', href: gcalLink(e), target: '_blank', rel: 'noopener noreferrer' }, 'Google'),
    h('button', { class: 'small', title: 'Add to phone calendar', onclick: () => download(`${slug(e.title)}.ics`, ics([e]), 'text/calendar') }, '.ics'),
    del('events', e, 'event'));
  return page('Schedule', googleEvents(), adder('Lunch with Ana Friday at noon', command, 'schedule '),
    card('Upcoming', ...(up.length ? up.map(row) : [empty('Nothing scheduled.')])),
    past.length && card('Earlier', ...past.map(row)),
    h('div', { class: 'bar' }, h('button', { onclick: () => download('jarvis-calendar.ics', ics(up), 'text/calendar'), disabled: !up.length }, 'Export all (.ics)')),
    empty('Alerts fire while JARVIS is open. For alerts with the app closed, add the event to your phone calendar with .ics or Google.'));
}

export function documents({ refresh, command }) {
  let d = state.docs.find(x => x.id === selected.documents);
  if (d) {
    const preview = h('div', { class: 'preview' }); preview.innerHTML = markdown(d.body);
    const touch = () => { d.updated = Date.now(); save(true); preview.innerHTML = markdown(d.body); };
    return page('Document',
      h('div', { class: 'bar no-print' }, h('button', { onclick: () => { selected.documents = null; refresh(); } }, '← All'),
        h('input', { class: 'grow', value: d.title, 'aria-label': 'Title', oninput: e => { d.title = e.target.value; touch(); } })),
      h('textarea', { class: 'doc-body no-print', 'aria-label': 'Document text', value: d.body, oninput: e => { d.body = e.target.value; touch(); } }),
      h('div', { class: 'bar no-print' },
        h('button', { onclick: () => download(`${slug(d.title)}.md`, d.body, 'text/markdown') }, 'Markdown'),
        h('button', { onclick: () => download(`${slug(d.title)}.doc`, `<html><meta charset="utf-8"><body>${markdown(d.body)}</body></html>`, 'application/msword') }, 'Word'),
        h('button', { onclick: () => print() }, 'Print / PDF'),
        h('button', { onclick: () => navigator.clipboard.writeText(d.body) }, 'Copy'),
        google.connected('drive') ? h('button', { onclick: () => command(`save ${d.title} to drive`) }, 'To Google Docs') : null,
        apps.notionReady() ? h('button', { onclick: () => command(`save ${d.title} to notion`) }, 'To Notion') : null,
        del('docs', d, 'document')),
      card('Preview', preview));
  }
  return page('Documents & Notes',
    h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: () => { d = { id: uid(), title: 'Untitled', body: '', updated: Date.now() }; state.docs.unshift(d); selected.documents = d.id; save(); } }, 'New document')),
    card('Documents', ...(state.docs.length ? state.docs.map(x => h('div', { class: 'row' }, h('span', { class: 'grow' }, x.title, h('div', { class: 'muted' }, fmtWhen(x.updated))),
      h('button', { class: 'small', onclick: () => { selected.documents = x.id; refresh(); } }, 'Open'))) : [empty('Say “write a proposal for the Q1 rollout”.')])),
    card('Notes', adder('Quick note…', command, 'note '), ...state.notes.map(n => h('div', { class: 'row' }, h('span', { class: 'grow' }, n.text), del('notes', n, 'note')))),
    card('Memory', adder('Something to remember…', command, 'remember '), ...state.memory.map(m => h('div', { class: 'row' }, h('span', { class: 'grow' }, m.text), del('memory', m, 'memory')))));
}

export function tables({ refresh }) {
  const t = state.tables.find(x => x.id === selected.tables) || state.tables[0];
  const make = () => { const name = prompt('Table name?'); if (!name) return; const n = { id: uid(), name, columns: ['Item', 'Status', 'Notes'], rows: [] }; state.tables.unshift(n); selected.tables = n.id; save(); };
  if (!t) return page('Tables', card('', empty('Say “create a table called Leads with columns name, phone, status”.'), h('button', { class: 'primary', onclick: make }, 'New table')));
  return page('Tables',
    h('div', { class: 'bar' }, h('select', { class: 'grow', 'aria-label': 'Choose table', onchange: e => { selected.tables = e.target.value; refresh(); } },
      state.tables.map(x => h('option', { value: x.id, selected: x === t }, x.name))), h('button', { onclick: make }, 'New'), del('tables', t, 'table')),
    card(t.name, h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, t.columns.map((c, i) => h('th', {}, h('input', { value: c, 'aria-label': `Column ${i + 1}`, oninput: e => { t.columns[i] = e.target.value; save(true); } }))), h('th', {}))),
      h('tbody', {}, t.rows.map((r, ri) => h('tr', {}, t.columns.map((c, ci) => h('td', {}, h('input', { value: r[ci] ?? '', 'aria-label': `${c}, row ${ri + 1}`, oninput: e => { r[ci] = e.target.value; save(true); } }))),
        h('td', {}, h('button', { class: 'small danger', 'aria-label': 'Delete row', onclick: () => { t.rows.splice(ri, 1); save(); } }, icon('close'))))))))),
    h('div', { class: 'bar' },
      h('button', { onclick: () => { t.rows.push(t.columns.map(() => '')); save(); } }, '+ Row'),
      h('button', { onclick: () => { t.columns.push(`Column ${t.columns.length + 1}`); t.rows.forEach(r => r.push('')); save(); } }, '+ Column'),
      h('button', { onclick: () => download(`${slug(t.name)}.csv`, toCSV(t), 'text/csv') }, 'Export CSV (Excel / Sheets)')));
}

const link = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);
export function research({ refresh, command }) {
  const r = state.research.find(x => x.id === selected.research) || state.research[0];
  const form = h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); const v = e.target.elements.q.value.trim(); if (v) { selected.research = null; command(`research ${v}`); } } },
    h('input', { name: 'q', class: 'grow', placeholder: 'Research anything…', 'aria-label': 'Research topic' }), h('button', { class: 'primary' }, 'Research'));
  if (!r) return page('Research', form, card('', empty('Say “do research on heat pumps”.')));
  const summary = h('div', { class: 'preview' }); summary.innerHTML = markdown(r.summary || '');
  return page('Research', form,
    h('div', { class: 'bar' }, h('select', { class: 'grow', 'aria-label': 'Past research', onchange: e => { selected.research = e.target.value; refresh(); } },
      state.research.map(x => h('option', { value: x.id, selected: x === r }, x.topic))),
      h('button', { onclick: () => download(`${slug(r.topic)}.md`, `# ${r.topic}\n\n${r.summary}\n\n## Sources\n${r.results.map((x, i) => `${i + 1}. [${x.title}](${x.url})`).join('\n')}`, 'text/markdown') }, 'Export'), del('research', r, 'report')),
    r.summary && card('AI brief', summary),
    card('Dig deeper', h('div', { class: 'bar' }, r.links.map(l => link(l.url, l.name)))),
    card('Sources', ...(r.results.length ? r.results.map((x, i) => h('div', { class: 'row' }, h('span', { class: 'muted' }, `[${i + 1}]`),
      h('span', { class: 'grow' }, link(x.url, x.title), h('div', { class: 'muted' }, `${x.source} · ${x.snippet.slice(0, 220)}`)))) : [empty('No sources came back.')])));
}

export function trackers({ command }) {
  const days = Array.from({ length: 7 }, (_, i) => Date.now() - (6 - i) * 864e5);
  const habit = x => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, x.name), h('div', { class: 'muted' }, `${habitStreak(x)} day streak`)),
    h('div', { class: 'week' }, days.map(t => h('button', { class: `day${x.log.includes(dayKey(t)) ? ' on' : ''}`, 'aria-label': `${x.name}, ${new Date(t).toDateString()}`, 'aria-pressed': String(x.log.includes(dayKey(t))),
      onclick: () => { const k = dayKey(t); x.log = x.log.includes(k) ? x.log.filter(d => d !== k) : [...x.log, k].sort(); save(); } }, 'SMTWTFS'[new Date(t).getDay()]))),
    del('habits', x, 'habit'));
  const { total } = spending();
  const spend = h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); const f = e.target.elements; if (+f.amount.value > 0) command(`spent ${(+f.amount.value).toFixed(2)} on ${f.what.value.trim() || 'other'}`); } },
    h('input', { name: 'amount', type: 'number', step: '0.01', min: '0', inputmode: 'decimal', placeholder: 'Amount', class: 'short', 'aria-label': 'Amount' }), h('input', { name: 'what', class: 'grow', placeholder: 'What for?', 'aria-label': 'What for' }), h('button', { class: 'primary' }, 'Log'));
  return page('Trackers',
    card('Habits', adder('New habit…', command, 'track habit '), ...(state.habits.length ? state.habits.map(habit) : [empty('Say “track habit reading”.')])),
    card('Spending', h('div', { class: 'big' }, money(total), h('small', {}, ' this month')), spend,
      ...state.expenses.slice(0, 12).map(x => h('div', { class: 'row' }, h('span', { class: 'grow' }, x.what, h('div', { class: 'muted' }, fmtWhen(x.at))), h('b', {}, money(x.amount)), del('expenses', x, 'expense'))),
      state.expenses.length ? h('button', { onclick: () => download('expenses.csv', toCSV({ columns: ['Date', 'What', 'Amount'], rows: state.expenses.map(x => [dayKey(x.at), x.what, x.amount.toFixed(2)]) }), 'text/csv') }, 'Export CSV') : null),
    card('Contacts', adder('Ana 555-0100 ana@example.com', command, 'save contact '),
      ...(state.contacts.length ? state.contacts.map(c => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, c.name), h('div', { class: 'muted' }, [c.phone, c.email].filter(Boolean).join(' · '))),
        c.phone ? h('a', { class: 'btn small', href: `tel:${c.phone.replace(/[^\d+]/g, '')}` }, 'Call') : null, c.email ? h('a', { class: 'btn small', href: `mailto:${c.email}` }, 'Email') : null, del('contacts', c, 'contact'))) : [empty('Then say “call Ana” or “text Ana saying on my way”.')])));
}

/* ---------- Forms ---------- */
const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
const toggle = (label, obj, key, after) => h('label', { class: 'switch' }, h('span', {}, label), h('input', { type: 'checkbox', role: 'switch', checked: obj[key], onchange: e => { obj[key] = e.target.checked; save(true); after?.(); } }));
const text = (label, value, set, attrs = {}) => field(label, h('input', { value, ...attrs, onchange: e => { set(e.target.value.trim()); save(true); } }));
const secret = (label, key, attrs = {}) => field(label, h('input', { type: 'password', autocomplete: 'off', value: getSecret(key), ...attrs, onchange: e => setSecret(key, e.target.value) }));
const steps = (...items) => h('details', { class: 'how' }, h('summary', {}, 'How to set this up'), h('ol', {}, items.map(i => h('li', {}, i))));
const openCards = new Set();
let appQuery = '', appCat = '';
/** Voice: "how do I connect trello" lands here with the search filled in. */
export function openConnection(name) { appQuery = name || ''; appCat = ''; const hit = searchApps(appQuery)[0]; if (appQuery && hit?.card) openCards.add(hit.card); }
function appFinder({ refresh, toast }) {
  const s = state.settings;
  const list = h('div', { class: 'app-list' });
  const goTo = id => { openCards.add(id); refresh(); setTimeout(() => document.getElementById(`svc-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); };
  const draw = () => {
    const found = searchApps(appQuery).filter(a => !appCat || a.cat === appCat);
    list.replaceChildren(...found.slice(0, appQuery || appCat ? 60 : 12).map(a => h('details', { class: 'app-entry', open: found.length === 1 },
      h('summary', {}, h('span', { class: 'grow' }, h('strong', {}, a.name), h('small', {}, a.how)), h('span', { class: 'badge' }, a.kind)),
      h('div', { class: 'body' }, h('ol', {}, a.steps.map(x => h('li', {}, x))),
        h('div', { class: 'bar' },
          h('a', { class: 'btn small', href: a.url, target: '_blank', rel: 'noopener noreferrer' }, `Open ${a.name.split(' (')[0]}`),
          a.card ? h('button', { class: 'primary small', onclick: () => goTo(a.card) }, 'Set up here') : null,
          a.kind === 'webhook' ? h('button', { class: 'small', onclick: () => goTo('hooks') }, 'Add the webhook') : null,
          !a.card && a.kind !== 'phone' ? h('button', { class: 'small', onclick: () => { const name = a.name.split(' (')[0]; s.links = [...s.links.filter(l => l.name !== name), { name, url: a.url }]; save(true); toast(`Added. Say “open ${name.toLowerCase()}”.`); refresh(); } }, 'Add to my apps') : null)))),
      ...(!found.length ? [h('p', { class: 'muted' }, 'Not listed. If it works with Zapier, Make or IFTTT, use a webhook. If it has an MCP address, add it under MCP servers.')] : []),
      ...(!appQuery && !appCat && found.length > 12 ? [h('p', { class: 'muted' }, `${found.length - 12} more. Search or pick a category.`)] : []));
  };
  draw();
  const chips = h('div', { class: 'filter-chips' }, ['', ...categories()].map(c => h('button', { class: 'small', 'aria-selected': String(c === appCat), onclick: e => { appCat = c; for (const b of chips.children) b.setAttribute('aria-selected', String(b === e.currentTarget)); draw(); } }, c || 'All')));
  return card('Find an app', h('input', { type: 'search', value: appQuery, placeholder: `Search ${APPS_DIRECTORY.length} apps and services…`, 'aria-label': 'Search apps', oninput: e => { appQuery = e.target.value; draw(); } }), chips, list,
    s.links.length ? h('div', {}, h('h3', {}, 'My apps'), h('div', { class: 'bar' }, s.links.map(l => h('span', { class: 'mine' }, h('a', { class: 'btn small', href: /^https?:/.test(l.url) ? l.url : '#', target: '_blank', rel: 'noopener noreferrer' }, l.name),
      h('button', { class: 'icon-btn', 'aria-label': `Remove ${l.name}`, onclick: () => { s.links = s.links.filter(x => x !== l); save(true); refresh(); } }, icon('close')))))) : null);
}
function service(id, name, on, blurb, ...kids) {
  return h('details', { class: 'card service', id: `svc-${id}`, open: openCards.has(id), ontoggle: e => { e.target.open ? openCards.add(id) : openCards.delete(id); } },
    h('summary', {}, h('span', { class: 'grow' }, h('strong', {}, name), h('small', {}, blurb)), h('span', { class: `badge${on ? ' on' : ''}` }, on ? 'Connected' : 'Set up')),
    h('div', { class: 'body' }, ...kids));
}

export function connect({ refresh, toast, checkAI, command }) {
  const s = state.settings, p = s.provider;
  const models = h('datalist', { id: 'models' });
  const result = h('p', { class: 'muted', role: 'status' });
  const test = async () => {
    result.textContent = 'Connecting…';
    try {
      const list = await ai.listModels(s.provider);
      models.replaceChildren(...list.map(m => h('option', { value: m })));
      await checkAI();
      result.textContent = `Connected. ${list.length} models available${list.length ? `: ${list.slice(0, 6).join(', ')}` : ''}.${s.models[s.provider] ? '' : ' Type or pick one above.'}`;
    } catch (e) {
      await checkAI();
      result.textContent = s.provider === 'ollama'
        ? `Can't reach Ollama (${e.message}). Start it with OLLAMA_ORIGINS=${location.origin} set, and allow "local network access" if your browser asks. See README.`
        : `Failed: ${e.message}`;
    }
  };
  const tryIt = (label, cmd) => h('button', { class: 'small', onclick: () => command(cmd) }, label);
  const aiCard = service('ai', 'AI brain', ai.status.online, 'Built into this device, or Claude, ChatGPT, Gemini or Ollama. Unlocks open-ended requests.',
    field('Provider', h('select', { onchange: async e => { s.provider = e.target.value; save(true); await checkAI(); refresh(); } },
      Object.entries(ai.PROVIDERS).map(([k, v]) => h('option', { value: k, selected: k === p }, v.label)))),
    (p === 'local' || p === 'ollama') && builtinAI({ refresh, checkAI }),
    p !== 'none' && p !== 'local' && [
      (p === 'ollama' || p === 'custom') && text(p === 'ollama' ? 'Ollama address' : 'Server address (ending in /v1)', s.urls[p], v => { s.urls[p] = v; }),
      (ai.PROVIDERS[p].key || p === 'custom') && secret('API key', p),
      field('Model', h('input', { value: s.models[p], list: 'models', placeholder: 'Press Test connection to list models', onchange: async e => { s.models[p] = e.target.value.trim(); save(true); await checkAI(); } })),
      models, p === 'anthropic' && toggle('Let Claude search the web itself (billed by Anthropic)', s, 'webSearch'),
      h('button', { class: 'primary', onclick: test }, 'Test connection'), result],
    toggle('Let the AI see my memory, tasks and schedule', s, 'shareContext'));

  const gOn = google.connected();
  const gCard = service('google', 'Google', gOn, 'Calendar, Drive, Docs, Sheets and Gmail.',
    steps('At console.cloud.google.com create a project.', 'APIs & Services → Library: enable Google Calendar, Drive, Sheets and Gmail APIs.',
      'OAuth consent screen: choose External, and add your own address as a test user.', 'Credentials → Create credentials → OAuth client ID → Web application.',
      `Authorized JavaScript origin: ${location.origin}`, `Authorized redirect URI: ${google.redirectUri()}`, 'Paste the client ID below and tap Connect Google.'),
    text('OAuth client ID', s.googleClientId, v => { s.googleClientId = v; }, { placeholder: '…apps.googleusercontent.com' }),
    h('div', { class: 'switches' }, [['calendar', 'Calendar'], ['drive', 'Drive and Docs'], ['sheets', 'Sheets'], ['gmail', 'Gmail']].map(([k, l]) => toggle(l, s.googleServices, k))),
    toggle('Copy my new events to Google Calendar', s, 'syncCalendar'),
    h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: () => { try { google.connect(); } catch (e) { toast(e.message); } } }, gOn ? 'Reconnect' : 'Connect Google'),
      gOn ? h('button', { onclick: () => { google.disconnect(); refresh(); } }, 'Disconnect') : null, gOn ? tryIt('Check my email', 'check my email') : null),
    h('p', { class: 'muted' }, 'Google sign-ins from a browser app last about an hour; tap Reconnect when asked. Changes apply after reconnecting.'));

  const nResult = h('p', { class: 'muted', role: 'status' });
  const nCard = service('notion', 'Notion', apps.notionReady(), 'Search, read, create and append pages.',
    steps('At notion.so/profile/integrations create an internal integration and copy its secret.', 'In Notion, open each page you want JARVIS to use → ••• → Connections → add your integration.',
      'Notion blocks direct browser calls, so it needs a relay: a paired computer (Remote tab) works with no extra setup. Or deploy worker/notion-relay.js to Cloudflare and fill in the two relay fields.'),
    secret('Integration secret', 'notion'),
    text('Parent page for new pages (link or ID)', s.notionParent, v => { s.notionParent = v; }),
    text('Relay address (leave empty to use your computer)', s.relayUrl, v => { s.relayUrl = v; }, { placeholder: 'https://jarvis-relay.you.workers.dev' }),
    secret('Relay key', 'relay'),
    h('button', { onclick: async () => { nResult.textContent = 'Connecting…'; try { const r = await apps.notionSearch(''); nResult.textContent = `Connected. I can see ${r.length}${r.length === 10 ? '+' : ''} pages.`; } catch (e) { nResult.textContent = e.message; } } }, 'Test'), nResult);

  const cResult = h('p', { class: 'muted', role: 'status' });
  const cCard = service('canva', 'Canva', false, 'Your designs, and new ones. Opens templates even without setup.',
    steps('At canva.com/developers create an integration.', 'Scopes: design:meta:read and design:content:write. Redirect URL: http://127.0.0.1:8765/canva/callback',
      'On your computer add to ~/.jarvis_companion.json:  "canva": {"client_id": "…", "client_secret": "…"}  then restart the companion.',
      'Pair this device (Remote tab), tap Sign in to Canva, and finish the sign-in on the computer that runs the companion.'),
    h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: async () => {
      try { const { url } = await apps.canvaLogin(); cResult.replaceChildren(h('a', { class: 'btn small', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open Canva sign-in (on the computer)')); } catch (e) { cResult.textContent = e.message; } } }, 'Sign in to Canva'),
      h('button', { onclick: async () => { try { const st = await apps.canvaStatus(); cResult.textContent = st.connected ? 'Connected.' : st.configured ? 'Configured, not signed in yet.' : 'Add your Canva client ID and secret on the computer first.'; } catch (e) { cResult.textContent = e.message; } } }, 'Check status')),
    cResult);

  const simple = (id, name, blurb, how, cmd, ...fields) => service(id, name, !!getSecret(id), blurb, steps(...how), ...fields, cmd ? tryIt(cmd[0], cmd[1]) : null);
  const others = [
    simple('todoist', 'Todoist', 'List and add tasks.', ['Todoist → Settings → Integrations → Developer → copy the API token.'], ['Show tasks', 'show todoist'], secret('API token', 'todoist')),
    simple('github', 'GitHub', 'Repos and issues.', ['github.com/settings/personal-access-tokens → new fine-grained token with read-only access.'], ['Show repos', 'show my github repos'], secret('Token', 'github')),
    simple('slack', 'Slack', 'Post messages.', ['api.slack.com/apps → your app → Incoming Webhooks → add to a channel → copy the address.'], null, secret('Webhook address', 'slack')),
    simple('discord', 'Discord', 'Post messages.', ['Channel settings → Integrations → Webhooks → copy the address.'], null, secret('Webhook address', 'discord')),
    simple('telegram', 'Telegram', 'Message yourself or a group.', ['Message @BotFather, create a bot, copy its token.', 'Send your bot a message, then open api.telegram.org/bot<token>/getUpdates to find your chat ID.'], null,
      secret('Bot token', 'telegram'), text('Chat ID', s.telegramChat, v => { s.telegramChat = v; })),
  ];

  const hookForm = h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); const f = e.target.elements, name = f.name.value.trim(), url = f.url.value.trim();
    if (!name || !/^https?:\/\//i.test(url)) return toast('Give it a name and a web address.');
    s.webhooks = [...s.webhooks.filter(w => w.name.toLowerCase() !== name.toLowerCase()), { name, url }]; save(true); openCards.add('hooks'); refresh(); } },
    h('input', { name: 'name', placeholder: 'Name, e.g. new lead', 'aria-label': 'Automation name' }), h('input', { name: 'url', placeholder: 'https://hooks.zapier.com/…', 'aria-label': 'Webhook address', inputmode: 'url' }), h('button', { class: 'primary' }, 'Add automation'));
  const hooks = service('hooks', 'Any other app', s.webhooks.length > 0, 'Zapier, Make, n8n, Home Assistant: thousands of apps through a webhook.',
    steps('In Zapier, Make or n8n, start a workflow with a “Catch webhook” trigger.', 'Paste its address here with a short name.', 'Say “trigger new lead with Ana, 555-0100”. JARVIS sends {"text": …}.'),
    ...s.webhooks.map(w => h('div', { class: 'row' }, h('span', { class: 'grow' }, w.name, h('div', { class: 'muted' }, new URL(w.url).host)), h('button', { class: 'small', onclick: () => command(`trigger ${w.name}`) }, 'Run'),
      h('button', { class: 'icon-btn danger', 'aria-label': `Remove ${w.name}`, onclick: () => { s.webhooks = s.webhooks.filter(x => x !== w); save(true); openCards.add('hooks'); refresh(); } }, icon('trash')))),
    hookForm);

  const bResult = h('p', { class: 'muted', role: 'status' });
  const bCard = service('bridge', 'Google bridge (always on)', google.bridged(), 'Permanent Gmail, Calendar, Drive and Sheets access, plus a watcher that checks your inbox 24/7.',
    steps('Go to script.google.com → New project and paste in google/JarvisBridge.gs from this repo.', 'Run the function “setup”, approve it, and copy the KEY from the log.',
      'Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone. Copy the address ending in /exec.', 'Paste both here.'),
    text('Web app address', s.bridgeUrl, v => { s.bridgeUrl = /^https:\/\/script\.google\.com\//.test(v) ? v : ''; }, { placeholder: 'https://script.google.com/macros/s/…/exec' }),
    secret('Bridge key', 'bridge'),
    toggle('Tell me about new mail while Jarvis is open', s, 'mailWatch'),
    toggle('Draft replies automatically (saved as drafts, never sent)', s, 'mailDrafts'),
    h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: async () => { bResult.textContent = 'Connecting…'; try { bResult.textContent = `Connected as ${(await google.bridge('ping')).email}.`; } catch (e) { bResult.textContent = e.message; } } }, 'Test'), tryIt('Draft replies', 'draft replies')), bResult);

  const hResult = h('p', { class: 'muted', role: 'status' });
  const handsCard = service('hands', 'JARVIS Hands (control other tabs)', hands.available(), 'Open, switch, read, click and type in your tabs, using the sites you are already signed in to. Desktop Chrome or Edge.',
    h('button', { class: 'primary small', onclick: () => downloads.hands().then(() => toast('Downloaded. Unzip it, then follow the steps.'), e => toast(e.message)) }, 'Download Hands (.zip)'),
    steps('Unzip the download.', 'Open chrome://extensions (or edge://extensions) and turn on Developer mode.', 'Load unpacked → choose the “jarvis-hands” folder.', 'Reload Jarvis. It asks before every click or typing.'),
    h('p', { class: 'muted' }, 'Phones don’t allow this. There, Jarvis opens your apps with the text already filled in, or you control your computer from the Remote tab.'),
    h('button', { onclick: () => hands.hands('tabs').then(t => { hResult.textContent = `Working. I can see ${t.length} tabs.`; }, e => { hResult.textContent = e.message; }) }, 'Test'), hResult);

  const mcpResult = h('p', { class: 'muted', role: 'status' });
  const mName = h('input', { placeholder: 'Name', 'aria-label': 'Server name' }), mUrl = h('input', { placeholder: 'https://…/mcp', 'aria-label': 'Server address', inputmode: 'url' }), mToken = h('input', { type: 'password', placeholder: 'Access token (optional)', 'aria-label': 'Access token', autocomplete: 'off' });
  const mcpCard = service('mcp', 'Tool servers (MCP)', s.mcp.length > 0, 'Add any MCP server that allows browser apps. Your AI can then use its tools, asking you first.',
    ...s.mcp.map(m => h('div', { class: 'row' }, h('span', { class: 'grow' }, m.name, h('div', { class: 'muted' }, `${m.tools.length} tools`)),
      h('button', { class: 'small danger', onclick: () => { s.mcp = s.mcp.filter(x => x !== m); setSecret(`mcp:${m.url}`, ''); save(true); openCards.add('mcp'); refresh(); } }, 'Remove'))),
    mName, mUrl, mToken,
    h('button', { class: 'primary', onclick: async () => {
      const server = { name: mName.value.trim(), url: mUrl.value.trim(), token: mToken.value.trim() };
      if (!server.name || !/^https?:\/\//i.test(server.url)) return toast('Give it a name and an address.');
      mcpResult.textContent = 'Connecting…';
      try {
        const tools = await mcp.connect(server);
        setSecret(`mcp:${server.url}`, server.token);
        s.mcp = [...s.mcp.filter(x => x.url !== server.url), { name: server.name, url: server.url, tools: tools.slice(0, 40).map(t => ({ name: t.name, description: (t.description || '').slice(0, 300), schema: t.inputSchema })) }];
        save(true); openCards.add('mcp'); refresh();
      } catch (e) { mcpResult.textContent = e.message; }
    } }, 'Add server'), mcpResult);

  const pubCard = service('publish', 'Website publishing and SOVEREIGN', !!getSecret('github') && !!s.githubRepo, 'Put business websites online, and hand missions to your agents.',
    text('Publish websites to this GitHub repo (owner/name)', s.githubRepo, v => { s.githubRepo = v.trim(); }, { placeholder: 'okmantz/sites' }),
    h('p', { class: 'muted' }, 'Publishing needs a GitHub token with Contents: read and write on that one repo (add it in the GitHub card).'),
    text('SOVEREIGN address', s.sovereignUrl, v => { s.sovereignUrl = v; }, { placeholder: 'http://localhost:8787/' }),
    h('p', { class: 'muted' }, 'Missions go through the computer companion (pair it in the Remote tab).'));

  const check = (label, fn) => { const out = h('p', { class: 'muted', role: 'status' }); return h('div', {}, h('button', { class: 'small', onclick: async () => { out.textContent = 'Checking…'; try { out.textContent = await fn(); } catch (e) { out.textContent = e.message; } } }, label), out); };
  const ntfyCard = service('ntfy', 'ntfy (phone notifications)', !!s.ntfyTopic, 'Free push alerts to your phone. No account.',
    steps('Install the ntfy app from your phone’s app store.', 'Press “Make a private topic” below.', 'In the ntfy app press +, and type exactly that topic.', 'Press “Send a test”.'),
    text('Topic (keep it secret)', s.ntfyTopic, v => { s.ntfyTopic = v; }),
    text('Server (leave empty for ntfy.sh)', s.ntfyServer, v => { s.ntfyServer = v.replace(/\/+$/, ''); }),
    h('div', { class: 'bar' }, h('button', { class: 'small', onclick: () => { s.ntfyTopic = `jarvis-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`; save(true); openCards.add('ntfy'); refresh(); } }, 'Make a private topic')),
    check('Send a test', async () => (await alerts.push('JARVIS', 'Phone alerts are working.')) ? 'Sent. Check your phone.' : 'Not sent. Make a topic first.'));
  const finnhubCard = simple('finnhub', 'Finnhub (stock quotes)', 'Live stock prices and stock price alerts.', ['Sign up free at finnhub.io and copy your API key.'], ['Quote AAPL', 'AAPL stock price'], secret('API key', 'finnhub'));
  const haCard = service('homeassistant', 'Home Assistant', more.haReady(), 'Lights, plugs, fans and scenes by voice.',
    steps('In Home Assistant open your profile, then Security, and create a long-lived access token.', `In configuration.yaml add under http: cors_allowed_origins: - ${location.origin}`, 'Restart Home Assistant. Its address must use https (Nabu Casa or Tailscale both work).'),
    text('Address', s.haUrl || '', v => { s.haUrl = v; }, { placeholder: 'https://homeassistant.example.ts.net' }), secret('Access token', 'homeassistant'),
    check('Test', async () => `Connected. ${await more.haTest()} entities.`));
  const listPick = h('div', {});
  const trelloCard = service('trello', 'Trello', more.trelloReady(), 'Add cards by voice.',
    steps('Create a Power-Up at trello.com/power-ups/admin and copy its API key.', 'Click the Token link beside the key and approve it.', 'Paste both, then choose a list.'),
    secret('API key', 'trelloKey'), secret('Token', 'trelloToken'),
    check('Choose a list', async () => { const lists = await more.trelloLists(); listPick.replaceChildren(field('Add cards to', h('select', { onchange: e => { s.trelloList = e.target.value; save(true); } }, lists.map(l => h('option', { value: l.id, selected: l.id === s.trelloList }, l.name))))); if (!s.trelloList && lists[0]) { s.trelloList = lists[0].id; save(true); } return `${lists.length} lists found.`; }), listPick);
  const linearCard = service('linear', 'Linear', !!getSecret('linear'), 'Create issues by voice.', steps('In Linear open Settings, then Security, and create a personal API key.'), secret('API key', 'linear'),
    check('Test', async () => `Connected. Teams: ${(await more.linearTeams()).map(t => t.name).join(', ')}.`));

  return page('Connect', h('p', { class: 'lead' }, 'Everything works without any of these. Each one you add gives JARVIS more reach.'),
    appFinder({ refresh, toast }), h('h3', {}, 'Built-in connections'),
    aiCard, ntfyCard, finnhubCard, haCard, trelloCard, linearCard, bCard, handsCard, mcpCard, pubCard, gCard, nCard, cCard, ...others, hooks,
    card('', toggle('Remember keys on this device', s, 'rememberKeys', persistSecrets),
      empty('Keys are stored unencrypted in this browser, and every GitHub Pages site under your username shares that storage. API use is billed separately from ChatGPT or Claude subscriptions.')));
}

export function settings({ toast, float, refresh }) {
  const s = state.settings;
  const t = s.theme;
  const pick = (key, value) => { t[key] = value; save(true); applyTheme(); refresh(); };
  const set = (key, value) => { s[key] = value; save(true); refresh(); };
  const swatch = (key, id, label, background, round) => h('button', { class: `swatch${round ? ' round-chip' : ''}`, 'aria-pressed': String((t[key] || 'none') === id), onclick: () => pick(key, id) }, h('i', { style: `background:${background}` }), label);
  const gradient = x => `linear-gradient(135deg,${x.a},${x.b})`;
  const option = (label, on, onclick, blurb) => h('button', { class: 'swatch', 'aria-pressed': String(on), onclick }, h('b', {}, label), blurb && h('small', {}, blurb));

  // A live sample that stays in view while you change things.
  let talking = 0;
  const sample = h('canvas', { class: 'orb preview-orb', role: 'img', 'aria-label': 'Preview of Jarvis' });
  createOrb(sample, () => Date.now() < talking ? 'speaking' : 'idle');
  const hear = (line = 'Good evening. All systems are ready.') => { talking = Date.now() + 2600; pulse(1); voice.speak(line, { force: true }); };
  const preview = h('section', { class: 'card preview' }, sample,
    h('div', { class: 'preview-side' }, h('b', {}, 'Live preview'), h('p', { class: 'msg jarvis' }, 'Good evening. All systems are ready.'),
      h('div', { class: 'bar' }, h('button', { class: 'primary small', onclick: () => hear() }, 'Hear it'), h('button', { class: 'small', onclick: () => { chime(s.chime); pulse(1.3); } }, 'Play chime'))));
  const slider = (label, key, min, max, fallback) => field(label, h('input', { type: 'range', min, max, step: .05, value: s[key] ?? fallback, onchange: e => { s[key] = +e.target.value; save(true); hear(); } }));
  const useVoice = k => { Object.assign(s, { voicePreset: k, voice: '', pitch: VOICES[k].pitch, rate: VOICES[k].rate }); save(true); refresh(); voice.speak(`${VOICES[k].label} voice. At your service.`, { force: true }); };

  return page('Settings',
    preview,
    card('Jarvis design', h('div', { class: 'swatches' }, Object.entries(CORES).map(([id, x]) => option(x.label, (s.design || 'stark') === id, () => set('design', id), x.blurb))),
      h('h3', {}, 'Core colour'), h('div', { class: 'swatches' }, Object.entries(ORBS).map(([id, x]) => swatch('orb', id, x.label, x.a ? gradient(x) : 'linear-gradient(135deg,var(--accent),var(--accent-2))', true)))),
    card('Background', h('div', { class: 'swatches' }, Object.entries(BACKGROUNDS).map(([id, x]) => swatch('bg', id, x.label, `radial-gradient(circle at 70% 0%,${x.glow},${x.bg} 75%)`))),
      h('h3', {}, 'Pattern'), h('div', { class: 'swatches' }, Object.entries(PATTERNS).map(([id, x]) => option(x, (t.pattern || 'none') === id, () => pick('pattern', id))))),
    card('Accent', h('div', { class: 'swatches' }, Object.entries(ACCENTS).map(([id, x]) => swatch('accent', id, x.label, gradient(x), true))),
      field('Your own colour', h('input', { type: 'color', value: t.custom || '#6fd6ff', oninput: e => { t.custom = e.target.value; t.accent = 'custom'; save(true); applyTheme(); } }))),
    card('Voice',
      h('div', { class: 'swatches' }, Object.entries(VOICES).map(([id, x]) => option(x.label, !s.voice && s.voicePreset === id, () => useVoice(id), x.blurb))),
      empty('Voices come from your device, so some sound alike on some devices. Fine-tune below or choose an exact voice.'),
      field('Exact device voice', h('select', { onchange: e => { s.voice = e.target.value; save(true); refresh(); hear(); } },
        h('option', { value: '' }, 'Use the style above'), voice.voices().filter(v => v.lang.startsWith('en')).map(v => h('option', { value: v.name, selected: v.name === s.voice }, `${v.name} (${v.lang})`)))),
      field('Voice engine', h('select', { onchange: e => { s.voiceEngine = e.target.value; save(true); refresh(); hear(); } }, [['device', 'Device voices (free, private)'], ['openai', 'Studio voices (most natural, needs an OpenAI key)']].map(([v, l]) => h('option', { value: v, selected: s.voiceEngine === v }, l)))),
      s.voiceEngine === 'openai' && !getSecret('openai') ? empty('Add your OpenAI key under Connections, AI brain. Speech is billed to that key, and the text being read is sent to OpenAI.') : null,
      slider('Pitch', 'pitch', .5, 1.5, 1), slider('Speed', 'rate', .7, 1.5, 1),
      toggle('Speak replies', s, 'speak')),
    card('Freight',
      text('Load board address (or say “this is my load board”)', s.freight?.boardUrl || '', v => { s.freight = { ...s.freight, boardUrl: /^https?:\/\//i.test(v.trim()) ? v.trim() : '' }; }),
      text('DAT page to open (JARVIS only opens it)', s.freight?.datUrl || '', v => { s.freight = { ...s.freight, datUrl: /^https?:\/\//i.test(v.trim()) ? v.trim() : '' }; }),
      text('Weight to post on every load (blank: ask me)', s.freight?.weight || '', v => { const n = Number(v.replace(/[^0-9]/g, '')); s.freight = { ...s.freight, weight: n >= 100 && n <= 80000 ? n : 0 }; }),
      empty('Try “post Texas to California today”. Searching your load board and working DAT need the JARVIS Hands extension.')),
    card('Sounds', h('div', { class: 'swatches' }, Object.entries(CHIMES).map(([id, x]) => option(x.label, s.chime === id, () => { set('chime', id); chime(id); })))),
    card('Listening',
      field('Wake word', h('select', { onchange: e => { voice.setWake(e.target.value === 'on'); save(true); } }, [['on', 'Always listen for “Jarvis”'], ['off', 'Only when I tap']].map(([v, l]) => h('option', { value: v, selected: s.wake === (v === 'on') }, l)))),
      field('Without saying “Jarvis”', h('select', { onchange: e => { s.listenStyle = e.target.value; save(true); } }, [['smart', 'Act on clear requests and questions'], ['name', 'Ignore everything'], ['open', 'Act on everything I say']].map(([v, l]) => h('option', { value: v, selected: s.listenStyle === v }, l)))),
      field('Wait this long after I pause', h('select', { onchange: e => { s.pause = +e.target.value; save(true); } }, [[1.2, 'Quick'], [1.8, 'Normal'], [2.8, 'Patient'], [4, 'Very patient']].map(([v, l]) => h('option', { value: v, selected: s.pause === v }, `${l} (${v}s)`)))),
      toggle('Let me reply without “Jarvis” right after it speaks', s, 'followUp'),
      field('My accent', h('select', { onchange: e => { s.listenLang = e.target.value; save(true); if (s.wake) voice.setWake(true); } }, [['en-US', 'United States'], ['en-GB', 'United Kingdom'], ['en-AU', 'Australia'], ['en-CA', 'Canada'], ['en-IN', 'India'], ['en-IE', 'Ireland']].map(([v, l]) => h('option', { value: v, selected: s.listenLang === v }, l)))),
      text('Names and words I should get right (comma separated)', (s.myWords || []).join(', '), v => { s.myWords = v.split(',').map(x => x.trim()).filter(Boolean); }),
      ...Object.entries(s.fixes || {}).map(([wrong, right]) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `“${wrong}” means “${right}”`), h('button', { class: 'icon-btn danger', 'aria-label': `Forget ${wrong}`, onclick: () => { delete s.fixes[wrong]; save(true); refresh(); } }, icon('trash')))),
      empty('You can also say “when you hear chesapeake I mean ChatGPT”.'),
      toggle('Keep listening when I’m in another tab', s, 'keepListening'),
      toggle('Studio listening: a second, sharper pass at what you said (needs an OpenAI key; a whisper is levelled up first)', s, 'studio'),
      !voice.canListen && empty('This browser has no speech recognition. Try Chrome, Edge, or Safari.')),
    card('Initiative', field('How hands-on', h('select', { onchange: e => { s.hands = e.target.value; save(true); } }, [['suggest', 'Suggest things'], ['prepare', 'Prepare drafts and plans'], ['quiet', 'Only when asked']].map(([v, l]) => h('option', { value: v, selected: s.hands === v }, l))))),
    card('What Jarvis has learned',
      Object.keys(state.learn.aliases || {}).length ? Object.entries(state.learn.aliases).map(([phrase, cmd]) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `“${phrase}”`, h('div', { class: 'muted' }, `means: ${cmd}`)),
        h('button', { class: 'icon-btn danger', 'aria-label': `Forget ${phrase}`, onclick: () => { delete state.learn.aliases[phrase]; save(true); refresh(); } }, icon('trash')))) : empty('Nothing yet. When I miss a request and you tap what you meant, I keep your wording here.'),
      h('button', { onclick: () => { state.learn.taste = {}; state.learn.shownMovies = []; state.learn.used = {}; state.learn.dismissed = {}; save(true); toast('Taste and suggestion history cleared.'); } }, 'Reset likes and suggestions')),
    card('You',
      text('Name', s.name, v => { s.name = v; }),
      text('City (for weather)', s.city, v => { s.city = v; }, { placeholder: 'Austin, Texas' }),
      field('Units', h('select', { onchange: e => { s.units = e.target.value; save(true); } }, [['f', 'Fahrenheit / mph'], ['c', 'Celsius / km/h']].map(([v, l]) => h('option', { value: v, selected: s.units === v }, l))))),
    card('Web',
      toggle('Open a Google tab when I ask for research', s, 'autoOpen'),
      toggle('Read full web pages (sends the address to r.jina.ai)', s, 'webReader')),
    card('Floating widget', empty('Keep a mini JARVIS on top of your other windows. For a desktop orb that doesn’t need a tab open, run companion/start_widget (see README).'), h('button', { class: 'primary', onclick: float }, 'Open floating widget')),
    card('Your data',
      h('div', { class: 'bar' },
        h('button', { onclick: () => download('jarvis-backup.json', exportData(), 'application/json') }, 'Export backup'),
        h('label', { class: 'btn' }, 'Import backup', h('input', { type: 'file', accept: '.json', hidden: true, onchange: async e => {
          try { importData(await e.target.files[0].text()); toast('Backup restored.'); } catch (x) { toast(x.message); } } })),
        h('button', { class: 'danger', onclick: () => { if (confirm('Erase all JARVIS data and keys on this device? This cannot be undone.')) { wipe(); location.reload(); } } }, 'Erase everything'))));
}
