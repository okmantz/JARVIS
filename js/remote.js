// Client for the desktop companion (companion/jarvis_companion.py).
import { state, getSecret } from './store.js';

export const base = () => (state.settings.remoteUrl || '').replace(/\/+$/, '');
export const paired = () => !!(base() && getSecret('remote'));

export async function api(path, body, opts = {}) {
  if (!paired()) throw new Error('Your computer is not paired yet. Open the Remote tab.');
  let res;
  try {
    res = await fetch(base() + path, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(opts.timeout || 8000),
      headers: { Authorization: `Bearer ${getSecret('remote')}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error("I can't reach your computer. Is the companion running?"); }
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  return opts.blob ? res.blob() : res.json();
}
export const action = (name, arg) => api('/api/action', { name, arg });
export const input = data => api('/api/input', data);

/** Turn a spoken phrase into a companion request. Returns [label, fn] or null. */
export function fromPhrase(cmd) {
  const c = cmd.toLowerCase().trim();
  const simple = [
    [/^lock(?: it| the screen| my computer)?$/, 'lock', 'Locking your computer'],
    [/volume up|louder|turn (?:it |the volume )?up/, 'volume_up', 'Turning it up'],
    [/volume down|quieter|turn (?:it |the volume )?down/, 'volume_down', 'Turning it down'],
    [/^(?:un)?mute/, 'mute', 'Toggling mute'],
    [/^(?:play|pause|resume)(?: (?:the )?(?:music|video|media|it))?$/, 'play_pause', 'Play/pause'],
    [/next (?:track|song)|^skip/, 'next', 'Skipping'],
    [/previous (?:track|song)/, 'previous', 'Going back'],
    [/^(?:go to )?sleep|^put .*to sleep/, 'sleep', 'Putting your computer to sleep'],
  ];
  for (const [re, name, label] of simple) if (re.test(c)) return { label, run: () => action(name), risky: name === 'sleep' };
  let m;
  if ((m = cmd.match(/^type\s+(.+)$/i))) return { label: `Typing "${m[1]}"`, run: () => input({ type: 'text', text: m[1] }) };
  if ((m = cmd.match(/^press\s+(.+)$/i))) {
    const keys = m[1].toLowerCase().replace(/control/g, 'ctrl').replace(/command/g, 'command').split(/[\s+]+/);
    return { label: `Pressing ${keys.join('+')}`, run: () => input({ type: 'key', keys }) };
  }
  if ((m = c.match(/^(?:search|google)(?: for)?\s+(.+)$/))) return { label: `Searching for ${m[1]} on your computer`, run: () => action('open_url', `https://www.google.com/search?q=${encodeURIComponent(m[1])}`) };
  if ((m = c.match(/^(?:open|launch|start)\s+(.+)$/))) return { label: `Opening ${m[1]} on your computer`, run: () => action('open', m[1]) };
  return null;
}
