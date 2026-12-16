// The core: independently spinning 3D layers that react to every word.
const TAU = Math.PI * 2;
const PALETTE = {
  idle:      [[96, 190, 255], [120, 120, 255]],
  listening: [[72, 240, 208], [66, 170, 255]],
  thinking:  [[255, 200, 112], [255, 128, 150]],
  speaking:  [[112, 225, 255], [178, 128, 255]],
};

// Words and syllables push energy in; the orb lets it decay.
let impulse = 0;
export function pulse(strength = .7) { impulse = Math.min(1.4, Math.max(impulse, strength)); }

export function createOrb(canvas, getState, { persist = false } = {}) {
  const ctx = canvas.getContext('2d');
  const win = canvas.ownerDocument.defaultView || window; // the floating window has its own frame clock
  const still = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const colA = [...PALETTE.idle[0]], colB = [...PALETTE.idle[1]];
  const bars = new Float32Array(120);
  const particles = Array.from({ length: 150 }, (_, i) => {
    const y = 1 - (i / 149) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, s: .6 + (i % 7) / 7 };
  });
  let level = 0, t = 0, spin = 0, last = 0, size = 0, attached = false, idleFrames = 0;

  const rgb = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a))})`;
  const mix = (k) => colA.map((v, i) => v + (colB[i] - v) * k);

  function resize() {
    const css = canvas.clientWidth || 320;
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    const px = Math.round(css * dpr);
    if (px && px !== size) { size = px; canvas.width = canvas.height = px; }
  }
  function arc(r, from, len, width, color) {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(0, 0, r, from, from + len); ctx.stroke();
  }
  // A tilted ring seen in perspective, with a bright node travelling along it.
  function orbit(r, tilt, rot, travel, color, width) {
    ctx.save(); ctx.rotate(rot);
    ctx.strokeStyle = rgb(color, .3 + level * .3); ctx.lineWidth = width;
    ctx.beginPath(); ctx.ellipse(0, 0, r, r * tilt, 0, 0, TAU); ctx.stroke();
    for (let k = 0; k < 14; k++) {
      const a = travel - k * .055, f = 1 - k / 14;
      ctx.fillStyle = rgb(k ? color : [255, 255, 255], f * f);
      ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r * tilt, width * (1 + f * 2), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function blob(r, amp, phase, fill) {
    ctx.beginPath();
    for (let i = 0; i <= 90; i++) {
      const a = i / 90 * TAU;
      const k = 1 + amp * (Math.sin(a * 3 + phase * 1.7) * .5 + Math.sin(a * 5 - phase * 2.3) * .3 + Math.sin(a * 8 + phase * 3.1) * .2);
      i ? ctx.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k) : ctx.moveTo(Math.cos(a) * r * k, Math.sin(a) * r * k);
    }
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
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
    const [pa, pb] = PALETTE[st] || PALETTE.idle;
    for (let i = 0; i < 3; i++) { colA[i] += (pa[i] - colA[i]) * dt * 4; colB[i] += (pb[i] - colB[i]) * dt * 4; }
    if (!still) { t += dt; spin += dt * (st === 'thinking' ? 2.6 : 1 + level * 1.4); }

    const R = size / 2, u = R / 200; // drawing units: the orb is 400 wide
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, size, size);
    ctx.setTransform(u, 0, 0, u, R, R);
    ctx.globalCompositeOperation = 'source-over';
    const halo = ctx.createRadialGradient(0, 0, 30, 0, 0, 200);
    halo.addColorStop(0, rgb(colA, .34 + level * .3)); halo.addColorStop(.45, rgb(colB, .1 + level * .12)); halo.addColorStop(1, rgb(colB, 0));
    ctx.fillStyle = halo; ctx.fillRect(-200, -200, 400, 400);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    // 1. outer tick ring, clockwise
    ctx.save(); ctx.rotate(spin * .09);
    for (let k = 0; k < 96; k++) {
      const a = k / 96 * TAU, long = k % 8 === 0, r0 = long ? 176 : 181;
      ctx.strokeStyle = rgb(colA, long ? .75 : .24); ctx.lineWidth = long ? 1.6 : 1;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * 186, Math.sin(a) * 186); ctx.stroke();
    }
    ctx.restore();
    // 2. heavy segments, counter-clockwise
    ctx.save(); ctx.rotate(-spin * .22);
    [[0, 1.5], [2.1, .5], [3.1, 1.15], [5, .75]].forEach(([from, len], i) => arc(166, from, len, i % 2 ? 2 : 5, rgb(i % 2 ? colB : colA, .5 + level * .35)));
    ctx.restore();
    arc(193, spin * .5, 1.1, 1.4, rgb(colB, .55));
    arc(193, spin * .5 + Math.PI, 1.1, 1.4, rgb(colB, .55));
    // 3. fine dashes, clockwise and faster
    ctx.save(); ctx.rotate(spin * .48); ctx.setLineDash([2, 7]);
    arc(153, 0, TAU, 2.2, rgb(colA, .42)); ctx.setLineDash([]); ctx.restore();
    // 4. waveform: the voice made visible
    ctx.save(); ctx.rotate(-spin * .12);
    for (let k = 0; k < bars.length; k++) {
      const a = k / bars.length * TAU;
      const wave = Math.abs(Math.sin(k * .53 + t * 9) * Math.sin(k * .17 - t * 5.3) + Math.sin(k * 1.31 + t * 13) * .4);
      bars[k] += ((st === 'idle' ? .06 : level) * wave - bars[k]) * Math.min(1, dt * 18);
      const len = 2 + bars[k] * 30;
      ctx.strokeStyle = rgb(mix((Math.sin(a * 2) + 1) / 2), .3 + bars[k]); ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 119, Math.sin(a) * 119); ctx.lineTo(Math.cos(a) * (119 + len), Math.sin(a) * (119 + len)); ctx.stroke();
    }
    ctx.restore();
    // 5. gyroscope orbits, each on its own axis and direction
    const grow = 1 + level * .07;
    orbit(146 * grow, .34, spin * .16 + .5, spin * 1.5, colA, 1.1);
    orbit(134 * grow, .42, -spin * .23 + 2.4, -spin * 1.9, colB, 1);
    orbit(108 * grow, .62, spin * .34 + 4.1, spin * 2.4, mix(.5), .9);
    // 6. inner arcs with bright end caps
    ctx.save(); ctx.rotate(-spin * .7);
    for (let k = 0; k < 3; k++) {
      const a = k * TAU / 3;
      arc(98 * grow, a, 1.35, 3, rgb(colA, .8));
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(Math.cos(a + 1.35) * 98 * grow, Math.sin(a + 1.35) * 98 * grow, 2.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.save(); ctx.rotate(spin * .95);
    for (let k = 0; k < 6; k++) arc(87 * grow, k * TAU / 6, .55, 1.3, rgb(colB, .65));
    ctx.restore();
    // 7. particle sphere
    const ry = spin * .35, rx = Math.sin(t * .23) * .5, cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
    for (const p of particles) {
      const x = p.x * cy + p.z * sy, z0 = p.z * cy - p.x * sy, y = p.y * cx - z0 * sx, z = p.y * sx + z0 * cx;
      const rad = 74 * (1 + level * .2 * p.s), depth = (z + 1) / 2;
      ctx.fillStyle = rgb(mix(depth), .12 + depth * .75);
      ctx.beginPath(); ctx.arc(x * rad, y * rad, .5 + depth * 1.5, 0, TAU); ctx.fill();
    }
    // 8. molten core
    const breathe = still ? 1 : 1 + Math.sin(t * 1.6) * .025;
    const coreR = (44 + level * 17) * breathe;
    const g1 = ctx.createRadialGradient(0, 0, 0, 0, 0, coreR * 1.55);
    g1.addColorStop(0, rgb(colA, .55)); g1.addColorStop(.55, rgb(colB, .34)); g1.addColorStop(1, rgb(colB, 0));
    blob(coreR * 1.5, .05 + level * .13, t * 1.3 + 2, g1);
    const g2 = ctx.createRadialGradient(-coreR * .2, -coreR * .25, 0, 0, 0, coreR);
    g2.addColorStop(0, 'rgba(255,255,255,.98)'); g2.addColorStop(.28, rgb(mix(.1), .9)); g2.addColorStop(.72, rgb(mix(.8), .5)); g2.addColorStop(1, rgb(colA, .12));
    blob(coreR, .035 + level * .11, -t * 2.1, g2);
    ctx.save(); ctx.rotate(spin * 1.3);
    arc(coreR * .72, 0, 1.6, 2, 'rgba(255,255,255,.55)'); arc(coreR * .52, 2.6, 1.3, 1.5, 'rgba(255,255,255,.45)');
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  }
  win.requestAnimationFrame(draw);
}
