// Bible study from your RSTL app (Beneath the Deep). Text, cross-references and daily studies are read straight from it.
import { appUrl } from './apps.js';

const cache = new Map();
export const root = () => appUrl('rstl');
async function file(path, asModule) {
  if (cache.has(path)) return cache.get(path);
  let data;
  if (asModule) data = (await import(new URL(path, new URL(root(), location.href)).href)).default;
  else {
    const res = await fetch(new URL(path, new URL(root(), location.href)), { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('I couldn’t open your RSTL Bible data. Check that RSTL is published on GitHub Pages.');
    data = await res.json();
  }
  cache.set(path, data); return data;
}
export const meta = () => file('data/meta.json');

const ALIAS = { gen: 'genesis', ex: 'exodus', exo: 'exodus', lev: 'leviticus', num: 'numbers', deut: 'deuteronomy', josh: 'joshua', judg: 'judges', psalm: 'psalms', ps: 'psalms', prov: 'proverbs', eccl: 'ecclesiastes', song: 'song of solomon', 'song of songs': 'song of solomon', isa: 'isaiah', jer: 'jeremiah', ezek: 'ezekiel', dan: 'daniel', matt: 'matthew', mt: 'matthew', mk: 'mark', lk: 'luke', jn: 'john', rom: 'romans', gal: 'galatians', eph: 'ephesians', phil: 'philippians', col: 'colossians', heb: 'hebrews', jas: 'james', rev: 'revelation', revelations: 'revelation' };
const ORDINAL = { first: '1', second: '2', third: '3', '1st': '1', '2nd': '2', '3rd': '3', i: '1', ii: '2', iii: '3' };
export const normal = s => {
  let n = String(s).toLowerCase().replace(/\./g, ' ').replace(/^(?:the )?(?:book of |gospel of |gospel according to )/, '').trim().replace(/\s+/g, ' ');
  n = n.replace(/^(first|second|third|1st|2nd|3rd|iii|ii|i) /, (_, o) => `${ORDINAL[o]} `);
  return ALIAS[n] || n;
};
export function bookIndex(books, name) {
  const n = normal(name);
  let i = books.findIndex(b => b.n.toLowerCase() === n);
  if (i < 0 && n.length > 3) i = books.findIndex(b => b.n.toLowerCase().startsWith(n));
  return i;
}
/** "john 3 16", "John 3:16-18", "psalm 23", "first corinthians chapter 13 verse 4" -> {book, chapter, from, to} */
export function parseRef(text) {
  const s = String(text).toLowerCase().replace(/\bchapter\b/g, ' ').replace(/\s*\b(?:verses?|vs?\.)\s*/g, ':').replace(/\s+(?:through|to)\s+(?=\d)/g, '-').replace(/[?!]+$/, '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^((?:(?:1|2|3|first|second|third|1st|2nd|3rd) )?[a-z][a-z .']*?)(?: (\d{1,3})(?:(?:[: ]| : )(\d{1,3})(?:-(\d{1,3}))?)?)?$/);
  if (!m) return null;
  return { book: m[1].trim().replace(/ $/, ''), chapter: m[2] ? +m[2] : 0, from: m[3] ? +m[3] : 0, to: m[4] ? +m[4] : m[3] ? +m[3] : 0 };
}
export const VERSIONS = { bsb: 'Berean Standard Bible', kjv: 'King James Version', asv: 'American Standard Version' };
const VERSE_COUNT_APOCRYPHA = 66;

export async function passage(ref, version = 'bsb') {
  const books = await meta(), b = bookIndex(books, ref.book);
  if (b < 0) return null;
  const v = b >= VERSE_COUNT_APOCRYPHA ? 'kjv' : version;
  const chapters = await file(`data/bible/${v}/${b}.json`);
  const c = Math.min(Math.max(ref.chapter || 1, 1), chapters.length);
  const verses = chapters[c - 1];
  const from = ref.from ? Math.min(ref.from, verses.length) : 1, to = ref.to ? Math.min(Math.max(ref.to, from), verses.length) : verses.length;
  return { b, c, from, to, version: v, book: books[b].n, chapters: chapters.length,
    label: `${books[b].n} ${c}${ref.from ? `:${from}${to > from ? `-${to}` : ''}` : ''}`,
    verses: verses.slice(from - 1, to).map((text, i) => ({ n: from + i, text })) };
}
export const readLink = p => `${root()}#/read/${p.b}/${p.c}${p.from > 1 ? `?v=${p.from}` : ''}`;

/** Cross-references for one verse, strongest first. */
export async function crossRefs(p, limit = 6) {
  if (p.b >= VERSE_COUNT_APOCRYPHA) return [];
  const data = await file(`data/xrefs/${p.b}.json`), flat = data[`${p.c}.${p.from}`] || [];
  const all = [];
  for (let i = 0; i < flat.length; i += 5) all.push({ b: flat[i], c: flat[i + 1], v: flat[i + 2], extra: flat[i + 3], weight: flat[i + 4] });
  const books = await meta();
  const out = [];
  for (const x of all.sort((a, b) => b.weight - a.weight).slice(0, limit)) {
    const chapters = await file(`data/bible/${p.version}/${x.b}.json`);
    out.push({ label: `${books[x.b].n} ${x.c}:${x.v}`, text: chapters[x.c - 1]?.[x.v - 1] || '' });
  }
  return out;
}
/** Search every verse. Loads the whole translation once. */
export async function search(words, version = 'bsb', limit = 8) {
  const books = await meta();
  const want = String(words).toLowerCase().match(/[a-z']+/g) || [];
  if (!want.length) return [];
  const all = await Promise.all(books.slice(0, 66).map((_, i) => file(`data/bible/${version}/${i}.json`)));
  const phrase = want.join(' ');
  const res = want.map(w => new RegExp(`\\b${w}`, 'i'));
  const hits = [];
  all.forEach((chapters, b) => chapters.forEach((verses, c) => verses.forEach((text, v) => {
    const n = res.filter(r => r.test(text)).length;
    if (n < Math.ceil(want.length * .75)) return;
    const score = n * 10 + (text.toLowerCase().replace(/[^a-z' ]/g, '').includes(phrase) ? 50 : 0) - text.length / 500;
    hits.push({ score, label: `${books[b].n} ${c + 1}:${v + 1}`, text });
  })));
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
const studies = () => file('content/daily.js', true);
const questions = () => file('content/questions.js', true);
const plain = s => String(s || '').replace(/\*\*|\*/g, '');
function dress(s) {
  return { title: plain(s.t), kicker: plain(s.k), refs: s.ref || [], hook: plain(s.tag), comfortable: (s.c || []).map(plain), fracture: (s.f || []).map(plain),
    dig: (s.d || []).map(plain), voices: (s.v || []).map(([who, text]) => `${who}: ${plain(text)}`), pushback: (s.b || []).map(plain), questions: (s.q || []).map(plain), practice: plain(s.p) };
}
/** A full study on a passage or topic, or today's study. */
export async function study(topic = '') {
  const list = await studies();
  if (!list?.length) return null;
  if (!topic) return dress(list[Math.floor(Date.now() / 864e5) % list.length]);
  const n = topic.toLowerCase(), ref = parseRef(topic);
  const hit = list.find(s => (s.ref || []).some(r => r.toLowerCase().startsWith(n))) || (ref?.chapter && list.find(s => (s.ref || []).some(r => r.toLowerCase().startsWith(`${normal(ref.book)} ${ref.chapter}`))))
    || list.find(s => `${s.t} ${s.k} ${s.tag}`.toLowerCase().includes(n));
  return hit ? dress(hit) : null;
}
export async function bigQuestion(topic) {
  const list = await questions().catch(() => []);
  const want = String(topic).toLowerCase().match(/[a-z]{4,}/g) || [];
  let best = null, top = 0;
  for (const x of list) { const n = want.filter(w => `${x.id} ${x.q}`.toLowerCase().includes(w)).length; if (n > top) { top = n; best = x; } }
  return best && { question: plain(best.q), why: plain(best.why), positions: (best.pos || []).map(([name, argument, who]) => `${name}: ${plain(argument)} (${who})`) };
}
