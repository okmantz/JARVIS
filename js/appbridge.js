// Lets JARVIS use your own web apps (anything you build on the same site) without writing a bridge for each one.
// An app adds bridge-kit/jarvis-bridge.js and lists what it can do. JARVIS finds the apps that are open, shows its
// model what each can do, and calls an action when asked. Freight Signal took a custom bridge; a new app takes about twenty lines.
//
// Same-origin only (BroadcastChannel): your apps under one github.io address can talk, other sites cannot.
export const CHANNEL = 'jarvis-app-bridge';
const rid = () => Math.random().toString(36).slice(2, 10);
let ch = null;
const open = () => (ch ||= typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null);
export const supported = () => typeof BroadcastChannel === 'function';
let cache = [];

/** Ask every open app to describe itself. Resolves after `ms` with whoever answered. */
export function discover(ms = 700) {
  const c = open(); if (!c) return Promise.resolve([]);
  const id = rid(), found = new Map();
  return new Promise(resolve => {
    const on = e => { const m = e.data; if (m?.t === 'app' && m.re === id && m.app?.name) found.set(m.app.name, clean(m.app)); };
    c.addEventListener('message', on);
    c.postMessage({ t: 'hello', id });
    setTimeout(() => { c.removeEventListener('message', on); cache = [...found.values()]; resolve(cache); }, ms);
  });
}
const txt = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const smallObject = o => { try { const t = JSON.stringify(o ?? {}); return o && typeof o === 'object' && t.length <= 1500 ? JSON.parse(t) : {}; } catch { return {}; } };
/** An app is untrusted input: keep only well-formed descriptors, with bounded text. */
export function clean(app) {
  return { name: txt(app.name, 40), description: txt(app.description, 300), page: txt(app.page, 200),
    actions: (Array.isArray(app.actions) ? app.actions : []).slice(0, 40).filter(a => a && /^[\w.-]{1,40}$/.test(a.name || '')).map(a => ({ name: a.name, description: txt(a.description, 240), params: smallObject(a.params), risky: !!a.risky })) };
}
export const apps = () => cache;
export const action = (app, name) => cache.find(a => a.name.toLowerCase() === String(app).toLowerCase())?.actions.find(x => x.name === name) || null;
export const find = name => cache.find(a => a.name.toLowerCase() === String(name).toLowerCase()) || null;

export function call(app, name, args = {}, ms = 20000) {
  const c = open(); if (!c) return Promise.reject(new Error('This browser can’t talk to your other apps.'));
  const id = rid();
  return new Promise((resolve, reject) => {
    const done = fn => v => { clearTimeout(timer); c.removeEventListener('message', on); fn(v); };
    const ok = done(resolve), no = done(reject);
    const on = e => { const m = e.data; if (m?.t === 'result' && m.re === id) m.ok ? ok(m.data) : no(new Error(String(m.error || 'The app refused.').slice(0, 300))); };
    const timer = setTimeout(() => no(new Error(`${app} didn’t answer. Is it open in another tab?`)), ms);
    c.addEventListener('message', on);
    c.postMessage({ t: 'call', id, app, action: name, args });
  });
}
/** What the model is told about the connected apps. */
export function describe() {
  return cache.map(a => `${a.name}${a.page ? ` (${a.page})` : ''}: ${a.description}\n${a.actions.map(x => `  - ${x.name}${x.risky ? ' [asks first]' : ''}: ${x.description}${Object.keys(x.params || {}).length ? ` (${Object.entries(x.params).map(([k, v]) => `${k}: ${v?.type || v}`).join(', ')})` : ''}`).join('\n')}`).join('\n') || 'No apps are open right now.';
}
export const close = () => { ch?.close(); ch = null; };
