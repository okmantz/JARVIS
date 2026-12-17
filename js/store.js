// All data lives on this device (localStorage). Export/import from Settings.
import { dataKey } from './auth.js';
// Each signed-in account gets its own storage. Signing in or out reloads the page.
const KEY = dataKey();
const SECRET = `${KEY}.secrets`;
const mem = {};
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { mem[k] = v; return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { delete mem[k]; } },
};

export const defaults = () => ({
  tasks: [], events: [], notes: [], docs: [], tables: [], research: [], memory: [], habits: [], expenses: [], contacts: [], routines: [
    { id: 'r1', phrase: 'work mode', commands: 'open gmail and then open calendar and then start a focus session' },
  ], chat: [],
  approvals: [], jobs: [], outputs: [], sources: [], builds: [], ventures: [], folders: [], alerts: [], notifications: [], learn: { used: {}, dismissed: {}, aliases: {} },
  settings: {
    theme: { bg: 'midnight', accent: 'arc', orb: 'auto', custom: '', pattern: 'none' }, hands: 'suggest',
    appsBase: '', sovereignUrl: '', bridgeUrl: '', mailWatch: true, mailDrafts: false, mcp: [], githubRepo: '',
    name: '', city: '', units: 'f', speak: true, wake: false, voice: '', voicePreset: 'butler', pitch: .98, rate: 1, voiceEngine: 'device', voiceVersion: 0,
    pause: 1.8, listenStyle: 'smart', followUp: true, listenLang: 'en-US', fixes: {}, myWords: [], guided: false, keepListening: true, chime: 'arc', design: 'stark',
    autoOpen: true, shareContext: true, rememberKeys: true,
    provider: 'ollama',
    models: { local: '', ollama: '', anthropic: 'claude-sonnet-5-5', openai: '', gemini: '', openrouter: '', custom: '' },
    urls: { ollama: 'http://localhost:11434', custom: '' },
    remoteUrl: '', relayUrl: '', webReader: true, webSearch: true,
    googleClientId: '', googleServices: { calendar: true, drive: true, sheets: true, gmail: true }, syncCalendar: true,
    notionParent: '', telegramChat: '', webhooks: [],
    localReady: false, think: true, guessed: false, googleLinked: false, ntfyTopic: '', ntfyServer: '', liveRepo: '', bibleVersion: 'bsb', lang: {}, chess: null, puzzles: 0, links: [],
  },
});

function load() {
  const d = defaults();
  try {
    const s = JSON.parse(ls.get(KEY) || '{}');
    const set = s.settings || {};
    for (const k of Object.keys(d)) if (Array.isArray(d[k]) && !Array.isArray(s[k])) delete s[k];
    // Version 2 voices dropped the extreme pitches that made some of them sound robotic.
    if (set.voiceVersion !== 2) Object.assign(set, { pitch: 1, rate: 1, voiceVersion: 2 });
    return { ...d, ...s, settings: { ...d.settings, ...set, models: { ...d.settings.models, ...set.models }, urls: { ...d.settings.urls, ...set.urls } } };
  } catch { return d; }
}
export const state = load();
const subs = new Set();
export const subscribe = fn => subs.add(fn);
export function save(silent) {
  state.chat = state.chat.slice(-100);
  if (!ls.set(KEY, JSON.stringify(state))) console.warn('Could not persist data (storage full or blocked).');
  if (!silent) subs.forEach(f => f());
}
// The popped-out window shares this storage: pick up its changes instead of overwriting them.
globalThis.addEventListener?.('storage', e => {
  if (e.key === SECRET) { try { secrets = JSON.parse(e.newValue || '{}'); } catch { /* keep ours */ } return; }
  if (e.key !== KEY || !e.newValue) return;
  try { Object.assign(state, load()); subs.forEach(f => f()); } catch { /* keep ours */ }
});
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
export function add(key, item) { const x = { id: uid(), created: Date.now(), ...item }; state[key].unshift(x); save(); return x; }
export function remove(key, id) { state[key] = state[key].filter(x => x.id !== id); save(); }

let secrets = (() => { try { return JSON.parse(ls.get(SECRET) || '{}'); } catch { return {}; } })();
export const getSecret = k => secrets[k] || '';
export function setSecret(k, v) { secrets[k] = v.trim(); persistSecrets(); }
export function persistSecrets() { state.settings.rememberKeys ? ls.set(SECRET, JSON.stringify(secrets)) : ls.del(SECRET); }

export const exportData = () => JSON.stringify({ ...state, settings: { ...state.settings } }, null, 2); // never includes keys
export function importData(json) {
  const s = JSON.parse(json);
  if (!s || !Array.isArray(s.tasks)) throw new Error('Not a JARVIS backup file.');
  const d = defaults();
  for (const k of Object.keys(d)) if (k !== 'settings' && Array.isArray(s[k])) state[k] = s[k].filter(x => x && typeof x === 'object');
  // Connection addresses are deliberately not imported: a shared backup must not redirect your keys.
  for (const k of ['name', 'city', 'units', 'speak', 'rate']) if (s.settings && k in s.settings) state.settings[k] = s.settings[k];
  save();
}
export function wipe() { ls.del(KEY); ls.del(SECRET); }
