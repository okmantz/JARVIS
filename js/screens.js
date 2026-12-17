// The newer screens: Live data, Alerts, Research folders, Chess, Languages, Bible and Setup.
import { h, fmtWhen, download, slug, markdown } from './util.js';
import { state, save, remove } from './store.js';
import * as feeds from './feeds.js';
import * as hands from './hands.js';
import * as downloads from './downloads.js';
import { heatmap } from './worldmap.js';
import * as folders from './folders.js';
import * as alerts from './alerts.js';
import * as bible from './bible.js';
import * as chess from './chessgame.js';
import * as lang from './lang.js';
import * as remote from './remote.js';
import * as skills2 from './skills2.js';
import { say as sayIn, speak } from './voice.js';
import { appUrl } from './apps.js';
import { icon } from './icons.js';

const page = (title, ...kids) => h('div', { class: 'page' }, h('h1', {}, title), ...kids);
const card = (title, ...kids) => h('section', { class: 'card' }, title && h('h2', {}, title), ...kids);
const muted = t => h('p', { class: 'muted' }, t);
const ext = (url, text, cls = '') => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: cls }, text);
const chipsRow = (items, current, pick) => h('div', { class: 'filter-chips', role: 'tablist' }, items.map(([id, label]) => h('button', { class: 'small', role: 'tab', 'aria-selected': String(id === current), onclick: () => pick(id) }, label)));
/** A box that fills itself in when its data arrives. */
function later(load, render, label = 'Loading…') {
  const box = h('div', { 'aria-live': 'polite' }, muted(label));
  const run = () => load().then(x => box.replaceChildren(...[].concat(render(x)).filter(Boolean)))
    .catch(e => box.replaceChildren(muted(e.message), h('button', { class: 'small', onclick: run }, 'Try again')));
  run(); return box;
}
const row = (main, sub, ...end) => h('div', { class: 'row' }, h('span', { class: 'grow' }, main, sub ? h('div', { class: 'muted' }, sub) : null), ...end);

/* ================= Live ================= */
let liveLeague = 'nfl', liveNews = 'top';
export function live({ command, go, refresh }) {
  const weather = later(async () => {
    if (!state.settings.city) throw new Error('Set your city in Settings to see your weather.');
    const f = await feeds.forecast(state.settings.city);
    return { f, w: f.us ? await feeds.warnings(state.settings.city).catch(() => []) : [] };
  }, ({ f, w }) => [
    w.length ? h('p', { class: 'warn' }, w[0].headline) : null,
    h('div', { class: 'big' }, `${f.now.temp}°`, h('small', {}, ` ${f.now.sky} in ${f.place}, feels ${f.now.feels}°`)),
    h('div', { class: 'days' }, f.days.slice(0, 7).map((d, i) => h('div', {}, h('b', {}, i ? new Date(`${d.date}T12:00`).toLocaleDateString([], { weekday: 'short' }) : 'Today'), h('span', {}, `${d.high}° / ${d.low}°`), h('small', {}, d.sky), h('small', {}, `${d.rain}% rain`)))),
    muted(`Open-Meteo, updated ${feeds.stamp(f.at)}`)]);
  const games = later(() => feeds.scores(liveLeague), b => [
    ...(b.games.length ? b.games.map(g => row(skills2.gameLine(g), null, g.state === 'in' ? h('span', { class: 'badge live' }, 'Live') : null)) : [muted(`No ${b.label} games today.`)]),
    muted(`ESPN, updated ${feeds.stamp(b.at)}`)]);
  const news = later(() => feeds.news(liveNews), n => [
    ...(n.items.length ? n.items.slice(0, 10).map(i => row(ext(i.url, i.title), [i.source, i.published ? fmtWhen(i.published) : ''].filter(Boolean).join(' · '))) : [muted('Nothing recent.')]),
    muted(`From ${n.via}`)]);
  const money = later(() => feeds.cryptoPrices(), c => [
    ...c.rows.map(r => row(r.id[0].toUpperCase() + r.id.slice(1), null, h('b', {}, `$${r.price.toLocaleString('en-US')}`), h('span', { class: r.change >= 0 ? 'up' : 'down' }, ` ${r.change >= 0 ? '+' : ''}${r.change.toFixed(1)}%`))),
    muted(`CoinGecko, updated ${feeds.stamp(c.at)}`)]);
  const econ = later(() => feeds.economy(), e => [
    ...e.markets.map(m => row(m.label, null, h('b', {}, m.value.toLocaleString('en-US')), h('span', { class: m.change >= 0 ? 'up' : 'down' }, ` ${m.change >= 0 ? '+' : ''}${m.change}%`))),
    ...e.rows.map(r => row(r.label, r.date, h('b', {}, r.unit === '$' ? `$${r.value}` : `${r.value}${r.unit}`))),
    muted(e.via)]);
  const jump = (id, label) => h('button', { class: 'small', onclick: () => document.getElementById(`live-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, label);
  const panel = (id, title, ...kids) => { const c = card(title, ...kids); c.id = `live-${id}`; c.classList.add(`live-${id}`); return c; };
  const node = page('Live',
    h('div', { class: 'filter-chips jump' }, jump('map', 'World map'), jump('weather', 'Weather'), jump('news', 'News'), jump('markets', 'Markets'), jump('sports', 'Sports'), jump('crypto', 'Crypto'),
      h('button', { class: 'small', onclick: () => go('alerts') }, 'Alerts')),
    panel('map', 'Global events', heatmap()),
    h('div', { class: 'live-grid' },
      panel('weather', 'Weather', weather),
      panel('markets', 'Economy and markets', econ),
      panel('news', 'News', chipsRow(Object.entries(feeds.NEWS).map(([id, n]) => [id, n[0]]), liveNews, id => { liveNews = id; refresh(); }), h('div', { class: 'scroll' }, news)),
      panel('sports', 'Sports today', chipsRow(Object.entries(feeds.LEAGUES).map(([id, l]) => [id, l[1].replace('College basketball', 'NCAAM').replace('Women’s college basketball', 'NCAAW').replace('College football', 'NCAAF')]), liveLeague, id => { liveLeague = id; refresh(); }), h('div', { class: 'scroll' }, games)),
      panel('crypto', 'Crypto', money)),
    h('details', { class: 'card' }, h('summary', {}, 'Where this comes from'), ...feeds.SOURCES.map(([k, v]) => row(h('strong', {}, k), v)),
      ...Object.entries(feeds.health).map(([name, s]) => row(name, s.ok ? `Working, ${feeds.stamp(s.at)}` : `Problem: ${s.error}`, h('span', { class: `badge${s.ok ? ' on' : ''}` }, s.ok ? 'OK' : 'Failed'))),
      h('div', { class: 'bar' }, h('button', { class: 'small', onclick: () => go('setup') }, 'Turn on the live feed'))));
  node.classList.add('wide-page');
  return node;
}

/* ================= Alerts ================= */
export function alertsView({ command, go, toast, refresh }) {
  alerts.markRead();
  const kind = h('select', { 'aria-label': 'Kind of alert', onchange: () => fill() }, [['price', 'Price goes above or below'], ['warning', 'Severe weather'], ['weather', 'Rain or temperature tomorrow'], ['game', 'My team plays'], ['news', 'News mentions'], ['briefing', 'Daily briefing'], ['web', 'A web page changes']].map(([v, l]) => h('option', { value: v }, l)));
  const fields = h('div', { class: 'stack' });
  const inp = (name, placeholder, attrs = {}) => h('input', { name, placeholder, 'aria-label': placeholder, ...attrs });
  const sel = (name, options) => h('select', { name, 'aria-label': name }, options.map(o => h('option', { value: o }, o)));
  const FORM = {
    price: () => [inp('name', 'Bitcoin, ETH, or a stock symbol'), sel('direction', ['above', 'below']), inp('target', 'Price', { type: 'number', step: 'any' })],
    warning: () => [inp('city', 'City (empty means yours)')],
    weather: () => [sel('what', ['rain', 'snow', 'above', 'below']), inp('value', 'Temperature (for above or below)', { type: 'number' }), inp('city', 'City (empty means yours)')],
    game: () => [inp('team', 'Team, for example Lakers or Cowboys')],
    news: () => [inp('query', 'Words to watch for')],
    briefing: () => [inp('time', 'Time', { type: 'time', value: '07:00' })],
    web: () => [inp('url', 'https://…')],
  };
  const fill = () => fields.replaceChildren(...FORM[kind.value]());
  fill();
  const form = h('form', { class: 'stack', onsubmit: async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form)), t = kind.value;
    let phrase = '';
    if (t === 'price') phrase = `alert me when ${f.name} goes ${f.direction} ${f.target}`;
    else if (t === 'warning') phrase = `turn on severe weather alerts${f.city ? ` for ${f.city}` : ''}`;
    else if (t === 'weather') { alerts.create({ type: 'weather', what: f.what, value: +f.value || 0, city: f.city }); return refresh(); }
    else if (t === 'game') phrase = `turn on game alerts for the ${f.team}`;
    else if (t === 'news') phrase = `watch news about ${f.query}`;
    else if (t === 'briefing') { alerts.create({ type: 'briefing', time: f.time || '07:00' }); return refresh(); }
    else phrase = `watch ${f.url} for changes`;
    const before = state.alerts.length;
    await command(phrase);
    if (state.alerts.length === before) toast('I couldn’t set that one. Check the fields.');
  } }, kind, fields, h('button', { class: 'primary' }, 'Create alert'));
  const perm = globalThis.Notification?.permission;
  return page('Alerts',
    perm !== 'granted' ? card('', muted(perm === 'denied' ? 'Notifications are blocked. Allow them in your browser’s site settings.' : 'Turn on notifications so alerts reach you when JARVIS is in the background.'),
      perm === 'default' ? h('button', { class: 'primary', onclick: () => Notification.requestPermission().then(refresh) }, 'Turn on notifications') : null) : null,
    card('Notifications', ...(state.notifications.length ? state.notifications.slice(0, 30).map(n => row(n.url ? ext(n.url, n.title) : n.title, [n.body, fmtWhen(n.at)].filter(Boolean).join(' · '))) : [muted('Nothing yet.')]),
      state.notifications.length ? h('button', { class: 'small', onclick: () => { state.notifications = []; save(); } }, 'Clear') : null),
    card('Watching', ...(state.alerts.length ? state.alerts.map(a => row(alerts.describe(a), a.error ? `Problem: ${a.error}` : a.last ? `Checked ${feeds.stamp(a.last)}` : 'Not checked yet',
      h('input', { type: 'checkbox', role: 'switch', checked: a.on, 'aria-label': `${alerts.describe(a)} on`, onchange: e => { a.on = e.target.checked; save(); } }),
      h('button', { class: 'icon-btn danger', 'aria-label': 'Delete alert', onclick: () => remove('alerts', a.id) }, icon('trash')))) : [muted('Say “alert me when bitcoin goes above 100k” or “notify me when the Lakers game starts”.')])),
    card('New alert', form),
    card('Delivery', muted(state.settings.ntfyTopic ? 'Alerts are also pushed to your phone through ntfy.' : 'For alerts on your phone, connect ntfy (free). Alerts are checked while JARVIS is open on at least one device.'),
      h('button', { class: 'small', onclick: () => go('connect') }, state.settings.ntfyTopic ? 'ntfy settings' : 'Set up ntfy')));
}

/* ================= Research folders ================= */
let folderAt = '', openItem = '', filter = '';
export const openFolder = id => { folderAt = id; openItem = ''; };
export function research({ command, refresh, sheet, confirmBox, toast }) {
  if (folderAt && folderAt !== 'none' && !folders.byId(folderAt)) folderAt = '';
  const here = folderAt && folderAt !== 'none' ? folders.byId(folderAt) : null;
  const form = h('form', { class: 'bar', onsubmit: async e => {
    e.preventDefault(); const v = e.target.elements.q.value.trim(); if (!v) return;
    e.target.elements.q.value = '';
    await command(here ? `research ${v} in the ${here.name} folder` : `research ${v}`);
  } }, h('input', { name: 'q', class: 'grow', placeholder: here ? `Research into ${here.name}…` : 'Research anything…', 'aria-label': 'Research topic' }), h('button', { class: 'primary' }, 'Research'));

  const item = state.research.find(x => x.id === openItem);
  if (item) {
    const summary = h('div', { class: 'preview' }); summary.innerHTML = markdown(item.summary || '');
    const move = h('select', { 'aria-label': 'Folder', onchange: e => folders.move(item, folders.byId(e.target.value)) },
      h('option', { value: '' }, 'No folder'), state.folders.map(f => h('option', { value: f.id, selected: f.id === item.folder }, folders.path(f))));
    const md = () => `# ${item.topic}\n\n${item.summary || ''}\n\n## My notes\n${item.notes || ''}\n\n## Sources\n${(item.results || []).map((x, i) => `${i + 1}. [${x.title}](${x.url})`).join('\n')}`;
    return page(item.topic,
      h('div', { class: 'bar' }, h('button', { onclick: () => { openItem = ''; refresh(); } }, '← Back'), move,
        h('button', { onclick: () => download(`${slug(item.topic)}.md`, md(), 'text/markdown') }, 'Export'),
        h('button', { onclick: () => command(`research ${item.topic}`) }, 'Refresh'),
        h('button', { class: 'danger', onclick: async () => { if (await confirmBox(`Delete the research on “${item.topic}”?`)) { openItem = ''; remove('research', item.id); } } }, 'Delete')),
      item.summary ? card('Brief', summary) : null,
      card('My notes', h('textarea', { rows: 4, value: item.notes || '', 'aria-label': 'My notes', oninput: e => { item.notes = e.target.value; save(true); } })),
      item.links?.length ? card('Dig deeper', h('div', { class: 'bar' }, item.links.map(l => ext(l.url, l.name, 'btn small')))) : null,
      card('Sources', ...((item.results || []).length ? item.results.map((x, i) => row(ext(x.url, `${i + 1}. ${x.title}`), `${x.source} · ${String(x.snippet || '').slice(0, 220)}`)) : [muted('No sources came back.')])));
  }

  const newFolder = () => {
    const name = h('input', { placeholder: 'Folder name', 'aria-label': 'Folder name' });
    const d = sheet(here ? `New folder inside ${here.name}` : 'New folder', h('form', { class: 'stack', onsubmit: e => {
      e.preventDefault(); if (!name.value.trim()) return;
      try { folders.create(here ? `${folders.path(here).replace(/ \/ /g, '/')}/${name.value}` : name.value); d.close(); } catch (x) { toast(x.message); }
    } }, name, h('button', { class: 'primary' }, 'Create')));
    name.focus();
  };
  const tile = (id, label, count, color, extra = '') => h('button', { class: `folder-tile ${extra}`, style: `--folder:${color}`, 'aria-current': folderAt === id ? 'true' : null, onclick: () => { folderAt = id; refresh(); } },
    h('i', { class: 'folder-shape' }), h('strong', {}, label), h('small', {}, `${count} item${count === 1 ? '' : 's'}`));
  const kids = folders.children(here?.id || '').sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name));
  const crumbs = [h('button', { class: 'small quiet', onclick: () => { folderAt = ''; refresh(); } }, 'All research')];
  if (here) { const chain = []; for (let f = here; f && chain.length < 8; f = folders.byId(f.parent)) chain.unshift(f); for (const f of chain) crumbs.push(h('span', { class: 'muted' }, '/'), h('button', { class: 'small quiet', onclick: () => { folderAt = f.id; refresh(); } }, f.name)); }
  if (folderAt === 'none') crumbs.push(h('span', { class: 'muted' }, '/ Unfiled'));

  const list = h('div', { class: 'research-grid' });
  const draw = () => {
    const base = folderAt === 'none' ? folders.unfiled() : here ? folders.items(here.id) : state.research;
    const shown = base.filter(r => !filter || `${r.topic} ${r.notes || ''} ${r.summary || ''}`.toLowerCase().includes(filter.toLowerCase()));
    list.replaceChildren(...(shown.length ? shown.map(r => {
      const f = folders.byId(r.folder);
      return h('button', { class: 'research-card', style: `--folder:${f?.color || 'var(--line-2)'}`, onclick: () => { openItem = r.id; refresh(); } },
        h('strong', {}, r.topic), h('p', {}, String(r.summary || r.results?.[0]?.snippet || '').replace(/[#*]/g, '').slice(0, 150)),
        h('small', {}, `${f ? `${folders.path(f)} · ` : ''}${(r.results || []).length} sources · ${new Date(r.created).toLocaleDateString([], { month: 'short', day: 'numeric' })}`));
    }) : [muted(filter ? 'No match.' : here ? `Nothing filed here yet. Research into it above, or say “move … to ${here.name} folder”.` : 'Say “do research on heat pumps”.')]));
  };
  draw();

  return page('Research', form,
    h('div', { class: 'crumbs' }, crumbs),
    h('div', { class: 'folder-grid' },
      !here ? tile('', 'Everything', state.research.length, 'var(--accent)') : null,
      kids.map(f => tile(f.id, f.name, folders.items(f.id).length, f.color, f.pinned ? 'pinned' : '')),
      !here && state.folders.length ? tile('none', 'Unfiled', folders.unfiled().length, '#8290a8') : null,
      h('button', { class: 'folder-tile add', onclick: newFolder }, h('i', { class: 'folder-shape' }), h('strong', {}, 'New folder'), h('small', {}, ' '))),
    here ? h('div', { class: 'bar' },
      h('button', { class: 'small', onclick: () => { here.pinned = !here.pinned; save(); } }, here.pinned ? 'Unpin' : 'Pin'),
      h('button', { class: 'small', onclick: () => { const n = prompt('New name', here.name); if (n?.trim()) folders.rename(here, n); } }, 'Rename'),
      h('button', { class: 'small', onclick: () => { here.color = folders.COLORS[(folders.COLORS.indexOf(here.color) + 1) % folders.COLORS.length]; save(); } }, 'Color'),
      h('button', { class: 'small danger', onclick: async () => { if (await confirmBox(`Delete the folder “${here.name}”? The research inside is kept.`)) { folderAt = here.parent || ''; folders.drop(here); } } }, 'Delete folder')) : null,
    h('div', { class: 'bar' }, h('input', { class: 'grow', type: 'search', placeholder: 'Search this research…', 'aria-label': 'Search research', value: filter, oninput: e => { filter = e.target.value; draw(); } }),
      state.folders.length && folders.unfiled().length ? h('button', { class: 'small', onclick: () => command('organize my research') }, 'Auto-file') : null),
    list);
}

/* ================= Chess ================= */
let picked = '', targets = [], chessLine = '', chessBusy = false;
const squares = fen => fen.split(' ')[0].split('/').flatMap((rank, r) => [...rank].flatMap(c => /\d/.test(c) ? Array(+c).fill(null) : [{ type: c.toLowerCase(), color: c === c.toUpperCase() ? 'w' : 'b' }])
  .map((p, f) => ({ square: `${'abcdefgh'[f]}${8 - r}`, p })));
export function chessView({ command, refresh, toast, sheet }) {
  const s = chess.saved() || { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', side: 'w', level: 'medium', pgn: '' };
  const status = h('p', { class: 'chess-status', 'aria-live': 'polite' }, chessLine || (s.puzzle ? 'Puzzle: find the best move.' : `${s.fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to move.`));
  const run = async (label, fn) => {
    if (chessBusy) return; chessBusy = true; status.textContent = label;
    try { const r = await fn(); if (r?.say) { chessLine = r.say; speak(r.say); } else if (typeof r === 'string') chessLine = r; }
    catch (e) { chessLine = e.message; }
    chessBusy = false; picked = ''; targets = []; refresh();
  };
  const tap = async sq => {
    if (chessBusy) return;
    if (picked && targets.includes(sq)) return run('Thinking…', () => skills2.chessMove(`${picked} ${sq}`));
    try {
      const g = await chess.current(), moves = g.moves({ square: sq, verbose: true });
      picked = moves.length ? sq : ''; targets = moves.map(m => m.to); refresh();
    } catch (e) { toast(e.message); }
  };
  const order = squares(s.fen);
  if (s.side === 'b') order.reverse();
  const boardEl = h('div', { class: 'chessboard' }, order.map(({ square, p }) => {
    const dark = ('abcdefgh'.indexOf(square[0]) + +square[1]) % 2 === 1;
    return h('button', { class: `sq ${dark ? 'dark' : 'light'}${picked === square ? ' picked' : ''}${targets.includes(square) ? ' target' : ''}`, 'aria-label': `${square}${p ? ` ${p.color === 'w' ? 'white' : 'black'} ${p.type}` : ''}`, onclick: () => tap(square) },
      p ? h('img', { src: chess.pieceSrc(p), alt: '', draggable: 'false' }) : null);
  }));
  const level = h('select', { 'aria-label': 'Strength', onchange: e => { state.settings.chess = { ...s, level: e.target.value }; save(true); } }, Object.keys(chess.LEVELS).map(l => h('option', { value: l, selected: l === s.level }, l)));
  const paste = () => {
    const box = h('textarea', { rows: 6, placeholder: 'Paste a FEN position or a PGN game', 'aria-label': 'FEN or PGN' });
    const d = sheet('Analyze a position or game', box, h('button', { class: 'primary', onclick: () => { d.close(); command(`analyze this pgn: ${box.value}`).then(refresh); } }, 'Analyze'));
  };
  const moves = String(s.pgn || '').replace(/\[[^\]]*\]/g, '').trim();
  return page('Chess',
    h('div', { class: 'chess-wrap' }, boardEl,
      h('div', { class: 'chess-side' }, status,
        h('div', { class: 'bar' }, h('button', { class: 'primary small', onclick: () => run('New game…', async () => { await chess.newGame('w', level.value); return 'New game. You are White.'; }) }, 'New as White'),
          h('button', { class: 'small', onclick: () => run('New game…', async () => { await chess.newGame('b', level.value); return 'New game. You are Black.'; }) }, 'New as Black'), level),
        h('div', { class: 'bar' },
          h('button', { class: 'small', onclick: () => run('Looking…', async () => (s.puzzle ? { say: `Look at the piece on ${s.puzzle.solution[s.puzzle.step].slice(0, 2)}.` } : chess.analyze(13).then(a => ({ say: a.lines[0] ? `Best is ${a.lines[0].moves[0]}. ${a.verdict}.` : a.verdict })))) }, 'Hint'),
          h('button', { class: 'small', onclick: () => run('Undoing…', async () => await chess.undo() ? 'Took it back.' : 'Nothing to take back.') }, 'Undo'),
          h('button', { class: 'small', onclick: () => run('Analyzing…', async () => { const a = await chess.analyze(); return `${a.verdict}. ${a.lines.map(l => `${l.moves.join(' ')} (${l.eval})`).join(' | ')}`; }) }, 'Analyze'),
          h('button', { class: 'small', onclick: () => run('Reviewing the game…', async () => { const r = await chess.review(p => { status.textContent = `Reviewing ${p}%`; }); return r.found.length ? r.found.map(f => `${f.n}: ${f.kind}, better was ${f.better}`).join(' · ') : 'No big mistakes. Well played.'; }) }, 'Review game'),
          h('button', { class: 'small', onclick: () => run('Finding a puzzle…', async () => { const p = await chess.puzzle(); return `Puzzle rated ${p.rating}. ${p.turn} to move.`; }) }, 'Puzzle'),
          h('button', { class: 'small', onclick: paste }, 'Paste FEN or PGN')),
        moves ? h('p', { class: 'movelist' }, moves) : muted('Tap a piece, then where it goes. Or say “knight to f3”.'),
        h('div', { class: 'bar' }, h('button', { class: 'small', onclick: () => command('chess openings') }, 'Openings'), ext(chess.coachLink(), 'Open full CHESS-COACH', 'btn small')),
        muted(`Puzzles solved: ${state.settings.puzzles || 0}. Engine and puzzles come from your CHESS-COACH app.`))));
}

/* ================= Languages ================= */
export function languages({ command, go, refresh }) {
  const code = state.settings.learning || 'es', name = lang.NAMES[code], lower = name.toLowerCase();
  const start = text => { go('home'); command(text); };
  const p = lang.progress(code);
  const find = h('input', { placeholder: `How do you say… in ${name}?`, class: 'grow', 'aria-label': 'Phrase to translate' });
  const answer = h('div', { 'aria-live': 'polite' });
  const browse = h('input', { type: 'search', placeholder: 'Search the word list…', 'aria-label': 'Search words', oninput: async e => {
    const q = e.target.value.toLowerCase().trim(); if (!q) return found.replaceChildren();
    const c = await lang.course(code);
    found.replaceChildren(...c.words.map(lang.word).filter(w => w.en.toLowerCase().includes(q) || w.t.toLowerCase().includes(q)).slice(0, 20)
      .map(w => row(h('strong', {}, w.t), `${w.en}${w.pron ? ` · ${w.pron}` : ''}`, h('button', { class: 'small', onclick: () => sayIn(w.t, lang.TTS[code]) }, 'Hear'))));
  } });
  const found = h('div', {});
  return page('Languages',
    chipsRow(Object.entries(lang.NAMES), code, id => { state.settings.learning = id; save(true); refresh(); }),
    card(`Learn ${name}`, muted(`${p.seen.length} words met${p.asked ? `, ${Math.round(p.right / p.asked * 100)}% right in quizzes` : ''}.`),
      h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: () => start(`teach me ${lower}`) }, 'Lesson'), h('button', { onclick: () => start(`quiz me in ${lower}`) }, 'Quiz'),
        h('button', { onclick: () => start(`practice conversation in ${lower}`) }, 'Conversation'), h('button', { onclick: () => start(`${lower} grammar`) }, 'Grammar'), ext(lang.appLink(), 'Open LINGUA', 'btn'))),
    card('Say it', h('form', { class: 'bar', onsubmit: async e => {
      e.preventDefault(); if (!find.value.trim()) return;
      answer.replaceChildren(muted('Translating…'));
      try { const r = await skills2.extraSkills().lang_say({ text: find.value.trim(), lang: code }); answer.replaceChildren(h('p', {}, r.say), h('button', { class: 'small', onclick: () => sayIn(r.copy, lang.TTS[code]) }, 'Hear it')); }
      catch (x) { answer.replaceChildren(muted(x.message)); }
    } }, find, h('button', { class: 'primary' }, 'Translate')), answer),
    card('Words', browse, found));
}

/* ================= Bible ================= */
let ref = { book: 'John', chapter: 1 }, topic = '';
export function bibleView({ command, go, refresh }) {
  const start = text => { go('home'); command(text); };
  const version = state.settings.bibleVersion || 'bsb';
  const input = h('input', { class: 'grow', placeholder: 'John 3, Romans 8:28, Psalm 23…', 'aria-label': 'Passage' });
  const text = later(() => bible.passage(ref, version), p => p ? [
    h('h3', {}, p.label),
    h('div', { class: 'scripture' }, p.verses.map(v => h('p', {}, h('sup', {}, v.n), ' ', v.text))),
    h('div', { class: 'bar' }, h('button', { class: 'small', disabled: p.c <= 1, onclick: () => { ref = { book: p.book, chapter: p.c - 1 }; refresh(); } }, 'Previous'),
      h('button', { class: 'small', disabled: p.c >= p.chapters, onclick: () => { ref = { book: p.book, chapter: p.c + 1 }; refresh(); } }, 'Next'),
      h('button', { class: 'small', onclick: () => speak(p.verses.map(v => v.text).join(' '), { force: true }) }, 'Read aloud'),
      h('button', { class: 'small', onclick: () => start(`bible study on ${p.book} ${p.c}`) }, 'Study this chapter'), ext(bible.readLink(p), 'Open in RSTL', 'btn small'))] : [muted('I couldn’t find that passage.')]);
  const topicBox = h('input', { class: 'grow', placeholder: 'Forgiveness, money, anxiety…', 'aria-label': 'Topic', value: topic });
  return page('Bible',
    card('', h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); const r = bible.parseRef(input.value); if (r) { ref = { ...r, chapter: r.chapter || 1 }; refresh(); } } }, input,
      h('select', { 'aria-label': 'Translation', onchange: e => { state.settings.bibleVersion = e.target.value; save(true); refresh(); } }, Object.entries(bible.VERSIONS).map(([k, v]) => h('option', { value: k, selected: k === version }, v))),
      h('button', { class: 'primary' }, 'Read'))),
    card('Study', h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: () => start('bible study') }, 'Today’s study'), h('button', { onclick: () => start('verse of the day') }, 'Verse of the day'), ext(bible.root(), 'Open RSTL', 'btn')),
      h('form', { class: 'bar', onsubmit: e => { e.preventDefault(); topic = topicBox.value.trim(); if (topic) start(`what does the bible say about ${topic}`); } }, topicBox, h('button', {}, 'Study topic'))),
    card('', text));
}

/* ================= Setup ================= */
const code = c => h('div', { class: 'cmd' }, h('code', {}, c), h('button', { class: 'small', onclick: () => navigator.clipboard.writeText(c) }, 'Copy'));
const openSteps = new Set();
function step(id, title, check, ...body) {
  const badge = h('span', { class: 'badge' }, 'Checking');
  const note = h('p', { class: 'muted' });
  const run = async () => {
    badge.textContent = 'Checking'; badge.classList.remove('on');
    let ok = false, text = '';
    try { const r = await check(); ok = typeof r === 'object' ? r.ok : !!r; text = r?.note || ''; } catch (e) { text = e.message; }
    badge.textContent = ok ? 'Done' : 'To do'; badge.classList.toggle('on', ok); note.textContent = text;
    el.classList.toggle('done', ok);
  };
  const el = h('details', { id: `step-${id}`, class: 'card service setup-step', open: openSteps.has(id), ontoggle: e => { e.target.open ? openSteps.add(id) : openSteps.delete(id); } },
    h('summary', {}, h('span', { class: 'grow' }, h('strong', {}, title)), badge),
    h('div', { class: 'body' }, ...body, note, h('button', { class: 'small', onclick: run }, 'Check again')));
  run();
  return el;
}
const reachable = async url => (await fetch(url, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(8000) })).ok;
export function setup({ go, toast, refresh, command }) {
  const s = state.settings;
  const here = location.origin + location.pathname;
  const onPages = location.hostname.endsWith('.github.io');
  const info = () => remote.api('/api/setup', null, { timeout: 15000 });
  const tsStatus = h('div', {});
  return page('Setup',
    h('p', { class: 'lead' }, 'Work from the top. Each step checks itself. Only the first three are needed to start.'),
    step('you', '1. Your name and city', () => ({ ok: !!(s.name && s.city), note: s.city ? `Weather uses ${s.city}.` : 'Add your city for weather and severe weather warnings.' }),
      h('label', { class: 'field' }, h('span', {}, 'Name'), h('input', { value: s.name, onchange: e => { s.name = e.target.value.trim(); save(true); } })),
      h('label', { class: 'field' }, h('span', {}, 'City'), h('input', { value: s.city, placeholder: 'Austin, Texas', onchange: e => { s.city = e.target.value.trim(); save(true); refresh(); } }))),
    step('notify', '2. Notifications', () => globalThis.Notification?.permission === 'granted',
      muted('Lets reminders, timers and alerts appear when JARVIS is behind other windows. On iPhone, add JARVIS to the Home Screen first.'),
      h('button', { class: 'primary small', onclick: () => Notification?.requestPermission().then(refresh) }, 'Allow notifications')),
    step('install', '3. Install JARVIS like an app', () => matchMedia('(display-mode: standalone)').matches || { ok: false, note: 'This shows Done when you open JARVIS from its installed icon.' },
      h('ul', {}, h('li', {}, 'iPhone or iPad: open in Safari, tap Share, then Add to Home Screen.'), h('li', {}, 'Android: open in Chrome, tap the three dots, then Install app.'), h('li', {}, 'Computer: in Chrome or Edge, click the install icon at the right of the address bar.'))),
    step('apps', '4. Your other apps (chess, languages, Bible)', async () => {
      const list = [['CHESS-COACH', appUrl('chess') + 'vendor/chess.js'], ['RSTL', bible.root() + 'data/meta.json'], ['LINGUA', appUrl('lingua')]];
      const bad = [];
      for (const [name, url] of list) if (!(await reachable(url).catch(() => false))) bad.push(name);
      return { ok: !bad.length, note: bad.length ? `Not reachable from here: ${bad.join(', ')}. In each repo open Settings, then Pages, and publish it.` : 'All three are reachable.' };
    }, muted('They need GitHub Pages turned on in the same GitHub account as JARVIS. LINGUA publishes from its main branch, /docs folder. Language lessons also work offline from JARVIS’s own data/lang folder.')),
    step('data', '5. Live data check', async () => {
      const tests = await Promise.allSettled([feeds.forecast(s.city || 'Chicago', true), feeds.scores('nfl', new Date(), { force: true }), feeds.cryptoPrices(['bitcoin'])]);
      const bad = ['weather', 'sports', 'prices'].filter((_, i) => tests[i].status === 'rejected');
      return { ok: !bad.length, note: bad.length ? `Problem with: ${bad.join(', ')}. Check your connection or an ad blocker.` : 'Weather, sports and prices are answering.' };
    }, muted('No accounts or keys are needed for these.')),
    step('feed', '6. Always-fresh feed (news and official economic numbers)', async () => { const l = await feeds.liveFile(true); return l ? { ok: Date.now() - Date.parse(l.generated) < 6 * 36e5, note: `Last built ${fmtWhen(Date.parse(l.generated))}.` } : { ok: false, note: 'No feed found yet.' }; },
      h('ol', {}, h('li', {}, 'This adds a free GitHub Action that collects headlines and US economic figures about every half hour.'),
        h('li', {}, 'Uploading files by drag and drop can skip the hidden .github folder. If the Actions tab shows nothing, choose Add file, then Create new file, name it .github/workflows/feeds.yml, and paste in the text of feeds.yml from the zip.'),
        h('li', {}, 'In your JARVIS repo open the Actions tab, enable workflows, pick “Live feeds”, and tap Run workflow.'),
        h('li', {}, 'GitHub pauses scheduled workflows after 60 days without repo activity. Running it again turns it back on.')),
      h('label', { class: 'field' }, h('span', {}, 'Feed repo (owner/name)'), h('input', { value: s.liveRepo, placeholder: feeds.liveRepo(), onchange: e => { s.liveRepo = e.target.value.trim(); save(true); } })),
      ext(`https://github.com/${feeds.liveRepo()}/actions`, 'Open Actions', 'btn small')),
    step('hands', 'JARVIS Hands (let me click and type in your browser)', () => ({ ok: hands.available(), note: hands.available() ? 'Connected.' : 'Not detected. Desktop Chrome, Edge or Brave only.' }),
      h('button', { class: 'primary small', onclick: () => downloads.hands().then(() => toast('Downloaded. Unzip it, then follow the steps below.'), e => toast(e.message)) }, 'Download Hands (.zip)'),
      h('ol', {}, h('li', {}, 'Unzip the download.'), h('li', {}, 'Type chrome://extensions (or edge://extensions) in the address bar and turn on Developer mode.'), h('li', {}, 'Choose Load unpacked and pick the jarvis-hands folder.'), h('li', {}, 'Reload JARVIS.'))),
    step('computer', '7. Connect your computer', async () => { if (!remote.paired()) return { ok: false, note: 'Not paired yet.' }; const st = await remote.api('/api/status'); return { ok: true, note: `Connected to ${st.host} (${st.os}).` }; },
      h('ol', {}, h('li', {}, 'On your computer, install Python 3 from python.org. On Windows tick “Add Python to PATH”.'), h('li', {}, 'Tap Download JARVIS desktop below and unzip it. No GitHub account needed.'),
        h('li', {}, 'Open the jarvis folder. Windows: double-click companion/start_windows.bat. Mac or Linux: run the line below inside the unzipped folder.'), h('li', {}, 'It prints a link ending in #pair=… . Open that link on the computer. You are paired.'),
        h('li', {}, 'Optional: run it at every login with the second line.')),
      h('button', { class: 'primary small', onclick: () => downloads.desktop().then(() => toast('Downloaded. Unzip it and open the jarvis folder.'), e => toast(e.message)) }, 'Download JARVIS desktop (.zip)'),
      code('sh companion/start_mac_linux.sh'), code('sh companion/start_mac_linux.sh --autostart'),
      muted('Windows equivalent for starting at login: companion\\start_windows.bat --autostart'), h('button', { class: 'small', onclick: () => go('remote') }, 'Open the Remote tab')),
    step('tailscale', '8. Tailscale (reach your computer from anywhere)', async () => {
      if (!remote.paired()) return { ok: false, note: 'Finish step 7 first.' };
      const t = (await info()).tailscale;
      tsStatus.replaceChildren(...(t.url ? [h('p', {}, 'Your private address:'), code(t.url), t.pair ? h('p', {}, 'Open this on your phone to pair it. Treat it like a password.') : null, t.pair ? code(t.pair) : null, t.qr ? h('img', { class: 'qr', alt: 'QR code to pair your phone', src: t.qr }) : null] : []));
      return { ok: t.serving, note: !t.installed ? 'Tailscale is not installed on the computer.' : !t.loggedIn ? 'Tailscale is installed. Sign in to it on the computer.' : t.serving ? 'Tailscale is sharing JARVIS privately.' : 'Signed in. Press the button to share JARVIS to your own devices.' };
    }, h('ol', {}, h('li', {}, 'Install Tailscale on the computer and sign in.'), h('li', {}, 'Install Tailscale on your phone and sign in with the same account.'), h('li', {}, 'Press “Turn on for my devices”. If it prints a link asking you to enable HTTPS, open it, approve, and press again.'), h('li', {}, 'Open the pairing link on your phone, or scan the code, then add the page to your Home Screen.')),
      h('div', { class: 'bar' }, ext('https://tailscale.com/download', 'Download Tailscale', 'btn small'),
        h('button', { class: 'primary small', onclick: async e => {
          e.target.disabled = true;
          try { const r = await remote.api('/api/setup/tailscale', {}, { timeout: 40000 }); toast(r.message); if (r.link) window.open(r.link, '_blank', 'noopener'); }
          catch (x) { toast(x.message); }
          e.target.disabled = false;
        } }, 'Turn on for my devices')), tsStatus, muted('This uses “tailscale serve”, which is private to your own devices. Never use “funnel” for JARVIS.')),
    step('ntfy', '9. Alerts on your phone', () => ({ ok: !!s.ntfyTopic, note: s.ntfyTopic ? 'ntfy is set up.' : 'Optional.' }),
      muted('Free, through the ntfy app.'), h('button', { class: 'small', onclick: () => go('connect') }, 'Open Connections')),
    step('ai', '10. Optional AI brain', () => ({ ok: document.querySelector('#ai-pill')?.classList.contains('on'), note: 'Everything above works without AI.' }),
      muted('For open-ended writing and reasoning, add a free local model with Ollama or your own API key.'), h('button', { class: 'small', onclick: () => go('connect') }, 'Open Connections')),
    card('Other apps and services', h('button', { onclick: () => go('connect') }, 'Search everything you can connect')),
    onPages ? null : muted(`You are using JARVIS from ${here}. Settings and keys here are separate from your github.io copy.`));
}
