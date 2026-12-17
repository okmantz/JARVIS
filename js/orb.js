// The 3D core: drag or swipe to turn it, tap to talk. Canvas only, no libraries.
import { orbColors } from './theme.js';
import { state as app } from './store.js';
import { drawDesign } from './core-art.js';
const TAU = Math.PI * 2;
export const CORES = {
  stark: { label: 'Stark', blurb: 'Layered holographic interface' },
  reactor: { label: 'Reactor', blurb: 'Arc reactor' },
  globe: { label: 'Globe', blurb: 'Orbital hologram' },
  neural: { label: 'Neural', blurb: 'Living network' },
  vortex: { label: 'Vortex', blurb: 'Particle ring' },
  prism: { label: 'Prism', blurb: 'Nested crystals' },
  atom: { label: 'Classic', blurb: 'Gyroscope orb' },
};

// Words and syllables push energy in; the orb lets it decay.
let impulse = 0;
export function pulse(strength = .7) { impulse = Math.min(1.4, Math.max(impulse, strength)); }

// 3x3 rotation matrices, row-major.
const mul = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => { const r = (i / 3 | 0) * 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });
const rotX = t => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
const rotY = t => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)];

export function createOrb(canvas, getState, { persist = false, onTap } = {}) {
  const ctx = canvas.getContext('2d');
  const win = canvas.ownerDocument.defaultView || window; // the floating window has its own frame clock
  const still = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const colA = [...orbColors().idle[0]], colB = [...orbColors().idle[1]];
  let level = 0, t = 0, last = 0, size = 0, attached = false, idleFrames = 0, sway = 0;
  // How far the user has turned it, plus the momentum of the last flick.
  let yaw = 0, pitch = 0, vx = 0, vy = 0, drag = null, held = 0;

  const turn = (dx, dy) => { yaw += dx; pitch = Math.max(-1.5, Math.min(1.5, pitch - dy)); held = 2.5; };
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

  function resize() {
    const css = canvas.clientWidth || 320, dpr = Math.min(win.devicePixelRatio || 1, 2), px = Math.round(css * dpr);
    if (px && px !== size) { size = px; canvas.width = canvas.height = px; }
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
    if (!still) { t += dt * (1 + level * 1.3); sway += dt; }
    if (!drag) {
      if (vx || vy) { turn(vx * dt, vy * dt); const slow = Math.pow(.2, dt); vx *= slow; vy *= slow; if (Math.hypot(vx, vy) < .05) vx = vy = 0; }
      else if ((held -= dt) <= 0) { yaw -= Math.round(yaw / TAU) * TAU; yaw *= Math.pow(.25, dt); pitch *= Math.pow(.25, dt); }
    }
    // A gentle idle sway so it always reads as a solid object.
    const view = mul(rotX(-.17 + pitch + Math.sin(sway * .41) * .08), rotY(.13 + yaw + Math.sin(sway * .29) * .22));
    ctx.setTransform(size / 400, 0, 0, size / 400, size / 2, size / 2);
    ctx.clearRect(-200, -200, 400, 400);
    drawDesign(app.settings.design, ctx, view, { t, level, state: st, a: colA, b: colB });
  }
  win.requestAnimationFrame(draw);
}
