// Key-free research from public sources that allow browser requests.
import { ENGINES } from './nlu.js';

const get = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
};
const q = encodeURIComponent;
const strip = s => (s || '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&');

async function wikipedia(topic) {
  const j = await get(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${q(topic)}&gsrlimit=4&prop=extracts|info&exintro=1&explaintext=1&exlimit=4&inprop=url`);
  return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index)
    .map(p => ({ source: 'Wikipedia', title: p.title, url: p.fullurl, snippet: (p.extract || '').slice(0, 700) }));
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

export async function research(topic) {
  const parts = await Promise.allSettled([wikipedia(topic), openalex(topic), hackernews(topic)]);
  return {
    results: parts.flatMap(p => p.status === 'fulfilled' ? p.value : []).filter(r => /^https?:\/\//.test(r.url)),
    failed: parts.filter(p => p.status === 'rejected').length,
    links: ['google', 'news', 'scholar', 'youtube', 'reddit'].map(k => ({ name: k[0].toUpperCase() + k.slice(1), url: ENGINES[k](topic) })),
  };
}

export async function weather(city, units) {
  let place;
  if (city) {
    const [name, ...region] = city.split(/\s*,\s*/);
    const g = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${q(name)}&count=10`);
    const want = region.join(' ').toLowerCase();
    place = g.results?.find(r => want && `${r.admin1} ${r.country} ${r.country_code}`.toLowerCase().includes(want)) || g.results?.[0];
    if (!place) throw new Error(`I couldn't find ${city}.`);
  } else {
    const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, () => no(new Error('Set your city in Settings, or allow location access.')), { timeout: 8000 }));
    place = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, name: 'your location' };
  }
  const f = await get(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto&temperature_unit=${units === 'f' ? 'fahrenheit' : 'celsius'}&wind_speed_unit=${units === 'f' ? 'mph' : 'kmh'}`);
  const c = f.current.weather_code;
  const sky = c === 0 ? 'clear' : c <= 2 ? 'partly cloudy' : c === 3 ? 'overcast' : c <= 48 ? 'foggy' : c <= 67 ? 'rainy' : c <= 77 ? 'snowy' : c <= 82 ? 'showery' : c <= 86 ? 'snow showers' : 'stormy';
  return { place: place.name, sky, temp: Math.round(f.current.temperature_2m), high: Math.round(f.daily.temperature_2m_max[0]),
    low: Math.round(f.daily.temperature_2m_min[0]), rain: f.daily.precipitation_probability_max[0] ?? 0, wind: Math.round(f.current.wind_speed_10m) };
}

export async function define(word) {
  const j = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${q(word)}`);
  return j[0].meanings.slice(0, 2).map(m => `(${m.partOfSpeech}) ${m.definitions[0].definition}`).join(' ');
}
