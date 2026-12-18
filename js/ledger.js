// Permanent memory: an append-only log of what happened and why. It stays on this device, exports as
// plain JSON lines, and on desktop Chrome/Edge can mirror itself into a real folder on your disk.
import { sessionId } from './auth.js';
import { state } from './store.js';

export const KINDS = ['goal', 'decision', 'trade', 'lead', 'meal', 'win', 'idea', 'command', 'action', 'email', 'business'];
const mem = [];
let dbp = null;
function db() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  return dbp || (dbp = new Promise(resolve => {
    const r = indexedDB.open(`jarvis-ledger-${sessionId() || 'guest'}`, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('events', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(null);
  }));
}
async function op(store, mode, fn) {
  const d = await db(); if (!d) return undefined;
  return new Promise((res, rej) => { const q = fn(d.transaction(store, mode).objectStore(store)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}

const listeners = new Set();
/** Others (the memory graph) hear about new events. {rebuild:true} means the whole log changed. */
export const onChange = fn => { listeners.add(fn); };
const tell = ev => { for (const f of listeners) try { f(ev); } catch { /* a listener must never break writing memory */ } };

export async function record(kind, text, extra = {}) {
  const e = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, t: Date.now(), kind, text: String(text).slice(0, 2000), ...extra };
  if (await db()) await op('events', 'readwrite', s => s.put(e)); else mem.push(e);
  mirrorSoon(); tell(e);
  return e;
}
export async function all() { return ((await db()) ? await op('events', 'readonly', s => s.getAll()) : mem.slice()).sort((a, b) => a.t - b.t); }

const STOP = new Set('a an the my me i did do about on for of to what was were is are and or with show memory history'.split(' '));
export async function search(query = '', { kind, limit = 20, since = 0 } = {}) {
  const words = String(query).toLowerCase().split(/[^a-z0-9$%.]+/).filter(w => w && !STOP.has(w));
  const hits = (await all()).filter(e => (!kind || e.kind === kind) && e.t >= since)
    .map(e => ({ e, n: words.filter(w => `${e.kind} ${e.text} ${e.why || ''}`.toLowerCase().includes(w)).length }))
    .filter(x => !words.length || x.n);
  return hits.sort((a, b) => b.n - a.n || b.e.t - a.e.t).slice(0, limit).map(x => x.e);
}
export const line = e => `${new Date(e.t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} · ${e.kind} · ${e.text}${e.why ? ` — because ${e.why}` : ''}`;
export const toJSONL = events => events.map(e => JSON.stringify(e)).join('\n') + '\n';
export async function importJSONL(text) {
  let n = 0;
  for (const l of text.split('\n')) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    if (!e || typeof e.id !== 'string' || typeof e.text !== 'string' || !Number.isFinite(e.t)) continue;
    if (await db()) await op('events', 'readwrite', s => s.put(e)); else mem.push(e);
    n++;
  }
  mirrorSoon(); tell({ rebuild: true }); return n;
}
export const clear = async () => { mem.length = 0; await op('events', 'readwrite', s => s.clear()); tell({ rebuild: true }); };

/* ---------- mirror to a folder ---------- */
export const canMirror = () => typeof globalThis.showDirectoryPicker === 'function';
const folder = () => op('meta', 'readonly', s => s.get('folder')).catch(() => null);
export async function chooseFolder() {
  const dir = await globalThis.showDirectoryPicker({ mode: 'readwrite' });
  await op('meta', 'readwrite', s => s.put(dir, 'folder'));
  await mirror(true); return dir.name;
}
export async function folderStatus() {
  const dir = await folder(); if (!dir) return null;
  return { name: dir.name, ok: (await dir.queryPermission({ mode: 'readwrite' })) === 'granted' };
}
/** Needs a click: browsers ask again for folder access after a restart. */
export async function allowFolder() { const dir = await folder(); if (dir && await dir.requestPermission({ mode: 'readwrite' }) === 'granted') await mirror(true); }
export const forgetFolder = () => op('meta', 'readwrite', s => s.delete('folder'));

async function write(dir, name, text) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(text); await w.close();
}
export async function mirror(everything = false) {
  const dir = await folder();
  if (!dir || await dir.queryPermission({ mode: 'readwrite' }) !== 'granted') return false;
  const months = {};
  for (const e of await all()) (months[new Date(e.t).toISOString().slice(0, 7)] ||= []).push(e);
  const keys = Object.keys(months).sort();
  for (const m of everything ? keys : keys.slice(-1)) await write(dir, `memory-${m}.jsonl`, toJSONL(months[m]));
  const { chat, settings, ...data } = state; // no chat scrollback, no connection settings, never keys
  await write(dir, 'snapshot.json', JSON.stringify(data, null, 2));
  return true;
}
let timer = null;
function mirrorSoon() { if (!globalThis.showDirectoryPicker) return; clearTimeout(timer); timer = setTimeout(() => mirror().catch(() => {}), 4000); }
