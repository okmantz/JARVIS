// A true 3D core: drag or swipe to spin it, tap to talk. Canvas only, no libraries.
import { orbColors } from './theme.js';
import { state as app } from './store.js';
import { drawNeural, drawHud, drawWave } from './core-art.js';
const TAU = Math.PI * 2;
export const CORES = {
  neural: { label: 'Neural core', blurb: 'Processor and circuits' },
  hud: { label: 'Reactor HUD', blurb: 'Segmented rings' },
  wave: { label: 'Signal', blurb: 'Live waveform' },
  atom: { label: 'Classic', blurb: 'The original orb' },
};

// Words and syllables push energy in; the orb lets it decay.
let impulse = 0;
export function pulse(strength = .7) { impulse = Math.min(1.4, Math.max(impulse, strength)); }

// 3x3 rotation matrices, row-major.
const mul = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => { const r = (i / 3 | 0) * 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });
const rotX = t => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
const rotY = t => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)];
const rotZ = t => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1];

export function createOrb(canvas, getState, { persist = false, onTap } = {}) {
  const ctx = canvas.getContext('2d');
  const win = canvas.ownerDocument.defaultView || window; // the floating window has its own frame clock
  const still = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const colA = [...orbColors().idle[0]], colB = [...orbColors().idle[1]];
  const bars = new Float32Array(96);
  const particles = Array.from({ length: 260 }, (_, i) => {
    const y = 1 - (i / 259) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    return [Math.cos(a) * r, y, Math.sin(a) * r, .6 + (i % 7) / 7];
  });
  let level = 0, t = 0, spin = 0, last = 0, size = 0, attached = false, idleFrames = 0;
  // The user's orientation, plus the momentum of the last flick.
  let view = mul(rotX(-.32), rotY(.4)), vx = 0, vy = 0, drag = null;

  const turn = (dx, dy) => { view = mul(mul(rotY(dx), rotX(-dy)), view); };
  canvas.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, y: e.clientY, moved: 0, at: e.timeStamp }; vx = vy = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const k = Math.PI / (canvas.clientWidth || 320), dx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k;
    drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
    drag.x = e.clientX; drag.y = e.clientY;
    turn(dx, dy);
    const dt = Math.max(8, e.timeStamp - drag.at) / 1000; drag.at = e.timeStamp;
    vx = dx / dt; vy = dy / dt;
    if (drag.moved > 8) canvas.classList.add('dragging');
  });
  const release = e => {
    if (!drag) return;
    const tap = drag.moved <= 8 && e.type === 'pointerup';
    if (e.timeStamp - drag.at > 80) vx = vy = 0; // held still before letting go
    drag = null; canvas.classList.remove('dragging');
    if (tap) { vx = vy = 0; onTap?.(); }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-.2, 0], ArrowRight: [.2, 0], ArrowUp: [0, -.2], ArrowDown: [0, .2] }[e.key];
    if (step) { e.preventDefault(); turn(...step); } else if (e.key === 'Enter') onTap?.();
  });

  const rgb = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a))})`;
  const mix = k => colA.map((v, i) => v + (colB[i] - v) * k);
  const project = (m, x, y, z) => {
    const X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z;
    const p = 620 / (620 - Z); return [X * p, Y * p, Z, p];
  };

  function resize() {
    const css = canvas.clientWidth || 320, dpr = Math.min(win.devicePixelRatio || 1, 2), px = Math.round(css * dpr);
    if (px && px !== size) { size = px; canvas.width = canvas.height = px; }
  }
  // A circle in 3D. The far half is drawn faint and the near half bright, which is what makes it read as depth.
  function ring(m, r, color, width, alpha, from = 0, len = TAU, front = false) {
    const n = Math.max(8, Math.ceil(len / TAU * 72));
    ctx.strokeStyle = rgb(color, alpha * (front ? 1 : .34)); ctx.lineWidth = width * (front ? 1.15 : .8);
    ctx.beginPath();
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const a = from + len * i / n, p = project(m, Math.cos(a) * r, Math.sin(a) * r, 0);
      if (prev && ((p[2] + prev[2] >= 0) === front)) { ctx.moveTo(prev[0], prev[1]); ctx.lineTo(p[0], p[1]); }
      prev = p;
    }
    ctx.stroke();
  }
  function node(m, r, a, color, radius) {
    for (let k = 0; k < 12; k++) {
      const p = project(m, Math.cos(a - k * .06) * r, Math.sin(a - k * .06) * r, 0), f = 1 - k / 12;
      ctx.fillStyle = rgb(k ? color : [255, 255, 255], f * f * (p[2] >= 0 ? 1 : .35));
      ctx.beginPath(); ctx.arc(p[0], p[1], radius * (.5 + f) * p[3], 0, TAU); ctx.fill();
    }
  }

  function draw(now) {
    if (canvas.isConnected) { attached = true; idleFrames = 0; }
    else if (!persist && (attached || ++idleFrames > 120)) return;
    win.requestAnimationFrame(draw);
    if (!canvas.isConnected) return;
    const dt = Math.min(.05, last ? (now - last) / 1000 : .016); last = now;
    resize();
    if (!size) return;
    const st = getState();
    const base = { idle: .08, listening: .28, thinking: .34, speaking: .2 }[st] ?? .08;
    impulse *= Math.pow(.012, dt);
    const target = Math.min(1.2, base + impulse * .85);
    level += (target - level) * Math.min(1, dt * (target > level ? 22 : 7));
    const palette = orbColors(), [pa, pb] = palette[st] || palette.idle;
    for (let i = 0; i < 3; i++) { colA[i] += (pa[i] - colA[i]) * dt * 4; colB[i] += (pb[i] - colB[i]) * dt * 4; }
    const style = app.settings.core || 'neural';
    if (style !== 'atom') {
      // Flat interface art, drawn in a 400 x 400 space. Dragging still turns it.
      if (!drag && (vx || vy)) { turn(vx * dt, vy * dt); vx *= .95; vy *= .95; }
      if (!still) t += dt * (1 + level * 1.6);
      ctx.setTransform(size / 400, 0, 0, size / 400, size / 2, size / 2);
      ctx.clearRect(-200, -200, 400, 400);
      ({ neural: drawNeural, hud: drawHud, wave: drawWave })[style]?.(ctx, { t, level, state: st, a: colA, b: colB, tiltX: Math.atan2(view[2], view[0]), tiltY: view[5] });
      return;
    }
    if (!still) { t += dt; spin += dt * (st === 'thinking' ? 2.6 : 1 + level * 1.4); }
    if (!drag && (vx || vy)) {
      turn(vx * dt, vy * dt);
      const slow = Math.pow(.28, dt); vx *= slow; vy *= slow;
      if (Math.hypot(vx, vy) < .03) vx = vy = 0;
    }

    const R = size / 2, u = R / 200;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, size, size);
    ctx.setTransform(u, 0, 0, u, R, R);
    ctx.globalCompositeOperation = 'source-over';
    const halo = ctx.createRadialGradient(0, 0, 30, 0, 0, 200);
    halo.addColorStop(0, rgb(colA, .3 + level * .3)); halo.addColorStop(.45, rgb(colB, .09 + level * .12)); halo.addColorStop(1, rgb(colB, 0));
    ctx.fillStyle = halo; ctx.fillRect(-200, -200, 400, 400);
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';

    const grow = 1 + level * .06;
    const rings = [ // [orientation, radius, colour, width, alpha]
      [mul(view, rotZ(spin * .09)), 172, colA, 1.6, .55],
      [mul(view, mul(rotX(1.25), rotZ(spin * .2))), 150 * grow, colB, 1.3, .8],
      [mul(view, mul(rotY(1.1 + spin * .16), rotX(.45))), 134 * grow, colA, 1.1, .75],
      [mul(view, mul(rotX(-.8), rotY(.7 - spin * .24))), 116 * grow, mix(.5), 1, .75],
    ];
    const gimbal = mul(view, rotY(spin * .55));
    const drawRings = front => {
      rings.forEach(([m, r, c, w, a], i) => {
        if (i === 0) { [0, 1.7, 3.4, 4.6].forEach((from, k) => ring(m, r, c, k % 2 ? 1.4 : 3.6, a + level * .3, from, k % 2 ? .5 : 1.2, front)); ring(m, r + 10, c, .8, .28, 0, TAU, front); }
        else ring(m, r, c, w, a, 0, TAU, front);
      });
      for (let k = 0; k < 3; k++) ring(mul(gimbal, rotY(k * Math.PI / 3)), 70 * grow, colB, .7, .5, 0, TAU, front);
      if (front) { node(rings[1][0], rings[1][1], spin * 1.5, colA, 2.2); node(rings[2][0], rings[2][1], -spin * 1.9, colB, 2); node(rings[3][0], rings[3][1], spin * 2.4, mix(.5), 1.8); }
    };
    drawRings(false);
    // particle shell
    const shell = mul(view, rotY(spin * .3));
    for (const p of particles) {
      const rad = 90 * (1 + level * .2 * p[3]), q = project(shell, p[0] * rad, p[1] * rad, p[2] * rad), depth = (q[2] / rad + 1) / 2;
      ctx.fillStyle = rgb(mix(depth), .08 + depth * .72);
      ctx.beginPath(); ctx.arc(q[0], q[1], (.45 + depth * 1.35) * q[3], 0, TAU); ctx.fill();
    }
    // core: a lit sphere
    const breathe = still ? 1 : 1 + Math.sin(t * 1.6) * .025, core = (42 + level * 15) * breathe;
    const glow = ctx.createRadialGradient(0, 0, core * .3, 0, 0, core * 1.9);
    glow.addColorStop(0, rgb(colA, .55)); glow.addColorStop(1, rgb(colB, 0));
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, core * 1.9, 0, TAU); ctx.fill();
    const ball = ctx.createRadialGradient(-core * .34, -core * .4, core * .05, 0, 0, core);
    ball.addColorStop(0, 'rgba(255,255,255,.98)'); ball.addColorStop(.3, rgb(colA, .92)); ball.addColorStop(.75, rgb(mix(.8), .62)); ball.addColorStop(1, rgb(colB, .3));
    ctx.fillStyle = ball; ctx.beginPath(); ctx.arc(0, 0, core, 0, TAU); ctx.fill();
    const skin = mul(view, rotY(-spin * .8));
    for (const tilt of [0, 1.05, 2.1]) ring(mul(skin, rotX(tilt)), core * 1.01, [255, 255, 255], .8, .4, 0, TAU, true);
    drawRings(true);
    // voice waveform, always facing you
    for (let k = 0; k < bars.length; k++) {
      const a = k / bars.length * TAU;
      const wave = Math.abs(Math.sin(k * .53 + t * 9) * Math.sin(k * .17 - t * 5.3) + Math.sin(k * 1.31 + t * 13) * .4);
      bars[k] += ((st === 'idle' ? .03 : level) * wave - bars[k]) * Math.min(1, dt * 18);
      if (bars[k] < .04) continue;
      ctx.strokeStyle = rgb(mix((Math.sin(a * 2) + 1) / 2), .25 + bars[k]); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 184, Math.sin(a) * 184); ctx.lineTo(Math.cos(a) * (184 + bars[k] * 15), Math.sin(a) * (184 + bars[k] * 15)); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  win.requestAnimationFrame(draw);
}
