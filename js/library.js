// Outputs (everything Jarvis made for you) and Knowledge (everything Jarvis knows, and how to teach it more).
import { h, download, slug, markdown, fmtWhen } from './util.js';
import { state, save, uid, remove } from './store.js';
import * as brain from './brain.js';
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
const HUES = { core: '#ffffff', mine: '#ffd36b', docs: '#8fd0ff', memory: '#d9a8ff', people: '#ff9ec4', biz: '#7dffa9', research: '#6fe8ff' };
const hue = group => HUES[group] || `hsl(${(Object.keys(brain.PACKS).indexOf(group) * 47) % 360} 70% 68%)`;

/** Hubs on a ring, each topic's facts spiralled around it: tidy, and the same every time. */
export function layout({ nodes, links }) {
  const pos = new Map([['core', [0, 0]]]);
  const hubs = links.filter(l => l[0] === 'core').map(l => l[1]);
  const radius = Math.max(330, hubs.length * 52);
  hubs.forEach((id, i) => {
    const a = i / hubs.length * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * radius, y = Math.sin(a) * radius;
    pos.set(id, [x, y]);
    links.filter(l => l[0] === id).forEach(([, leaf], k) => { const r = 26 + 13 * Math.sqrt(k + 1) * 1.5, t = k * 2.399963; pos.set(leaf, [x + Math.cos(t) * r, y + Math.sin(t) * r]); });
  });
  return nodes.map(n => ({ ...n, x: pos.get(n.id)?.[0] || 0, y: pos.get(n.id)?.[1] || 0 }));
}

function graphView(onPick) {
  const canvas = h('canvas', { class: 'graph', 'aria-label': 'Map of what Jarvis knows. Drag to move, scroll to zoom, tap a dot to read it.' });
  const g = brain.graph(), nodes = layout(g), byId = new Map(nodes.map(n => [n.id, n]));
  let zoom = 0, ox = 0, oy = 0, picked = null, hover = null, drag = null, moved = false;
  const fit = () => { const extent = Math.max(...nodes.map(n => Math.max(Math.abs(n.x), Math.abs(n.y)))) + 80; zoom = Math.min(canvas.clientWidth, canvas.clientHeight) / (extent * 2); ox = canvas.clientWidth / 2; oy = canvas.clientHeight / 2; };
  const paint = () => {
    const w = canvas.clientWidth, height = canvas.clientHeight; if (!w) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = w * dpr; canvas.height = height * dpr; }
    if (!zoom) fit();
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, height);
    c.translate(ox, oy); c.scale(zoom, zoom);
    const near = new Set(picked ? [picked.id, ...g.links.filter(l => l.includes(picked.id)).flat()] : []);
    for (const [a, b] of g.links) {
      const p = byId.get(a), q = byId.get(b); if (!p || !q) continue;
      const lit = picked && (a === picked.id || b === picked.id);
      c.strokeStyle = lit ? 'rgba(255,255,255,.8)' : 'rgba(130,190,255,.14)'; c.lineWidth = (lit ? 1.6 : .8) / zoom;
      c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke();
    }
    for (const n of nodes) {
      c.globalAlpha = picked && !near.has(n.id) ? .35 : 1;
      c.fillStyle = hue(n.group); c.beginPath(); c.arc(n.x, n.y, n === hover ? n.size * 1.5 : n.size, 0, 7); c.fill();
      if (n.size >= 9 || (picked && near.has(n.id)) || n === hover || zoom > 1.5) {
        c.font = `${n.size >= 9 ? 600 : 400} ${(n.size >= 9 ? 13 : 11) / zoom}px system-ui, sans-serif`; c.textAlign = 'center'; c.fillStyle = '#eaf2ff';
        c.fillText(n.label.slice(0, 40), n.x, n.y - n.size - 5 / zoom);
      }
    }
    c.globalAlpha = 1;
  };
  const local = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const under = ([x, y]) => nodes.find(n => Math.hypot(n.x * zoom + ox - x, n.y * zoom + oy - y) <= Math.max(8, n.size * zoom + 3));
  canvas.onpointerdown = e => { drag = local(e); moved = false; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    const p = local(e);
    if (drag) { if (moved || Math.hypot(p[0] - drag[0], p[1] - drag[1]) > 4) { ox += p[0] - drag[0]; oy += p[1] - drag[1]; drag = p; moved = true; paint(); } return; }
    const n = under(p); if (n !== hover) { hover = n; canvas.style.cursor = n ? 'pointer' : 'grab'; paint(); }
  };
  canvas.onpointerup = e => { if (!moved) { picked = under(local(e)) || null; onPick(picked); paint(); } drag = null; };
  const scale = (k, [x, y]) => { const z = Math.min(4, Math.max(.1, zoom * k)); ox = x - (x - ox) * (z / zoom); oy = y - (y - oy) * (z / zoom); zoom = z; paint(); };
  canvas.addEventListener('wheel', e => { e.preventDefault(); scale(e.deltaY < 0 ? 1.15 : .87, local(e)); }, { passive: false });
  requestAnimationFrame(() => { if (globalThis.ResizeObserver) new ResizeObserver(() => paint()).observe(canvas); paint(); });
  const middle = () => [canvas.clientWidth / 2, canvas.clientHeight / 2];
  return h('div', { class: 'graph-wrap' }, canvas, h('div', { class: 'graph-tools' },
    h('button', { class: 'small', 'aria-label': 'Zoom in', onclick: () => scale(1.3, middle()) }, '+'), h('button', { class: 'small', 'aria-label': 'Zoom out', onclick: () => scale(.75, middle()) }, '−'), h('button', { class: 'small', onclick: () => { fit(); paint(); } }, 'Fit')));
}

export function knowledge({ refresh, toast, command }) {
  if (!brain.entries().length) {
    brain.load().then(list => { if (list.length) refresh(); });
  }
  const detail = h('div', { class: 'node-detail' }, h('p', { class: 'muted' }, 'Tap a dot to read it and see what it connects to.'));
  const show = n => detail.replaceChildren(...(n ? [h('h3', {}, n.label), h('p', {}, n.text || (n.size >= 9 ? 'A topic. The dots around it are what I know about it.' : ''))] : [h('p', { class: 'muted' }, 'Tap a dot to read it and see what it connects to.')]));
  const found = h('div');
  const ask = h('form', { class: 'bar', onsubmit: e => {
    e.preventDefault(); const q = e.target.elements.q.value.trim(); if (!q) return;
    const hits = brain.search(q, 5);
    found.replaceChildren(...(hits.length ? hits.map(x => h('div', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, x.title), h('div', { class: 'muted' }, x.text.slice(0, 260))))) : [h('p', { class: 'muted' }, 'Nothing on that yet. Teach me below, or research it.')]),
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
    h('p', { class: 'muted' }, `${brain.entries().length} built-in facts, ${state.sources.length} of yours, plus your documents, memory, people and research.`),
    h('section', { class: 'card' }, ask, found),
    h('section', { class: 'card' }, graphView(show), detail),
    h('div', { class: 'two-col' }, teach, mine));
}
