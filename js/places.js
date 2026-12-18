// The zip map as Jarvis's knowledge: every US zip code with its city, state, county, time zone and position (data/places/zips.txt).
// It does three jobs: spell a place the way Freight Signal expects it, work out which city and state a mumbled name means
// (even remote ones like "Pahrump Nevada"), and answer questions about a place ("what zip is Aiken", "how far is Reno from Madera").
// Pure functions once the data is loaded: no AI, no network apart from reading the one data file.
import { soundKey, similarity, letters } from './phonetic.js';
import { STATES, STATE_LIST, titleCase } from './states.js';

let ready = null;
let Z = new Map();          // zip -> { zip, city, st, lat, lng, pop, county, tz }
let C = new Map();          // "aiken|SC" -> { name, st, lat, lng, pop, zips, county, tz }
let BY_NAME = new Map();    // "aiken" -> [city entries, biggest first]
let BY_STATE = new Map();   // "SC" -> [city entries]
let BY_SOUND = new Map();   // soundKey("aiken") -> [city entries]
let TZ = [];

const SHORT_TZ = { 'America/New_York': 'Eastern', 'America/Detroit': 'Eastern', 'America/Chicago': 'Central', 'America/Denver': 'Mountain', 'America/Boise': 'Mountain', 'America/Phoenix': 'Mountain (no daylight saving)', 'America/Los_Angeles': 'Pacific', 'America/Anchorage': 'Alaska', 'Pacific/Honolulu': 'Hawaii' };
export const tzName = id => SHORT_TZ[id] || (/Indiana|Kentucky/.test(id) ? (/Tell_City|Knox|Winamac|Vevay/.test(id) ? 'Central' : 'Eastern') : /North_Dakota/.test(id) ? 'Central' : id.replace(/^.*\//, '').replace(/_/g, ' '));

/** Reads the data file text: "#tz=..." then "zip|city|ST|lat|lng|population|county|tzIndex" lines. */
export function setPlaces(text) {
  Z = new Map(); C = new Map(); BY_NAME = new Map(); BY_STATE = new Map(); BY_SOUND = new Map(); TZ = [];
  for (const line of String(text || '').split('\n')) {
    if (!line) continue;
    if (line.startsWith('#tz=')) { TZ = line.slice(4).split(','); continue; }
    const [zip, city, st, lat, lng, pop, county, tz] = line.split('|');
    if (!zip || !city || !st) continue;
    const z = { zip, city, st, lat: +lat, lng: +lng, pop: +pop || 0, county: county || '', tz: TZ[+tz] || '' };
    Z.set(zip, z);
    const key = `${city.toLowerCase()}|${st}`;
    let c = C.get(key);
    if (!c) C.set(key, c = { name: city, st, lat: 0, lng: 0, pop: 0, zips: [], county: z.county, tz: z.tz, _w: 0 });
    // the position of the city is the average of its zips, weighted by how many people live there
    const w = Math.max(1, z.pop); c.lat += z.lat * w; c.lng += z.lng * w; c._w += w; c.pop += z.pop; c.zips.push(zip);
  }
  for (const c of C.values()) {
    c.lat = +(c.lat / c._w).toFixed(4); c.lng = +(c.lng / c._w).toFixed(4); delete c._w;
    const low = c.name.toLowerCase();
    (BY_NAME.get(low) || BY_NAME.set(low, []).get(low)).push(c);
    (BY_STATE.get(c.st) || BY_STATE.set(c.st, []).get(c.st)).push(c);
    const k = soundKey(low);
    (BY_SOUND.get(k) || BY_SOUND.set(k, []).get(k)).push(c);
  }
  for (const list of [...BY_NAME.values(), ...BY_SOUND.values()]) list.sort((a, b) => b.pop - a.pop);
  return C.size;
}

/** Loads the data once. In the browser it reads data/places/zips.txt next to this app; pass a loader in tests. */
export function loadPlaces(load = null) {
  if (ready) return ready;
  ready = (async () => {
    try {
      const text = load ? await load() : await (await fetch(new URL('../data/places/zips.txt', import.meta.url))).text();
      return setPlaces(text);
    } catch { ready = null; return 0; }
  })();
  return ready;
}
export const placesLoaded = () => C.size > 0;

/* ---------- lookups ---------- */
const norm = s => String(s || '').toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bst\.(?=\s|$)/g, 'st').replace(/\bmount\b/g, 'mt').replace(/\bfort\b/g, 'ft').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const asKey = name => norm(name).replace(/ /g, '');
const normCity = c => ({ ...c, _n: norm(c.name), _k: asKey(c.name) });
let SEARCH = null; // st -> normalized entries, built on first fuzzy search
const searchList = st => {
  if (!SEARCH) SEARCH = new Map();
  if (!SEARCH.has(st)) SEARCH.set(st, (BY_STATE.get(st) || []).map(c => ({ c, k: asKey(c.name), sk: soundKey(asKey(c.name)) })));
  return SEARCH.get(st);
};
export const resetSearch = () => { SEARCH = null; };

export const zipInfo = zip => Z.get(String(zip || '').trim().slice(0, 5)) || null;
export const states = () => Object.keys(STATES);

/** One city in one state. Exact spelling first, then the closest sounding name in that state. -> { city, score, exact } | null */
export function cityIn(name, st, min = .74) {
  st = String(st || '').toUpperCase();
  const k = asKey(name);
  if (!k || !st) return null;
  const direct = C.get(`${norm(name)}|${st}`) || searchList(st).find(x => x.k === k)?.c;
  if (direct) return { city: direct, score: 1, exact: true };
  const sk = soundKey(k);
  let best = null;
  for (const x of searchList(st)) {
    if (Math.abs(x.k.length - k.length) > 4) continue;
    let s = similarity(k, x.k);
    if (x.sk === sk) s = Math.max(s, .88);
    // a bigger town is the likelier thing to be said when two sound alike
    s += Math.min(.04, Math.log10(1 + x.c.pop) / 150);
    if (s >= min && (!best || s > best.score)) best = { city: x.c, score: s, exact: false };
  }
  return best;
}

/** Every state with a city of this name, biggest first. For "Fletcher" with no state. */
export function citiesNamed(name) {
  const k = norm(name);
  const exact = BY_NAME.get(k) || [];
  if (exact.length) return exact.slice();
  const sk = soundKey(asKey(name));
  return (BY_SOUND.get(sk) || []).filter(c => similarity(asKey(name), asKey(c.name)) >= .8).slice();
}

/** A heard word that might be a state: "nevadah", "okay", "south carolina" -> 'NV' | 'OK' | 'SC' | '' */
export function stateOf(text, { loose = false } = {}) {
  const t = String(text || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  for (const [code, name] of STATE_LIST) if (t === name) return code;
  const compact = t.replace(/ /g, '');
  if (/^[a-z]{2}$/.test(compact) && STATES[compact.toUpperCase()]) return compact.toUpperCase();
  if (compact === 'okay') return 'OK';
  if (loose && compact.length >= 5) {
    let best = '', top = 0;
    for (const [code, name] of STATE_LIST) { const s = similarity(compact, name.replace(/ /g, '')); if (s > top) { top = s; best = code; } }
    if (top >= .8) return best;
  }
  return '';
}

/**
 * "aiken sc", "Fletcher, Oklahoma", "29803", "pahrump nevada" -> { city, st, name, zip, entry, how }
 * how: 'zip' | 'exact' | 'sounds' (a near spelling was corrected) | 'state' (a state alone)
 */
export function resolve(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const z = raw.match(/\b(\d{5})(?:-\d{4})?\b/);
  if (z && zipInfo(z[1])) { const i = zipInfo(z[1]); return { city: i.city, st: i.st, name: `${i.city}, ${i.st}`, zip: i.zip, entry: C.get(`${i.city.toLowerCase()}|${i.st}`), how: 'zip' }; }
  const t = raw.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = t.split(' ');
  // state at the end: one, two or three words ("new york", "s c", "okay")
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    const tail = words.slice(-n).join(' ');
    const st = stateOf(tail, { loose: n > 1 || tail.length >= 6 });
    if (!st) continue;
    const city = words.slice(0, -n).join(' ');
    const hit = cityIn(city, st);
    if (hit) return { city: hit.city.name, st, name: `${hit.city.name}, ${st}`, entry: hit.city, how: hit.exact ? 'exact' : 'sounds', score: hit.score };
    return { city: titleCase(city), st, name: `${titleCase(city)}, ${st}`, entry: null, how: 'unknown' };
  }
  const whole = stateOf(t, { loose: true });
  if (whole) return { city: '', st: whole, name: titleCase(STATES[whole]), entry: null, how: 'state' };
  // a city said with no state: the biggest one of that name
  const named = citiesNamed(t);
  if (named.length) return { city: named[0].name, st: named[0].st, name: `${named[0].name}, ${named[0].st}`, entry: named[0], how: 'city', others: named.slice(1, 4).map(c => c.st) };
  return null;
}

/** Places named inside a longer sentence, in order: [{ city, st, entry, start, end, how }]. Used to read "move the Aiken SC to Fletcher OK load". */
export function scan(text) {
  const src = String(text || '');
  const toks = [...src.matchAll(/[A-Za-z0-9][A-Za-z0-9'.-]*/g)].map(m => ({ w: m[0].replace(/[.']+$/g, '').toLowerCase(), start: m.index, end: m.index + m[0].replace(/[.']+$/g, '').length }));
  const out = [];
  let i = 0;
  while (i < toks.length) {
    let found = null;
    // a state ends the place: try the longest state name first, then a city of 1 to 4 words right before it
    for (let n = Math.min(3, toks.length - i); n >= 1 && !found; n--) {
      const stText = toks.slice(i, i + n).map(t => t.w).join(' ');
      const st = stateOf(stText);
      if (!st) continue;
      found = { st, from: i, to: i + n };
    }
    if (!found) { i++; continue; }
    out.push(found); i = found.to;
  }
  return out.map(f => {
    const stTok = toks[f.from], endTok = toks[f.to - 1];
    let best = null;
    for (let n = 4; n >= 1; n--) {
      const a = f.from - n; if (a < 0) continue;
      const city = toks.slice(a, f.from).map(t => t.w).join(' ');
      if (/^(?:to|from|the|a|an|and|for|of|in|on|at|post|load|loads|lane|lanes|posting|postings|rate|weight|move|change|set)$/.test(toks[a].w) && n > 0 && toks[a].w !== city) continue;
      const hit = cityIn(city, f.st, .82);
      if (hit && (!best || hit.score > best.score || (hit.score === best.score && n > best.n))) best = { n, hit };
    }
    const start = best ? toks[f.from - best.n].start : stTok.start;
    return { city: best ? best.hit.city.name : '', st: f.st, entry: best?.hit.city || null, start, end: endTok.end, how: best ? (best.hit.exact ? 'exact' : 'sounds') : 'state' };
  });
}

/* ---------- distances ---------- */
const rad = d => d * Math.PI / 180;
/** Straight-line miles between two places ({lat,lng}). */
export function miles(a, b) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}
/** What a truck drives, about: straight line plus the usual winding of the road. */
export const roadMiles = (a, b) => Math.round(miles(a, b) * 1.17);

/** The words worth teaching a microphone: the biggest cities (so "Madera" isn't "Madeira"), as phrases. */
export function bigCities(limit = 300) {
  return [...C.values()].sort((a, b) => b.pop - a.pop).slice(0, limit).map(c => c.name);
}

/** Questions about the zip map, answered from the data. -> { say, list? } | null */
export function answer(question) {
  if (!placesLoaded()) return null;
  const q = String(question || '').toLowerCase().replace(/[?!.]+$/g, '').trim();
  let m;
  const place = text => { const r = resolve(text); return r && r.how !== 'state' && r.how !== 'unknown' && r.entry ? r : null; };
  const describe = r => `${r.entry.name}, ${r.entry.st}`;
  if ((m = q.match(/^(?:what|which) (?:city|town|place|state|county|time ?zone)(?: and state)?(?: is| does)? (?:the )?(?:zip(?: ?code)? )?(\d{5})(?: in| for| is| belong to)?$/)) || (m = q.match(/^(?:where(?:'s| is)|what(?:'s| is)) (?:the )?(?:zip(?: ?code)? )?(\d{5})$/))) {
    const i = zipInfo(m[1]); if (!i) return { say: `I don’t have zip ${m[1]} on the zip map.` };
    return { say: `${i.zip} is ${i.city}, ${i.st}, ${i.county} County, ${tzName(i.tz)} time.` };
  }
  if ((m = q.match(/^(?:what(?:'s| is)|give me|tell me|find)(?: me)? (?:the |a )?zip(?: ?codes?)?(?: code)? (?:for|of|in) (.+)$/))) {
    const r = place(m[1]); if (!r) return { say: `I couldn’t find “${m[1]}” on the zip map. Say the city and state.` };
    const zips = r.entry.zips.slice(0, 12);
    return { say: `${describe(r)} has ${r.entry.zips.length} zip code${r.entry.zips.length === 1 ? '' : 's'}: ${zips.join(', ')}${r.entry.zips.length > 12 ? ' and more' : ''}.` };
  }
  if ((m = q.match(/^(?:what|which) (?:county|time ?zone|state)(?: is| does)? (.+?)(?: in| is in| located in)?$/)) && !/^\d/.test(m[1])) {
    const r = place(m[1]); if (!r) return null;
    const e = r.entry;
    if (/county/.test(q)) return { say: `${describe(r)} is in ${e.county} County.` };
    if (/time/.test(q)) return { say: `${describe(r)} is on ${tzName(e.tz)} time.` };
    return { say: `${e.name} is in ${titleCase(STATES[e.st] || e.st)}.` };
  }
  if ((m = q.match(/^how (?:far|many miles|long a drive)(?: is it)? (?:is |are )?(?:from )?(.+?) (?:to|from) (.+)$/))) {
    const x = place(m[1]), y = place(m[2]);
    if (!x || !y) return null;
    return { say: `${describe(x)} to ${describe(y)}: about ${roadMiles(x.entry, y.entry).toLocaleString('en-US')} road miles (${Math.round(miles(x.entry, y.entry)).toLocaleString('en-US')} in a straight line).` };
  }
  return null;
}
