// Key-free data from public sources that allow browser requests.
import { ENGINES } from './nlu.js';

const get = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
};
const q = encodeURIComponent;
const strip = s => (s || '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function wikipedia(topic, limit = 4) {
  const j = await get(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${q(topic)}&gsrlimit=${limit}&prop=extracts|info&exintro=1&explaintext=1&exlimit=${limit}&inprop=url`);
  return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index)
    .map(p => ({ source: 'Wikipedia', title: p.title, url: p.fullurl, snippet: (p.extract || '').slice(0, 900) }));
}
async function openalex(topic) {
  const j = await get(`https://api.openalex.org/works?search=${q(topic)}&per-page=5`);
  return j.results.filter(w => w.title).map(w => ({ source: 'Research paper', title: strip(w.title),
    url: w.primary_location?.landing_page_url || w.doi || w.id, snippet: `${w.publication_year || ''} · cited ${w.cited_by_count} times` }));
}
async function hackernews(topic) {
  const j = await get(`https://hn.algolia.com/api/v1/search?query=${q(topic)}&tags=story&hitsPerPage=5`);
  return j.hits.filter(h => h.url).map(h => ({ source: 'Hacker News', title: strip(h.title), url: h.url, snippet: `${h.points} points · ${h.created_at.slice(0, 10)}` }));
}
async function duckduckgo(topic) {
  const j = await get(`https://api.duckduckgo.com/?q=${q(topic)}&format=json&no_html=1&skip_disambig=1`);
  return j.AbstractText ? [{ source: j.AbstractSource || 'DuckDuckGo', title: j.Heading || topic, url: j.AbstractURL, snippet: j.AbstractText }] : [];
}
async function stackexchange(topic) {
  const j = await get(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${q(topic)}&site=stackoverflow&pagesize=3`);
  return j.items.map(i => ({ source: 'Stack Overflow', title: strip(i.title), url: i.link, snippet: `${i.answer_count} answers · score ${i.score}` }));
}
async function books(topic) {
  const j = await get(`https://openlibrary.org/search.json?q=${q(topic)}&limit=3&fields=key,title,author_name,first_publish_year`);
  return j.docs.map(b => ({ source: 'Book', title: b.title, url: `https://openlibrary.org${b.key}`, snippet: `${b.author_name?.[0] || ''} · ${b.first_publish_year || ''}` }));
}

const STOP = new Set('the a an and or of to in on for with is are was were be been by as at from that this it its their there which has have had not but can also more most other such than into about over between these those they them he she his her'.split(' '));
const words = s => (s.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || []).filter(w => !STOP.has(w));
/** Extractive summary, no AI: keeps the sentences that carry the most of the text's own vocabulary. */
export function summarize(text, count = 4, topic = '') {
  const sentences = [...new Set((text.replace(/\s+/g, ' ').match(/[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]+(?=\s|$)/g) || []).map(s => s.trim()))].filter(s => s.length > 40 && s.length < 420);
  const freq = new Map(); for (const w of words(sentences.join(' '))) freq.set(w, (freq.get(w) || 0) + 1);
  const want = new Set(words(topic));
  const scored = sentences.map((s, i) => { const w = words(s); return { s, i, score: w.reduce((n, x) => n + freq.get(x) + (want.has(x) ? 4 : 0), 0) / Math.pow(w.length || 1, .7) + (i === 0 ? 3 : 0) }; });
  return scored.sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => a.i - b.i).map(x => x.s);
}

export async function research(topic) {
  const parts = await Promise.allSettled([wikipedia(topic), duckduckgo(topic), openalex(topic), hackernews(topic), stackexchange(topic), books(topic)]);
  const seen = new Set();
  const results = parts.flatMap(p => p.status === 'fulfilled' ? p.value : []).filter(r => /^https?:\/\//.test(r.url) && !seen.has(r.url) && seen.add(r.url));
  return {
    results,
    failed: parts.filter(p => p.status === 'rejected').length,
    points: summarize(results.filter(r => r.snippet.length > 80).map(r => r.snippet).join(' '), 4, topic),
    links: ['google', 'news', 'scholar', 'youtube', 'reddit'].map(k => ({ name: k[0].toUpperCase() + k.slice(1), url: ENGINES[k](topic) })),
  };
}

/** Whole encyclopedia articles, not just their introductions. */
export async function fullArticles(topic, limit = 3) {
  const found = await get(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&list=search&srsearch=${q(topic)}&srlimit=${limit}`);
  const titles = (found.query?.search || []).map(x => x.title);
  const pages = await Promise.allSettled(titles.map(t => get(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1&titles=${q(t)}`)));
  return pages.flatMap((p, i) => {
    const page = p.status === 'fulfilled' && Object.values(p.value.query?.pages || {})[0];
    return page?.extract ? [{ title: titles[i], url: `https://en.wikipedia.org/wiki/${q(titles[i].replace(/ /g, '_'))}`, text: page.extract.slice(0, 16000) }] : [];
  });
}
/** Further libraries: scholarly records, medical literature, travel and textbook wikis, and code. */
export async function extraSources(topic) {
  const wiki = async (site, label) => {
    const j = await get(`https://${site}/w/api.php?action=query&format=json&origin=*&list=search&srsearch=${q(topic)}&srlimit=3`);
    return (j.query?.search || []).map(x => ({ source: label, title: x.title, url: `https://${site}/wiki/${q(x.title.replace(/ /g, '_'))}`, snippet: strip(x.snippet) }));
  };
  const crossref = async () => (await get(`https://api.crossref.org/works?query=${q(topic)}&rows=4&select=title,URL,published,abstract`)).message.items.filter(w => w.title?.[0])
    .map(w => ({ source: 'Crossref', title: strip(w.title[0]), url: w.URL, snippet: strip(w.abstract || `${w.published?.['date-parts']?.[0]?.[0] || ''}`).slice(0, 600) }));
  const pubmed = async () => {
    const ids = (await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=4&sort=relevance&term=${q(topic)}`)).esearchresult.idlist;
    if (!ids.length) return [];
    const j = (await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`)).result;
    return ids.map(id => ({ source: 'PubMed', title: j[id].title, url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`, snippet: `${j[id].fulljournalname} · ${j[id].pubdate}` }));
  };
  const github = async () => (await get(`https://api.github.com/search/repositories?q=${q(topic)}&per_page=3`)).items
    .map(x => ({ source: 'GitHub', title: x.full_name, url: x.html_url, snippet: x.description || '' }));
  const health = /health|disease|diet|sleep|medic|cancer|heart|brain|exercise|vitamin|drug|therapy|virus/i.test(topic);
  const code = /software|code|app|api|library|framework|python|javascript|algorithm|bot|ai\b/i.test(topic);
  const parts = await Promise.allSettled([crossref(), wiki('en.wikibooks.org', 'Wikibooks'), wiki('en.wikivoyage.org', 'Wikivoyage'), health ? pubmed() : [], code ? github() : []]);
  return parts.flatMap(p => p.status === 'fulfilled' ? p.value : []);
}

export async function lookup(topic) {
  const hits = await wikipedia(topic, 3);
  if (!hits.length) return null;
  return { ...hits[0], brief: hits[0].snippet.split(/(?<=[.!?])\s+(?=[A-Z])/).slice(0, 2).join(' ') };
}

/** Full text of a web page, through the Jina reader (it receives the address you ask for). */
export async function readPage(url) {
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  const res = await fetch(`https://r.jina.ai/${url}`, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`I couldn't read that page (${res.status}).`);
  const raw = await res.text();
  const title = raw.match(/^Title: (.*)$/m)?.[1] || url;
  const text = raw.split(/^Markdown Content:\s*$/m).pop().replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_>|]+/g, ' ');
  return { title, url, text: text.slice(0, 20000) };
}

async function geocode(city) {
  const [name, ...region] = city.split(/\s*,\s*/);
  const g = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${q(name)}&count=10`);
  const want = region.join(' ').toLowerCase();
  const place = g.results?.find(r => want && `${r.admin1} ${r.country} ${r.country_code}`.toLowerCase().includes(want)) || g.results?.[0];
  if (!place) throw new Error(`I couldn't find ${city}.`);
  return place;
}
export async function timeIn(city) {
  const p = await geocode(city);
  return { place: p.name, time: new Date().toLocaleTimeString([], { timeZone: p.timezone, hour: 'numeric', minute: '2-digit', weekday: 'long' }) };
}

export async function weather(city, units) {
  let place;
  if (city) place = await geocode(city);
  else {
    const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, () => no(new Error('Set your city in Settings, or allow location access.')), { timeout: 8000 }));
    place = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, name: 'your location' };
  }
  const f = await get(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto&temperature_unit=${units === 'f' ? 'fahrenheit' : 'celsius'}&wind_speed_unit=${units === 'f' ? 'mph' : 'kmh'}`);
  const sky = c => c === 0 ? 'clear' : c <= 2 ? 'partly cloudy' : c === 3 ? 'overcast' : c <= 48 ? 'foggy' : c <= 67 ? 'rainy' : c <= 77 ? 'snowy' : c <= 82 ? 'showery' : c <= 86 ? 'snow showers' : 'stormy';
  return { place: place.name, sky: sky(f.current.weather_code), temp: Math.round(f.current.temperature_2m), high: Math.round(f.daily.temperature_2m_max[0]),
    low: Math.round(f.daily.temperature_2m_min[0]), rain: f.daily.precipitation_probability_max[0] ?? 0, wind: Math.round(f.current.wind_speed_10m) };
}

export async function define(word) {
  const j = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${q(word)}`);
  return j[0].meanings.slice(0, 2).map(m => `(${m.partOfSpeech}) ${m.definitions[0].definition}`).join(' ');
}
export async function exchange(amount, from, to) {
  if (from === to) return { value: amount, date: 'today' };
  const j = await get(`https://api.frankfurter.dev/v1/latest?base=${q(from)}&symbols=${q(to)}`);
  if (!j.rates?.[to]) throw new Error(`I don't have a rate for ${from} to ${to}.`);
  return { value: amount * j.rates[to], date: j.date };
}
export async function crypto(id) {
  const j = await get(`https://api.coingecko.com/api/v3/simple/price?ids=${q(id)}&vs_currencies=usd&include_24hr_change=true`);
  if (!j[id]) throw new Error('No price came back.');
  return { price: j[id].usd, change: j[id].usd_24h_change };
}
export async function translate(text, to) {
  const j = await get(`https://api.mymemory.translated.net/get?q=${q(text.slice(0, 480))}&langpair=en|${to}`);
  if (j.responseStatus !== 200) throw new Error(j.responseDetails || 'Translation failed.');
  return j.responseData.translatedText;
}
export async function headlines(topic) {
  if (topic) return hackernews(topic);
  const j = await get('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=8');
  return j.hits.filter(h => h.url).map(h => ({ title: strip(h.title), url: h.url }));
}
