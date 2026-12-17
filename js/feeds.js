// Live data for JARVIS. Every answer carries its source and the time it was fetched.
// Order of preference: the source itself, then your computer (if paired) as a relay for sources that block browsers.
import { state, getSecret } from './store.js';
import * as remote from './remote.js';

const q = encodeURIComponent;
const cache = new Map();
export const health = {}; // source name -> {ok, at, error}
const note = (name, ok, error = '') => { health[name] = { ok, at: Date.now(), error }; };

/** GET with a time limit, a cache, and the companion as a fallback relay. Returns {data, at}. */
export async function pull(source, url, { ttl = 5 * 60000, text = false, relay = true, force = false, timeout = 10000 } = {}) {
  const hit = cache.get(url);
  if (!force && hit && Date.now() - hit.at < ttl) return hit;
  const read = async res => { if (!res.ok) throw new Error(`${source} answered ${res.status}`); return text ? res.text() : res.json(); };
  let data;
  try {
    data = await read(await fetch(url, { signal: AbortSignal.timeout(timeout), cache: 'no-store' }));
  } catch (e) {
    try {
      if (!relay || !remote.paired()) throw e;
      const j = await remote.api(`/api/relay?url=${q(url)}`, null, { timeout: 20000 });
      data = text ? j.body : JSON.parse(j.body);
    } catch {
      note(source, false, e.message);
      if (hit) return { ...hit, stale: true };
      throw new Error(`I couldn't reach ${source}.`);
    }
  }
  const out = { data, at: Date.now() };
  cache.set(url, out); note(source, true);
  if (cache.size > 120) cache.delete(cache.keys().next().value);
  return out;
}
export const stamp = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const ymd = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return d; };

/* ---------- your own always-on feed (built by the GitHub Action in this repo) ---------- */
export function liveRepo() {
  if (state.settings.liveRepo) return state.settings.liveRepo;
  const host = globalThis.location?.hostname || '';
  if (host.endsWith('.github.io')) return `${host.split('.')[0]}/${location.pathname.split('/').filter(Boolean)[0] || 'JARVIS'}`;
  return 'okmantz/JARVIS';
}
export async function liveFile(force) {
  try {
    const r = await pull('Your live feed', `https://raw.githubusercontent.com/${liveRepo()}/live-data/live.json`, { ttl: 5 * 60000, relay: false, force });
    return r.data;
  } catch { return null; }
}

/* ---------- weather (Open-Meteo, plus US National Weather Service warnings) ---------- */
const SKY = c => c === 0 ? 'clear' : c <= 2 ? 'partly cloudy' : c === 3 ? 'overcast' : c <= 48 ? 'foggy' : c <= 57 ? 'drizzle' : c <= 67 ? 'rain' : c <= 77 ? 'snow' : c <= 82 ? 'showers' : c <= 86 ? 'snow showers' : 'thunderstorms';
export async function place(city) {
  city = city || state.settings.city;
  if (!city) {
    const pos = await new Promise((ok, no) => globalThis.navigator?.geolocation ? navigator.geolocation.getCurrentPosition(ok, () => no(new Error('Set your city in Settings, or allow location access.')), { timeout: 8000 }) : no(new Error('Set your city in Settings.')));
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, name: 'your location', us: true };
  }
  const [name, ...region] = city.split(/\s*,\s*/);
  const { data } = await pull('Open-Meteo places', `https://geocoding-api.open-meteo.com/v1/search?name=${q(name)}&count=10`, { ttl: 864e5 });
  const want = region.join(' ').toLowerCase();
  const p = data.results?.find(r => want && `${r.admin1} ${r.country} ${r.country_code}`.toLowerCase().includes(want)) || data.results?.[0];
  if (!p) throw new Error(`I couldn't find ${city}.`);
  return { ...p, us: p.country_code === 'US' };
}
export async function forecast(city, force) {
  const p = await place(city), f = state.settings.units === 'f';
  const { data, at } = await pull('Open-Meteo', `https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_speed_10m_max,sunrise,sunset,uv_index_max&forecast_days=10&timezone=auto&temperature_unit=${f ? 'fahrenheit' : 'celsius'}&wind_speed_unit=${f ? 'mph' : 'kmh'}&precipitation_unit=${f ? 'inch' : 'mm'}`, { ttl: 10 * 60000, force });
  const d = data.daily, round = Math.round;
  const days = d.time.map((date, i) => ({ date, sky: SKY(d.weather_code[i]), high: round(d.temperature_2m_max[i]), low: round(d.temperature_2m_min[i]),
    rain: d.precipitation_probability_max[i] ?? 0, amount: d.precipitation_sum[i] ?? 0, snow: d.snowfall_sum[i] ?? 0, wind: round(d.wind_speed_10m_max[i]), sunrise: d.sunrise[i], sunset: d.sunset[i], uv: d.uv_index_max[i] }));
  const now = data.current;
  const from = data.hourly.time.findIndex(t => t >= now.time.slice(0, 13));
  const hours = data.hourly.time.slice(Math.max(0, from), Math.max(0, from) + 36).map((t, i) => { const k = Math.max(0, from) + i; return { time: t, temp: round(data.hourly.temperature_2m[k]), rain: data.hourly.precipitation_probability[k] ?? 0, sky: SKY(data.hourly.weather_code[k]) }; });
  return { place: p.name, us: p.us, lat: p.latitude, lon: p.longitude, at, days, hours, now: { temp: round(now.temperature_2m), feels: round(now.apparent_temperature), sky: SKY(now.weather_code), wind: round(now.wind_speed_10m), humidity: now.relative_humidity_2m } };
}
export async function warnings(city) {
  const p = await place(city);
  if (!p.us) return [];
  const { data } = await pull('National Weather Service', `https://api.weather.gov/alerts/active?point=${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`, { ttl: 5 * 60000 });
  return (data.features || []).map(f => ({ id: f.properties.id, event: f.properties.event, headline: f.properties.headline, severity: f.properties.severity, ends: f.properties.ends || f.properties.expires }));
}

/* ---------- sports (ESPN's public scoreboard) ---------- */
export const LEAGUES = {
  nba: ['basketball/nba', 'NBA'], wnba: ['basketball/wnba', 'WNBA'], ncaab: ['basketball/mens-college-basketball', 'College basketball', '&groups=50&limit=200'], ncaaw: ['basketball/womens-college-basketball', 'Women’s college basketball', '&groups=50&limit=200'],
  nfl: ['football/nfl', 'NFL'], ncaaf: ['football/college-football', 'College football', '&groups=80&limit=200'], mlb: ['baseball/mlb', 'MLB'], nhl: ['hockey/nhl', 'NHL'],
  epl: ['soccer/eng.1', 'Premier League'], mls: ['soccer/usa.1', 'MLS'], laliga: ['soccer/esp.1', 'La Liga'], ucl: ['soccer/uefa.champions', 'Champions League'], bundesliga: ['soccer/ger.1', 'Bundesliga'], ligamx: ['soccer/mex.1', 'Liga MX'],
};
function game(e, league) {
  const c = e.competitions?.[0] || {}, side = h => c.competitors?.find(x => x.homeAway === h) || {};
  const team = x => ({ name: x.team?.displayName || x.athlete?.displayName || '?', short: x.team?.shortDisplayName || x.team?.name || '', abbr: x.team?.abbreviation || '', score: x.score ?? '', record: x.records?.[0]?.summary || '', logo: x.team?.logo || '', winner: !!x.winner });
  const type = e.status?.type || c.status?.type || {};
  return { id: e.id, league, start: Date.parse(e.date), state: type.state || 'pre', detail: type.shortDetail || '', completed: !!type.completed,
    away: team(side('away')), home: team(side('home')), tv: (c.broadcasts || []).flatMap(b => b.names || []).join(', ') || c.broadcast || '' };
}
export async function scores(league, date = new Date(), { to, force } = {}) {
  const L = LEAGUES[league]; if (!L) throw new Error('I don’t follow that league.');
  const range = to ? `${ymd(date)}-${ymd(to)}` : ymd(date);
  const { data, at } = await pull(`ESPN ${L[1]}`, `https://site.api.espn.com/apis/site/v2/sports/${L[0]}/scoreboard?dates=${range}${L[2] || ''}`, { ttl: 45000, force });
  return { league, label: L[1], at, games: (data.events || []).map(e => game(e, league)).sort((a, b) => a.start - b.start) };
}
export async function standings(league) {
  const L = LEAGUES[league]; if (!L) throw new Error('I don’t follow that league.');
  const { data, at } = await pull(`ESPN ${L[1]} standings`, `https://site.api.espn.com/apis/v2/sports/${L[0]}/standings`, { ttl: 30 * 60000 });
  const groups = (data.children || [data]).map(g => ({ name: g.name || L[1], rows: (g.standings?.entries || []).map(x => {
    const stat = n => x.stats?.find(s => s.name === n)?.displayValue;
    return { team: x.team?.displayName, wins: stat('wins'), losses: stat('losses'), ties: stat('ties'), points: stat('points'), seed: +stat('playoffSeed') || +stat('rank') || 0 };
  }).sort((a, b) => (a.seed || 99) - (b.seed || 99) || b.wins - a.wins) })).filter(g => g.rows.length);
  return { label: L[1], at, groups };
}

/* ---------- news ---------- */
export const NEWS = {
  top: ['Top stories', 'breaking news'], world: ['World', 'international'], us: ['United States', 'united states'], politics: ['Politics', 'congress OR election OR "white house"'],
  business: ['Business', 'business economy'], tech: ['Technology', 'technology'], science: ['Science', 'science research'], health: ['Health', 'health'],
  sports: ['Sports', 'sports'], freight: ['Freight and logistics', 'trucking OR freight OR "supply chain"'], crypto: ['Crypto', 'bitcoin OR cryptocurrency'], markets: ['Markets', '"stock market" OR futures'],
};
const gdeltDate = s => Date.parse(String(s).replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
let lastGdelt = 0;
async function gdelt(query) {
  const wait = lastGdelt + 5200 - Date.now(); // GDELT asks for one request every five seconds
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastGdelt = Date.now();
  const { data, at } = await pull('GDELT news', `https://api.gdeltproject.org/api/v2/doc/doc?query=${q(`${query} sourcelang:english`)}&mode=artlist&format=json&maxrecords=20&sort=datedesc&timespan=3d`, { ttl: 10 * 60000 });
  const seen = new Set();
  return { at, items: (data.articles || []).filter(a => { const k = a.title.toLowerCase().slice(0, 50); return !seen.has(k) && seen.add(k); }).map(a => ({ title: a.title, url: a.url, source: a.domain, published: gdeltDate(a.seendate) })) };
}
/** topic: a category key or any words. Returns {label, items, at, via}. */
export async function news(topic = 'top', force) {
  const key = NEWS[topic] ? topic : '';
  const label = key ? NEWS[key][0] : topic;
  if (key) {
    const live = await liveFile(force);
    const items = live?.news?.[key];
    if (items?.length && Date.now() - Date.parse(live.generated) < 6 * 3600000) return { label, items, at: Date.parse(live.generated), via: 'your live feed' };
  }
  if (remote.paired()) {
    try {
      const j = await remote.api(`/api/feed?${key ? `category=${key}` : `query=${q(topic)}`}`, null, { timeout: 20000 });
      if (j.items?.length) return { label, items: j.items, at: Date.now(), via: 'your computer' };
    } catch { /* older companion, or offline */ }
  }
  try { const g = await gdelt(key ? NEWS[key][1] : `"${topic.replace(/"/g, '')}"`); if (g.items.length) return { label, ...g, via: 'GDELT' }; } catch { /* rate limited or blocked */ }
  const hn = await pull('Hacker News', key && key !== 'tech' ? `https://hn.algolia.com/api/v1/search_by_date?query=${q(label)}&tags=story&hitsPerPage=12` : key ? 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=12' : `https://hn.algolia.com/api/v1/search_by_date?query=${q(topic)}&tags=story&hitsPerPage=12`);
  return { label, at: hn.at, via: 'Hacker News (tech sources only)', items: hn.data.hits.filter(h => h.url).map(h => ({ title: h.title, url: h.url, source: 'Hacker News', published: Date.parse(h.created_at) })) };
}

/* ---------- markets and economy ---------- */
export async function cryptoPrices(ids = ['bitcoin', 'ethereum', 'solana']) {
  const { data, at } = await pull('CoinGecko', `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true`, { ttl: 60000 });
  return { at, rows: ids.filter(i => data[i]).map(id => ({ id, price: data[id].usd, change: data[id].usd_24h_change })) };
}
export async function quote(symbol) {
  symbol = symbol.toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
  const key = getSecret('finnhub');
  if (key) {
    const { data, at } = await pull('Finnhub', `https://finnhub.io/api/v1/quote?symbol=${q(symbol)}&token=${q(key)}`, { ttl: 30000, relay: false });
    if (data.c) return { symbol, price: data.c, change: data.dp, at, source: 'Finnhub' };
  }
  if (remote.paired()) {
    const j = await remote.api(`/api/quote?symbol=${q(symbol)}`, null, { timeout: 20000 });
    return { symbol, price: j.price, change: j.change, at: Date.now(), source: 'Yahoo Finance via your computer' };
  }
  throw new Error('Stock quotes need either a free Finnhub key (Connect → Finnhub) or your paired computer.');
}
/** Official US series. Fresh monthly or daily values come from your live feed; otherwise the World Bank's annual figures. */
export async function economy(force) {
  const live = await liveFile(force);
  if (live?.econ?.length) return { at: Date.parse(live.generated), via: 'FRED (your live feed)', rows: live.econ, markets: live.markets || [] };
  const series = [['inflation', 'FP.CPI.TOTL.ZG', 'Inflation, yearly', '%'], ['unemployment', 'SL.UEM.TOTL.ZS', 'Unemployment rate', '%'], ['gdp', 'NY.GDP.MKTP.KD.ZG', 'Real GDP growth', '%']];
  const rows = (await Promise.all(series.map(async ([id, code, label, unit]) => {
    try {
      const { data } = await pull('World Bank', `https://api.worldbank.org/v2/country/US/indicator/${code}?format=json&per_page=4&mrv=4`, { ttl: 864e5 });
      const x = data[1].find(v => v.value != null);
      return { id, label: `${label} (annual)`, value: Math.round(x.value * 10) / 10, unit, date: x.date };
    } catch { return null; }
  }))).filter(Boolean);
  if (!rows.length) throw new Error('I couldn’t reach the economic sources.');
  return { at: Date.now(), via: 'World Bank (annual figures; turn on the live feed for monthly ones)', rows, markets: [] };
}
export async function nationalDebt() {
  const { data } = await pull('US Treasury', 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=1', { ttl: 3600000 });
  return { amount: +data.data[0].tot_pub_debt_out_amt, date: data.data[0].record_date };
}

/* ---------- government, earth, calendar ---------- */
export async function federalRegister(term = '', { presidential } = {}) {
  const { data, at } = await pull('Federal Register', `https://www.federalregister.gov/api/v1/documents.json?per_page=10&order=newest${presidential ? '&conditions[type][]=PRESDOCU' : ''}${term ? `&conditions[term]=${q(term)}` : ''}`, { ttl: 30 * 60000 });
  return { at, items: (data.results || []).map(r => ({ title: r.title, url: r.html_url, date: r.publication_date, type: r.type })) };
}
export async function quakes() {
  const { data, at } = await pull('USGS', 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson', { ttl: 10 * 60000 });
  return { at, items: data.features.slice(0, 8).map(f => ({ title: `M${f.properties.mag.toFixed(1)} ${f.properties.place}`, time: f.properties.time, url: f.properties.url })) };
}
export async function holidays(country = 'US') {
  const { data } = await pull('Nager.Date', `https://date.nager.at/api/v3/NextPublicHolidays/${country}`, { ttl: 864e5 });
  return data.slice(0, 6).map(h => ({ name: h.localName, date: h.date }));
}
export async function onThisDay(d = new Date()) {
  const { data } = await pull('Wikipedia on this day', `https://en.wikipedia.org/api/rest_v1/feed/onthisday/selected/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`, { ttl: 864e5 });
  return (data.selected || []).slice(0, 6).map(e => `${e.year}: ${e.text}`);
}
export async function airQuality(city) {
  const p = await place(city);
  const { data, at } = await pull('Open-Meteo air quality', `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.latitude}&longitude=${p.longitude}&current=us_aqi,pm2_5`, { ttl: 15 * 60000 });
  const n = Math.round(data.current.us_aqi);
  return { place: p.name, at, aqi: n, level: n <= 50 ? 'good' : n <= 100 ? 'moderate' : n <= 150 ? 'unhealthy for sensitive groups' : n <= 200 ? 'unhealthy' : 'very unhealthy' };
}
export async function launches() {
  const { data, at } = await pull('Launch Library', 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=5&mode=list', { ttl: 3600000 });
  return { at, items: data.results.map(r => ({ name: r.name, when: Date.parse(r.net) })) };
}

/** What feeds JARVIS, for the Live screen. */
export const SOURCES = [
  ['Weather', 'Open-Meteo, US National Weather Service warnings, air quality'], ['Sports', 'ESPN scoreboards and standings, 14 leagues'],
  ['News', 'Your live feed (BBC, NPR, FreightWaves and more), your computer, GDELT, Hacker News'], ['Markets', 'CoinGecko, Frankfurter (currency), Finnhub or your computer (stocks)'],
  ['Economy', 'FRED through your live feed, World Bank, US Treasury'], ['Government', 'Federal Register, Wikidata officeholders'],
  ['Knowledge', 'Wikipedia, Wikidata, DuckDuckGo, OpenAlex, Open Library, Stack Overflow'], ['World', 'USGS earthquakes, Nager.Date holidays, Launch Library, On this day'],
];
