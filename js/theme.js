// Colour themes. CSS reads variables; the orb reads orbColors().
import { state } from './store.js';

export const BACKGROUNDS = {
  midnight: { label: 'Midnight', bg: '#04060d', panel: '#111a30', glow: '#3470ff' },
  obsidian: { label: 'Obsidian', bg: '#000000', panel: '#111113', glow: '#3a3a42' },
  graphite: { label: 'Graphite', bg: '#0e1013', panel: '#1d2127', glow: '#64748b' },
  navy:     { label: 'Deep navy', bg: '#050b1c', panel: '#0f1d3d', glow: '#2557c7' },
  plum:     { label: 'Plum', bg: '#0c0613', panel: '#211334', glow: '#7a35b8' },
  forest:   { label: 'Forest', bg: '#030b09', panel: '#0d211b', glow: '#12805c' },
  espresso: { label: 'Espresso', bg: '#0d0806', panel: '#241812', glow: '#9a5a2c' },
  wine:     { label: 'Bordeaux', bg: '#0f0408', panel: '#2a0f19', glow: '#9b2247' },
};
export const PATTERNS = { grid: 'Circuit grid', dots: 'Dot matrix', lines: 'Scan lines', hex: 'Honeycomb', none: 'Clean' };
export const ACCENTS = {
  arc:      { label: 'Arc', a: '#6fd6ff', b: '#9b8cff' },
  gold:     { label: 'Champagne', a: '#f0cf8e', b: '#c9965a' },
  emerald:  { label: 'Emerald', a: '#5fe3ae', b: '#38bdc8' },
  violet:   { label: 'Amethyst', a: '#c4a1ff', b: '#f08bd8' },
  ember:    { label: 'Ember', a: '#ffad6b', b: '#ff6b7a' },
  rose:     { label: 'Rose', a: '#ff9ec4', b: '#c79bff' },
  sapphire: { label: 'Sapphire', a: '#7aa7ff', b: '#5ee0ff' },
  platinum: { label: 'Platinum', a: '#e8edf6', b: '#9aa8bf' },
};
export const ORBS = { auto: { label: 'Match accent' }, ...ACCENTS };

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const lighten = (c, k) => c.map(v => Math.round(v + (255 - v) * k));
export function accentPair() {
  const t = state.settings.theme || {};
  if (t.accent === 'custom' && /^#[0-9a-f]{6}$/i.test(t.custom)) return [t.custom, '#' + lighten(rgb(t.custom), .35).map(v => v.toString(16).padStart(2, '0')).join('')];
  const x = ACCENTS[t.accent] || ACCENTS.arc; return [x.a, x.b];
}
let cache = null, cacheKey = '';
export function orbColors() {
  const t = state.settings.theme || {}, key = `${t.orb}|${t.accent}|${t.custom}`;
  if (key !== cacheKey) {
    const pair = ORBS[t.orb]?.a ? [ORBS[t.orb].a, ORBS[t.orb].b] : accentPair();
    const a = rgb(pair[0]), b = rgb(pair[1]);
    cache = { idle: [a, b], listening: [lighten(a, .3), a], thinking: [b, lighten(b, .35)], speaking: [lighten(a, .15), lighten(b, .1)] };
    cacheKey = key;
  }
  return cache;
}
export function applyTheme(doc = document) {
  const bg = BACKGROUNDS[state.settings.theme?.bg] || BACKGROUNDS.midnight, [a, b] = accentPair(), s = doc.documentElement.style;
  s.setProperty('--bg', bg.bg); s.setProperty('--panel-rgb', rgb(bg.panel).join(',')); s.setProperty('--glow-rgb', rgb(bg.glow).join(','));
  s.setProperty('--accent', a); s.setProperty('--accent-2', b); s.setProperty('--accent-rgb', rgb(a).join(',')); s.setProperty('--accent2-rgb', rgb(b).join(','));
  doc.body.dataset.pattern = state.settings.theme?.pattern || 'grid';
  doc.querySelector('meta[name=theme-color]')?.setAttribute('content', bg.bg);
}
