// The line to Freight Signal. It lives on the same site, so the two apps talk over a BroadcastChannel that no
// other website can reach. An open Freight Signal tab does the work (you see it happen); if none is open,
// a quiet hidden copy is loaded here.
import * as apps from './apps.js';
import { later, cancel, sleep } from './timers.js';

const bus = globalThis.document && 'BroadcastChannel' in globalThis ? new BroadcastChannel('freight-signal-jarvis') : null;
const waiting = new Map(), pings = new Map();
let seq = 0, frame = null;
const uid = () => `${Date.now().toString(36)}-${++seq}`;

if (bus) bus.onmessage = ({ data: m }) => {
  if (m?.type === 'pong') pings.get(m.ping)?.push(m);
  if (m?.type === 'result') {
    const w = waiting.get(m.id); if (!w) return;
    waiting.delete(m.id); cancel(w.timer);
    m.error ? w.reject(new Error(m.error)) : w.resolve(m.result);
  }
};

async function copies(ms = 350) {
  const id = uid(), found = [];
  pings.set(id, found); bus.postMessage({ type: 'ping', ping: id });
  await sleep(ms); pings.delete(id);
  return found;
}
/** A tab you can see beats the hidden copy; the one you used last beats the others. */
export const pick = list => list.filter(c => c.ready).sort((a, b) => a.headless - b.headless || b.focusedAt - a.focusedAt)[0] || null;

function loadHidden() {
  if (frame) return;
  frame = document.createElement('iframe');
  frame.title = 'Freight Signal (working copy)'; frame.tabIndex = -1; frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;opacity:0;border:0';
  frame.src = `${apps.appUrl('freight')}?jarvis=1`;
  document.body.append(frame);
}

/** An old Freight Signal tab only knows the first few commands. Say so instead of failing oddly. */
function current(target) {
  if ((target.version || 1) < 2) throw new Error('That Freight Signal tab is the old version. Upload the new Freight Signal files to GitHub, then hard-refresh its tab (Ctrl+Shift+R).');
  return target;
}

async function connect() {
  if (!bus) throw new Error('This browser can’t link the two apps. Use Chrome or Edge.');
  if (!apps.embeddable('freight')) throw new Error('Freight Signal must be published on the same site as Jarvis for me to work with it.');
  let target = pick(await copies());
  if (target) return current(target);
  loadHidden();
  for (let i = 0; i < 30; i++) { if ((target = pick(await copies(400)))) return current(target); }
  frame?.remove(); frame = null;
  apps.show('freight');
  throw new Error('Freight Signal needs you to sign in. I opened it: sign in, then ask me again.');
}

const NEEDS_V3 = new Set(['rates', 'setting', 'view', 'scroll', 'click', 'fill', 'typeLoad', 'appearance']);
export async function call(op, args = {}) {
  const target = await connect(), id = uid();
  if (NEEDS_V3.has(op) && (target.version || 1) < 3) throw new Error('This Freight Signal is too old for that. Upload the new Freight Signal files to GitHub and hard-refresh it (Ctrl+Shift+R).');
  return new Promise((resolve, reject) => {
    const timer = later(() => { waiting.delete(id); reject(new Error('Freight Signal did not answer. Reload it and try again.')); }, 30000);
    waiting.set(id, { resolve, reject, timer });
    bus.postMessage({ type: 'call', id, to: target.from, op, args });
  });
}
