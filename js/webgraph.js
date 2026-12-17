// The living web of everything Jarvis knows. Three levels you can zoom through: topics, the clusters inside
// each topic, and the single facts. Every link is real: shared subject matter between two pieces of knowledge.
import { h } from './util.js';
import * as brain from './brain.js';

const FIXED = { core: 205, mine: 44, docs: 205, memory: 280, people: 330, biz: 140, research: 185 };
const hueOf = group => FIXED[group] ?? (Object.keys(brain.TOPICS).indexOf(group) * 137.5 + 190) % 360;
const colour = (group, a = 1, l = 68) => group === 'core' ? `rgba(255,255,255,${a})` : group === 'mine' ? `hsla(44,100%,70%,${a})` : `hsla(${hueOf(group)},80%,${l}%,${a})`;
const COMMON = new Set('how what when why your you the and for with from that this first best basic basics tips guide about into make using use new good get set keep day time work home plan home before after safe safety common check'.split(' '));
const GOLDEN = 2.399963;

/** Places circles without overlap, biggest first, spiralling out from the middle. Same input, same picture. */
function pack(items, gap, start = 0, taken = []) {
  const done = [...taken];
  for (const it of [...items].sort((a, b) => b.r - a.r)) {
    let t = 0;
    for (;;) {
      const d = start + t * .35, a = t * .5;
      it.x = Math.cos(a) * d; it.y = Math.sin(a) * d;
      if (done.every(o => Math.hypot(o.x - it.x, o.y - it.y) >= o.r + it.r + gap)) break;
      t += 1 + d / 4000;
    }
    done.push(it);
  }
  return items;
}

/** Turns the flat graph into topic → cluster → fact, with a position for everything. */
export function arrange(graph) {
  const core = { ...graph.nodes[0], x: 0, y: 0, level: 0, size: 46 };
  const groups = new Map();
  const hubOf = new Map();
  for (const [a, b] of graph.links) if (b && /^(?:p-|h-)/.test(a)) hubOf.set(b, a);
  for (const n of graph.nodes) {
    if (n.hub) groups.set(n.id, { hub: { ...n, level: 1 }, facts: [] });
  }
  for (const n of graph.nodes) if (groups.has(hubOf.get(n.id))) groups.get(hubOf.get(n.id)).facts.push({ ...n, level: 3 });
  const nodes = [core], spokes = [], circles = [];
  for (const g of groups.values()) {
    // Facts that share a telling word in their title form a cluster.
    const words = f => (f.label.toLowerCase().match(/[a-z]{3,}/g) || []).filter(w => !COMMON.has(w)).map(w => w.replace(/(?<=...)s$/, ''));
    const count = new Map();
    for (const f of g.facts) for (const w of new Set(words(f))) count.set(w, (count.get(w) || 0) + 1);
    const clusters = new Map();
    for (const f of g.facts) {
      const w = words(f).filter(x => count.get(x) >= 4).sort((a, b) => count.get(b) - count.get(a) || a.localeCompare(b))[0] || '';
      if (!clusters.has(w)) clusters.set(w, []);
      clusters.get(w).push(f);
    }
    for (const [w, list] of clusters) if (w && list.length < 3) { if (!clusters.has('')) clusters.set('', []); clusters.get('').push(...list); clusters.delete(w); }
    const subs = [...clusters].map(([w, list]) => ({ word: w, list, r: 13 * Math.sqrt(list.length + 2) + 14 }));
    pack(subs, 10, 50);
    const radius = Math.max(90, ...subs.map(s => Math.hypot(s.x, s.y) + s.r));
    circles.push({ g, subs, r: radius + 30 });
  }
  pack(circles, 90, 420, [{ x: 0, y: 0, r: 170 }]); // Jarvis keeps a clear space in the middle
  for (const c of circles) {
    const hub = Object.assign(c.g.hub, { x: c.x, y: c.y, r: c.r, size: 24, count: c.g.facts.length });
    nodes.push(hub); spokes.push([core, hub]);
    for (const s of c.subs) {
      let sub = hub;
      if (s.word) {
        sub = { id: `${hub.id}:${s.word}`, label: s.word[0].toUpperCase() + s.word.slice(1), group: hub.group, level: 2, size: 8, x: c.x + s.x, y: c.y + s.y, count: s.list.length };
        nodes.push(sub); spokes.push([hub, sub]);
      }
      s.list.forEach((f, i) => {
        const d = 15 * Math.sqrt(i + (s.word ? 1.6 : .6)), a = i * GOLDEN;
        f.x = c.x + s.x + Math.cos(a) * d; f.y = c.y + s.y + Math.sin(a) * d; f.size = f.mine ? 6.5 : 3.6;
        nodes.push(f); spokes.push([sub, f]);
      });
    }
  }
  const byId = new Map(nodes.map(n => [n.id, n]));
  const links = [], near = new Map(), bridges = new Map();
  const tie = (a, b) => { if (!near.has(a.id)) near.set(a.id, new Set()); near.get(a.id).add(b.id); };
  for (const [a, b] of spokes) { tie(a, b); tie(b, a); }
  for (const [x, y] of graph.links) {
    const a = byId.get(x), b = byId.get(y);
    if (!a || !b || /^(?:p-|h-)/.test(x) || x === 'core') continue;
    links.push([a, b]); tie(a, b); tie(b, a);
    if (a.group !== b.group) { const k = [a.group, b.group].sort().join('|'); bridges.set(k, (bridges.get(k) || 0) + 1); }
  }
  const hubByGroup = new Map(nodes.filter(n => n.level === 1).map(n => [n.group, n]));
  const highways = [...bridges].map(([k, n]) => { const [a, b] = k.split('|'); return [hubByGroup.get(a), hubByGroup.get(b), n]; }).filter(e => e[0] && e[1]).sort((a, b) => b[2] - a[2]).slice(0, 60);
  return { nodes, byId, spokes, links, highways, near, extent: Math.max(...nodes.map(n => Math.hypot(n.x, n.y))) + 120 };
}

let cache = null, camera = null, chosen = null;
function model() {
  const s = brain.stamp();
  if (cache?.stamp !== s) cache = { stamp: s, ...arrange(brain.graph()) };
  return cache;
}

export function knowledgeWeb({ command }) {
  const canvas = h('canvas', { class: 'web', tabindex: 0, 'aria-label': 'Living map of everything Jarvis knows. Drag to move, pinch or scroll to zoom, tap a dot to read it.' });
  const panel = h('aside', { class: 'web-panel', hidden: true });
  const hint = h('div', { class: 'web-hint' }, 'Pinch or scroll to zoom. Tap anything to read it.');
  const wrap = h('div', { class: 'web-wrap' }, canvas, panel, hint);
  const M = model();
  const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const back = document.createElement('canvas');
  let w = 0, ht = 0, dpr = 1, dirty = true, fly = null, hover = null, pulses = [], frame = 0, visible = true;
  const cam = () => camera;
  const toScreen = n => [(n.x - camera.x) * camera.z + w / 2, (n.y - camera.y) * camera.z + ht / 2];
  const onScreen = (n, pad = 40) => { const [x, y] = toScreen(n); return x > -pad && y > -pad && x < w + pad && y < ht + pad; };
  const fitZoom = () => Math.min(w, ht) / (M.extent * 1.9);
  const home = () => ({ x: 0, y: 0, z: fitZoom() });

  function drawStatic() {
    const c = back.getContext('2d'), z = camera.z;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, ht);
    c.translate(w / 2 - camera.x * z, ht / 2 - camera.y * z); c.scale(z, z);
    const vis = new Set(M.nodes.filter(n => onScreen(n, 120)));
    // soft halo behind each topic
    for (const n of M.nodes) if (n.level === 1) {
      const g = c.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
      g.addColorStop(0, colour(n.group, .2, 55)); g.addColorStop(1, colour(n.group, 0, 55));
      c.fillStyle = g; c.beginPath(); c.arc(n.x, n.y, n.r, 0, 7); c.fill();
    }
    const line = (a, b) => { c.moveTo(a.x, a.y); const mx = (a.x + b.x) / 2 - (b.y - a.y) * .08, my = (a.y + b.y) / 2 + (b.x - a.x) * .08; c.quadraticCurveTo(mx, my, b.x, b.y); };
    // the trunk lines between topics, thicker where more knowledge connects them
    for (const [a, b, n] of M.highways) { c.strokeStyle = colour(a.group, .16); c.lineWidth = Math.min(9, 1 + Math.sqrt(n) * .5) / z * .8; c.beginPath(); line(a, b); c.stroke(); }
    c.lineWidth = .8 / z;
    c.strokeStyle = 'rgba(150,200,255,.2)'; c.beginPath();
    for (const [a, b] of M.spokes) if ((b.level < 3 || z > .22) && (vis.has(a) || vis.has(b))) line(a, b);
    c.stroke();
    // fact-to-fact connections: faint from far away, clear up close
    const alpha = z < .2 ? .035 : z < .6 ? .09 : .22;
    c.strokeStyle = `rgba(160,215,255,${alpha})`; c.beginPath();
    for (const [a, b] of M.links) if (vis.has(a) || vis.has(b) || z < .2) line(a, b);
    c.stroke();
    const byGroup = new Map();
    for (const n of vis) { const k = n.mine ? 'mine' : n.group; if (!byGroup.has(k)) byGroup.set(k, []); byGroup.get(k).push(n); }
    for (const [k, list] of byGroup) {
      c.fillStyle = colour(k, .95); c.beginPath();
      for (const n of list) { const r = Math.max(n.size, (n.level === 1 ? 7 : 1) / z); c.moveTo(n.x + r, n.y); c.arc(n.x, n.y, r, 0, 7); }
      c.fill();
    }
    for (const n of vis) if (n.mine) { c.strokeStyle = 'rgba(255,211,107,.85)'; c.lineWidth = 1.6 / z; c.beginPath(); c.arc(n.x, n.y, n.size + 4, 0, 7); c.stroke(); }
    // labels, in screen size, skipping any that would collide
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.textAlign = 'center';
    const taken = [];
    const label = (n, size, weight, force) => {
      const [x, y] = toScreen(n), text = n.label.length > 34 ? `${n.label.slice(0, 33)}…` : n.label;
      c.font = `${weight} ${size}px system-ui, sans-serif`;
      const tw = c.measureText(text).width, box = [x - tw / 2 - 3, y - n.size * z - size - 7, x + tw / 2 + 3, y - n.size * z - 3];
      if (!force && taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return;
      taken.push(box);
      c.lineWidth = 3; c.strokeStyle = 'rgba(2,6,14,.85)'; c.strokeText(text, x, box[3] - 3); c.fillStyle = '#eaf2ff'; c.fillText(text, x, box[3] - 3);
    };
    label(M.nodes[0], 15, 700, true);
    for (const n of M.nodes) if (n.level === 1 && vis.has(n)) label(n, 13, 600, z < .2);
    if (z > .22) for (const n of M.nodes) if (n.level === 2 && vis.has(n)) label(n, 12, 500);
    if (z > .85) { let count = 0; for (const n of vis) if (n.level === 3 && count < 140) { label(n, 11, 400); count++; } }
    dirty = false;
  }

  function spawn() {
    // signals travel along links that are on screen, so the web looks like it is thinking
    const source = camera.z < .2 ? M.highways : M.links;
    for (let tries = 0; tries < 40; tries++) {
      const e = source[Math.random() * source.length | 0];
      if (e && (camera.z < .2 || onScreen(e[0]) || onScreen(e[1]))) return { a: e[0], b: e[1], t: 0, v: .006 + Math.random() * .012 };
    }
    return null;
  }

  function paint(now) {
    frame = 0;
    if (!canvas.isConnected) return stop();
    w = canvas.clientWidth; ht = canvas.clientHeight;
    if (!w || !visible || document.hidden) return;
    dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) { canvas.width = back.width = Math.round(w * dpr); canvas.height = back.height = Math.round(ht * dpr); dirty = true; }
    camera ||= home();
    if (fly) {
      const k = Math.min(1, (now - fly.start) / 650), e = 1 - (1 - k) ** 3;
      camera = { x: fly.from.x + (fly.to.x - fly.from.x) * e, y: fly.from.y + (fly.to.y - fly.from.y) * e, z: fly.from.z * (fly.to.z / fly.from.z) ** e };
      dirty = true; if (k === 1) fly = null;
    }
    if (dirty) drawStatic();
    const c = canvas.getContext('2d'), z = camera.z;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height); c.drawImage(back, 0, 0);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!still) {
      pulses = pulses.filter(p => p.t < 1);
      while (pulses.length < 36) { const p = spawn(); if (!p) break; p.t = pulses.length < 12 ? Math.random() : 0; pulses.push(p); }
      c.globalCompositeOperation = 'lighter';
      for (const p of pulses) {
        p.t += p.v;
        const a = p.a, b = p.b, t = Math.min(1, p.t), mx = (a.x + b.x) / 2 - (b.y - a.y) * .08, my = (a.y + b.y) / 2 + (b.x - a.x) * .08;
        const [x, y] = toScreen({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * mx + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * my + t * t * b.y });
        c.fillStyle = colour(a.group, .18); c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill();
        c.fillStyle = colour(a.group, .95, 82); c.beginPath(); c.arc(x, y, 1.8, 0, 7); c.fill();
      }
      const [x, y] = toScreen(M.nodes[0]), beat = 1 + Math.sin(now / 700) * .12;
      c.fillStyle = 'rgba(111,214,255,.2)'; c.beginPath(); c.arc(x, y, Math.max(14, 46 * z) * beat * 1.7, 0, 7); c.fill();
      c.globalCompositeOperation = 'source-over';
    }
    // the chosen dot and what it touches
    const focus = chosen && M.byId.get(chosen) || hover;
    if (focus) {
      const [fx, fy] = toScreen(focus), others = [...(M.near.get(focus.id) || [])].slice(0, 60).map(id => M.byId.get(id));
      c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.2; c.beginPath();
      for (const n of others) { const [x, y] = toScreen(n); c.moveTo(fx, fy); c.lineTo(x, y); }
      c.stroke();
      for (const n of others) { const [x, y] = toScreen(n); c.fillStyle = colour(n.group); c.beginPath(); c.arc(x, y, Math.max(2.5, n.size * z), 0, 7); c.fill(); }
      c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.arc(fx, fy, Math.max(7, focus.size * z + 4) + (still ? 0 : Math.sin(now / 220) * 1.5), 0, 7); c.stroke();
    }
    if (!still || fly) wake();
  }
  const wake = () => { if (!frame) frame = requestAnimationFrame(paint); };
  const changed = () => { dirty = true; wake(); };

  const flyTo = (n, z) => { if (!camera) return; fly = { from: { ...camera }, to: { x: n.x, y: n.y, z: z ?? Math.max(camera.z, n.level === 1 ? Math.min(w, ht) / (n.r * 2.2) : n.level === 2 ? 1 : 1.5) }, start: performance.now() }; wake(); };
  const chip = n => h('button', { class: 'small web-chip', style: `--c:${colour(n.mine ? 'mine' : n.group)}`, onclick: () => select(n, true) }, n.label.slice(0, 40));
  function select(n, travel) {
    chosen = n?.id || null; hint.hidden = true;
    panel.hidden = !n;
    if (n) {
      const others = [...(M.near.get(n.id) || [])].map(id => M.byId.get(id)).filter(x => x.id !== 'core').sort((a, b) => a.level - b.level);
      const about = n.id === 'core' ? `${M.nodes.filter(x => x.level === 3).length.toLocaleString()} pieces of knowledge and ${M.links.length.toLocaleString()} connections between them.`
        : n.level === 3 ? n.text : `${n.count.toLocaleString()} pieces of knowledge ${n.level === 1 ? 'in this topic' : `about ${n.label.toLowerCase()}`}.`;
      panel.replaceChildren(h('button', { class: 'icon-btn web-close', 'aria-label': 'Close', onclick: () => select(null) }, '×'),
        h('small', {}, n.mine ? 'You taught me this' : brain.TOPICS[n.group] || (n.group === 'core' ? 'Everything' : n.group)),
        h('h3', {}, n.label), h('p', {}, about || ''),
        others.length ? h('div', { class: 'web-links' }, h('small', {}, `Connected to ${others.length}`), h('div', {}, others.slice(0, 14).map(chip))) : null,
        n.level === 3 ? h('button', { class: 'small', onclick: () => command(`research ${n.label.toLowerCase()}`) }, 'Research this further') : null);
      if (travel) flyTo(n);
    }
    wake();
  }

  /* ---------- touch, mouse, keys ---------- */
  const local = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const under = ([x, y]) => {
    let best = null, d = 16;
    for (const n of M.nodes) { if (n.level === 3 && camera.z < .25) continue; const [sx, sy] = toScreen(n), gap = Math.hypot(sx - x, sy - y) - Math.max(n.size * camera.z, n.level === 1 ? 9 : 0); if (gap < d) { d = gap; best = n; } }
    return best;
  };
  const zoomAt = (k, [x, y]) => {
    if (!camera) return;
    const z = Math.min(5, Math.max(fitZoom() * .6, camera.z * k)), wx = (x - w / 2) / camera.z + camera.x, wy = (y - ht / 2) / camera.z + camera.y;
    camera = { x: wx - (x - w / 2) / z, y: wy - (y - ht / 2) / z, z }; fly = null; hint.hidden = true; changed();
  };
  const fingers = new Map();
  let travelled = 0, pinch = 0;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, local(e)); if (fingers.size === 1) travelled = 0; pinch = 0; });
  canvas.addEventListener('pointermove', e => {
    const p = local(e), was = fingers.get(e.pointerId);
    if (!was) { if (camera && e.pointerType === 'mouse') { const n = under(p); if (n !== hover) { hover = n; canvas.style.cursor = n ? 'pointer' : 'grab'; wake(); } } return; }
    fingers.set(e.pointerId, p);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt(d / pinch, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      pinch = d; travelled = 99; return;
    }
    travelled += Math.hypot(p[0] - was[0], p[1] - was[1]);
    if (camera && travelled > 5) { camera.x -= (p[0] - was[0]) / camera.z; camera.y -= (p[1] - was[1]) / camera.z; fly = null; changed(); }
  });
  const lift = e => { const had = fingers.delete(e.pointerId); pinch = 0; if (had && !fingers.size && travelled <= 5 && e.type === 'pointerup' && camera) { const n = under(local(e)); select(n, !!n); } };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * .0016), local(e)); }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const step = 60 / (camera?.z || 1), keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (keys[e.key]) { camera.x += keys[e.key][0]; camera.y += keys[e.key][1]; changed(); } else if (e.key === '+' || e.key === '=') zoomAt(1.3, [w / 2, ht / 2]); else if (e.key === '-') zoomAt(.75, [w / 2, ht / 2]); else if (e.key === 'Escape') select(null); else return;
    e.preventDefault();
  });

  const mine = M.nodes.filter(n => n.mine);
  const mineHub = M.nodes.filter(n => n.level === 1 && n.id.startsWith('h-'));
  const full = () => { const on = wrap.classList.toggle('full'); fullButton.textContent = on ? 'Close' : 'Full screen'; requestAnimationFrame(changed); };
  const fullButton = h('button', { class: 'small', onclick: full }, 'Full screen');
  wrap.append(h('div', { class: 'web-tools' },
    h('button', { class: 'small', 'aria-label': 'Zoom in', onclick: () => zoomAt(1.5, [w / 2, ht / 2]) }, '+'),
    h('button', { class: 'small', 'aria-label': 'Zoom out', onclick: () => zoomAt(.67, [w / 2, ht / 2]) }, '−'),
    h('button', { class: 'small', onclick: () => { select(null); if (camera) flyTo({ x: 0, y: 0, level: 0 }, fitZoom()); } }, 'All'), fullButton));
  const learned = h('div', { class: 'web-learned' }, h('strong', {}, mine.length ? `Learned from you: ${mine.length}` : 'Nothing from you yet'),
    h('div', {}, mine.length ? [...mineHub.map(chip), ...mine.slice(-10).reverse().map(chip)] : h('span', { class: 'muted' }, 'Say “remember that …”, or teach me below. It appears here in gold.')));

  let resize, seen;
  const stop = () => { resize?.disconnect(); seen?.disconnect(); cancelAnimationFrame(frame); frame = 0; document.removeEventListener('visibilitychange', wake); };
  requestAnimationFrame(() => {
    resize = new ResizeObserver(changed); resize.observe(canvas);
    seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }); seen.observe(canvas);
    document.addEventListener('visibilitychange', wake);
    changed();
    if (chosen && M.byId.has(chosen)) select(M.byId.get(chosen), false);
  });

  return { el: h('div', {}, wrap, learned), goTo: id => { const n = M.byId.get(id); if (n) { wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); select(n, true); } return !!n; } };
}
