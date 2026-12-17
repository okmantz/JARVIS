// Answers factual questions with no AI: structured facts from Wikidata first, then the best sentences from Wikipedia.
import { pull } from './feeds.js';
const q = encodeURIComponent;
const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*';

// [pattern, Wikidata property, phrase]
const FACTS = [
  [/^how tall (?:is|was) (.+)$/i, ['P2048', 'P2044'], 'height'], [/^how (?:high) is (.+)$/i, ['P2044', 'P2048'], 'height'],
  [/^(?:when was|what year was) (.+?) born$/i, ['P569'], 'date of birth'], [/^how old is (.+)$/i, ['P569'], 'age'],
  [/^when did (.+?) die$/i, ['P570'], 'date of death'], [/^where was (.+?) born$/i, ['P19'], 'place of birth'],
  [/^(?:what(?:'s| is) )?(?:the )?capital (?:city )?of (.+)$/i, ['P36'], 'capital'],
  [/^(?:what(?:'s| is) )?(?:the )?population of (.+)$/i, ['P1082'], 'population'], [/^how many people (?:live in|are in) (.+)$/i, ['P1082'], 'population'],
  [/^who(?:'s| is) (?:the )?(?:current )?president of (.+)$/i, ['P35'], 'president'], [/^who(?:'s| is) (?:the )?(?:current )?(?:prime minister|chancellor|head of government) of (.+)$/i, ['P6'], 'head of government'],
  [/^who(?:'s| is) (?:the )?(?:current )?governor of (.+)$/i, ['P6'], 'governor'], [/^who(?:'s| is) (?:the )?(?:current )?mayor of (.+)$/i, ['P6'], 'mayor'],
  [/^who(?:'s| is) (?:the )?(?:current )?(?:ceo|chief executive) of (.+)$/i, ['P169'], 'chief executive'],
  [/^who (?:founded|started|created) (.+)$/i, ['P112', 'P170'], 'founder'], [/^who wrote (.+)$/i, ['P50', 'P86'], 'author'], [/^who directed (.+)$/i, ['P57'], 'director'],
  [/^who is (.+?) married to$/i, ['P26'], 'spouse'], [/^when was (.+?) (?:founded|established|created|built)$/i, ['P571'], 'founded'],
  [/^(?:what(?:'s| is) )?(?:the )?currency of (.+)$/i, ['P38'], 'currency'], [/^what (?:currency|money) does (.+?) use$/i, ['P38'], 'currency'],
  [/^what (?:language|languages) (?:is|are) spoken in (.+)$/i, ['P37'], 'official language'], [/^(?:what(?:'s| is) )?(?:the )?area of (.+)$/i, ['P2046'], 'area'],
];
export function factQuestion(text) {
  const s = text.replace(/[?.!]+$/, '').trim();
  for (const [re, props, what] of FACTS) { const m = s.match(re); if (m) return { subject: m[1].replace(/^(?:the|a|an) /i, ''), props, what }; }
  return null;
}
const current = claims => {
  const usable = (claims || []).filter(c => c.rank !== 'deprecated' && c.mainsnak?.datavalue);
  const preferred = usable.filter(c => c.rank === 'preferred');
  if (preferred.length) return preferred;
  const open = usable.filter(c => !c.qualifiers?.P582); // no end date
  return open.length ? open : usable;
};
async function labels(ids) {
  const { data } = await pull('Wikidata', `${WD}&action=wbgetentities&ids=${ids.join('|')}&props=labels&languages=en`, { ttl: 864e5 });
  return ids.map(i => data.entities[i]?.labels?.en?.value || i);
}
export async function fact({ subject, props, what }) {
  const { data: found } = await pull('Wikidata', `${WD}&action=wbsearchentities&search=${q(subject)}&language=en&limit=4`, { ttl: 864e5 });
  for (const hit of found.search || []) {
    const { data } = await pull('Wikidata', `${WD}&action=wbgetentities&ids=${hit.id}&props=claims`, { ttl: 3600000 });
    const claims = data.entities[hit.id]?.claims || {};
    const prop = props.find(p => claims[p]);
    if (!prop) continue;
    let list = current(claims[prop]);
    if (prop === 'P1082') list = [list.sort((a, b) => String(b.qualifiers?.P585?.[0]?.datavalue?.value?.time).localeCompare(String(a.qualifiers?.P585?.[0]?.datavalue?.value?.time)))[0]];
    const v = list[0].mainsnak.datavalue;
    let value, extra = '';
    if (v.type === 'wikibase-entityid') value = (await labels(list.slice(0, 4).map(c => c.mainsnak.datavalue.value.id))).join(', ');
    else if (v.type === 'time') {
      const [y, m, d] = v.value.time.slice(1).split(/[-T]/).map(Number);
      value = v.value.precision >= 11 ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) : String(y);
      if (what === 'age' && v.value.precision >= 11) {
        if (claims.P570) { value = `born ${value}; they have since died`; } else { const n = new Date(); extra = ` (${n.getFullYear() - y - (n < new Date(n.getFullYear(), m - 1, d) ? 1 : 0)} years old)`; }
      }
    } else if (v.type === 'quantity') {
      const unit = v.value.unit.split('/').pop();
      const UNIT = { Q11573: 'metres', Q174728: 'centimetres', Q3710: 'feet', Q712226: 'square kilometres', Q232291: 'square miles' };
      value = `${Number(v.value.amount).toLocaleString('en-US')}${UNIT[unit] ? ` ${UNIT[unit]}` : ''}`;
      const year = list[0].qualifiers?.P585?.[0]?.datavalue?.value?.time?.slice(1, 5); if (year) extra = ` (${year})`;
    } else value = String(v.value.text || v.value);
    return { say: `${hit.label}, ${what}: ${value}${extra}.`, source: 'Wikidata', url: `https://www.wikidata.org/wiki/${hit.id}`, hint: hit.description };
  }
  return null;
}

const STOP = new Set('what who when where why how is are was were do does did the a an of to in on for with and or it its this that can could would should tell me about please explain'.split(' '));
export const keywords = s => (s.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).filter(w => !STOP.has(w) && w.length > 1);
/** The sentences from the text that best match the question. */
export function bestSentences(text, question, n = 3) {
  const want = keywords(question);
  const all = (text.replace(/\s+/g, ' ').match(/[^.!?]+(?:\.(?=\d)[^.!?]*)*[.!?]+(?=\s|$)/g) || []).map(s => s.trim()).filter(s => s.length > 30 && s.length < 500);
  const ranked = all.map((s, i) => { const w = new Set(keywords(s)); return { s, i, score: want.reduce((t, k) => t + (w.has(k) ? 3 : [...w].some(x => x.startsWith(k.slice(0, 5)) && k.length > 4) ? 2 : 0), 0) + (i === 0 ? 2 : 0) - i * .03 }; });
  return ranked.sort((a, b) => b.score - a.score).slice(0, n).sort((a, b) => a.i - b.i).map(x => x.s);
}
export const isQuestion = s => /^(?:who|what|when|where|why|how|which|is|are|was|were|does|do|did|can|could|will|tell me|explain|describe|define)\b/i.test(s.trim()) || /\?$/.test(s.trim());

/** Returns {say, source, url} or null. */
export async function answer(question) {
  const fq = factQuestion(question);
  if (fq) { const hit = await fact(fq).catch(() => null); if (hit) return hit; }
  const search = keywords(question).join(' ') || question;
  try {
    const { data } = await pull('Wikipedia', `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${q(search)}&gsrlimit=4&prop=extracts|info&explaintext=1&exintro=1&exlimit=4&inprop=url`, { ttl: 3600000 });
    const pages = Object.values(data.query?.pages || {}).sort((a, b) => a.index - b.index).filter(p => p.extract && !/may refer to:/.test(p.extract));
    const want = keywords(question);
    const score = p => want.filter(w => p.title.toLowerCase().includes(w)).length * 3 + want.filter(w => p.extract.toLowerCase().includes(w)).length - p.index * .5;
    const top = pages.sort((a, b) => score(b) - score(a))[0];
    if (top && want.some(w => `${top.title} ${top.extract}`.toLowerCase().includes(w))) {
      let body = top.extract;
      if (/^(?:why|how)\b/i.test(question)) { // the answer to why and how is usually below the introduction
        const full = await pull('Wikipedia', `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&pageids=${top.pageid}&prop=extracts&explaintext=1`, { ttl: 3600000 }).catch(() => null);
        body = full?.data.query.pages[top.pageid]?.extract?.replace(/^=+.*=+$/gm, ' ').slice(0, 20000) || body;
      }
      return { say: bestSentences(body, question).join(' ') || top.extract.slice(0, 500), source: `Wikipedia: ${top.title}`, url: top.fullurl };
    }
  } catch { /* try the next source */ }
  try {
    const { data } = await pull('DuckDuckGo', `https://api.duckduckgo.com/?q=${q(question)}&format=json&no_html=1&skip_disambig=1`, { ttl: 3600000 });
    const text = data.Answer && typeof data.Answer === 'string' ? data.Answer : data.AbstractText || data.Definition;
    if (text) return { say: text, source: data.AbstractSource || data.DefinitionSource || 'DuckDuckGo', url: data.AbstractURL || data.DefinitionURL || `https://duckduckgo.com/?q=${q(question)}` };
  } catch { /* nothing more to try */ }
  return null;
}
