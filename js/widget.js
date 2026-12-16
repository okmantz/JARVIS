// The floating widget: an always-on-top mini JARVIS (Chrome/Edge desktop), or a small window elsewhere.
import { h } from './util.js';
import { icon } from './icons.js';
import { createOrb } from './orb.js';

let win = null, ui = null;
export const floatingDocument = () => (win && !win.closed && ui ? win.document : null);
export const canFloat = () => 'documentPictureInPicture' in window;
export const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export function update({ status, last } = {}) {
  if (!floatingDocument()) return;
  if (status !== undefined) ui.status.textContent = status;
  if (last !== undefined) ui.reply.textContent = last;
}

/** Must be called from a click. Returns false when no window could be opened. */
export function open(host) {
  if (floatingDocument()) { win.focus(); return true; }
  if (canFloat()) {
    documentPictureInPicture.requestWindow({ width: 320, height: 470 }).then(w => build(w, host)).catch(() => popup());
    return true;
  }
  return popup();
}
function popup() {
  const w = window.open(`${location.pathname}?widget=1`, 'jarvis-widget', 'popup,width=380,height=640');
  w?.focus();
  return !!w;
}
function build(w, host) {
  win = w;
  const d = w.document;
  d.documentElement.lang = 'en';
  d.title = 'JARVIS';
  d.head.append(h('link', { rel: 'stylesheet', href: new URL('css/styles.css', location.href).href }));
  d.body.className = 'pip';
  const canvas = h('canvas', { class: 'orb', role: 'button', 'aria-label': 'Talk to Jarvis', tabindex: 0, onclick: host.talk });
  const input = h('input', { placeholder: 'Ask or command…', 'aria-label': 'Command', enterkeyhint: 'send' });
  ui = { status: h('div', { class: 'orb-status' }, 'Tap to talk'), reply: h('div', { class: 'pip-reply' }, host.last()) };
  const form = h('form', { class: 'composer', onsubmit: e => { e.preventDefault(); if (input.value.trim()) { host.command(input.value); input.value = ''; } } },
    h('button', { type: 'button', class: 'round', 'aria-label': 'Talk', onclick: host.talk }, icon('mic')), input, h('button', { class: 'round send', 'aria-label': 'Send' }, icon('send')));
  d.body.replaceChildren(canvas, ui.status, ui.reply, form);
  createOrb(canvas, host.state);
  host.pinned(true);
  w.addEventListener('pagehide', () => { win = ui = null; host.pinned(false); });
}
