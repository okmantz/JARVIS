// The reactor core: reflects idle / listening / thinking / speaking.
export function createOrb(canvas, getState) {
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const size = 400; canvas.width = canvas.height = size;
  const dots = Array.from({ length: 70 }, (_, i) => ({ a: i * 2.399, r: 60 + (i % 9) * 11, s: .2 + (i % 5) * .08 }));
  let t = 0, energy = 0;
  function frame() {
    if (!canvas.isConnected) return;
    const st = getState();
    const target = { idle: .15, listening: .9, thinking: .6, speaking: 1 }[st] ?? .15;
    energy += (target - energy) * .06;
    t += still ? 0 : .008 + energy * .02;
    const c = size / 2, hue = st === 'thinking' ? '232,195,122' : '95,212,255';
    ctx.clearRect(0, 0, size, size);
    const pulse = 1 + (still ? 0 : Math.sin(t * (st === 'speaking' ? 14 : 3)) * .06 * energy);
    const g = ctx.createRadialGradient(c, c, 4, c, c, 120 * pulse);
    g.addColorStop(0, `rgba(235,250,255,${.55 + energy * .4})`); g.addColorStop(.25, `rgba(${hue},${.35 + energy * .3})`); g.addColorStop(1, `rgba(${hue},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, 120 * pulse, 0, 7); ctx.fill();
    ctx.lineCap = 'round';
    [[95, 2.5, 3, 1], [130, 1.2, 2, -.7], [158, 6, 5, .35], [182, 1, 1, -1.3]].forEach(([r, w, n, dir], i) => {
      ctx.strokeStyle = `rgba(${hue},${.22 + energy * .45 - i * .03})`; ctx.lineWidth = w;
      for (let k = 0; k < n; k++) { const a = t * dir + k * 6.283 / n; ctx.beginPath(); ctx.arc(c, c, r * pulse, a, a + 4.2 / n); ctx.stroke(); }
    });
    ctx.strokeStyle = `rgba(${hue},.35)`; ctx.lineWidth = 1;
    for (let k = 0; k < 72; k++) { const a = k / 72 * 6.283, len = 4 + (still ? 0 : Math.abs(Math.sin(t * 5 + k * .7)) * 12 * energy); ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * 171, c + Math.sin(a) * 171); ctx.lineTo(c + Math.cos(a) * (171 + len), c + Math.sin(a) * (171 + len)); ctx.stroke(); }
    ctx.fillStyle = `rgba(${hue},.8)`;
    for (const d of dots) { const a = d.a + t * d.s; ctx.fillRect(c + Math.cos(a) * d.r * pulse, c + Math.sin(a) * d.r * pulse * .96, 2, 2); }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
