// The global events heatmap: earthquakes, natural hazards and news hot spots on a drawn world map.
import { h } from './util.js';
import * as feeds from './feeds.js';

const TOP = 80, BOTTOM = -56;
export const THEATERS = [
  { id: 'mideast', name: 'Middle East and Gulf', keys: /\b(iran|israel|gaza|hormuz|houthi|tanker|hezbollah|lebanon|saudi|persian gulf|missile strike)\b/i, box: [44, 20, 63, 38], moves: 'Oil, gold, S&P futures' },
  { id: 'ukraine', name: 'Russia, Ukraine and Black Sea', keys: /\b(ukraine|russia|kyiv|black sea|kremlin|zelensky|putin)\b/i, box: [22, 43, 50, 56], moves: 'Natural gas, wheat, euro, gold' },
  { id: 'taiwan', name: 'Taiwan and South China Sea', keys: /\b(taiwan|south china sea|tsmc|semiconductor|export controls)\b/i, box: [108, 5, 126, 28], moves: 'Nasdaq, chips, yen' },
  { id: 'redsea', name: 'Red Sea, Suez and shipping', keys: /\b(red sea|suez|bab el|port closure|freight rates|shipping lane|panama canal)\b/i, box: [32, 12, 44, 30], moves: 'Oil, freight rates' },
  { id: 'korea', name: 'Korea and North Asia', keys: /\b(north korea|pyongyang|kim jong|south korea)\b/i, box: [124, 33, 132, 43], moves: 'Yen, Korean stocks' },
  { id: 'trade', name: 'US trade and tariffs', keys: /\b(tariff|sanction|trade war|export ban|customs dut)/i, box: [-125, 25, -67, 49], moves: 'S&P, Nasdaq, dollar, yuan' },
];
const COLORS = { quake: '#ffb429', storm: '#62a8ff', fire: '#ff6f61', volcano: '#ff4fa3', flood: '#35d6c0', other: '#b9a5ff' };
export const LABELS = { quake: 'Earthquakes', fire: 'Wildfires', storm: 'Storms', volcano: 'Volcanoes', flood: 'Floods and ice', other: 'Other' };

export const project = (lon, lat, w, h) => [(lon + 180) / 360 * w, (TOP - lat) / (TOP - BOTTOM) * h];
export function scoreTheaters(headlines) {
  const max = Math.max(4, headlines.length * .25);
  return THEATERS.map(t => {
    const hits = headlines.filter(x => t.keys.test(x.title));
    return { ...t, count: hits.length, score: Math.min(100, Math.round(hits.length / max * 100)), top: hits.slice(0, 3) };
  }).sort((a, b) => b.score - a.score);
}
const kindOf = category => /fire/i.test(category) ? 'fire' : /storm|cyclone/i.test(category) ? 'storm' : /volcan/i.test(category) ? 'volcano' : /flood|ice|snow/i.test(category) ? 'flood' : 'other';

let landData, cache = { at: 0 };
/** Each source paints as soon as it answers, so one slow feed never leaves the map empty. */
async function gather(force, partial) {
  if (!force && Date.now() - cache.at < 6e5 && cache.points) return cache;
  const points = [], failed = [], headlines = [];
  const now = () => ({ points, theaters: scoreTheaters(headlines), failed });
  const source = async (label, request, add) => {
    let timer;
    try { add(await Promise.race([request, new Promise((_, no) => { timer = setTimeout(() => no(new Error('slow')), 20000); })])); partial?.(now()); }
    catch { if (!failed.includes(label)) failed.push(label); }
    finally { clearTimeout(timer); }
  };
  const body = r => r?.data ?? r;
  await Promise.all([
    source('earthquakes', feeds.pull('USGS', 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson', { force }), r => {
      for (const f of body(r).features || []) {
        const [lon, lat] = f.geometry.coordinates;
        points.push({ kind: 'quake', lon, lat, weight: Math.max(.15, (f.properties.mag - 2.5) / 4), title: `M${f.properties.mag.toFixed(1)} ${f.properties.place}`, at: f.properties.time, url: f.properties.url });
      }
    }),
    source('natural hazards', feeds.pull('NASA EONET', 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=250', { force }), r => {
      for (const e of body(r).events || []) {
        const g = e.geometry?.at(-1); if (!g || g.type !== 'Point') continue;
        points.push({ kind: kindOf(e.categories?.[0]?.title || ''), lon: g.coordinates[0], lat: g.coordinates[1], weight: .45, title: e.title, at: Date.parse(g.date), url: e.sources?.[0]?.url || e.link });
      }
    }),
    ...['world', 'business'].map(topic => source('headlines', feeds.news(topic, force), r => headlines.push(...(r.items || [])))),
  ]);
  return (cache = { at: points.length ? Date.now() : 0, ...now() });
}

function drawLand(ctx, w, height) {
  ctx.strokeStyle = 'rgba(130,200,255,.07)'; ctx.lineWidth = 1;
  for (let lon = -150; lon <= 150; lon += 30) { const [x] = project(lon, 0, w, height); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
  for (let lat = -30; lat <= 60; lat += 30) { const [, y] = project(0, lat, w, height); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  ctx.fillStyle = 'rgba(120,190,255,.10)'; ctx.strokeStyle = 'rgba(140,215,255,.34)'; ctx.lineWidth = .7;
  for (const ring of landData || []) {
    ctx.beginPath(); // each ring is a flat list: lon, lat, lon, lat…
    for (let i = 0; i < ring.length; i += 2) { const [x, y] = project(ring[i], ring[i + 1], w, height); i && Math.abs(ring[i] - ring[i - 2]) < 180 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } // don't draw across the date line
    ctx.fill(); ctx.stroke();
  }
}
/** Density as warmth: overlapping events are summed, then mapped from teal through amber to red. */
function drawHeat(ctx, w, height, points, theaters) {
  const off = document.createElement('canvas'); off.width = Math.max(1, Math.round(w / 2)); off.height = Math.max(1, Math.round(height / 2));
  const o = off.getContext('2d', { willReadFrequently: true });
  const blob = (x, y, r, a) => { const g = o.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)'); o.fillStyle = g; o.fillRect(x - r, y - r, r * 2, r * 2); };
  for (const p of points) { const [x, y] = project(p.lon, p.lat, off.width, off.height); blob(x, y, off.width / 34, Math.min(.6, p.weight * .55)); }
  for (const t of theaters) if (t.count) { const [x, y] = project((t.box[0] + t.box[2]) / 2, (t.box[1] + t.box[3]) / 2, off.width, off.height); blob(x, y, off.width / 11, .2 + t.score / 200); }
  const img = o.getImageData(0, 0, off.width, off.height), d = img.data;
  const ramp = a => a < .33 ? [53, 224, 176] : a < .66 ? [240, 190, 50] : [255, 92, 92];
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255; if (!a) continue;
    const [r, g, b] = ramp(a); d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = Math.min(190, 40 + a * 190);
  }
  o.putImageData(img, 0, 0);
  ctx.drawImage(off, 0, 0, w, height);
}

export function heatmap() {
  const on = new Set(['heat', ...Object.keys(LABELS), 'theaters']);
  const canvas = h('canvas', { class: 'world', role: 'img', 'aria-label': 'World map of current events' });
  const tip = h('div', { class: 'map-tip', hidden: true }), side = h('div', { class: 'map-side' }), note = h('p', { class: 'muted' }, 'Loading world events…');
  const chips = h('div', { class: 'filter-chips' });
  let data = { points: [], theaters: [] }, hits = [];
  const paint = () => {
    const w = canvas.parentElement?.clientWidth; if (!w) return;
    const height = Math.round(w * (TOP - BOTTOM) / 360), dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = w * dpr; canvas.height = height * dpr; canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
    drawLand(ctx, w, height);
    const points = data.points.filter(p => on.has(p.kind));
    const theaters = on.has('theaters') ? data.theaters : [];
    if (on.has('heat')) drawHeat(ctx, w, height, points, theaters);
    hits = [];
    for (const t of theaters) {
      if (!t.count) continue;
      const [x0, y0] = project(t.box[0], t.box[3], w, height), [x1, y1] = project(t.box[2], t.box[1], w, height);
      const color = t.score >= 70 ? '255,111,111' : t.score >= 40 ? '240,180,41' : '53,224,176';
      ctx.setLineDash([4, 4]); ctx.strokeStyle = `rgba(${color},.8)`; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
      if (w > 520) { ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = `rgb(${color})`; ctx.fillText(`${t.name.split(/[ ,]/)[0]} ${t.score}`, (x0 + x1) / 2, y0 - 4); }
      hits.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.max(12, (x1 - x0) / 2), title: `${t.name}: ${t.count} headline${t.count === 1 ? '' : 's'}`, sub: t.top[0]?.title, url: t.top[0]?.url });
    }
    for (const p of points) {
      const [x, y] = project(p.lon, p.lat, w, height), r = 1.6 + p.weight * 3.2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = COLORS[p.kind]; ctx.globalAlpha = .9; ctx.fill(); ctx.globalAlpha = 1;
      hits.push({ x, y, r: r + 4, title: p.title, sub: `${LABELS[p.kind]} · ${new Date(p.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}`, url: p.url });
    }
  };
  const at = e => { const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; return [x, y, hits.filter(q => Math.hypot(q.x - x, q.y - y) <= q.r).sort((a, b) => a.r - b.r)[0]]; };
  canvas.onpointermove = e => {
    const [x, y, hit] = at(e); tip.hidden = !hit; canvas.style.cursor = hit?.url ? 'pointer' : 'default';
    if (!hit) return;
    tip.replaceChildren(h('b', {}, hit.title), h('small', {}, hit.sub || ''));
    tip.style.left = `${Math.min(x + 12, canvas.clientWidth - 230)}px`; tip.style.top = `${y + 12}px`;
  };
  canvas.onpointerleave = () => { tip.hidden = true; };
  canvas.onclick = e => { const hit = at(e)[2]; if (hit?.url && /^https?:/.test(hit.url)) open(hit.url, '_blank', 'noopener'); };
  const chip = (id, label, color) => h('button', { class: 'small', 'aria-selected': String(on.has(id)), onclick: e => { on.has(id) ? on.delete(id) : on.add(id); e.currentTarget.setAttribute('aria-selected', String(on.has(id))); paint(); } }, color ? h('i', { class: 'dot', style: `background:${color}` }) : null, label);
  chips.append(chip('heat', 'Heat'), ...Object.entries(LABELS).map(([k, v]) => chip(k, v, COLORS[k])), chip('theaters', 'Hot spots'));
  const load = async force => {
    try {
      landData ||= await fetch(new URL('../data/land.json', import.meta.url)).then(r => r.json());
      paint();
      const show = d => {
      data = d;
      note.textContent = `${data.points.length} events. USGS, NASA EONET and news headlines, updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.${data.failed.length ? ` Unavailable right now: ${data.failed.join(', ')}.` : ''}`;
      const quakes = data.points.filter(p => p.kind === 'quake').sort((a, b) => b.weight - a.weight).slice(0, 4);
      side.replaceChildren(
        h('div', {}, h('h3', {}, 'Hot spots'), data.theaters.map(t => h('div', { class: 'heat-row' }, h('span', {}, t.name, h('small', {}, t.moves)),
          h('span', { class: 'meter' }, h('i', { style: `width:${t.score}%;background:${t.score >= 70 ? '#ff6f6f' : t.score >= 40 ? '#f0b429' : '#35e0b0'}` })), h('b', {}, String(t.score))))),
        h('div', {}, h('h3', {}, 'Strongest earthquakes this week'), quakes.length ? quakes.map(q => h('div', { class: 'row' }, h('a', { href: q.url, target: '_blank', rel: 'noopener noreferrer' }, q.title))) : h('p', { class: 'muted' }, 'None reported.')));
      paint();
      };
      show(await gather(force, show));
    } catch (e) { note.textContent = `The map couldn’t load: ${e.message}`; }
  };
  const wrap = h('div', { class: 'map-wrap' }, canvas, tip);
  const root = h('div', { class: 'heatmap' }, h('div', { class: 'bar' }, chips, h('button', { class: 'small', onclick: () => load(true) }, 'Refresh')), wrap, note, side,
    h('p', { class: 'muted' }, 'Hot spot scores count matching headlines. They show attention, not a forecast.'));
  requestAnimationFrame(() => { if (globalThis.ResizeObserver) new ResizeObserver(() => paint()).observe(wrap); load(false); });
  return root;
}
