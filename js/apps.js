// Your other apps, running inside JARVIS. They live next to it on the same site, so JARVIS can drive them.
import { state } from './store.js';
import { h } from './util.js';

export const APPS = {
  foodie:  { name: 'FOODIE', dir: 'FOODIE/', glyph: '🥗', blurb: 'Meal plans, shopping lists, recipes', bridge: 'foodie.js' },
  movies:  { name: 'Movie Night', dir: 'MOVIE-NIGHT/', glyph: '🎬', blurb: 'What to watch tonight' },
  rhythm:  { name: 'RHYTHM', dir: 'RHYTHM/', glyph: '🎧', blurb: 'Music, mixes, listening parties' },
  eden:    { name: 'EDEN Studio', dir: 'EDEN-VIDEO/docs/', glyph: '✂️', blurb: 'One-tap video editing' },
  pilot:   { name: 'PILOT', dir: 'PILOT/', glyph: '🚀', blurb: 'CRM, funnels, ads, websites', bridge: 'pilot.js' },
  sovereign: { name: 'SOVEREIGN', dir: '', glyph: '👑', blurb: 'Agent station (runs on your computer)' },
};
const PUBLIC = 'https://okmantz.github.io/';
/** The apps can only be driven when they are served from the same origin as JARVIS. */
const sibling = () => new URL('../', location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, ''));
export function appUrl(id) {
  if (id === 'sovereign') return state.settings.sovereignUrl || 'http://localhost:8787/';
  const base = state.settings.appsBase ? new URL(state.settings.appsBase.replace(/\/?$/, '/'), location.href) : sibling();
  return new URL(APPS[id].dir, base).href;
}
export const publicUrl = id => id === 'sovereign' ? appUrl(id) : PUBLIC + APPS[id].dir;
export const embeddable = id => id !== 'sovereign' && new URL(appUrl(id)).origin === location.origin;

const frames = {};
let box = null;
function workspace() {
  if (box) return box;
  box = h('div', { id: 'workspace', class: 'tucked' },
    h('header', {}, h('button', { class: 'small', onclick: hide }, '← Jarvis'), h('strong', { id: 'ws-title' }),
      h('a', { class: 'btn small', id: 'ws-pop', target: '_blank', rel: 'noopener noreferrer', style: 'margin-left:auto' }, 'New tab')),
    h('div', { class: 'frames' }));
  document.body.append(box); return box;
}
/** Tucked rather than removed, so music keeps playing and edits are not lost. */
export function hide() { box?.classList.add('tucked'); }
export function load(id) {
  if (!embeddable(id)) return Promise.reject(new Error(`${APPS[id].name} can only be driven when JARVIS and it are on the same site.`));
  if (frames[id]) return frames[id].ready;
  const el = h('iframe', { title: APPS[id].name, allow: 'autoplay; fullscreen; microphone; camera; clipboard-write; web-share; encrypted-media', src: appUrl(id) });
  const ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${APPS[id].name} did not load.`)), 30000);
    el.addEventListener('load', () => { clearTimeout(t); resolve(el.contentWindow); }, { once: true });
  });
  ready.catch(() => { el.remove(); delete frames[id]; });
  frames[id] = { el, ready };
  workspace().querySelector('.frames').append(el);
  return ready;
}
export function show(id) {
  if (!embeddable(id)) return false;
  workspace();
  load(id).catch(() => {});
  for (const [k, f] of Object.entries(frames)) f.el.style.visibility = k === id ? 'visible' : 'hidden';
  box.querySelector('#ws-title').textContent = APPS[id].name;
  box.querySelector('#ws-pop').href = appUrl(id);
  box.classList.remove('tucked'); return true;
}
export async function until(test, ms = 25000, what = 'the app') {
  const end = Date.now() + ms;
  for (;;) {
    const v = test(); if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}.`);
    await new Promise(r => setTimeout(r, 150));
  }
}
/** Loads our bridge module into an app's frame and returns its functions. */
export async function bridge(id) {
  const win = await load(id);
  if (!win.__jarvis) {
    const s = win.document.createElement('script');
    s.type = 'module'; s.src = new URL(`js/bridges/${APPS[id].bridge}`, location.href).href;
    let failed = false; s.onerror = () => { failed = true; };
    win.document.head.append(s);
    await until(() => win.__jarvis || failed, 25000, APPS[id].name);
    if (failed || !win.__jarvis) { s.remove(); throw new Error(`I couldn't connect to ${APPS[id].name}.`); }
  }
  return win.__jarvis;
}

/* ---------- music ---------- */
export async function playMusic(query) {
  const win = await load('rhythm');
  const R = await until(() => win.R?.api?.search && win.R.player && win.R, 25000, 'RHYTHM');
  const found = await R.api.search(query);
  const tracks = [...(found.tracks || []), ...(found.indie || [])];
  if (!tracks.length) return null;
  R.player.play(tracks, 0, { type: 'search', name: query });
  return tracks[0];
}
export async function musicControl(op) {
  if (!frames.rhythm) return false;
  const win = await frames.rhythm.ready, P = win.R?.player;
  if (!P) return false;
  if (op === 'pause') { P.pause(); return true; }
  if (op === 'resume') { if (!P.playing) P.toggle(); return true; }
  if (op === 'next') P.next(); else P.prev();
  return true;
}

/* ---------- video ---------- */
export async function editVideo(file) {
  show('eden');
  const win = await load('eden');
  await until(() => win.__app, 25000, 'EDEN');
  const drop = await until(() => win.document.querySelector('.drop'), 20000, 'EDEN’s home screen');
  const data = new win.DataTransfer(); data.items.add(new win.File([file], file.name, { type: file.type }));
  drop.dispatchEvent(new win.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
}

/* ---------- movies ---------- */
let movieLib = null;
const script = src => new Promise((resolve, reject) => {
  const s = h('script', { src }); s.onload = resolve; s.onerror = () => { s.remove(); reject(new Error('I couldn’t load the Movie Night library.')); }; document.head.append(s);
});
const MOODS = [['laugh', /funny|comedy|laugh/], ['scare', /scary|horror/], ['thrill', /thrill|action|suspense|exciting/], ['romance', /romantic|romance|date/], ['cozy', /cozy|comfort|feel.?good|family|light/], ['mind', /mind|smart|brain|twist|mystery/], ['heart', /sad|cry|emotional|drama/], ['epic', /epic|sci.?fi|fantasy|adventure/], ['dark', /dark|gritty|crime/]];
export const moodsIn = text => MOODS.filter(([, re]) => re.test(String(text).toLowerCase())).map(([m]) => m).slice(0, 3);
export async function recommend({ query = '', shows = false, limit = 5 } = {}) {
  movieLib ||= (async () => {
    const base = appUrl('movies');
    for (const f of ['engine', 'movies', 'shows']) await script(`${base}js/${f}.js`);
  })();
  try { await movieLib; } catch (e) { movieLib = null; throw e; }
  /* global MOVIES, SHOWS */
  const E = globalThis.MovieEngine, list = shows ? (typeof SHOWS !== 'undefined' ? SHOWS : []) : (typeof MOVIES !== 'undefined' ? MOVIES : []);
  const moods = moodsIn(query);
  E.calibrate(list);
  const pref = E.quizPreference([], moods.length ? moods : ['cozy', 'laugh']);
  const text = query.toLowerCase();
  const filter = E.contextFilter({ audience: /family|kids/.test(text) ? 'family' : /date/.test(text) ? 'date' : '', era: /classic|old/.test(text) ? 'classic' : /new|recent/.test(text) ? 'recent' : '', length: /short/.test(text) ? 'short' : '' });
  // Draw a wider list, then sample it so asking twice gives something new.
  const pool = E.buildRecommendations(list, pref, { limit: limit * 4, filter, popularity: 1.6 });
  return pool.map(r => ({ r, k: Math.random() * .35 + (r.score || r.fit || 0) })).sort((a, b) => b.k - a.k).slice(0, limit)
    .map(({ r }) => ({ title: r.movie.title, year: r.movie.year || r.movie.startYear || '', why: r.why, description: r.movie.description || '' }));
}
