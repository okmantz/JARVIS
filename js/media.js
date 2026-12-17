// Movie Night and RHYTHM, returned as full picture cards. Everything here works without AI.
import { state, save } from './store.js';
import { h } from './util.js';
import * as apps from './apps.js';

const q = encodeURIComponent;
let lib = null;
const script = src => new Promise((resolve, reject) => {
  const s = h('script', { src }); s.onload = resolve; s.onerror = () => { s.remove(); reject(new Error('I couldn’t load the Movie Night library.')); }; document.head.append(s);
});
async function load() {
  lib ||= (async () => {
    const base = apps.appUrl('movies');
    for (const f of ['engine', 'movies', 'shows']) await script(`${base}js/${f}.js`);
  })();
  try { await lib; } catch (e) { lib = null; throw e; }
  /* global MOVIES, SHOWS */
  return { E: globalThis.MovieEngine, movies: typeof MOVIES !== 'undefined' ? MOVIES : [], shows: typeof SHOWS !== 'undefined' ? SHOWS : [] };
}

/* ---------- what you already like: thumbs in Jarvis plus your Movie Night profile ---------- */
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
export const taste = kind => ((state.learn.taste ||= {})[kind] ||= { liked: [], disliked: [] });
export function rate(kind, id, up) {
  const t = taste(kind);
  t.liked = t.liked.filter(x => x !== id); t.disliked = t.disliked.filter(x => x !== id);
  t[up ? 'liked' : 'disliked'].push(id);
  t.liked = t.liked.slice(-80); t.disliked = t.disliked.slice(-200); save(true);
}
function movieProfile() {
  let who = 'guest';
  try { who = (localStorage.getItem('movienight.session.v1') || 'guest').replace(/"/g, ''); } catch { /* private mode */ }
  return read(`movienight.data.${who}`) || {};
}
const idsOf = a => (Array.isArray(a) ? a : []).map(x => typeof x === 'string' ? x : x?.id).filter(Boolean);

const MOODS = [['laugh', /funny|comedy|comedies|laugh|hilarious/], ['scare', /scary|horror|terrifying/], ['thrill', /thrill|action|suspense|exciting/], ['romance', /romantic|romance|date night|rom.?com/], ['cozy', /cozy|comfort|feel.?good|family|light|relax/], ['mind', /mind.?bend|smart|brain|twist|mystery|think/], ['heart', /sad|cry|emotional|drama/], ['epic', /epic|sci.?fi|fantasy|adventure|space/], ['dark', /dark|gritty|crime/]];
export const moodsIn = text => MOODS.filter(([, re]) => re.test(String(text).toLowerCase())).map(([m]) => m).slice(0, 3);
const GENRES = { horror: 'Horror', scary: 'Horror', comedy: 'Comedy', funny: 'Comedy', 'rom com': 'Rom-Com', 'rom-com': 'Rom-Com', action: 'Action', thriller: 'Thriller', 'sci-fi': 'Sci-Fi', 'sci fi': 'Sci-Fi', romance: 'Romance', romantic: 'Romance', western: 'Western', musical: 'Musical', war: 'War', superhero: 'Superhero', adventure: 'Adventure', animated: 'Animation', animation: 'Animation', cartoon: 'Animation', family: 'Family', fantasy: 'Fantasy', mystery: 'Mystery', documentary: 'Documentary', crime: 'Crime', drama: 'Drama' };

/** Turns "a 90s comedy under 2 hours with Tom Hanks" into filters. */
export function movieFilters(query) {
  const t = ` ${String(query).toLowerCase()} `, f = { genres: [], from: 0, to: 9999, maxRun: 0, person: '' };
  for (const [word, g] of Object.entries(GENRES)) if (new RegExp(`\\b${word}(?:s|es)?\\b`).test(t) && !f.genres.includes(g)) f.genres.push(g);
  let m;
  if ((m = t.match(/\b(?:(19|20))?(\d)0'?s\b/))) { const c = m[1] || (+m[2] <= 2 ? '20' : '19'); f.from = +`${c}${m[2]}0`; f.to = f.from + 9; }
  if (/\b(new|recent|latest)\b/.test(t)) f.from = 2018;
  if (/\b(classic|old)\b/.test(t)) f.to = 1989;
  if ((m = t.match(/\b(?:under|less than|shorter than) (\d+(?:\.\d+)?) ?(hours?|minutes?|mins?)\b/))) f.maxRun = /hour/.test(m[2]) ? +m[1] * 60 : +m[1];
  else if (/\bshort\b/.test(t)) f.maxRun = 100;
  if ((m = t.match(/\b(?:with|starring|by|directed by|featuring) ([a-z.'-]+ [a-z.' -]+?)(?= (?:movie|film|under|from|tonight)\b|[?.!,]| $)/))) f.person = m[1].trim();
  return f;
}
const yearOf = m => m.year || m.startYear || 0;
function matches(m, f) {
  if (f.genres.length && !f.genres.some(g => (m.genres || []).includes(g))) return false;
  if (yearOf(m) < f.from || yearOf(m) > f.to) return false;
  if (f.maxRun && m.runtime && m.runtime > f.maxRun) return false;
  if (f.person && ![m.director, m.creator, ...(m.cast || [])].some(n => n && n.toLowerCase().includes(f.person))) return false;
  return true;
}

export function movieCard(m, extra = {}) {
  const show = m.startYear !== undefined, year = yearOf(m), name = `${m.title} ${year || ''}`.trim();
  const meta = [year && (show && m.endYear && m.endYear !== year ? `${year}–${m.endYear}` : year), show ? (m.seasons && `${m.seasons} season${m.seasons > 1 ? 's' : ''}`) : (m.runtime && `${Math.floor(m.runtime / 60)}h ${m.runtime % 60}m`), m.rating, show ? m.network : null].filter(Boolean).join(' · ');
  const sections = [];
  const made = show ? m.creator && ['Created by', m.creator] : m.director && ['Director', m.director];
  if (made) sections.push({ h: made[0], text: made[1] });
  if (m.cast?.length) sections.push({ h: 'Cast', text: m.cast.join(', ') });
  if (extra.why) sections.push({ h: 'Why this one', text: extra.why });
  if (m.pl?.length) sections.push({ h: 'Streaming on', text: m.pl.join(', ') });
  if (m.keywords?.length) sections.push({ h: 'Themes', text: m.keywords.join(', ') });
  return {
    type: 'media', image: m.poster || '', title: m.title, sub: meta, badge: extra.match ? `${extra.match}% match` : '', text: m.description || '', chips: m.genres || [], sections,
    rate: { kind: 'movies', id: m.id },
    actions: [
      { name: 'Trailer', url: `https://www.youtube.com/results?search_query=${q(`${name} official trailer`)}` },
      { name: 'Where to watch', url: `https://www.justwatch.com/us/search?q=${q(m.title)}` },
      { name: 'Reviews', url: m.ii ? `https://www.imdb.com/title/${m.ii}/reviews/` : `https://www.imdb.com/find/?s=tt&q=${q(name)}` },
      { name: 'Rotten Tomatoes', url: `https://www.rottentomatoes.com/search?search=${q(m.title)}` },
      { name: 'More like this', cmd: `${show ? 'shows' : 'movies'} like ${m.title}` },
    ],
  };
}

/** Same engine Movie Night uses: moods, filters, your taste, and no repeats of what you've seen. */
export async function recommend({ query = '', shows = false, count = 4 } = {}) {
  const { E, movies, shows: tv } = await load();
  const list = shows ? tv : movies;
  E.calibrate(list);
  const f = movieFilters(query), moods = moodsIn(query), mine = movieProfile(), t = taste('movies');
  const byId = new Map(list.map(m => [m.id, m]));
  const rated = Object.entries(mine.ratings || {});
  const liked = [...new Set([...t.liked, ...idsOf(shows ? mine.showFavorites : mine.favorites), ...rated.filter(([, v]) => +(v?.stars ?? v?.r ?? v) >= 4).map(([id]) => id)])].map(id => byId.get(id)).filter(Boolean).slice(-20);
  const exclude = [...t.disliked, ...idsOf(mine.watched), ...(state.learn.shownMovies || [])];
  const pref = E.quizPreference(liked.map(m => ({ kind: 'pick', chosen: m })), moods.length ? moods : liked.length ? [] : ['thrill', 'mind', 'laugh']);
  let pool = list.filter(m => matches(m, f));
  const relaxed = !pool.length && !f.person;
  if (relaxed) pool = list;
  if (!pool.length) return { cards: [], relaxed };
  const text = query.toLowerCase();
  const audience = /\b(family|kids)\b/.test(text) ? 'family' : /\bdate\b/.test(text) ? 'date' : '';
  if (audience) { const keep = E.contextFilter({ audience }); const k = pool.filter(keep); if (k.length) pool = k; }
  // Kids' films only when asked for.
  if (audience !== 'family' && !/\b(animated|animation|cartoon|kids?|family)\b/.test(text)) { const grown = pool.filter(m => !m.kf && !(m.genres || []).includes('Family')); if (grown.length >= count) pool = grown; }
  // Stick to titles people have heard of, unless the request is narrow or asks for hidden gems.
  if (!f.person && !/\b(hidden gem|underrated|obscure|indie|unknown)/.test(text)) {
    const bar = pool.map(m => m.ap || 0).sort((a, b) => b - a)[Math.min(pool.length - 1, Math.max(150, Math.floor(pool.length * .12)))];
    pool = pool.filter(m => (m.ap || 0) >= bar);
  }
  let fresh = pool.filter(m => !exclude.includes(m.id));
  if (fresh.length < count) fresh = pool.filter(m => !t.disliked.includes(m.id));
  const ranked = E.buildRecommendations(fresh.length ? fresh : pool, pref, { limit: count * 5, popularity: 2.5 });
  E.calibrate(list);
  const picks = ranked.map(r => ({ r, k: Math.random() * .35 + (r.score || r.fit || 0) })).sort((a, b) => b.k - a.k).slice(0, count).map(x => x.r);
  state.learn.shownMovies = [...(state.learn.shownMovies || []), ...picks.map(p => p.movie.id)].slice(-60); save(true);
  return { cards: picks.map(r => movieCard(r.movie, { why: r.why, match: r.match })), relaxed };
}

async function findTitle(title) {
  const { E, movies, shows } = await load();
  const t = title.toLowerCase().replace(/^the /, ''), all = [...movies, ...shows];
  const norm = m => m.title.toLowerCase().replace(/^the /, '');
  const hit = all.filter(m => norm(m) === t).sort((a, b) => (b.ap || 0) - (a.ap || 0))[0] || all.filter(m => norm(m).includes(t)).sort((a, b) => (b.ap || 0) - (a.ap || 0))[0];
  return { E, movies, shows, hit };
}
export async function movieInfo(title) { const { hit } = await findTitle(title); return hit ? movieCard(hit) : null; }
export async function similar(title, shows) {
  const x = await findTitle(title);
  if (!x.hit) return null;
  const list = shows || x.hit.startYear !== undefined ? x.shows : x.movies;
  const out = x.E.similarMovies(list, x.hit, 4).map(m => movieCard(m));
  return { title: x.hit.title, cards: out };
}
export async function watchlist() {
  const { movies, shows } = await load(), mine = movieProfile();
  const ids = [...idsOf(mine.watchlist), ...idsOf(mine.showWatchlist)];
  return [...movies, ...shows].filter(m => ids.includes(m.id)).slice(0, 8).map(m => movieCard(m));
}

/* ---------- music ---------- */
async function rhythm() {
  const win = await apps.load('rhythm');
  return apps.until(() => win.R?.api?.search && win.R.player && win.R, 25000, 'RHYTHM');
}
const playing = new Map(); // track id -> {list, at}
export function trackCard(t, note = '') {
  playing.has(t.id) || playing.set(t.id, { list: [t], at: 0 });
  return { type: 'track', image: t.artBig || t.art || '', title: t.title, sub: [t.artist, t.album].filter(Boolean).join(' · '), badge: note,
    actions: [{ name: 'Play', track: t.id, q: `${t.title} ${t.artist}` }, { name: 'Pause', cmd: 'pause the music' }, { name: 'Next', cmd: 'next song' }, ...(t.link ? [{ name: 'Full song', url: t.link }] : [])] };
}
/** Is this the complete recording, or only the 30 second clip the music catalogues hand out? */
export async function fullness(R, t, ms = 20000) {
  if (t.full || ['lo', 'au', 'jm'].includes(t.src) || !(t.dur > 40)) return t.dur > 40 || t.full ? 'full' : 'preview';
  // RHYTHM gives up after a few seconds and plays the clip. Waiting here first means its own lookup is already answered.
  const f = await Promise.race([R.api.fullFor(t).catch(() => null), new Promise(r => setTimeout(() => r(null), ms))]);
  return f ? (f.kind === 'yt' ? 'youtube' : 'full') : 'preview';
}
async function start(R, tracks, context) {
  if (R.S?.P?.settings) R.S.P.settings.fullFirst = true;
  let at = 0, how = await fullness(R, tracks[0]);
  // Another copy of the same song may be complete (a different catalogue, or an independent upload).
  const same = t => (t.title || '').toLowerCase().replace(/\s*[([].*/, '') === (tracks[0].title || '').toLowerCase().replace(/\s*[([].*/, '') && t.artist?.toLowerCase() === tracks[0].artist?.toLowerCase();
  for (let i = 1; how === 'preview' && i < tracks.length; i++) {
    if (same(tracks[i]) && (tracks[i].full || ['au', 'jm', 'lo'].includes(tracks[i].src))) { at = i; how = 'full'; }
  }
  tracks.forEach((t, i) => playing.set(t.id, { list: tracks, at: i }));
  R.player.play(tracks, at, context);
  // YouTube's player has to be on screen to start reliably, and browsers block it when hidden.
  if (how === 'youtube') apps.show('rhythm');
  return { how, cards: [trackCard(tracks[at], 'Now playing'), ...tracks.filter((_, i) => i !== at).slice(0, 3).map(t => trackCard(t))] };
}
export async function play(query) {
  const R = await rhythm();
  const found = await R.api.search(query);
  const words = query.toLowerCase().replace(/\bby\b/g, ' ').split(/\s+/).filter(Boolean);
  const score = t => words.filter(w => `${t.title} ${t.artist}`.toLowerCase().includes(w)).length;
  const tracks = [...(found.tracks || []), ...(found.indie || [])].map((t, i) => [t, score(t) * 100 - i]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  if (!tracks.length) return null;
  return start(R, tracks, { type: 'search', name: query });
}
export async function playlists() {
  const R = await rhythm();
  return (R.S?.P?.playlists || []).map(p => ({ id: p.id, name: p.name, tracks: p.tracks.map(id => R.trk(id)).filter(Boolean) }));
}
export async function playPlaylist(name) {
  const R = await rhythm(), all = await playlists();
  const want = name.toLowerCase().trim();
  const p = all.find(x => x.name.toLowerCase() === want) || all.find(x => x.name.toLowerCase().includes(want));
  if (!p?.tracks.length) return { missing: true, names: all.map(x => x.name) };
  return { name: p.name, ...await start(R, p.tracks, { type: 'playlist', id: p.id, name: p.name }) };
}
export async function playTrack(id, query) {
  const hit = playing.get(id);
  if (!hit) return play(query);
  const R = await rhythm();
  if (await fullness(R, hit.list[hit.at]) === 'youtube') apps.show('rhythm');
  R.player.play(hit.list, hit.at, { type: 'search', name: query });
  return null;
}
export async function charts() {
  const R = await rhythm();
  const tracks = (await R.api.globalChart()).slice(0, 20);
  tracks.forEach((t, i) => playing.set(t.id, { list: tracks, at: i }));
  return tracks.slice(0, 6).map((t, i) => trackCard(t, `#${i + 1}`));
}
