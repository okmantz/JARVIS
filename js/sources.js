// More things JARVIS can look up with no account and no key, plus the curated link directory.
// Each pattern is deliberately narrow. Anything it can't answer falls through to the rest of JARVIS.
import { pull } from './feeds.js';

const q = encodeURIComponent;
const get = async (source, url, ttl = 36e5) => (await pull(source, url, { ttl })).data;
const link = (name, url) => ({ name, url });
const tidy = s => String(s).replace(/[?.!]+$/, '').replace(/^(?:an? |the )/i, '').trim();

/* ---------- the link directory (data/links.json): [name, url, note, section] ---------- */
let directory = null;
export async function loadLinks(fetcher = async () => (await fetch('data/links.json')).json()) {
  return directory ||= await fetcher().then(rows => rows.map(([name, url, note, section]) => ({ name, url, note, section }))).catch(() => { directory = null; return []; });
}
const stem = w => w.replace(/(ing|ies|es|s)$/, '');
const words = s => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => w.length > 2 && !/^(?:the|and|for|with|how|what|where|can|find|get|you|your|about|some|any|site|sites|website|link|links|resource|resources|online|free|good|best|more|info|information|out|near)$/.test(w)).map(stem);
export async function findLinks(topic, limit = 6, strict = false) {
  const want = [...new Set(words(topic))];
  if (!want.length) return [];
  const rows = await loadLinks();
  return rows.map(r => {
    const name = words(r.name), rest = words(`${r.note} ${r.section}`);
    let score = 0, hit = 0;
    for (const w of want) { if (name.includes(w)) { score += 3; hit++; } else if (rest.includes(w)) { score += 1; hit++; } }
    return { ...r, score, cover: hit / want.length };
  }).filter(r => r.score && (strict ? r.cover === 1 && r.score >= 3 : r.cover >= .5)).sort((a, b) => b.cover - a.cover || b.score - a.score).slice(0, limit);
}
/** One trustworthy place to read more, attached to a library answer. */
export const linksFor = async topic => (await findLinks(topic, 1, true)).map(r => link(r.name, r.url));

const SKILLS = [
  [/^(?:where (?:can|do) i (?:find|learn(?: about)?|read(?: about)?|look up|check)|(?:find|give|show) me (?:some )?(?:links?|resources?|websites?|sites?) (?:for|about|on)|(?:links?|resources?|websites?) (?:for|about|on)|what(?:'s| is) a good (?:site|website|resource) (?:for|to)) (.+)$/i, async topic => {
    const found = await findLinks(topic);
    return found.length ? { say: `Good places for ${topic}:`, list: found.map(r => `${r.name}: ${r.note}`), links: found.map(r => link(r.name, r.url)) } : null;
  }],
  [/^(?:synonyms? (?:for|of)|another word for|what(?:'s| is) another word for|words? (?:like|similar to)) (.+)$/i, async word => {
    const d = await get('Datamuse', `https://api.datamuse.com/words?ml=${q(word)}&max=12`);
    return d.length ? { say: `Other words for ${word}: ${d.map(x => x.word).join(', ')}.`, links: [link('Datamuse', 'https://www.datamuse.com/')] } : null;
  }],
  [/^(?:(?:what |give me )?(?:words? )?(?:that )?(?:rhymes? with)|rhymes? for) (.+)$/i, async word => {
    const d = await get('Datamuse', `https://api.datamuse.com/words?rel_rhy=${q(word)}&max=20`);
    return d.length ? { say: `Rhymes with ${word}: ${d.map(x => x.word).join(', ')}.` } : { say: `I couldn’t find a clean rhyme for ${word}.` };
  }],
  [/^(?:travel guide (?:for|to)|things to do in|what (?:is there )?to do in|what should i see in) (.+)$/i, async name => {
    const title = name.replace(/\b\w/g, c => c.toUpperCase());
    const d = await get('Wikivoyage', `https://en.wikivoyage.org/api/rest_v1/page/summary/${q(title.replace(/ /g, '_'))}`, 864e5).catch(() => null);
    return d?.extract ? { say: d.extract, links: [link(`Full guide to ${d.title}`, d.content_urls?.desktop?.page || `https://en.wikivoyage.org/wiki/${q(title)}`)] } : null;
  }],
  [/^(?:decode|look ?up|check) (?:the |this )?vin(?: number)? ([a-hj-npr-z0-9]{17})$/i, async vin => {
    const r = (await get('NHTSA', `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${q(vin)}?format=json`, 864e5)).Results?.[0];
    if (!r?.Make) return { say: 'NHTSA couldn’t decode that VIN. Check the 17 characters.' };
    return { say: `${r.ModelYear} ${r.Make} ${r.Model}${r.Trim ? ` ${r.Trim}` : ''}.`, list: [['Body', r.BodyClass], ['Engine', [r.DisplacementL && `${(+r.DisplacementL).toFixed(1)}L`, r.EngineCylinders && `${r.EngineCylinders} cylinders`, r.FuelTypePrimary].filter(Boolean).join(', ')], ['Drive', r.DriveType], ['Built in', r.PlantCountry]].filter(x => x[1]).map(x => `${x[0]}: ${x[1]}`), links: [link('Check open recalls', `https://www.nhtsa.gov/recalls?vin=${q(vin)}`)] };
  }],
  [/^(?:are there )?(?:any )?(?:safety )?recalls? (?:for|on) (?:a |an |my )?((?:19|20)\d\d) ([a-z-]+) ([a-z0-9 -]+)$/i, async (year, make, model) => {
    const d = await get('NHTSA recalls', `https://api.nhtsa.gov/recalls/recallsByVehicle?make=${q(make)}&model=${q(model)}&modelYear=${year}`);
    const r = d.results || [];
    return { say: r.length ? `${r.length} recall${r.length > 1 ? 's' : ''} on file for the ${year} ${make} ${model}. Check your VIN to see which apply to your car.` : `NHTSA lists no recalls for a ${year} ${make} ${model} under that spelling.`, list: r.slice(0, 5).map(x => `${x.Component}: ${String(x.Summary).slice(0, 180)}`), links: [link('Check by VIN', 'https://www.nhtsa.gov/recalls')] };
  }],
  [/^(?:(?:how many )?calories (?:are )?(?:in|for)|nutrition (?:facts )?(?:for|of|in)) (?:an? )?(.+)$/i, async food => {
    const d = await get('Open Food Facts', `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q(food)}&search_simple=1&action=process&json=1&page_size=10&fields=product_name,brands,nutriments`, 864e5);
    const p = (d.products || []).find(x => x.product_name && x.nutriments?.['energy-kcal_100g'] != null);
    if (!p) return null;
    const n = p.nutriments, g = k => n[k] != null ? Math.round(n[k] * 10) / 10 : '?';
    return { say: `${p.product_name}${p.brands ? ` (${p.brands.split(',')[0]})` : ''}: about ${Math.round(n['energy-kcal_100g'])} calories per 100 g, with ${g('proteins_100g')} g protein, ${g('carbohydrates_100g')} g carbs and ${g('fat_100g')} g fat. It’s the closest packaged product, so check your own label.`, links: [link('Open Food Facts', `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q(food)}&search_simple=1&action=process`)] };
  }],
  [/^(?:what(?:'s| is) (?:the )?)?(?:zip|zip code|postal code) (\d{5})$|^where is zip(?: code)? (\d{5})$/i, async (a, b) => {
    const d = await get('Zippopotam', `https://api.zippopotam.us/us/${a || b}`, 864e5).catch(() => null);
    const p = d?.places?.[0];
    return p ? { say: `${a || b} is ${p['place name']}, ${p['state abbreviation']}.`, links: [link('Map', `https://www.google.com/maps/search/?api=1&query=${a || b}`)] } : null;
  }],
  [/^(?:tell me about the (?:tv )?show|when (?:is|does) the next episode of) (.+?)(?: (?:come out|air))?$/i, async name => {
    const s = await get('TVMaze', `https://api.tvmaze.com/singlesearch/shows?q=${q(name)}&embed=nextepisode`).catch(() => null);
    if (!s) return null;
    const next = s._embedded?.nextepisode;
    return { say: next ? `The next episode of ${s.name} is “${next.name}” on ${new Date(next.airstamp).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}.` : `${s.name} (${String(s.premiered).slice(0, 4)}), ${s.status.toLowerCase()}. ${String(s.summary || '').replace(/<[^>]+>/g, '').split('. ').slice(0, 2).join('. ')}.`, links: [link('TVMaze', s.url)] };
  }],
  [/^(?:ask me (?:a )?trivia(?: question)?|trivia(?: question)?|give me (?:a )?trivia(?: question)?)$/i, async () => {
    const r = (await pull('Open Trivia DB', 'https://opentdb.com/api.php?amount=1&type=multiple&encode=url3986', { ttl: 0, force: true })).data.results?.[0];
    if (!r) return null;
    const d = decodeURIComponent, options = [r.correct_answer, ...r.incorrect_answers].map(d).sort();
    return { say: d(r.question), list: options, links: [{ name: 'Show the answer', say: `The answer is ${d(r.correct_answer)}.` }] };
  }],
  [/^(?:find )?(?:a )?free (?:e-?)?books? (?:by|about|called|on) (.+)$/i, async topic => {
    const d = await get('Gutendex', `https://gutendex.com/books/?search=${q(topic)}`);
    const b = (d.results || []).slice(0, 6);
    return b.length ? { say: `Free public-domain books for ${topic}:`, list: b.map(x => `${x.title}, ${x.authors.map(a => a.name).join(' and ')}`), links: b.slice(0, 3).map(x => link(x.title.slice(0, 40), `https://www.gutenberg.org/ebooks/${x.id}`)) } : null;
  }],
];

export async function lookUp(text) {
  const s = String(text || '').trim().replace(/[?.!]+$/, '');
  for (const [pattern, run] of SKILLS) {
    const m = s.match(pattern);
    if (!m) continue;
    try { return await run(...m.slice(1).map(x => x === undefined ? x : tidy(x))); }
    catch (e) { return { say: e.message }; }
  }
  return null;
}
