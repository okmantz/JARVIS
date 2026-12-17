// Remote desktop screen: live view, touch-to-click, keyboard and quick actions.
import { h } from './util.js';
import { state, save, getSecret, setSecret } from './store.js';
import * as remote from './remote.js';

let timer = null, running = false, lastUrl = null;
export function stopStream() { running = false; clearTimeout(timer); if (lastUrl) URL.revokeObjectURL(lastUrl); lastUrl = null; }

export function view({ refresh, toast }) {
  stopStream();
  const fail = e => toast(e.message);
  const s = state.settings;
  const status = h('p', { class: 'muted', role: 'status' }, remote.paired() ? 'Paired.' : 'Not paired.');
  const pair = h('section', { class: 'card' }, h('h2', {}, 'Pairing'),
    h('label', { class: 'field' }, h('span', { class: 'muted' }, 'Computer address'), h('input', { value: s.remoteUrl, placeholder: 'https://my-pc.tailXXXX.ts.net', inputmode: 'url', onchange: e => { s.remoteUrl = e.target.value.trim(); save(true); } })),
    h('label', { class: 'field' }, h('span', { class: 'muted' }, 'Pairing token (printed by the companion)'), h('input', { type: 'password', autocomplete: 'off', value: getSecret('remote'), onchange: e => setSecret('remote', e.target.value) })),
    h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: async () => {
      try { const st = await remote.api('/api/status'); status.textContent = `Connected to ${st.host} (${st.os}).${st.screen ? '' : ' Screen view needs: pip install mss pillow.'}${st.input ? '' : st.view_only ? ' View-only mode.' : ' Control needs: pip install pyautogui.'}`; }
      catch (e) { status.textContent = e.message; } } }, 'Connect'),
      h('button', { onclick: () => { s.urls.ollama = `${remote.base()}/ollama`; s.provider = 'ollama'; save(true); toast('Ollama now runs through your computer.'); } }, 'Use my computer’s Ollama')),
    status,
    h('p', { class: 'muted' }, 'Run companion/jarvis_companion.py on your computer first. Full steps are in the README.'));

  const img = h('img', { alt: 'Your computer screen' });
  const wrap = h('div', { class: 'screen-wrap' }, h('span', { class: 'muted' }, 'Screen is off'));
  const tick = async () => {
    if (!running || !wrap.isConnected) return stopStream();
    const t0 = Date.now();
    if (!document.hidden) {
      try {
        const blob = await remote.api(`/api/screen?w=${wrap.classList.contains('zoom') ? 1920 : 1100}&q=55`, null, { blob: true });
        if (!running) return;
        const url = URL.createObjectURL(blob);
        img.onload = () => { if (lastUrl && lastUrl !== url) URL.revokeObjectURL(lastUrl); lastUrl = url; };
        img.src = url;
        if (!img.isConnected) wrap.replaceChildren(img);
      } catch (e) { running = false; start.textContent = 'Start screen'; wrap.replaceChildren(h('span', { class: 'muted' }, e.message)); return; }
    }
    timer = setTimeout(tick, Math.max(120, 350 - (Date.now() - t0)));
  };
  const start = h('button', { class: 'primary', onclick: () => {
    if (running) { stopStream(); start.textContent = 'Start screen'; wrap.replaceChildren(h('span', { class: 'muted' }, 'Screen is off')); }
    else { running = true; start.textContent = 'Stop screen'; tick(); }
  } }, 'Start screen');

  // Tap = click, double tap = double click, press and hold = right click.
  let down = null, hold = null, lastTap = 0;
  const at = e => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  const send = d => remote.input(d).catch(fail);
  wrap.addEventListener('pointerdown', e => {
    if (!img.isConnected) return;
    down = { ...at(e), cx: e.clientX, cy: e.clientY, held: false };
    hold = setTimeout(() => { if (down) { down.held = true; send({ type: 'click', button: 'right', x: down.x, y: down.y }); navigator.vibrate?.(30); } }, 600);
  });
  wrap.addEventListener('pointermove', e => { if (down && Math.hypot(e.clientX - down.cx, e.clientY - down.cy) > 12) clearTimeout(hold); });
  wrap.addEventListener('pointercancel', () => { clearTimeout(hold); down = null; });
  wrap.addEventListener('pointerup', e => {
    clearTimeout(hold);
    if (!down || down.held) { down = null; return; }
    const moved = Math.hypot(e.clientX - down.cx, e.clientY - down.cy) > 12, end = at(e);
    if (moved) { if (!wrap.classList.contains('zoom')) send({ type: 'drag', x: down.x, y: down.y, x2: end.x, y2: end.y }); }
    else if (e.button === 2) send({ type: 'click', button: 'right', ...end });
    else {
      const dbl = Date.now() - lastTap < 350; lastTap = dbl ? 0 : Date.now();
      send({ type: 'click', button: 'left', x: end.x, y: end.y });
      if (dbl) send({ type: 'click', button: 'left', x: end.x, y: end.y });
    }
    down = null;
  });
  wrap.addEventListener('contextmenu', e => e.preventDefault());
  wrap.addEventListener('wheel', e => { if (img.isConnected) { e.preventDefault(); send({ type: 'scroll', amount: e.deltaY > 0 ? -3 : 3 }); } }, { passive: false });

  const key = (label, keys) => h('button', { onclick: () => send({ type: 'key', keys }) }, label);
  const act = (label, name) => h('button', { onclick: () => {
    if ((name === 'sleep' || name === 'lock') && !confirm(`${label} your computer?`)) return;
    remote.action(name).catch(fail); } }, label);
  const typing = h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); const i = e.target.elements.t; if (i.value) send({ type: 'text', text: i.value }); i.value = ''; } },
    h('input', { name: 't', class: 'grow', placeholder: 'Type on your computer…', 'aria-label': 'Text to type', autocomplete: 'off' }), h('button', {}, 'Type'));

  const controls = h('section', { class: 'card' }, h('h2', {}, 'Remote desktop'),
    h('div', { class: 'bar' }, start,
      h('button', { onclick: e => { const z = wrap.classList.toggle('zoom'); e.target.textContent = z ? 'Fit' : 'Zoom'; } }, 'Zoom'),
      h('button', { onclick: () => send({ type: 'scroll', amount: 5 }) }, 'Scroll ↑'), h('button', { onclick: () => send({ type: 'scroll', amount: -5 }) }, 'Scroll ↓')),
    wrap, h('p', { class: 'muted' }, 'Tap to click · double tap to open · hold for right click · drag to drag (when not zoomed)'),
    typing,
    h('div', { class: 'keys' }, key('Enter', ['enter']), key('Delete', ['backspace']), key('Tab', ['tab']), key('Esc', ['esc']), key('Up', ['up']), key('Down', ['down']), key('Left', ['left']), key('Right', ['right']),
      key('Copy', ['ctrl', 'c']), key('Paste', ['ctrl', 'v']), key('Alt+Tab', ['alt', 'tab']), key('Win / Cmd', ['win'])),
    h('h3', {}, 'Media & power'),
    h('div', { class: 'keys' }, act('Vol −', 'volume_down'), act('Vol +', 'volume_up'), act('Mute', 'mute'), act('Previous', 'previous'), act('Play', 'play_pause'), act('Next', 'next'), act('Lock', 'lock'), act('Sleep', 'sleep')));

  return h('div', { class: 'page' }, h('h1', {}, 'Remote'), ...(remote.paired() ? [controls, pair] : [pair, controls]));
}
