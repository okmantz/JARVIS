// Alerts and notifications. Checked every minute while JARVIS is open; pushed to your phone through ntfy if you set it up.
import { state, save, add, uid } from './store.js';
import * as feeds from './feeds.js';

export const TYPES = {
  price: 'Price', weather: 'Weather', warning: 'Severe weather', game: 'Game', news: 'News keyword', briefing: 'Daily briefing', web: 'Page change',
};
const money = n => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 4 : 2 })}`;
export function describe(a) {
  if (a.type === 'price') return `${a.name} ${a.direction} ${money(a.target)}`;
  if (a.type === 'weather') return `${a.what === 'rain' ? 'Rain likely' : a.what === 'snow' ? 'Snow expected' : `Temperature ${a.what} ${a.value}°`}${a.city ? ` in ${a.city}` : ''}`;
  if (a.type === 'warning') return `Severe weather warnings${a.city ? ` for ${a.city}` : ''}`;
  if (a.type === 'game') return `${a.team}: start and final score`;
  if (a.type === 'news') return `News mentioning “${a.query}”`;
  if (a.type === 'briefing') return `Briefing every day at ${a.time}`;
  if (a.type === 'web') return `Changes on ${a.url}`;
  return a.type;
}
export function create(data) {
  return add('alerts', { id: uid(), created: Date.now(), on: true, last: 0, memo: {}, ...data });
}

/* ---------- delivery ---------- */
let deliver = () => {};
export function onNotify(fn) { deliver = fn; }
export async function notify(title, body = '', url = '') {
  const item = { id: uid(), at: Date.now(), title, body, url, read: false };
  state.notifications.unshift(item); state.notifications.length = Math.min(state.notifications.length, 100); save();
  deliver(item);
  await push(title, body, url);
  return item;
}
export async function push(title, body, url) {
  const topic = state.settings.ntfyTopic;
  if (!topic) return false;
  try {
    const res = await fetch(state.settings.ntfyServer || 'https://ntfy.sh', { method: 'POST', body: JSON.stringify({ topic, title, message: body || title, ...(url ? { click: url } : {}) }), signal: AbortSignal.timeout(10000) });
    return res.ok;
  } catch { return false; }
}
export const unread = () => state.notifications.filter(n => !n.read).length;
export function markRead() { let changed = false; for (const n of state.notifications) if (!n.read) { n.read = true; changed = true; } if (changed) save(); }

/* ---------- checking ---------- */
const EVERY = { price: 2, weather: 30, warning: 5, game: 2, news: 20, briefing: 1, web: 30 }; // minutes
/** Each checker returns a list of {title, body, url} and may write to a.memo so it never repeats itself. */
export const checks = {
  async price(a) {
    const now = a.kind === 'stock' ? await feeds.quote(a.symbol) : (await feeds.cryptoPrices([a.symbol])).rows[0];
    if (!now) return [];
    const hit = a.direction === 'above' ? now.price >= a.target : now.price <= a.target;
    const was = a.memo.hit; a.memo.hit = hit; // fire on the crossing, then re-arm once it crosses back
    return hit && !was ? [{ title: `${a.name} is ${money(now.price)}`, body: `It went ${a.direction} your ${money(a.target)} mark.` }] : [];
  },
  async weather(a) {
    const f = await feeds.forecast(a.city), d = f.days[1] || f.days[0];
    const hit = a.what === 'rain' ? d.rain >= 50 : a.what === 'snow' ? d.snow > 0 : a.what === 'below' ? d.low < a.value : d.high > a.value;
    if (!hit || a.memo.day === d.date) return [];
    a.memo.day = d.date;
    return [{ title: `Tomorrow in ${f.place}: ${d.sky}`, body: `High ${d.high}°, low ${d.low}°, ${d.rain}% chance of rain.` }];
  },
  async warning(a) {
    const list = await feeds.warnings(a.city);
    const seen = new Set(a.memo.seen || []);
    const fresh = list.filter(w => !seen.has(w.id));
    a.memo.seen = list.map(w => w.id);
    return fresh.map(w => ({ title: w.event, body: w.headline }));
  },
  async game(a) {
    const out = [], want = a.team.toLowerCase();
    const has = t => t.name.toLowerCase().includes(want) || t.abbr.toLowerCase() === want;
    for (const g of (await feeds.scores(a.league)).games) {
      if (!has(g.away) && !has(g.home)) continue;
      const stage = g.completed ? 'final' : g.state === 'in' ? 'started' : g.start - Date.now() < 3600000 && g.start > Date.now() ? 'soon' : '';
      if (!stage || a.memo[g.id] === stage) continue;
      a.memo[g.id] = stage;
      const line = `${g.away.name} at ${g.home.name}`;
      if (stage === 'final') out.push({ title: `Final: ${g.away.abbr} ${g.away.score}, ${g.home.abbr} ${g.home.score}`, body: line });
      else out.push({ title: stage === 'soon' ? `${line} starts at ${feeds.stamp(g.start)}` : `${line} has started`, body: g.tv ? `On ${g.tv}` : '' });
    }
    return out;
  },
  async news(a) {
    const { items } = await feeds.news(a.query);
    const seen = a.memo.seen;
    const fresh = seen ? items.filter(i => !seen.includes(i.url)) : []; // first run only learns what's already out
    a.memo.seen = [...items.map(i => i.url), ...(seen || [])].slice(0, 80);
    return fresh.slice(0, 3).map(i => ({ title: i.title, body: `${a.query} · ${i.source}`, url: i.url }));
  },
  async briefing(a, env) {
    const now = new Date(), today = now.toDateString();
    const [h, m] = a.time.split(':').map(Number);
    const late = now.getHours() * 60 + now.getMinutes() - (h * 60 + m);
    if (a.memo.day === today || late < 0 || late > 180) return [];
    a.memo.day = today;
    return [{ title: 'Your briefing is ready', body: env?.briefing ? await env.briefing() : '' }];
  },
  async web(a, env) {
    if (!env?.readPage) return [];
    const text = (await env.readPage(a.url)).replace(/\s+/g, ' ').slice(0, 20000);
    let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    const was = a.memo.hash; a.memo.hash = h;
    return was !== undefined && was !== h ? [{ title: 'A page you watch changed', body: a.url, url: a.url }] : [];
  },
};
let running = false;
export async function tick(env, now = Date.now()) {
  if (running) return 0;
  running = true; let sent = 0;
  try {
    for (const a of state.alerts.filter(x => x.on)) {
      if (now - a.last < (EVERY[a.type] || 5) * 60000 - 5000) continue;
      a.last = now;
      try {
        for (const n of await checks[a.type](a, env)) { await notify(n.title, n.body, n.url); sent++; }
        delete a.error;
      } catch (e) { a.error = e.message; }
    }
    save();
  } finally { running = false; }
  return sent;
}
