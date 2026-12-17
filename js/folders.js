// Folders for research (and docs). JARVIS creates, renames, moves and files things by voice or by hand.
import { state, save, add, remove, uid } from './store.js';

export const COLORS = ['#5ad1ff', '#b18cff', '#5ee6a8', '#ffc857', '#ff7a90', '#7aa2ff', '#f78fd0', '#9be15d'];
const clean = s => String(s || '').trim().replace(/^["'“”]+|["'“”.!?]+$/g, '').replace(/\s+/g, ' ').replace(/\s+folder$/i, '').slice(0, 60);
const title = s => s.replace(/\b[a-z]/g, c => c.toUpperCase());

export const list = () => state.folders;
export function find(name) {
  const n = clean(name).toLowerCase();
  if (!n) return null;
  return state.folders.find(f => f.name.toLowerCase() === n) || state.folders.find(f => path(f).toLowerCase() === n)
    || state.folders.find(f => f.name.toLowerCase().includes(n)) || null;
}
export const byId = id => state.folders.find(f => f.id === id);
export function path(folder) {
  const parts = [folder.name];
  for (let p = byId(folder.parent), i = 0; p && i < 6; p = byId(p.parent), i++) parts.unshift(p.name);
  return parts.join(' / ');
}
/** "Trading/Prop firms" creates both levels. Returns {folder, made}. */
export function create(spec) {
  const parts = String(spec).split(/\s*(?:\/|>|\\)\s*/).map(clean).filter(Boolean);
  if (!parts.length) throw new Error('What should the folder be called?');
  let parent = '', folder, made = false;
  for (const part of parts) {
    folder = state.folders.find(f => (f.parent || '') === parent && f.name.toLowerCase() === part.toLowerCase());
    if (!folder) { folder = add('folders', { id: uid(), name: title(part), parent, color: COLORS[state.folders.length % COLORS.length], pinned: false }); made = true; }
    parent = folder.id;
  }
  return { folder, made };
}
export function rename(folder, name) { const n = clean(name); if (!n) throw new Error('I need a new name.'); folder.name = title(n); save(); }
export const children = id => state.folders.filter(f => (f.parent || '') === (id || ''));
const subtree = id => [id, ...children(id).flatMap(c => subtree(c.id))];
export function items(folderId, collection = 'research') {
  const ids = new Set(subtree(folderId));
  return state[collection].filter(x => ids.has(x.folder));
}
export const unfiled = (collection = 'research') => state[collection].filter(x => !x.folder || !byId(x.folder));
export function move(item, folder) { if (folder) item.folder = folder.id; else delete item.folder; save(); }
export function nest(folder, parent) {
  if (parent && subtree(folder.id).includes(parent.id)) throw new Error('A folder can’t go inside itself.');
  folder.parent = parent?.id || ''; save();
}
/** Removing a folder keeps what was inside: it moves up one level. */
export function drop(folder) {
  for (const c of children(folder.id)) c.parent = folder.parent || '';
  for (const key of ['research', 'docs']) for (const x of state[key]) if (x.folder === folder.id) { if (folder.parent) x.folder = folder.parent; else delete x.folder; }
  remove('folders', folder.id);
}
/** Pick a folder for new research when the topic clearly belongs to one. */
export function suggest(topic) {
  const words = String(topic).toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  let best = null, top = 0;
  for (const f of state.folders) {
    const bag = `${path(f)} ${items(f.id).map(r => r.topic).join(' ')}`.toLowerCase();
    const name = f.name.toLowerCase();
    const score = words.filter(w => bag.includes(w)).length + (words.some(w => name.includes(w)) ? 2 : 0);
    if (score > top) { top = score; best = f; }
  }
  return top >= 2 ? best : null;
}
/** Sort everything loose into folders that already fit. Returns how many moved. */
export function autofile() {
  let moved = 0;
  for (const r of unfiled('research')) { const f = suggest(r.topic); if (f) { r.folder = f.id; moved++; } }
  if (moved) save();
  return moved;
}
export const findResearch = what => {
  const n = clean(what).toLowerCase().replace(/^(?:the |my )?research (?:on |about )?/, '');
  if (/^(?:(?:this|that|the last|the latest|last|latest)(?: research| one)?|it)$/.test(n)) return state.research[0];
  return state.research.find(r => r.topic.toLowerCase() === n) || state.research.find(r => r.topic.toLowerCase().includes(n));
};
