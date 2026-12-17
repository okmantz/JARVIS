// The panel that turns on the model that runs on this device: pick a size, one tap, watch it download.
import { h } from './util.js';
import { state, save } from './store.js';
import * as local from './local-llm.js';

export function builtinAI({ refresh, checkAI, compact = false }) {
  if (!local.supported()) return h('p', { class: 'muted' }, 'Built-in AI needs WebGPU: a recent Chrome or Edge, or Safari 26 or newer. Everything else here works without it.');
  const s = state.settings;
  let pick = s.models.local || local.suggested();
  const bar = h('progress', { max: 1, value: 0, hidden: true });
  const note = h('p', { class: 'muted', role: 'status' });
  const button = h('button', { class: 'primary', onclick: async () => {
    s.models.local = pick; save(true);
    try { await local.load(pick); await checkAI(); refresh(); } catch { /* the message is shown below */ }
  } }, local.ready() ? 'Start or switch model' : `Turn on built-in AI (${local.MODELS[pick].size})`);
  const select = h('select', { 'aria-label': 'Model size', onchange: e => { pick = e.target.value; button.textContent = `Turn on built-in AI (${local.MODELS[pick].size})`; } },
    Object.entries(local.MODELS).map(([id, m]) => h('option', { value: id, selected: id === pick }, `${m.name}: ${m.blurb} (${m.size})`)));
  const show = p => {
    bar.hidden = !p.busy; bar.value = p.fraction; button.disabled = select.disabled = p.busy;
    note.textContent = p.error ? `Couldn’t start it: ${p.error}` : p.busy ? p.text : local.ready() ? 'Downloaded. It works offline, and answers when your other AI can’t be reached.' : 'One download over Wi-Fi. No account, no key, nothing you say leaves this device.';
  };
  show(local.progress);
  const stop = local.watch(p => { if (!bar.isConnected) return stop(); show(p); });
  return h('div', { class: 'builtin-ai' }, select, button, bar, note,
    compact || !local.ready() ? null : h('label', { class: 'switch' }, h('span', {}, 'Think step by step on harder questions'), h('input', { type: 'checkbox', role: 'switch', checked: s.think !== false, onchange: e => { s.think = e.target.checked; save(true); } })));
}
