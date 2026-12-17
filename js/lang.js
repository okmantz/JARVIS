// Language teaching from your LINGUA course content, stored in data/lang so it works offline.
import { state, save } from './store.js';
import { appUrl } from './apps.js';

export const NAMES = { es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pl: 'Polish', ru: 'Russian', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ar: 'Arabic', sw: 'Swahili' };
export const TTS = { es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pl: 'pl-PL', ru: 'ru-RU', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', ar: 'ar-SA', sw: 'sw-KE' };
export const appLink = () => appUrl('lingua');
const cache = {};
export async function course(code) {
  if (cache[code]) return cache[code];
  const res = await fetch(new URL(`../data/lang/${code}.json`, import.meta.url));
  if (!res.ok) throw new Error(`I don't have the ${NAMES[code] || code} course yet. Upload the data/lang folder too.`);
  return cache[code] = await res.json();
}
export const word = w => ({ t: w[0], en: w[1], pron: w[2], ex: w[3], exEn: w[4], level: w[5], cat: w[6] });
export function progress(code) {
  const all = state.settings.lang ||= {};
  return all[code] ||= { seen: [], right: 0, asked: 0 };
}
const fold = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
/** Close enough: any of the accepted meanings, ignoring accents, articles and "to". */
export function matches(answer, expected) {
  const bare = s => fold(s).replace(/^(?:to|the|a|an) /, '');
  const a = bare(answer);
  return !!a && String(expected).split(/[\/,;]| or /).some(x => bare(x) === a) || fold(answer) === fold(expected);
}
export async function find(code, english) {
  const c = await course(code), n = fold(english);
  const w = c.words.map(word).find(w => w.en.split(/[\/,;]/).some(x => fold(x) === n));
  if (w) return { t: w.t, pron: w.pron, ex: w.ex, exEn: w.exEn };
  for (const conv of c.conversations) for (const s of conv.steps) for (const line of [s.npc, s.model]) if (line && fold(line.n) === n) return { t: line.t };
  return null;
}
export async function lesson(code, topic = '', n = 6) {
  const c = await course(code), p = progress(code);
  let pool = c.words.map(word);
  if (topic) { const t = fold(topic); const hit = pool.filter(w => fold(w.cat).includes(t) || fold(w.en).includes(t)); if (hit.length) pool = hit; }
  const fresh = pool.filter(w => !p.seen.includes(w.t));
  const words = (fresh.length >= n ? fresh : pool).slice(0, n);
  p.seen = [...new Set([...p.seen, ...words.map(w => w.t)])]; save();
  return words;
}
export async function quizSet(code, topic = '', n = 8) {
  const c = await course(code), p = progress(code);
  let pool = c.words.map(word);
  if (topic) { const t = fold(topic); const hit = pool.filter(w => fold(w.cat).includes(t)); if (hit.length >= 4) pool = hit; }
  const seen = pool.filter(w => p.seen.includes(w.t));
  const from = seen.length >= n ? seen : pool.slice(0, 80);
  return [...from].sort(() => Math.random() - .5).slice(0, n);
}
export async function conversation(code) {
  const c = await course(code), p = progress(code);
  const i = (p.talk || 0) % c.conversations.length;
  p.talk = i + 1; save();
  return c.conversations[i];
}
export async function grammar(code, topic) {
  const c = await course(code);
  if (topic) { const t = fold(topic); const hit = c.grammar.find(g => fold(`${g.title} ${g.summary}`).includes(t)); if (hit) return hit; }
  const p = progress(code), i = (p.grammar || 0) % c.grammar.length;
  p.grammar = i + 1; save();
  return c.grammar[i];
}
export function replyFits(input, step) {
  const s = fold(input);
  if (matches(input, step.model.t)) return true;
  return step.keywords?.length > 0 && step.keywords.every(group => group.some(k => s.includes(fold(k))));
}
