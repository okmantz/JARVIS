// Outputs (everything Jarvis made for you) and Knowledge (everything Jarvis knows, and how to teach it more).
import { h, download, slug, markdown, fmtWhen } from './util.js';
import { state, save, uid, remove } from './store.js';
import * as brain from './brain.js';
import { knowledgeWeb } from './webgraph.js';
import * as ventures from './ventures.js';
import * as google from './google.js';
import { readPage } from './research.js';
import { icon } from './icons.js';

/* ---------- Outputs ---------- */
export function addOutput(item) {
  const x = { id: uid(), created: Date.now(), ...item };
  state.outputs = [x, ...state.outputs].slice(0, 200);
  save();
  return x;
}
export const mailtoFor = m => `mailto:${encodeURIComponent(m.to || '').replace('%40', '@')}?subject=${encodeURIComponent(m.subject || '')}&body=${encodeURIComponent(m.body || '')}`;

export function allOutputs() {
  return [
    ...state.outputs.map(o => ({ type: o.kind, id: o.id, title: o.title, when: o.created, body: o.body, item: o })),
    ...state.docs.map(d => ({ type: 'document', id: d.id, title: d.title, when: d.updated || d.created || 0, body: d.body, item: d })),
    ...state.research.map(r => ({ type: 'research', id: r.id, title: r.topic, when: r.created || 0, body: r.summary || '', item: r })),
    ...state.ventures.map(v => ({ type: 'website', id: v.id, title: `${v.name} website and plan`, when: v.created || 0, body: v.tagline, item: v })),
  ].sort((a, b) => b.when - a.when);
}
const TYPES = [['', 'Everything'], ['email', 'Email drafts'], ['document', 'Documents'], ['research', 'Research'], ['website', 'Websites']];
let filter = '', query = '', open = '';
export const showOutput = id => { open = id; };

export function outputs({ refresh, toast, go }) {
  const all = allOutputs();
  const x = all.find(o => o.id === open);
  if (x) {
    const mail = x.type === 'email';
    const body = h('textarea', { class: 'doc-body', 'aria-label': 'Text', value: x.body, oninput: e => { x.item[x.type === 'research' ? 'summary' : 'body'] = e.target.value; x.item.updated = Date.now(); save(true); }, readonly: x.type === 'website' });
    const preview = h('div', { class: 'preview' }); preview.innerHTML = markdown(x.body);
    return h('div', { class: 'page' }, h('h1', {}, x.title),
      h('div', { class: 'bar' }, h('button', { onclick: () => { open = ''; refresh(); } }, '← All outputs')),
      mail ? h('section', { class: 'card' }, ['to', 'subject'].map(k => h('label', { class: 'field' }, h('span', {}, k === 'to' ? 'To' : 'Subject'), h('input', { value: x.item[k] || '', onchange: e => { x.item[k] = e.target.value.trim(); save(true); } })))) : null,
      h('section', { class: 'card' }, x.type === 'website' ? h('p', {}, x.body) : mail ? body : h('div', {}, preview, h('details', {}, h('summary', {}, 'Edit'), body))),
      h('div', { class: 'bar' },
        mail ? h('a', { class: 'btn primary', href: mailtoFor(x.item), onclick: e => { e.currentTarget.href = mailtoFor(x.item); } }, 'Open in my email') : null,
        mail && google.connected('gmail') ? h('button', { onclick: () => google.draftMail(x.item.to || '', x.item.subject || '', x.item.body).then(() => toast('Saved to Gmail drafts.'), e => toast(e.message)) }, 'Save to Gmail drafts') : null,
        x.type === 'website' ? h('button', { class: 'primary', onclick: () => ventures.download(`${slug(x.item.name)}.zip`, ventures.bundle(x.item)) }, 'Download website (.zip)') : null,
        x.type === 'website' ? h('button', { onclick: () => go('ventures') }, 'Preview and publish') : null,
        x.type !== 'website' ? h('button', { onclick: () => navigator.clipboard.writeText(x.item.body ?? x.item.summary ?? '').then(() => toast('Copied.')) }, 'Copy') : null,
        x.type !== 'website' ? h('button', { onclick: () => download(`${slug(x.title)}.md`, x.item.body ?? x.item.summary ?? '', 'text/markdown') }, 'Download') : null,
        x.type !== 'website' ? h('button', { onclick: () => download(`${slug(x.title)}.doc`, `<html><meta charset="utf-8"><body>${markdown(x.item.body ?? x.item.summary ?? '')}</body></html>`, 'application/msword') }, 'Word') : null,
        h('button', { class: 'danger', onclick: () => {
          if (!confirm(`Delete “${x.title}”?`)) return;
          open = ''; remove({ email: 'outputs', document: 'docs', research: 'research', website: 'ventures' }[x.type] || 'outputs', x.id); refresh();
        } }, 'Delete')));
  }
  const list = h('div', { class: 'out-grid' });
  const draw = () => {
    const found = all.filter(o => (!filter || o.type === filter) && `${o.title} ${o.body}`.toLowerCase().includes(query.toLowerCase()));
    list.replaceChildren(...(found.length ? found.slice(0, 80).map(o => h('button', { class: 'out-card', onclick: () => { open = o.id; refresh(); } },
      h('span', { class: 'badge' }, o.type), h('strong', {}, o.title), h('small', {}, String(o.body).replace(/[#*_>]+/g, '').slice(0, 130)), h('time', {}, o.when ? fmtWhen(o.when) : '')))
      : [h('p', { class: 'muted' }, 'Nothing here yet. Try “draft an email to Sam about Friday” or “research heat pumps”.')]));
  };
  draw();
  const chips = h('div', { class: 'filter-chips' }, TYPES.map(([id, label]) => h('button', { class: 'small', 'aria-selected': String(id === filter), onclick: e => { filter = id; for (const b of chips.children) b.setAttribute('aria-selected', String(b === e.currentTarget)); draw(); } }, `${label} ${id ? all.filter(o => o.type === id).length : all.length}`)));
  return h('div', { class: 'page' }, h('h1', {}, 'Outputs'), h('p', { class: 'muted' }, 'Everything Jarvis writes or builds for you is kept here.'),
    h('input', { type: 'search', value: query, placeholder: 'Search your outputs…', 'aria-label': 'Search outputs', oninput: e => { query = e.target.value; draw(); } }), chips, list);
}

/* ---------- Knowledge ---------- */
export function knowledge({ refresh, toast, command }) {
  if (!brain.entries().length) {
    brain.load().then(list => { if (list.length) refresh(); });
  }
  const web = brain.entries().length ? knowledgeWeb({ command }) : null;
  const found = h('div');
  const ask = h('form', { class: 'bar', onsubmit: e => {
    e.preventDefault(); const q = e.target.elements.q.value.trim(); if (!q) return;
    const hits = brain.search(q, 5);
    found.replaceChildren(...(hits.length ? hits.map(x => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, x.title), h('div', { class: 'muted' }, x.text.slice(0, 260))),
      h('button', { class: 'small', onclick: () => web?.goTo(x.id) }, 'Show on the web'))) : [h('p', { class: 'muted' }, 'Nothing on that yet. Teach me below, or research it.')]),
      h('button', { class: 'small', onclick: () => command(`research ${q}`) }, `Research “${q.slice(0, 40)}” online`));
  } }, h('input', { name: 'q', class: 'grow', placeholder: 'Search everything I know…', 'aria-label': 'Search knowledge' }), h('button', { class: 'primary' }, 'Search'));

  const title = h('input', { placeholder: 'Title (optional)', 'aria-label': 'Title' });
  const text = h('textarea', { rows: 6, placeholder: 'Paste notes, policies, scripts, rate sheets, how you like things done…', 'aria-label': 'Text to learn' });
  const url = h('input', { type: 'url', class: 'grow', placeholder: 'https://a-page-to-study.com', 'aria-label': 'Web address' });
  const learn = (item, message) => { try { brain.addSource(item); toast(message); refresh(); } catch (e) { toast(e.message); } };
  const teach = h('section', { class: 'card' }, h('h2', {}, 'Teach Jarvis'),
    h('p', { class: 'muted' }, 'What you add is stored on this device and searched first. No AI needed.'),
    title, text, h('button', { class: 'primary', onclick: () => learn({ title: title.value, text: text.value }, 'Learned.') }, 'Learn this'),
    h('div', { class: 'bar' }, url, h('button', { onclick: async () => {
      if (!url.value.trim()) return;
      toast('Reading the page…');
      try { const p = await readPage(url.value.trim()); learn({ title: p.title, text: p.text, url: p.url }, `Studied “${p.title}”.`); } catch (e) { toast(e.message); }
    } }, 'Study web page')),
    h('label', { class: 'btn' }, 'Upload text files (.txt .md .csv .json)', h('input', { type: 'file', multiple: true, accept: '.txt,.md,.csv,.json,text/*', hidden: true, onchange: async e => {
      for (const f of e.target.files) {
        if (f.size > 500000) { toast(`${f.name} is over 500 KB. Split it first.`); continue; }
        learn({ title: f.name.replace(/\.[^.]+$/, ''), text: await f.text() }, `Learned ${f.name}.`);
      }
    } })));

  const mine = h('section', { class: 'card' }, h('h2', {}, `Your sources (${state.sources.length})`),
    state.sources.length ? state.sources.map(s => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, s.title), h('div', { class: 'muted' }, `${s.text.length.toLocaleString()} characters · ${fmtWhen(s.created)}`)),
      h('button', { class: 'icon-btn danger', 'aria-label': `Forget ${s.title}`, onclick: () => { if (confirm(`Forget “${s.title}”?`)) { brain.removeSource(s.id); refresh(); } } }, icon('trash'))))
      : h('p', { class: 'muted' }, 'Nothing yet. You can also say “learn that …” or “study example.com”.'));

  return h('div', { class: 'page wide-page' }, h('h1', {}, 'Knowledge'),
    h('p', { class: 'muted' }, `${brain.entries().length.toLocaleString()} built-in facts and ${state.sources.length} sources of yours, linked into one web.`),
    web ? web.el : h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Waking up the web…')),
    h('section', { class: 'card' }, ask, found),
    h('div', { class: 'two-col' }, teach, mine));
}
