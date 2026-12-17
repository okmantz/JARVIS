// Live data, research folders, alerts, chess, languages, Bible study and setup. All of it works without AI.
import { state, save, add, getSecret } from './store.js';
import { parse } from './nlu.js';
import * as feeds from './feeds.js';
import * as knowledge from './knowledge.js';
import * as folders from './folders.js';
import * as alerts from './alerts.js';
import * as bible from './bible.js';
import * as chess from './chessgame.js';
import * as lang from './lang.js';
import * as remote from './remote.js';
import * as more from './connectors2.js';
import { research, translate, readPage } from './research.js';
import * as builder from './builder.js';
import * as browse from './browse.js';
import * as brain from './brain.js';
import { coinId } from './asks.js';
import { findApp } from './directory.js';
import { ui, reply, openReply, pick } from './core.js';

const { stamp } = feeds;
const link = (name, url) => ({ name, url });
const view = (name, v) => ({ name, view: v });
const cmd = name => ({ name, cmd: name });
const money = n => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 4 : 2 })}`;
const dateName = d => new Date(`${d}T12:00`).toLocaleDateString([], { weekday: 'long' });

/* ---------- weather ---------- */
function dayIndex(days, word) {
  if (word === 'tomorrow') return 1;
  if (!word || word === 'today') return 0;
  const i = days.findIndex(d => dateName(d.date).toLowerCase() === word);
  return i < 0 ? 0 : i;
}
async function weather({ city, day = 'today', focus = '' }) {
  const f = await feeds.forecast(city);
  const deg = state.settings.units === 'f' ? '°F' : '°C';
  const line = d => `${dateName(d.date)}: ${d.sky}, high ${d.high}°, low ${d.low}°, ${d.rain}% rain`;
  const extra = { links: [view('Live dashboard', 'live')] };
  let say;
  if (day === 'week') say = `The next week in ${f.place}.`, extra.list = f.days.slice(0, 8).map(line);
  else if (day === 'hourly') say = `The next hours in ${f.place}.`, extra.list = f.hours.slice(0, 12).filter((_, i) => i % 2 === 0).map(h => `${new Date(h.time).toLocaleTimeString([], { hour: 'numeric' })}: ${h.temp}${deg}, ${h.sky}, ${h.rain}% rain`);
  else if (day === 'weekend') {
    const w = f.days.filter(d => ['Saturday', 'Sunday'].includes(dateName(d.date))).slice(0, 2);
    say = `This weekend in ${f.place}: ${w.map(line).join('. ')}.`;
  } else {
    const i = dayIndex(f.days, day), d = f.days[i];
    const when = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dateName(d.date);
    if (focus === 'rain') say = `${d.rain >= 50 ? 'Yes, take an umbrella.' : d.rain >= 25 ? 'Possibly.' : 'Unlikely.'} ${when} in ${f.place} has a ${d.rain}% chance of rain, ${d.sky}.`;
    else if (focus === 'snow') say = d.snow > 0 ? `Yes. ${when} in ${f.place} expects ${d.snow} ${state.settings.units === 'f' ? 'inches' : 'cm'} of snow.` : `No snow expected ${when.toLowerCase()} in ${f.place}.`;
    else say = i === 0 ? `It’s ${f.now.temp}${deg} and ${f.now.sky} in ${f.place}, feels like ${f.now.feels}${deg}. Today’s high is ${d.high}°, low ${d.low}°, ${d.rain}% chance of rain.`
      : `${when} in ${f.place}: ${d.sky}, high ${d.high}${deg}, low ${d.low}${deg}, ${d.rain}% chance of rain, wind up to ${d.wind} ${state.settings.units === 'f' ? 'mph' : 'km/h'}.`;
  }
  const warn = f.us ? await feeds.warnings(city).catch(() => []) : [];
  if (warn.length) say += ` Active warning: ${warn[0].event}.`;
  return reply(`${say} (Open-Meteo, ${stamp(f.at)})`, extra);
}

/* ---------- sports ---------- */
export const gameLine = g => g.state === 'pre' ? `${g.away.name} at ${g.home.name} · ${g.detail.replace(/^\d+\/\d+ - /, '') || stamp(g.start)}${g.tv ? ` · ${g.tv}` : ''}`
  : `${g.away.name} ${g.away.score}, ${g.home.name} ${g.home.score} · ${g.detail}`;
const dateFor = word => word === 'tomorrow' ? feeds.addDays(1) : word === 'yesterday' ? feeds.addDays(-1) : word && word !== 'today' && word !== 'week' && word !== 'weekend'
  ? [0, 1, 2, 3, 4, 5, 6].map(n => feeds.addDays(n)).find(d => d.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase() === word) || new Date() : new Date();
async function games({ leagues, day }) {
  const from = day === 'weekend' ? feeds.addDays((6 - new Date().getDay() + 7) % 7) : dateFor(day);
  const to = day === 'week' ? feeds.addDays(6) : day === 'weekend' ? feeds.addDays(1, from) : null;
  const boards = (await Promise.allSettled(leagues.map(l => feeds.scores(l, from, to ? { to } : {})))).filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!boards.length) throw new Error('I couldn’t reach the scoreboard.');
  const live = boards.filter(b => b.games.length);
  const when = day === 'today' ? 'today' : day === 'weekend' ? 'this weekend' : day === 'week' ? 'this week' : day;
  if (!live.length) return reply(`No ${boards.map(b => b.label).join(' or ')} games ${when}.`, { links: [view('Live dashboard', 'live')] });
  return reply(`${live.map(b => `${b.games.length} ${b.label} game${b.games.length > 1 ? 's' : ''}`).join(', ')} ${when}.`, {
    cards: live.map(b => ({ type: 'games', title: b.label, sub: `ESPN, ${stamp(b.at)}`, sections: [{ h: '', items: b.games.slice(0, 40).map(gameLine) }], actions: [{ name: 'Alert me on a team', cmd: `notify me when the ${b.games[0].home.short || b.games[0].home.name} game starts` }] })),
    list: live.flatMap(b => b.games.slice(0, 15).map(gameLine)),
  });
}
async function team({ league, team: name, day }) {
  const has = t => t.name.toLowerCase().includes(name) || t.short.toLowerCase() === name;
  const want = day === 'yesterday' ? { from: -1, to: -1 } : day === 'today' ? { from: 0, to: 0 } : day === 'tomorrow' ? { from: 1, to: 1 } : { from: -7, to: 9 };
  const board = await feeds.scores(league, feeds.addDays(want.from), { to: feeds.addDays(want.to) });
  const mine = board.games.filter(g => has(g.away) || has(g.home));
  const title = name.replace(/\b\w/g, c => c.toUpperCase());
  if (!mine.length) return reply(`I don’t see a ${title} game ${day ? `for ${day}` : 'in the past week or the coming days'}. (ESPN, ${stamp(board.at)})`);
  const liveNow = mine.find(g => g.state === 'in'), last = [...mine].reverse().find(g => g.completed), next = mine.find(g => g.state === 'pre');
  const out = [liveNow && `Right now: ${gameLine(liveNow)}`, last && `Last game: ${gameLine(last)}`, next && `Next: ${gameLine(next)} on ${new Date(next.start).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}`].filter(Boolean);
  return reply(`${out.join('. ')}. (ESPN, ${stamp(board.at)})`, { links: [cmd(`notify me when the ${name} game starts`)] });
}
async function standings({ league }) {
  const s = await feeds.standings(league);
  if (!s.groups.length) return reply(`No ${s.label} standings are posted right now.`);
  return reply(`${s.label} standings.`, { cards: s.groups.slice(0, 8).map(g => ({ type: 'games', title: g.name, sub: `ESPN, ${stamp(s.at)}`, sections: [{ h: '', ordered: true, items: g.rows.slice(0, 16).map(r => `${r.team} ${[r.wins, r.losses, r.ties].filter(v => v != null).join('-')}${r.points ? ` · ${r.points} pts` : ''}`) }] })) });
}

/* ---------- news, money, government ---------- */
async function news({ topic }) {
  const n = await feeds.news(topic || 'top');
  if (!n.items.length) return openReply(`I found nothing recent on ${n.label}`, `https://news.google.com/search?q=${encodeURIComponent(n.label)}`, 'Google News');
  return reply(`${n.label}: the latest, from ${n.via}.`, { links: [...n.items.slice(0, 7).map(i => link(`${i.title} · ${i.source}`, i.url)), cmd(`watch news about ${topic && !feeds.NEWS[topic] ? topic : n.label.toLowerCase()}`)] });
}
async function econ({ which }) {
  const e = await feeds.economy();
  const pickIds = { inflation: ['inflation'], unemployment: ['unemployment'], jobless: ['unemployment'], mortgage: ['mortgage'], 'fed funds': ['fedfunds'], 'federal funds': ['fedfunds'], interest: ['fedfunds', 'mortgage', 't10'], '10-year': ['t10'], '10 year': ['t10'], treasury: ['t10', 't2'], gas: ['gas'], gasoline: ['gas'], diesel: ['diesel'], gdp: ['gdp'], oil: ['oil'] }[which];
  const rows = pickIds ? e.rows.filter(r => pickIds.includes(r.id)) : e.rows;
  if (!rows.length) return reply(`I don’t have a ${which} figure yet. Turn on the live feed (Setup, “Live feed”) for monthly and daily US series.`, { links: [view('Setup', 'setup')] });
  const fmt = r => `${r.label}: ${r.unit === '$' ? money(r.value) : `${r.value}${r.unit}`} (${r.date})`;
  const list = rows.map(fmt);
  if (!which && e.markets.length) list.push(...e.markets.map(m => `${m.label}: ${m.value.toLocaleString('en-US')} (${m.change >= 0 ? '+' : ''}${m.change}%)`));
  return reply(rows.length === 1 ? `${fmt(rows[0])}. Source: ${e.via}.` : `The numbers, from ${e.via}.`, rows.length === 1 ? {} : { list });
}
async function quote({ symbol }) {
  const coin = coinId(symbol);
  if (coin) { const c = (await feeds.cryptoPrices([coin])).rows[0]; return reply(`${symbol}: ${money(c.price)}, ${c.change >= 0 ? 'up' : 'down'} ${Math.abs(c.change).toFixed(1)}% today. (CoinGecko)`); }
  try {
    const x = await feeds.quote(symbol);
    return reply(`${x.symbol}: ${money(x.price)}${x.change != null ? `, ${x.change >= 0 ? 'up' : 'down'} ${Math.abs(x.change).toFixed(2)}%` : ''}. (${x.source}, ${stamp(x.at)})`, { links: [cmd(`alert me when ${x.symbol} goes above ${Math.round(x.price * 1.05)}`)] });
  } catch (e) { return reply(e.message, { links: [view('Connect Finnhub', 'connect'), link(`Open ${symbol} on TradingView`, `https://www.tradingview.com/symbols/${encodeURIComponent(symbol)}/`)] }); }
}
async function government({ term, orders }) {
  const r = await feeds.federalRegister(term, { presidential: orders });
  if (!r.items.length) return reply('Nothing matched in the Federal Register.');
  return reply(`${orders ? 'Latest presidential documents' : 'Latest Federal Register entries'}${term ? ` about ${term}` : ''}.`, { links: r.items.slice(0, 7).map(i => link(`${i.date}: ${i.title}`.slice(0, 140), i.url)) });
}

/* ---------- folders ---------- */
const need = name => { const f = folders.find(name); if (!f) throw new Error(`I don’t have a folder called “${name}”. Say “create a folder called ${name}”.`); return f; };
const folderSkills = {
  folder_list: () => state.folders.length ? reply(`You have ${state.folders.length} folder${state.folders.length > 1 ? 's' : ''}.`, { list: state.folders.map(f => `${folders.path(f)} (${folders.items(f.id).length})`).sort(), links: [view('Open research', 'research')] })
    : reply('No folders yet. Say “create a folder called Trading”.', { links: [view('Open research', 'research')] }),
  folder_new: ({ name, parent }) => {
    const { folder, made } = folders.create(parent ? `${parent}/${name}` : name);
    return reply(made ? `Created the ${folders.path(folder)} folder.` : `You already have ${folders.path(folder)}.`, { links: [view('Open research', 'research')] });
  },
  folder_rename: ({ name, to }) => { const f = need(name); const was = f.name; folders.rename(f, to); return reply(`Renamed ${was} to ${f.name}.`); },
  folder_delete: async ({ name }) => {
    const f = need(name);
    if (!(await ui.confirm(`Delete the folder “${folders.path(f)}”?\nThe research inside is kept.`))) return reply('Kept it.');
    folders.drop(f); return reply(`Deleted the ${f.name} folder. Everything in it is still in your research.`);
  },
  folder_open: ({ name }) => {
    const f = need(name), list = folders.items(f.id);
    ui.openFolder?.(f.id);
    return reply(`${folders.path(f)}: ${list.length} research item${list.length === 1 ? '' : 's'}.`, { list: list.slice(0, 12).map(r => r.topic), links: [view('Open folder', 'research')] });
  },
  folder_move: ({ what, folder }) => {
    const item = folders.findResearch(what) || state.docs.find(d => d.title.toLowerCase().includes(what.toLowerCase()));
    if (!item) return reply(`I couldn’t find research or a document called “${what}”.`);
    const f = folders.find(folder) || folders.create(folder).folder;
    folders.move(item, f);
    return reply(`Filed “${item.topic || item.title}” in ${folders.path(f)}.`, { links: [view('Open research', 'research')] });
  },
  folder_sort: () => { const n = folders.autofile(), left = folders.unfiled().length; return reply(n ? `Filed ${n} item${n > 1 ? 's' : ''}. ${left} still loose.` : left ? `I couldn’t match the ${left} loose item${left > 1 ? 's' : ''} to a folder. Drag them in on the Research screen.` : 'Everything is already filed.', { links: [view('Open research', 'research')] }); },
};

/* ---------- alerts ---------- */
const made = a => { alerts.create(a); ui.askNotify?.(); return reply(`Alert set: ${alerts.describe(a)}. I check while JARVIS is open${state.settings.ntfyTopic ? ' and push it to your phone' : ''}.`, { links: [view('Alerts', 'alerts')] }); };
const alertSkills = {
  alerts_show: () => { const n = state.notifications.filter(x => !x.read); alerts.markRead(); ui.go?.('alerts'); return reply(n.length ? `${n.length} new notification${n.length > 1 ? 's' : ''}.` : `No new notifications. ${state.alerts.filter(a => a.on).length} alerts are watching.`, { list: n.slice(0, 8).map(x => `${x.title}${x.body ? `: ${x.body}` : ''}`), links: [view('Alerts', 'alerts')] }); },
  alert_delete: ({ what }) => {
    const w = what.toLowerCase().replace(/^(?:all|every)$/, '');
    const gone = state.alerts.filter(a => !w || alerts.describe(a).toLowerCase().includes(w) || a.type === w);
    state.alerts = state.alerts.filter(a => !gone.includes(a)); save();
    return reply(gone.length ? `Removed ${gone.length} alert${gone.length > 1 ? 's' : ''}.` : `No alert matches “${what}”.`, { links: [view('Alerts', 'alerts')] });
  },
  alert_price: ({ name, target, direction }) => {
    const coin = coinId(name);
    return made(coin ? { type: 'price', kind: 'crypto', symbol: coin, name: name.toUpperCase(), target, direction } : { type: 'price', kind: 'stock', symbol: name.toUpperCase(), name: name.toUpperCase(), target, direction });
  },
  alert_warning: ({ city }) => made({ type: 'warning', city }),
  alert_weather: a => made({ type: 'weather', ...a }),
  alert_news: ({ query }) => made({ type: 'news', query }),
  alert_web: ({ url }) => made({ type: 'web', url: /^https?:/i.test(url) ? url : `https://${url}` }),
  alert_briefing: ({ time }) => made({ type: 'briefing', time }),
  alert_game: ({ league, team }) => made({ type: 'game', league, team }),
};

/* ---------- Bible ---------- */
const passageCard = p => ({ type: 'bible', title: p.label, sub: bible.VERSIONS[p.version], sections: [{ h: '', text: p.verses.map(v => `${v.n}  ${v.text}`).join('\n') }], actions: [{ name: 'Cross-references', cmd: `cross references for ${p.book} ${p.c}:${p.from}` }, { name: 'Study this', cmd: `bible study on ${p.book} ${p.c}` }, { name: 'Open in RSTL', url: bible.readLink(p) }] });
async function read({ ref, version }) {
  const r = bible.parseRef(ref), p = r && await bible.passage(r, version || state.settings.bibleVersion || 'bsb');
  if (!p) return reply(`I couldn’t find “${ref}”.`);
  const spoken = p.verses.length <= 6 ? p.verses.map(v => v.text).join(' ') : `${p.verses.slice(0, 3).map(v => v.text).join(' ')} The rest is on screen.`;
  return reply(`${p.label}. ${spoken}`, { cards: [passageCard(p)] });
}
const studyCard = s => ({ type: 'bible', title: s.title, sub: s.kicker, text: s.hook, sections: [
  { h: 'The comfortable reading', text: s.comfortable.join('\n\n') }, { h: 'The fracture', text: s.fracture.join('\n\n') }, { h: 'Digging deeper', text: s.dig.join('\n\n') },
  { h: 'Voices', items: s.voices }, { h: 'Pushback', text: s.pushback.join('\n\n') }, { h: 'Questions', items: s.questions, ordered: true }, { h: 'Practice', text: s.practice }].filter(x => x.text || x.items?.length),
  actions: s.refs.slice(0, 2).map(r => ({ name: `Read ${r}`, cmd: `read ${r.replace('–', '-')}` })).concat({ name: 'Open RSTL', url: bible.root() }) });
const VOTD = ['John 3:16', 'Psalms 23:1-3', 'Romans 8:28', 'Philippians 4:6-7', 'Proverbs 3:5-6', 'Isaiah 41:10', 'Matthew 11:28-30', 'Joshua 1:9', 'Jeremiah 29:11', 'Romans 12:2', '1 Corinthians 13:4-7', 'Micah 6:8', 'Psalms 46:10', 'Matthew 6:33-34', 'Galatians 5:22-23', 'Hebrews 11:1', 'James 1:2-4', '1 John 4:18-19', 'Ecclesiastes 3:1-4', 'Matthew 5:3-10', 'Lamentations 3:22-23', 'Romans 5:3-5', '2 Timothy 1:7', 'Psalms 139:13-14'];
const bibleSkills = {
  bible_read: read,
  bible_votd: () => read({ ref: VOTD[Math.floor(Date.now() / 864e5) % VOTD.length] }),
  bible_xref: async ({ ref }) => {
    const r = bible.parseRef(ref), p = r && await bible.passage({ ...r, from: r.from || 1, to: r.from || 1 }, 'bsb');
    if (!p) return reply(`I couldn’t find “${ref}”.`);
    const list = await bible.crossRefs(p, 8);
    return list.length ? reply(`Cross-references for ${p.label}.`, { cards: [{ type: 'bible', title: p.label, sub: p.verses[0].text, sections: [{ h: 'Connected passages', items: list.map(x => `${x.label}: ${x.text}`) }] }] }) : reply(`I have no cross-references for ${p.label}.`);
  },
  bible_search: async ({ words }) => {
    const hits = await bible.search(words, state.settings.bibleVersion || 'bsb');
    return hits.length ? reply(`${hits.length} passages for “${words}”.`, { cards: [{ type: 'bible', title: words, sub: 'Closest matches', sections: [{ h: '', items: hits.map(x => `${x.label}: ${x.text}`) }] }] }) : reply(`I found no verse with “${words}”.`);
  },
  bible_about: async ({ topic }) => {
    const [s, q, hits] = await Promise.all([bible.study(topic).catch(() => null), bible.bigQuestion(topic).catch(() => null), bible.search(topic, state.settings.bibleVersion || 'bsb', 8)]);
    const cards = [];
    if (hits.length) cards.push({ type: 'bible', title: `Verses on ${topic}`, sections: [{ h: '', items: hits.map(x => `${x.label}: ${x.text}`) }] });
    if (s) cards.push(studyCard(s));
    if (q) cards.push({ type: 'bible', title: q.question, sub: q.why, sections: [{ h: 'Positions', items: q.positions }] });
    return cards.length ? reply(`Here is what I found on ${topic}: the passages themselves${s ? ', a full study' : ''}${q ? ' and the main positions' : ''}.`, { cards }) : reply(`I found nothing on “${topic}”. Try a single word such as forgiveness or money.`);
  },
  bible_study: async ({ topic }) => {
    const s = await bible.study(topic);
    if (s) return reply(`${topic ? 'Study' : 'Today’s study'}: ${s.title}. ${s.hook} Start with ${s.refs[0] || 'the passage'}.`, { cards: [studyCard(s)] });
    const r = bible.parseRef(topic);
    if (r && await bible.passage(r).catch(() => null)) return [await read({ ref: topic }), reply('Read it slowly, then ask yourself: what did the first hearers understand, what surprises you, and what would change if you took it seriously this week?', { links: [cmd(`cross references for ${topic}:1`), link('Full study in RSTL', bible.root())] })];
    return bibleSkills.bible_about({ topic });
  },
};

/* ---------- chess ---------- */
const board = () => ({ links: [view('Open the board', 'chess')] });
export async function chessMove(move) {
  const g = await chess.current();
  if (g.isGameOver()) return reply(`${chess.result(g)} Say “play chess” for a new game.`, board());
  const found = await chess.findMove(move);
  if (!found) return reply(`${move} isn’t legal here.`, board());
  const puzzle = await chess.puzzleMove(found);
  if (puzzle) {
    if (!puzzle.right) return reply('Not the best move. Try again, or ask for a hint.', board());
    return reply(puzzle.done ? 'Solved. Say “next puzzle” for another.' : `Right. They answer ${chess.say(puzzle.answer)}. Keep going.`, board());
  }
  await chess.play(found);
  if (g.isGameOver()) return reply(`${chess.say(found)}. ${chess.result(g)}`, board());
  const answer = await chess.engineMove();
  return reply(`${answer ? `I play ${chess.say(answer)}.` : ''}${g.isGameOver() ? ` ${chess.result(g)}` : g.inCheck() ? ' Check.' : ''}`.trim(), board());
}
const chessSkills = {
  chess_new: async ({ side, level }) => {
    const { reply: first } = await chess.newGame(side, level);
    ui.go?.('chess');
    return reply(`New game. You have ${side === 'b' ? 'Black' : 'White'}, level ${chess.saved().level}, ${chess.levelOf(chess.saved().level).name}.${first ? ` I open with ${chess.say(first)}.` : ' Your move.'}`, board());
  },
  chess_move: ({ move }) => chessMove(move),
  chess_undo: async () => reply(await chess.undo() ? 'Took it back.' : 'There is nothing to take back.', board()),
  chess_hint: async () => {
    const p = chess.saved()?.puzzle;
    if (p) { const s = p.solution[p.step]; return reply(`Look at the piece on ${s.slice(0, 2)}.`, board()); }
    const a = await chess.analyze(13);
    return reply(a.lines[0] ? `Best is ${a.lines[0].moves[0]}. ${a.verdict}.` : a.verdict, board());
  },
  chess_analyze: async ({ input }) => {
    if (input) await chess.load(input);
    const g = await chess.current();
    const a = await chess.analyze();
    const list = a.lines.map((l, i) => `${i + 1}. ${l.moves.join(' ')} · ${l.eval}`);
    const links = [view('Open the board', 'chess'), ...(g.history().length > 5 ? [{ name: 'Review the whole game', act: 'chessReview' }] : [])];
    return reply(a.lines.length ? `${a.turn} to move. ${a.verdict}. Best: ${a.lines[0].moves[0]}.` : a.verdict, { list, links });
  },
  chess_puzzle: async () => { const p = await chess.puzzle(); ui.go?.('chess'); return reply(`Puzzle, rated ${p.rating}. ${p.turn} to move and find the best move.`, board()); },
  chess_opening: async ({ name }) => {
    const o = await chess.opening(name);
    if (o.list) return reply('Which opening? Here are the ones you can study.', { list: o.list.slice(0, 24), links: [link('Open CHESS-COACH', chess.coachLink())] });
    const h = o.hit;
    return reply(`${h.name}. ${h.tagline || ''}`, { cards: [{ type: 'chess', title: h.name, sub: h.level, text: h.tagline, sections: [{ h: 'Ideas', items: h.ideas || [] }, ...(o.main ? [{ h: 'Main line', text: o.main }] : [])], actions: [{ name: 'Play it', cmd: 'play chess' }, { name: 'Drill in CHESS-COACH', url: chess.coachLink('#/learn') }] }] });
  },
};

/* ---------- languages ---------- */
let session = null;
export const studying = () => session;
const spoken = (code, text) => ({ text, lang: lang.TTS[code] });
const wordItem = w => `${w.t}${w.pron ? ` (${w.pron})` : ''}: ${w.en}${w.ex ? ` · ${w.ex} = ${w.exEn}` : ''}`;
function ask() {
  const w = session.items[session.i];
  session.answer = session.i % 2 ? w.t : w.en;
  return session.i % 2 ? reply(`How do you say “${w.en}” in ${lang.NAMES[session.code]}?`) : reply(`What does “${w.t}” mean?`, { speech: [spoken(session.code, w.t)] });
}
const turn = () => {
  const step = session.conv.steps[session.i];
  return reply(`They say: ${step.npc.t} (${step.npc.n}) Your turn.`, { speech: [spoken(session.code, step.npc.t)], links: [...step.options].sort(() => Math.random() - .5).map(o => ({ name: o.t, cmd: o.t })) });
};
export async function answer(input) {
  const s = session;
  if (/^(?:stop|quit|exit|end|done|enough)(?: (?:the )?(?:quiz|lesson|conversation|practice))?$/i.test(input.trim())) { session = null; return [reply(s.type === 'quiz' ? `Stopped. You got ${s.right} of ${s.i}.` : 'Good practice. We’ll pick it up again.')]; }
  if (/^(?:skip|pass|i don'?t know|no idea)$/i.test(input.trim())) input = '';
  if (s.type === 'quiz') {
    const good = lang.matches(input, s.answer), p = lang.progress(s.code);
    p.asked++; if (good) { p.right++; s.right++; } save();
    const fb = reply(good ? pick(['Correct.', 'Yes.', 'Right.']) : `It’s “${s.answer}”.`, s.i % 2 ? { speech: [spoken(s.code, s.answer)] } : {});
    s.i++;
    if (s.i >= s.items.length) { session = null; return [fb, reply(`Quiz done: ${s.right} of ${s.items.length}.`, { links: [cmd(`quiz me in ${lang.NAMES[s.code].toLowerCase()}`)] })]; }
    return [fb, ask()];
  }
  const step = s.conv.steps[s.i], good = lang.replyFits(input, step);
  const fb = reply(good ? `Nice. “${step.model.t}” means ${step.model.n}` : `A natural answer is “${step.model.t}” (${step.model.n})`, { speech: [spoken(s.code, step.model.t)] });
  s.i++;
  if (s.i >= s.conv.steps.length) { session = null; return [fb, reply('That’s the whole conversation.', { links: [cmd(`practice conversation in ${lang.NAMES[s.code].toLowerCase()}`)] })]; }
  return [fb, turn()];
}
/** During a quiz or role-play, plain text is your answer; real commands still work. */
export async function intercept(text) {
  if (!session) return null;
  const expected = session.type === 'quiz' ? session.answer : session.conv.steps[session.i].model.t;
  const p = parse(text);
  const isCommand = p && !['fact', 'stop', 'chess_move', 'open'].includes(p.intent) && !lang.matches(text, expected) && !(session.type === 'talk' && session.conv.steps[session.i].options.some(o => o.t === text));
  return isCommand ? null : answer(text);
}
const langSkills = {
  lang_say: async ({ text, lang: code }) => {
    const hit = await lang.find(code, text);
    if (hit) return reply(`In ${lang.NAMES[code]}: ${hit.t}${hit.pron ? ` (${hit.pron})` : ''}.${hit.ex ? ` For example: ${hit.ex} = ${hit.exEn}` : ''}`, { copy: hit.t, speech: [spoken(code, hit.t)] });
    let said;
    try { said = await translate(text, code === 'zh' ? 'zh-CN' : code); }
    catch { return reply(`“${text}” isn’t in my offline ${lang.NAMES[code]} word list, and the translation service didn’t answer. Try again when you’re online.`); }
    return reply(`In ${lang.NAMES[code]}: ${said}`, { copy: said, speech: [spoken(code, said)] });
  },
  lang_lesson: async ({ lang: code, topic }) => {
    const words = await lang.lesson(code, topic);
    return reply(`Six ${lang.NAMES[code]} words. Say them after me.`, { list: words.map(wordItem), speech: words.map(w => spoken(code, w.t)), links: [cmd(`quiz me in ${lang.NAMES[code].toLowerCase()}`), cmd(`practice conversation in ${lang.NAMES[code].toLowerCase()}`), link('Open LINGUA', lang.appLink())] });
  },
  lang_quiz: async ({ lang: code, topic }) => { session = { type: 'quiz', code, items: await lang.quizSet(code, topic), i: 0, right: 0 }; return [reply(`${lang.NAMES[code]} quiz, ${session.items.length} questions. Say “stop” any time.`), ask()]; },
  lang_talk: async ({ lang: code }) => { const conv = await lang.conversation(code); session = { type: 'talk', code, conv, i: 0 }; return [reply(`${conv.title}. ${conv.scenario} Say “stop” any time.`), turn()]; },
  lang_grammar: async ({ lang: code, topic }) => {
    const g = await lang.grammar(code, topic);
    return reply(`${g.title}. ${g.summary || ''}`, { cards: [{ type: 'lesson', title: g.title, sub: `${lang.NAMES[code]} ${g.level || ''}`, text: g.summary, sections: [{ h: '', text: (g.body || []).join('\n\n').replace(/\*\*/g, '') }] }] });
  },
};

/* ---------- setup, connections, computer ---------- */
const deviceSkills = {
  setup: ({ topic }) => { ui.go?.('setup'); return reply(topic === 'tailscale' ? 'I opened Setup at the phone and Tailscale steps. Work down the list and tap Check after each one.' : 'I opened Setup. Each step checks itself and tells you what is left.', { links: [view('Setup', 'setup')] }); },
  connect_app: ({ name }) => {
    const hit = name && findApp(name);
    ui.openConnection?.(hit ? hit.name : name || '');
    if (!hit) return reply(name ? `I opened Connections and searched for ${name}.` : 'Here is everything you can connect.', { links: [view('Connections', 'connect')] });
    return reply(`${hit.name}: ${hit.how}.`, { list: hit.steps, links: [view('Connections', 'connect'), link(`Open ${hit.name}`, hit.url)] });
  },
  pc_app: async ({ name }) => {
    if (!remote.paired()) return reply(`To open ${name} on your computer, pair it first.`, { links: [view('Setup', 'setup')] });
    await remote.action('app', name);
    return reply(`Opening ${name} on your computer.`);
  },
  smart_home: async ({ name, on }) => {
    if (!more.haReady()) return reply('Connect Home Assistant and I can run your lights and plugs.', { links: [view('Connect', 'connect')] });
    const done = await more.haSwitch(name, on);
    return reply(`Turned ${on ? 'on' : 'off'} ${done.join(', ')}.`);
  },
  trello_add: async ({ title }) => more.trelloReady() ? reply(`Added “${title}” to Trello.`, { links: [link('Open card', await more.trelloAdd(title))] }) : reply('Connect Trello first.', { links: [view('Connect', 'connect')] }),
  linear_add: async ({ title }) => {
    if (!getSecret('linear')) return reply('Connect Linear first.', { links: [view('Connect', 'connect')] });
    const i = await more.linearIssue(title);
    return reply(`Created ${i.identifier}: ${title}.`, { links: [link('Open issue', i.url)] });
  },
  goto: ({ view }) => { ui.go?.(view); return reply('Here it is.', { links: [{ name: 'Open', view }] }); },
  shortcut: ({ name, input }) => {
    const url = `shortcuts://run-shortcut?name=${encodeURIComponent(name)}${input ? `&input=text&text=${encodeURIComponent(input)}` : ''}`;
    return reply(`Run your “${name}” shortcut.`, { links: [link(`Run ${name}`, url)] });
  },
};

/* ---------- everything else ---------- */
async function fact({ topic }) {
  const a = await knowledge.answer(topic);
  if (!a) return openReply(`I couldn’t pin that down. Searching the web`, `https://www.google.com/search?q=${encodeURIComponent(topic)}`, 'Search Google');
  return reply(a.say, { links: [link(a.source, a.url), cmd(`research ${topic}`)] });
}

export const extraSkills = () => ({
  ...ownSkills,
  weather, games, team, standings, news, econ, quote, government, fact,
  warnings: async ({ city }) => { const list = await feeds.warnings(city); return list.length ? reply(`${list.length} active weather alert${list.length > 1 ? 's' : ''}.`, { list: list.map(w => w.headline), links: [cmd('turn on severe weather alerts')] }) : reply('No active weather warnings for your area.', { links: [cmd('turn on severe weather alerts')] }); },
  air: async ({ city }) => { const a = await feeds.airQuality(city); return reply(`Air quality in ${a.place} is ${a.level}, index ${a.aqi}.`); },
  debt: async () => { const d = await feeds.nationalDebt(); return reply(`The US national debt was $${(d.amount / 1e12).toFixed(2)} trillion on ${d.date}. (US Treasury)`); },
  quakes: async () => { const x = await feeds.quakes(); return reply('Earthquakes of magnitude 4.5 and up in the past day.', { links: x.items.map(i => link(`${i.title} · ${stamp(i.time)}`, i.url)) }); },
  holiday: async () => { const h = await feeds.holidays(); return reply(`Next US holiday: ${h[0].name} on ${h[0].date}.`, { list: h.map(x => `${x.date}: ${x.name}`) }); },
  history: async () => reply('On this day in history.', { list: await feeds.onThisDay() }),
  launches: async () => { const l = await feeds.launches(); return reply('Upcoming rocket launches.', { list: l.items.map(i => `${i.name}: ${new Date(i.when).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`) }); },
  sources: () => reply('These feed me. Each answer says where it came from.', { list: feeds.SOURCES.map(([k, v]) => `${k}: ${v}`), links: [view('Live dashboard', 'live')] }),
  folder_research: async ({ topic, folder }) => {
    const f = folders.find(folder) || folders.create(folder).folder;
    const res = await research(topic);
    add('research', { topic, folder: f.id, results: res.results, links: res.links, summary: res.points.join('\n') });
    return reply(res.points.length ? `Researched ${topic} and filed it in ${folders.path(f)}.` : `I filed ${topic} in ${folders.path(f)}, but the sources returned little.`, { list: res.points.slice(0, 5), links: [view('Open research', 'research')] });
  },
  ...folderSkills, ...alertSkills, ...bibleSkills, ...chessSkills, ...langSkills, ...deviceSkills,
});

/* ---------- the business builder, teaching and hearing ---------- */
const driving = async go => {
  ui.progress('Working in the browser…');
  const r = await go({ confirm: ui.confirm, progress: ui.progress });
  if (r.needHands) {
    const links = [{ name: 'Set up Hands', view: 'setup', id: 'hands' }];
    if (!r.url) return reply('To click and type on websites I need the JARVIS Hands extension (desktop Chrome, Edge or Brave).', { links });
    const opened = openReply(`I opened it. To do ${r.rest.length ? `the rest (${r.rest.join(', ')})` : 'clicking and typing'} for you I need the JARVIS Hands extension`, r.url, 'Open the page');
    return { ...opened, links: [...(opened.links || []), ...links] };
  }
  const did = r.done.length ? `Done: ${r.done.join(', ')}. ` : '';
  if (r.page) return reply(`${did}${r.page.title}. ${r.page.text.replace(/\s+/g, ' ').slice(0, 600)}`);
  return reply(`${did}${r.yourTurn || r.failed || r.stopped || ''}`.trim(), r.yourTurn || r.failed ? { links: [{ name: 'Continue', cmd: 'continue' }] } : {});
};
const ownSkills = {
  browse: ({ steps }) => driving(io => browse.run(steps, io)),
  browse_continue: () => driving(io => browse.resume(io)),
  hands_setup: () => { ui.go?.('setup', 'hands'); return reply('Here is JARVIS Hands. Download it right there, then follow the three steps under the button.', { links: [{ name: 'Go to JARVIS Hands setup', view: 'setup', id: 'hands' }] }); },
  business_guide: () => builder.start(),
  business_resume: () => builder.resumeBuild(),
  teach: ({ text }) => { const s = brain.addSource({ text, title: text.slice(0, 60) }); return reply(`Learned it: “${s.title}”. Ask me about it any time.`, { links: [view('See what I know', 'knowledge')] }); },
  teach_url: async ({ url }) => {
    ui.progress('Reading that page…');
    const page = await readPage(url);
    const s = brain.addSource({ title: page.title, text: page.text, url: page.url });
    return reply(`I studied “${s.title}”. Ask me anything from it.`, { links: [view('See what I know', 'knowledge')] });
  },
  fix_word: ({ wrong, right }) => {
    state.settings.fixes = { ...state.settings.fixes, [wrong.toLowerCase()]: right };
    state.settings.myWords = [...new Set([...(state.settings.myWords || []), right])]; save();
    return reply(`Got it. When I hear “${wrong}” I’ll take it as “${right}”.`);
  },
  know_about: async ({ topic }) => {
    await brain.load();
    const hits = brain.search(topic, 5).filter(h => h.coverage >= .5);
    return hits.length ? reply(`Here is what I have on ${topic}.`, { list: [...new Set(hits.map(h => `${h.title}: ${h.text.slice(0, 180)}`))], links: [view('Open knowledge', 'knowledge')] })
      : reply(`I don’t know about ${topic} yet. I can research it, or you can teach me.`, { links: [cmd(`research ${topic}`), view('Teach me', 'knowledge')] });
  },
};
