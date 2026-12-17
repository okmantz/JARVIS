// Deep research without AI: several angles, many sources, the best pages read in full, then an organised report.
import { research, readPage, summarize, fullArticles, extraSources } from './research.js';
import { state } from './store.js';

export const angles = topic => [topic, `${topic} overview guide`, `${topic} how it works`, `${topic} problems risks criticism`, `${topic} cost price statistics`, `${topic} latest developments ${new Date().getFullYear()}`];

const SECTIONS = [
  ['Challenges, risks and criticism', /\b(risks?|problems?|challeng|critic|drawback|limitation|concern|danger|fail|disadvantage|controvers|downside)/i],
  ['Numbers', /(?:\$\s?\d|\d+(?:\.\d+)?\s?(?:%|percent|million|billion|trillion)|\bcosts?\b.*\d)/i],
  ['Recent developments', new RegExp(`\\b(?:${new Date().getFullYear()}|${new Date().getFullYear() - 1}|recently|announced|launched|this year)\\b`, 'i')],
  ['How it works', /\b(works? by|process|consists|uses?|made up|method|system|steps?|mechanism|involves)\b/i],
];
const words = s => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) || []);
const similar = (a, b) => { const x = words(a), y = words(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.min(x.size || 1, y.size || 1) > .7; };
const junk = /cookie|subscribe|sign ?up|newsletter|all rights reserved|javascript|privacy policy|advertis|click here|log ?in|share this/i;

/** Sorts the strongest sentences from every source into sections, each with its citation. */
export function organise(docs, topic) {
  const want = [...words(topic)];
  const picked = [];
  docs.forEach(d => {
    for (const s of summarize(d.text, d.full ? 9 : 3, topic)) {
      if (junk.test(s) || picked.some(p => similar(p.s, s))) continue;
      const w = words(s), hits = want.filter(t => w.has(t)).length;
      picked.push({ s, n: d.n, score: hits * 3 + (d.full ? 1 : 0) + (d.n <= 3 ? 2 : 0) });
    }
  });
  picked.sort((a, b) => b.score - a.score);
  const used = new Set();
  const take = (list, n) => list.filter(p => !used.has(p)).slice(0, n).map(p => { used.add(p); return p; });
  const out = [['Overview', take(picked.filter(p => p.n <= 3), 4)]];
  for (const [title, re] of SECTIONS) out.push([title, take(picked.filter(p => re.test(p.s)), 6)]);
  out.push(['More findings', take(picked, 8)]);
  return out.filter(([, list]) => list.length);
}
export function report(topic, sections, results, read) {
  return `${sections.map(([title, list]) => `## ${title}\n${list.map(p => `- ${p.s} [${p.n}]`).join('\n')}`).join('\n\n')}\n\n## How this was researched\n${results.length} sources found, ${read} read in full. Sentences are quoted from the sources by number; check anything important at the source.`;
}

export async function deepResearch(topic, progress = () => {}) {
  const results = [], seen = new Set();
  const keep = list => { for (const r of list) if (/^https?:\/\//.test(r.url) && !seen.has(r.url)) { seen.add(r.url); results.push(r); } };
  let failed = 0, links = [];
  const list = angles(topic);
  for (let i = 0; i < list.length; i += 2) {
    progress(`Searching angle ${i + 1} to ${Math.min(i + 2, list.length)} of ${list.length}…`);
    const found = await Promise.all(list.slice(i, i + 2).map(q => research(q).catch(() => null)));
    for (const f of found) if (f) { keep(f.results.slice(0, i ? 6 : 20)); failed += f.failed; if (!links.length) links = f.links; }
  }
  progress('Searching more libraries…');
  keep(await extraSources(topic).catch(() => []));
  progress('Reading encyclopedia articles…');
  const articles = await fullArticles(topic).catch(() => []);
  const docs = [];
  let read = 0;
  for (const a of articles) {
    keep([{ source: 'Wikipedia', title: a.title, url: a.url, snippet: a.text.slice(0, 900) }]);
    docs.push({ n: results.findIndex(r => r.url === a.url) + 1, text: a.text, full: true }); read++;
  }
  if (state.settings.webReader) {
    const best = results.filter(r => !/wikipedia|openalex|doi\.org|openlibrary|ncbi|youtube|reddit/.test(r.url)).slice(0, 6);
    progress(`Reading ${best.length} web pages…`);
    const pages = await Promise.allSettled(best.map(r => readPage(r.url)));
    pages.forEach((p, i) => { if (p.status === 'fulfilled' && p.value.text.length > 500) { docs.push({ n: results.indexOf(best[i]) + 1, text: p.value.text, full: true }); read++; } });
  }
  results.forEach((r, i) => { if (r.snippet?.length > 80 && !docs.some(d => d.n === i + 1)) docs.push({ n: i + 1, text: r.snippet, full: false }); });
  progress('Writing the report…');
  const sections = organise(docs, topic);
  return { results, failed, links, read, sections, summary: sections.length ? report(topic, sections, results, read) : '',
    points: sections.flatMap(([, l]) => l).slice(0, 5).map(p => p.s) };
}
