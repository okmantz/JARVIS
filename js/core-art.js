// The 3D faces of Jarvis. Everything is drawn from points in space through one rotation matrix, so every
// design turns as a solid object. Units: the core lives in a 400 x 400 box centred on 0,0; +z is towards you.
const TAU = Math.PI * 2;
const AMBER = [255, 176, 56], WHITE = [255, 255, 255];
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a))})`;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Drawing tools bound to one orientation. Things behind the middle come out dimmer: that is the depth. */
function tools(ctx, m) {
  const P = (x, y, z) => {
    const X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z;
    const p = 760 / (760 - Z); return [X * p, Y * p, Z, p];
  };
  const depth = z => Math.max(.28, Math.min(1.15, .72 + z / 260));
  const path = pts => { ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1])); };
  const around = (z, r, from, len) => {
    const n = Math.max(3, Math.ceil(len / TAU * 90));
    return Array.from({ length: n + 1 }, (_, i) => { const a = from + len * i / n; return P(Math.cos(a) * r, Math.sin(a) * r, z); });
  };
  const meanZ = pts => pts.reduce((s, p) => s + p[2], 0) / pts.length;
  function line(pts, color, width, alpha, glow = 0) {
    const k = depth(meanZ(pts));
    path(pts);
    if (glow) { ctx.strokeStyle = rgb(color, alpha * .14 * glow * k); ctx.lineWidth = width * 4.5; ctx.stroke(); }
    ctx.strokeStyle = rgb(color, alpha * k); ctx.lineWidth = width; ctx.stroke();
  }
  return {
    P, depth, line,
    arc: (z, r, color, width, alpha, from = 0, len = TAU, glow = 0) => line(around(z, r, from, len), color, width, alpha, glow),
    /** A solid slice of a ring. */
    band(z, r1, r2, from, len, color, alpha, edge = 0) {
      const outer = around(z, r2, from, len), inner = around(z, r1, from, len).reverse(), k = depth(meanZ(outer));
      path([...outer, ...inner]); ctx.closePath(); ctx.fillStyle = rgb(color, alpha * k); ctx.fill();
      if (edge) { ctx.strokeStyle = rgb(color, edge * k); ctx.lineWidth = .8; ctx.stroke(); }
    },
    ticks(z, r1, r2, n, turn, color, alpha, width = 1, major = 0) {
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + turn, big = major && i % major === 0;
        const p = P(Math.cos(a) * r1, Math.sin(a) * r1, z), q = P(Math.cos(a) * (big ? r2 + 5 : r2), Math.sin(a) * (big ? r2 + 5 : r2), z);
        ctx.strokeStyle = rgb(color, alpha * depth(p[2]) * (big ? 1.5 : 1)); ctx.lineWidth = width * (big ? 1.8 : 1);
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
      }
    },
    dot(x, y, z, r, color, alpha) {
      const p = P(x, y, z); ctx.fillStyle = rgb(color, alpha * depth(p[2]));
      ctx.beginPath(); ctx.arc(p[0], p[1], r * p[3], 0, TAU); ctx.fill();
    },
    glow(z, r, color, alpha) {
      const p = P(0, 0, z), g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
      g.addColorStop(0, rgb(color, alpha)); g.addColorStop(1, rgb(color, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill();
    },
  };
}

// An even scattering of points on a sphere.
const sphere = n => Array.from({ length: n }, (_, i) => { const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const spin = ([x, y, z], t) => [x * Math.cos(t) + z * Math.sin(t), y, z * Math.cos(t) - x * Math.sin(t)];
const DUST = sphere(220), LAND = sphere(1500).filter(([x, y, z]) => Math.sin(x * 5.3 + z * 2.2) * Math.sin(y * 4.1 - x * 1.7) + Math.sin(z * 4.7 + y * 2.3) * .6 + Math.sin(x * 9 + y * 7 + z * 8) * .25 > .42);
const NODES = sphere(92).map((p, i) => p.map(v => v * (i % 3 ? 1 : .58)));
const EDGES = NODES.flatMap((a, i) => NODES.map((b, j) => [Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), i, j]).filter(e => e[2] > i).sort((x, y) => x[0] - y[0]).slice(0, 3).filter(e => e[0] < .75).map(e => [e[1], e[2]]));
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]].map(p => p.map(v => v / Math.hypot(1, PHI)));
const ICO_EDGES = ICO.flatMap((a, i) => ICO.map((b, j) => [i, j, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])]).filter(e => e[1] > i && e[2] < 1.2));

/** Audio bars standing on a circle; they rise with the voice. */
function voiceBars(g, z, r, height, t, level, color, n = 90) {
  for (let k = 0; k < n; k++) {
    const a = k / n * TAU, w = Math.abs(Math.sin(k * .53 + t * 7) * Math.sin(k * .17 - t * 4.1)) * .8 + Math.abs(Math.sin(k * 1.31 + t * 11)) * .2;
    const h = w * height * level;
    if (h < 1) continue;
    g.line([g.P(Math.cos(a) * r, Math.sin(a) * r, z), g.P(Math.cos(a) * (r + h), Math.sin(a) * (r + h), z)], color, 1.8, .35 + w * .6);
  }
}
/** Flat lettering fixed to a plane at depth z, so it tilts with the object. */
function lettering(ctx, g, z, text, size, color) {
  const o = g.P(0, 0, z), x = g.P(100, 0, z), y = g.P(0, 100, z);
  ctx.save();
  ctx.transform((x[0] - o[0]) / 100, (x[1] - o[1]) / 100, (y[0] - o[0]) / 100, (y[1] - o[1]) / 100, o[0], o[1]);
  ctx.globalCompositeOperation = 'source-over';
  ctx.font = `400 ${size}px Michroma, "Sora", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = rgb(color, .95); ctx.shadowBlur = 16; ctx.fillStyle = '#f4fdff'; ctx.fillText(text, 0, 1);
  ctx.restore();
}

/* ---------- Stark: the layered holographic interface ---------- */
function stark(ctx, g, { t, level, state, a, b }) {
  const busy = state === 'thinking' ? 3 : 1;
  g.glow(-50, 200, b, .2 + level * .14);
  // back plane: fine reticle
  g.arc(-48, 190, a, .8, .22);
  g.ticks(-48, 180, 186, 180, -t * .02, a, .2);
  for (const r of [58, 76]) g.arc(-40, r, a, .7, .2);
  for (const p of DUST) { const q = spin(p, t * .22); g.dot(q[0] * 82, q[1] * 82, q[2] * 82, .8 + level * .6, a, .2 + (q[2] + 1) * .24); }
  // outer shell, in three armoured segments
  [[-.55, 1.5], [1.35, 2.2], [3.95, 1.85]].forEach(([from, len], i) => {
    g.band(-18, 174, 183, from + t * .045, len, a, .4, .8);
    g.arc(-6, 188, a, 2.2, .8, from + t * .045 + .12, len - .3, 1);
    g.arc(-30, 170, b, 1, .55, from + t * .045 + .2, len * .6);
    const end = from + t * .045 + len + .12;
    for (let k = 0; k < 4; k++) g.dot(Math.cos(end + k * .035) * 178, Math.sin(end + k * .035) * 178, -10, 1.6, a, .9 - k * .18);
  });
  // radial scale
  g.ticks(0, 148, 164, 72, t * .06, a, .75, 2, 6);
  // the wide luminous band
  g.band(6, 126, 143, -2.9 - t * .09, 4.5, b, .34, .7);
  g.band(6, 126, 143, 1.85 - t * .09, 1.35, a, .14, .5);
  g.ticks(6, 126, 143, 36, -t * .09, a, .28);
  g.arc(14, 146, a, 1.2, .85, -2.9 - t * .09, 4.5, 1);
  // graduated ring and the amber marker
  g.arc(22, 119, a, 3.4, .95, 0, TAU, 1);
  g.ticks(22, 108, 116, 150, -t * .12, a, .6);
  const sweep = Math.sin(t * .5) * .14;
  g.arc(36, 125, AMBER, 3, 1, 2.62 + sweep, 1.2, 1);
  g.arc(36, 119, AMBER, 1.4, .8, 2.62 + sweep, .5);
  for (const end of [2.62 + sweep, 3.82 + sweep]) g.arc(36, 130, AMBER, 4, 1, end - .025, .05);
  for (let k = -2; k <= 2; k++) g.dot(Math.sin(k * .2) * 104, -Math.cos(k * .2) * 104, 42, 2.6, [255, 214, 74], .55 + .45 * Math.abs(Math.sin(t * 2 + k)));
  // inner collar
  for (let k = 0; k < 3; k++) g.arc(30, 95, a, 5.5, .8, t * .2 * busy + k * TAU / 3, TAU / 3 - .34, .8);
  g.ticks(30, 84, 89, 96, t * .1, a, .45);
  g.arc(46, 80, b, 1.2, .9, -t * .35 * busy, TAU * .72);
  voiceBars(g, 40, 97, 26, t, level, a);
  // sweeping light
  const head = t * (state === 'thinking' ? 2.6 : .55);
  for (let i = 0; i < 18; i++) g.arc(10, 156, WHITE, 13, .15 * (1 - i / 18), head - i * .04, .045);
  // name plate
  g.glow(20, 84 + level * 16, a, .2 + level * .3);
  g.line([g.P(-74, 17, 23), g.P(74, 17, 23)], a, .9, .7);
  for (let x = -66; x <= 66; x += 6) g.dot(x, 24, 23, .8, a, .3 + .6 * Math.max(0, Math.sin(x * .09 - t * 3)) * (state === 'idle' ? .5 : 1));
  lettering(ctx, g, 24, 'J.A.R.V.I.S', 19, a);
}

/* ---------- Reactor ---------- */
function reactor(ctx, g, { t, level, a, b }) {
  g.glow(-40, 200, a, .16 + level * .2);
  for (const [z, r, w] of [[-46, 184, 2], [-30, 170, 9], [-14, 160, 1]]) g.arc(z, r, a, w, w > 4 ? .22 : .6);
  g.ticks(-14, 162, 170, 120, t * .05, a, .4);
  for (let k = 0; k < 24; k++) g.band(-24, 146, 154, k * TAU / 24 - t * .12, .13, b, .5);
  g.band(0, 122, 136, 0, TAU, a, .1, .7);
  for (let k = 0; k < 10; k++) {
    const from = k * TAU / 10 + t * .08, lit = .34 + level * .4 + .18 * Math.sin(t * 2.2 - k * .63);
    g.band(10, 78, 118, from, .44, a, lit * .55, .95);
    g.band(18, 86, 110, from + .06, .32, WHITE, lit * .3);
    for (let w = 1; w < 6; w++) g.arc(14, 78 + w * 6.5, b, .8, .6, from, .44);
  }
  g.arc(24, 70, a, 4, .95, 0, TAU, 1.4);
  g.ticks(24, 58, 66, 60, -t * .2, a, .7);
  voiceBars(g, 24, 190, 14, t, level, a);
  g.glow(38, 92 + level * 34, WHITE, .5 + level * .3);
  const tri = (z, r, turn) => [0, 1, 2, 0].map(i => g.P(Math.cos(i * TAU / 3 + turn) * r, Math.sin(i * TAU / 3 + turn) * r, z));
  g.line(tri(40, 52, -Math.PI / 2), WHITE, 3, .95, 1.4);
  g.line(tri(52, 34, Math.PI / 2 + t * .4), a, 2, .9, 1);
  g.dot(0, 0, 54, 11 + level * 7, WHITE, .95);
}

/* ---------- Globe ---------- */
function globe(ctx, g, { t, level, a, b }) {
  const R = 112 + level * 6;
  g.glow(0, 190, b, .26 + level * .16);
  const on = (p, r = R) => g.P(p[0] * r, p[1] * r, p[2] * r);
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = Math.sin(lat * Math.PI / 180), s = Math.cos(lat * Math.PI / 180);
    g.line(Array.from({ length: 61 }, (_, i) => on([Math.cos(i / 60 * TAU) * s, y, Math.sin(i / 60 * TAU) * s])), b, .7, .3);
  }
  for (let k = 0; k < 12; k++) g.line(Array.from({ length: 41 }, (_, i) => { const u = i / 40 * Math.PI; return on(spin([Math.sin(u), -Math.cos(u), 0], k * TAU / 12 + t * .18)); }), b, .7, .26);
  for (const p of LAND) { const q = spin(p, t * .18), v = on(q); ctx.fillStyle = rgb(a, v[2] > 0 ? .9 : .16); ctx.fillRect(v[0] - .9, v[1] - .9, 1.9 * v[3], 1.9 * v[3]); }
  const orbit = (r, tilt, speed, color) => {
    const at = u => on(spin([Math.cos(u), Math.sin(u) * Math.sin(tilt), Math.sin(u) * Math.cos(tilt)], .6), r);
    g.line(Array.from({ length: 91 }, (_, i) => at(i / 90 * TAU)), color, .9, .55);
    for (let k = 0; k < 14; k++) { const v = at(t * speed - k * .045); ctx.fillStyle = rgb(k ? color : WHITE, (1 - k / 14) * g.depth(v[2])); ctx.beginPath(); ctx.arc(v[0], v[1], 3.4 * (1 - k / 18), 0, TAU); ctx.fill(); }
  };
  orbit(140, .35, .8, a); orbit(156, -.9, -.55, AMBER);
  g.arc(0, 174, a, 1.4, .7, t * .1, TAU * .34, 1); g.arc(0, 174, a, 1.4, .7, t * .1 + Math.PI, TAU * .34, 1);
  g.ticks(0, 180, 186, 144, -t * .03, a, .32, 1, 12);
  voiceBars(g, 0, 160, 20, t, level, a);
}

/* ---------- Neural ---------- */
function neural(ctx, g, { t, level, state, a, b }) {
  g.glow(0, 190, b, .24 + level * .2);
  const pts = NODES.map((p, i) => { const q = spin(p, t * .16), k = 150 * (1 + .03 * Math.sin(t * 1.4 + i) + level * .08 * rnd(i)); return g.P(q[0] * k, q[1] * k, q[2] * k); });
  for (const [i, j] of EDGES) g.line([pts[i], pts[j]], mix(a, b, rnd(i)), .8, .34);
  EDGES.forEach(([i, j], n) => {
    if (n % (state === 'thinking' ? 2 : 5)) return;
    const k = (t * (.35 + rnd(n) * .6) + rnd(n + 9)) % 1, p = pts[i], q = pts[j];
    ctx.fillStyle = rgb(WHITE, (.35 + level * .6) * g.depth(p[2])); ctx.beginPath(); ctx.arc(p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, 1.8, 0, TAU); ctx.fill();
  });
  pts.forEach((p, i) => {
    const fire = Math.pow(Math.max(0, Math.sin(t * (1 + rnd(i) * 2) + rnd(i + 4) * TAU)), 6);
    ctx.fillStyle = rgb(mix(a, WHITE, fire), g.depth(p[2])); ctx.beginPath(); ctx.arc(p[0], p[1], (2.2 + fire * 2.6 + level * 1.5) * p[3], 0, TAU); ctx.fill();
  });
  g.glow(0, 44 + level * 30, WHITE, .55 + level * .25);
}

/* ---------- Vortex ---------- */
function vortex(ctx, g, { t, level, a, b }) {
  g.glow(0, 190, b, .2 + level * .18);
  for (let i = 0; i < 1500; i++) {
    const ring = rnd(i) * TAU + t * (.18 + rnd(i + 1) * .12), tube = rnd(i + 2) * TAU + t * (.7 + rnd(i + 3) * .5), thick = (10 + 34 * rnd(i + 4)) * (1 + level * .4), R = 118;
    const r = R + Math.cos(tube) * thick, v = g.P(Math.cos(ring) * r, Math.sin(ring) * r, Math.sin(tube) * thick);
    ctx.fillStyle = rgb(mix(a, b, (Math.cos(tube) + 1) / 2), (.18 + rnd(i + 5) * .7) * g.depth(v[2]));
    const s = (.8 + rnd(i + 6) * 1.6) * v[3]; ctx.fillRect(v[0] - s / 2, v[1] - s / 2, s, s);
  }
  g.arc(0, 68, a, 1.2, .8, t * .4, TAU * .8, 1); g.arc(0, 180, a, .8, .3);
  voiceBars(g, 0, 70, 30, t, level, a);
  g.glow(0, 64 + level * 40, a, .7); g.glow(0, 26 + level * 16, WHITE, .9);
}

/* ---------- Prism ---------- */
function prism(ctx, g, { t, level, a, b }) {
  g.glow(0, 190, a, .14 + level * .18);
  const solid = (r, turn, tumble, color, width, alpha) => {
    const pts = ICO.map(([x, y, z]) => {
      const Y = y * Math.cos(tumble) - z * Math.sin(tumble), Z = y * Math.sin(tumble) + z * Math.cos(tumble), q = spin([x, Y, Z], turn);
      return g.P(q[0] * r, q[1] * r, q[2] * r);
    });
    for (const [i, j] of ICO_EDGES) g.line([pts[i], pts[j]], color, width, alpha, 1);
    for (const p of pts) { ctx.fillStyle = rgb(WHITE, .9 * g.depth(p[2])); ctx.beginPath(); ctx.arc(p[0], p[1], 2.4 * p[3], 0, TAU); ctx.fill(); }
  };
  solid(162 * (1 + level * .05), t * .14, t * .07, a, 1.3, .7);
  solid(106 * (1 + level * .1), -t * .26, .6 + t * .1, b, 1.6, .85);
  solid(52 * (1 + level * .2), t * .5, -t * .3, WHITE, 1.4, .9);
  g.arc(0, 184, a, .8, .28); g.ticks(0, 184, 189, 72, t * .03, a, .3, 1, 6);
  voiceBars(g, 0, 172, 20, t, level, a);
  g.glow(0, 34 + level * 30, WHITE, .75);
}

/* ---------- Classic gyroscope ---------- */
function atom(ctx, g, { t, level, a, b }) {
  g.glow(0, 190, b, .24 + level * .2);
  const loop = (r, tilt, turn, color, speed) => {
    const at = u => { const q = spin([Math.cos(u) * r, Math.sin(u) * r * Math.cos(tilt), Math.sin(u) * r * Math.sin(tilt)], turn); return g.P(q[0], q[1], q[2]); };
    g.line(Array.from({ length: 91 }, (_, i) => at(i / 90 * TAU)), color, 1.3, .7, 1);
    for (let k = 0; k < 12; k++) { const v = at(t * speed - k * .06); ctx.fillStyle = rgb(k ? color : WHITE, (1 - k / 12) * g.depth(v[2])); ctx.beginPath(); ctx.arc(v[0], v[1], 3.2 * (1 - k / 18), 0, TAU); ctx.fill(); }
  };
  loop(160, 1.2, t * .3, a, 1.5); loop(140, -.5, -t * .25 + 1, b, -1.9); loop(122, .5, t * .4 + 2, mix(a, b, .5), 2.3);
  for (const p of DUST) { const q = spin(p, t * .3), r = 90 * (1 + level * .2); g.dot(q[0] * r, q[1] * r, q[2] * r, .9 + (q[2] + 1) * .5, mix(a, b, (q[2] + 1) / 2), .3 + (q[2] + 1) * .3); }
  g.arc(0, 180, a, 1, .4);
  voiceBars(g, 0, 182, 16, t, level, a);
  g.glow(0, 80 + level * 26, a, .65); g.dot(0, 0, 0, 34 + level * 12, mix(a, WHITE, .4), .9); g.glow(12, 30, WHITE, .9);
}

export const DESIGNS = { stark, reactor, globe, neural, vortex, prism, atom };
export function drawDesign(name, ctx, matrix, frame) {
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  (DESIGNS[name] || stark)(ctx, tools(ctx, matrix), frame);
  ctx.globalCompositeOperation = 'source-over';
}
