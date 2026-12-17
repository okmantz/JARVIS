// The Browser screen: watch JARVIS's own browser, take over when a site wants you (CAPTCHA, texted code), manage logins.
import { h } from './util.js';
import * as remote from './remote.js';
import { call, logins, loginForm } from './agentBrowser.js';

let timer = null, running = false, lastUrl = null;
export function stopStream() { running = false; clearTimeout(timer); if (lastUrl) URL.revokeObjectURL(lastUrl); lastUrl = null; }

export function view({ toast, go }) {
  stopStream();
  if (!remote.paired()) return h('div', {}, h('section', { class: 'card' }, h('h2', {}, 'Browser'),
    h('p', {}, 'JARVIS drives a real browser on your computer. Pair your computer first.'), h('button', { class: 'primary', onclick: () => go('remote') }, 'Pair my computer')));
  const fail = e => toast(e.message);
  const manual = data => call('manual', data).catch(fail);
  const img = h('img', { alt: 'JARVIS’s browser' });
  const wrap = h('div', { class: 'screen-wrap' }, h('span', { class: 'muted' }, 'Enter an address, or ask JARVIS to do something online.'));
  const tick = async () => {
    if (!running || !wrap.isConnected) return stopStream();
    let wait = 700;
    if (!document.hidden) {
      try {
        const url = URL.createObjectURL(await call('screen', null, { blob: true }));
        if (!running) return URL.revokeObjectURL(url);
        img.onload = () => { if (lastUrl && lastUrl !== url) URL.revokeObjectURL(lastUrl); lastUrl = url; };
        img.src = url;
        if (!img.isConnected) wrap.replaceChildren(img);
      } catch { wait = 2000; /* not open yet */ }
    }
    timer = setTimeout(tick, wait);
  };
  wrap.addEventListener('click', e => {
    if (!img.isConnected) return;
    const r = img.getBoundingClientRect();
    manual({ type: 'tap', x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
  });
  const address = h('input', { inputmode: 'url', placeholder: 'https://…', 'aria-label': 'Address' });
  const typed = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Type into the page', 'aria-label': 'Type into the page' });
  const sendText = async () => { const text = typed.value; typed.value = ''; if (text) await manual({ type: 'text', text }); };
  const list = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  const drawLogins = async () => {
    try {
      const all = await logins();
      list.replaceChildren(...(all.length ? all.map(l => h('div', { class: 'row' }, h('span', { class: 'grow' }, l.name, h('div', { class: 'muted' }, `${l.username} · ${l.origin}`)),
        h('button', { class: 'small', onclick: () => call('login', { name: l.name }).catch(fail) }, 'Sign in'),
        h('button', { class: 'small quiet', onclick: () => call('logins/remove', { name: l.name }).then(drawLogins, fail) }, 'Forget'))) : [h('p', { class: 'muted' }, 'No saved logins.')]));
    } catch (e) { list.replaceChildren(h('p', { class: 'muted' }, e.message)); }
  };
  call('status').then(s => {
    if (!s.available) wrap.replaceChildren(h('span', { class: 'muted' }, 'On your computer, run: pip install playwright keyring, then playwright install chromium, and restart the companion.'));
    else { running = true; tick(); }
  }, e => wrap.replaceChildren(h('span', { class: 'muted' }, e.message)));
  drawLogins();
  const button = (label, onclick, cls = '') => h('button', { class: cls, type: 'button', onclick }, label);
  return h('div', { class: 'browser-view' },
    h('section', { class: 'card' },
      h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); manual({ type: 'goto', url: address.value }); } }, address, h('button', { class: 'primary' }, 'Go')),
      wrap,
      h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); sendText(); } }, typed, h('button', {}, 'Type')),
      h('div', { class: 'bar wrap' }, button('Back', () => manual({ type: 'back' })), button('Enter', () => manual({ type: 'key', key: 'Enter' })), button('⌫', () => manual({ type: 'key', key: 'Backspace' })),
        button('Scroll up', () => manual({ type: 'scroll', dir: 'up' })), button('Scroll down', () => manual({ type: 'scroll', dir: 'down' })),
        button('Stop JARVIS', () => call('stop', {}).then(() => toast('Stopped. JARVIS won’t touch the browser until your next request.'), fail), 'danger'))),
    h('section', { class: 'card' }, h('h2', {}, 'Saved logins'), list,
      button('Add a login', async () => { if (await loginForm()) drawLogins(); }, 'primary')));
}
