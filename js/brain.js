// What Jarvis knows without AI: built-in knowledge packs plus everything you teach it, searched on the device.
import { state, save, uid } from './store.js';

export const PACKS = { cooking: 'Cooking', home: 'Home', car: 'Car', health: 'Health', money: 'Money', business: 'Business', freight: 'Freight', trading: 'Trading', work: 'Work and study', tech: 'Technology', world: 'World and science', life: 'Everyday life', jarvis: 'Using Jarvis' };

export function parsePack(text, pack) {
  return text.split(/^## /m).slice(1).map((block, i) => {
    const [head, ...body] = block.split('\n');
    const [title, keys = ''] = head.split('|').map(s => s.trim());
    return { id: `${pack}-${i}`, pack, title, keys, text: body.join(' ').replace(/\s+/g, ' ').trim() };
  });
}
let builtin = [], loading;
export function load() {
  return (loading ||= Promise.all(Object.keys(PACKS).map(p => fetch(new URL(`../data/knowledge/${p}.txt`, import.meta.url)).then(r => r.ok ? r.text() : '').then(t => parsePack(t, p)).catch(() => [])))
    .then(all => { builtin = all.flat(); if (!builtin.length) loading = null; return builtin; }));
}
export const useEntries = list => { builtin = list; loading = Promise.resolve(list); };
export const entries = () => builtin;

const STOP = new Set('a an and are as at be but by can could do does did for from has have how i if in into is it its me my of on or our should so that the their them then there these they this to was we what when where which who why will with would you your about tell give know need want much many some any get make'.split(' '));
const stem = w => w.length > 4 ? w.replace(/(?:ing|ies|es|ed|s|e)$/, m => m === 'ies' ? 'y' : '').replace(/([b-df-hj-np-rtv-z])\1$/, '$1') : w.length > 3 ? w.replace(/s$/, '') : w;
export const tokens = s => (String(s).toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => w.length > 1 && !STOP.has(w))
  .map(stem);

/** Long documents are cut into passages so the right paragraph can be found. */
export function passages(text, size = 600) {
  const out = []; let cur = '';
  for (const part of String(text).split(/\n{2,}|(?<=[.!?])\s+(?=[A-Z0-9])/)) {
    if (cur && cur.length + part.length > size) { out.push(cur.trim()); cur = ''; }
    cur += `${part} `;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function corpus() {
  const mine = [
    ...state.sources.flatMap(s => passages(s.text).map((text, i) => ({ id: `${s.id}-${i}`, source: s.id, pack: 'mine', title: s.title, keys: s.tags || '', text, url: s.url }))),
    ...state.docs.flatMap(d => passages(d.body || '').slice(0, 30).map((text, i) => ({ id: `${d.id}-${i}`, pack: 'docs', title: d.title, keys: '', text }))),
    ...state.notes.map(n => ({ id: n.id, pack: 'notes', title: 'Your note', keys: '', text: n.text || '' })),
  ];
  return [...builtin, ...mine];
}

/** BM25 ranking. Returns the best passages with how much of the question each one covers. */
export function search(query, limit = 5, pool = corpus()) {
  const terms = [...new Set(tokens(query))];
  if (!terms.length || !pool.length) return [];
  const docs = pool.map(e => { const head = tokens(`${e.title} ${e.keys}`); const all = [...head, ...head, ...head, ...tokens(e.text)]; const freq = new Map(); for (const w of all) freq.set(w, (freq.get(w) || 0) + 1); return { e, freq, len: all.length, head: new Set(head) }; });
  const avg = docs.reduce((n, d) => n + d.len, 0) / docs.length;
  const df = Object.fromEntries(terms.map(t => [t, docs.filter(d => d.freq.has(t)).length]));
  return docs.map(d => {
    let score = 0, hit = 0, inHead = 0;
    for (const t of terms) {
      const f = d.freq.get(t); if (!f) continue;
      hit++; if (d.head.has(t)) inHead++;
      score += Math.log(1 + (docs.length - df[t] + .5) / (df[t] + .5)) * (f * 2.2) / (f + 1.2 * (.25 + .75 * d.len / avg));
    }
    if (d.e.pack === 'mine') score *= 1.25;
    return { ...d.e, score, coverage: hit / terms.length, inHead, terms: terms.length };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
/** Only answers when the match is convincing; a confident wrong answer is worse than none. */
export function confident(hit) {
  if (!hit) return false;
  const mine = hit.pack === 'mine' || hit.pack === 'notes' || hit.pack === 'docs';
  if (hit.terms === 1) return hit.inHead === 1 && hit.coverage === 1;
  return hit.coverage >= (mine ? .5 : .6) && (hit.inHead >= Math.min(2, hit.terms) || (mine && hit.coverage >= .75));
}
export async function answer(question) {
  await load();
  const hit = search(question, 1)[0];
  if (!confident(hit)) return null;
  return { say: hit.text.length > 700 ? `${hit.text.slice(0, 700).replace(/\s\S*$/, '')}…` : hit.text, title: hit.title, pack: hit.pack, url: hit.url };
}

export function addSource({ title, text, url = '', tags = '' }) {
  const clean = String(text || '').trim();
  if (!clean) throw new Error('There was nothing to learn in that.');
  const s = { id: uid(), created: Date.now(), title: String(title || clean.split(/[.\n]/)[0]).slice(0, 90), text: clean.slice(0, 60000), url, tags };
  state.sources = [s, ...state.sources.filter(x => !url || x.url !== url)].slice(0, 200);
  save();
  return s;
}
export const removeSource = id => { state.sources = state.sources.filter(s => s.id !== id); save(); };

/** Everything Jarvis knows, as a web: topics in the middle of their own facts. */
export function graph() {
  const nodes = [{ id: 'core', label: 'Jarvis', group: 'core', size: 16 }], links = [];
  const hub = (id, label, group) => { if (!nodes.some(n => n.id === id)) { nodes.push({ id, label, group, size: 9 }); links.push(['core', id]); } return id; };
  const leaf = (h, id, label, group, text) => { nodes.push({ id, label, group, text, size: 4.5 }); links.push([h, id]); };
  for (const e of builtin) leaf(hub(`p-${e.pack}`, PACKS[e.pack], e.pack), e.id, e.title, e.pack, e.text);
  for (const s of state.sources) leaf(hub('h-mine', 'Your sources', 'mine'), s.id, s.title, 'mine', s.text.slice(0, 600));
  for (const d of state.docs.slice(0, 40)) leaf(hub('h-docs', 'Documents', 'docs'), d.id, d.title, 'docs', (d.body || '').slice(0, 600));
  for (const m of state.memory.slice(0, 60)) leaf(hub('h-memory', 'Memory', 'memory'), m.id, String(m.text).slice(0, 50), 'memory', m.text);
  for (const c of state.contacts.slice(0, 60)) leaf(hub('h-people', 'People', 'people'), c.id, c.name, 'people', [c.name, c.phone, c.email].filter(Boolean).join(' · '));
  for (const v of state.ventures.slice(0, 20)) leaf(hub('h-biz', 'Businesses', 'biz'), v.id, v.name, 'biz', v.tagline);
  for (const r of state.research.slice(0, 30)) leaf(hub('h-research', 'Research', 'research'), r.id, r.topic, 'research', (r.summary || '').slice(0, 600));
  // Cross-links between facts that talk about the same things.
  const keyed = builtin.map(e => ({ id: e.id, pack: e.pack, words: new Set(tokens(`${e.title} ${e.keys}`)) }));
  for (let i = 0; i < keyed.length; i++) for (let j = i + 1; j < keyed.length; j++) {
    if (keyed[i].pack !== keyed[j].pack && [...keyed[i].words].filter(w => keyed[j].words.has(w)).length >= 2) links.push([keyed[i].id, keyed[j].id]);
  }
  return { nodes, links };
}
