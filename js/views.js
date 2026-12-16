// Screens. Each returns a DOM node; app.js re-renders on data changes.
import { h, fmtWhen, download, slug, markdown, toCSV, ics, gcalLink } from './util.js';
import { state, save, uid, getSecret, setSecret, persistSecrets, exportData, importData, wipe } from './store.js';
import * as ai from './ai.js';
import * as voice from './voice.js';
import * as remote from './remote.js';
import { upcoming } from './skills.js';

export const selected = { documents: null, tables: null, research: null };
const page = (title, ...kids) => h('div', { class: 'page' }, h('h1', {}, title), ...kids);
const card = (title, ...kids) => h('section', { class: 'card' }, title && h('h2', {}, title), ...kids);
const empty = t => h('p', { class: 'muted' }, t);
const del = (arr, item, what) => h('button', { class: 'small danger', 'aria-label': `Delete ${what}`, onclick: () => {
  if (!confirm(`Delete ${what}?`)) return;
  state[arr] = state[arr].filter(x => x !== item); save(); } }, '✕');
const adder = (placeholder, run, prefix) => h('form', { class: 'bar', onsubmit: e => {
  e.preventDefault(); const i = e.target.elements.q; if (i.value.trim()) run(prefix + i.value.trim()); i.value = ''; } },
  h('input', { name: 'q', class: 'grow', placeholder, 'aria-label': placeholder }), h('button', { class: 'primary' }, 'Add'));

export function tasks({ command }) {
  const rows = state.tasks.map(t => h('div', { class: `row${t.done ? ' done' : ''}` },
    h('input', { type: 'checkbox', checked: t.done, 'aria-label': t.title, onchange: e => { t.done = e.target.checked; save(); } }),
    h('span', { class: 'grow' }, t.title), del('tasks', t, 'task')));
  return page('Tasks', adder('New task…', command, 'add task '), card('', ...(rows.length ? rows : [empty('Nothing to do. Say “add eggs to my shopping list”.')])),
    card('Routines', ...state.routines.map(r => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, r.phrase), h('div', { class: 'muted' }, r.commands)),
      h('button', { class: 'small', onclick: () => command(r.phrase) }, 'Run'), del('routines', r, 'routine'))), empty('Create one: “When I say work mode, open gmail and then open calendar”.')));
}

export function calendar({ command }) {
  const up = upcoming(), past = state.events.filter(e => !up.includes(e)).sort((a, b) => b.at - a.at).slice(0, 8);
  const row = e => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, e.title), h('div', { class: 'muted' }, `${fmtWhen(e.at)} · ${e.kind}`)),
    h('a', { href: gcalLink(e), target: '_blank', rel: 'noopener noreferrer' }, 'Google'),
    h('button', { class: 'small', title: 'Add to phone calendar', onclick: () => download(`${slug(e.title)}.ics`, ics([e]), 'text/calendar') }, '.ics'),
    del('events', e, 'event'));
  return page('Schedule', adder('Lunch with Ana Friday at noon', command, 'schedule '),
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
        h('td', {}, h('button', { class: 'small danger', 'aria-label': 'Delete row', onclick: () => { t.rows.splice(ri, 1); save(); } }, '✕')))))))),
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

export function settings({ refresh, toast, checkAI }) {
  const s = state.settings, p = s.provider;
  const field = (label, el) => h('label', { class: 'field' }, h('span', { class: 'muted' }, label), el);
  const toggle = (label, key, after) => h('label', { class: 'field inline' }, h('input', { type: 'checkbox', checked: s[key], onchange: e => { s[key] = e.target.checked; save(true); after?.(); } }), label);
  const text = (label, value, set, attrs = {}) => field(label, h('input', { value, ...attrs, onchange: e => { set(e.target.value.trim()); save(true); } }));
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
  return page('Settings',
    card('AI brain (optional)',
      field('Provider', h('select', { onchange: async e => { s.provider = e.target.value; save(true); await checkAI(); refresh(); } },
        Object.entries(ai.PROVIDERS).map(([k, v]) => h('option', { value: k, selected: k === p }, v.label)))),
      p !== 'none' && [
        (p === 'ollama' || p === 'custom') && text(p === 'ollama' ? 'Ollama address' : 'Server address (ending in /v1)', s.urls[p], v => { s.urls[p] = v; }),
        (ai.PROVIDERS[p].key || p === 'custom') && field('API key', h('input', { type: 'password', value: getSecret(p), autocomplete: 'off', onchange: e => setSecret(p, e.target.value) })),
        field('Model', h('input', { value: s.models[p], list: 'models', placeholder: 'Press Test connection to list models', onchange: async e => { s.models[p] = e.target.value.trim(); save(true); await checkAI(); } })),
        models, h('button', { class: 'primary', onclick: test }, 'Test connection'), result],
      toggle('Remember keys on this device', 'rememberKeys', persistSecrets),
      toggle('Let the AI see my memory, tasks and schedule', 'shareContext'),
      empty('Keys are stored unencrypted in this browser. Every GitHub Pages site under your username shares that storage. API use is billed separately from ChatGPT or Claude subscriptions.')),
    card('Voice',
      toggle('Speak replies', 'speak'),
      field('Voice', h('select', { onchange: e => { s.voice = e.target.value; save(true); voice.speak('At your service.'); } },
        h('option', { value: '' }, 'Automatic (British if available)'), voice.voices().filter(v => v.lang.startsWith('en')).map(v => h('option', { value: v.name, selected: v.name === s.voice }, `${v.name} (${v.lang})`)))),
      field('Speed', h('input', { type: 'range', min: .7, max: 1.5, step: .05, value: s.rate, onchange: e => { s.rate = +e.target.value; save(true); voice.speak('At your service.'); } })),
      !voice.canListen && empty('This browser has no speech recognition. Try Chrome, Edge, or Safari.')),
    card('You',
      text('Name', s.name, v => { s.name = v; }),
      text('City (for weather)', s.city, v => { s.city = v; }, { placeholder: 'Austin, Texas' }),
      field('Units', h('select', { onchange: e => { s.units = e.target.value; save(true); } }, [['f', 'Fahrenheit / mph'], ['c', 'Celsius / km/h']].map(([v, l]) => h('option', { value: v, selected: s.units === v }, l)))),
      toggle('Open a Google tab when I ask for research', 'autoOpen')),
    card('Your data',
      h('div', { class: 'bar' },
        h('button', { onclick: () => download('jarvis-backup.json', exportData(), 'application/json') }, 'Export backup'),
        h('label', {}, h('input', { type: 'file', accept: '.json', 'aria-label': 'Import backup', onchange: async e => {
          try { importData(await e.target.files[0].text()); toast('Backup restored.'); } catch (x) { toast(x.message); } } })),
        h('button', { class: 'danger', onclick: () => { if (confirm('Erase all JARVIS data and keys on this device? This cannot be undone.')) { wipe(); location.reload(); } } }, 'Erase everything'))));
}
