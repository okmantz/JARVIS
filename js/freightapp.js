// The freight conversation, connected to the real app: Freight Signal, the extension, your settings.
import { createFreight } from './freight.js';
import * as fs from './freightsignal.js';
import * as hands from './hands.js';
import { state, save } from './store.js';
import { ui } from './core.js';

function download(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const freight = createFreight({
  fs,
  hands: { available: hands.available, call: hands.hands },
  settings: { get: () => state.settings.freight || {}, set: patch => { state.settings.freight = { ...state.settings.freight, ...patch }; save(true); } },
  download,
  clipboard: navigator.clipboard?.readText ? () => navigator.clipboard.readText() : null,
  copy: navigator.clipboard?.writeText ? text => navigator.clipboard.writeText(text) : null,
  open: url => { const w = window.open('about:blank', '_blank'); if (!w) return false; w.opener = null; w.location.replace(url); return true; },
  progress: text => ui.progress(text),
  away: () => !!globalThis.document?.hidden,
});
