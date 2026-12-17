// The start-up sequence: the core ignites out of black, the reactor assembles, the app is revealed. Canvas only, no
// libraries. It plays over the app while the app loads underneath, and a tap or any key skips it.
(() => {
  const root = document.getElementById('boot');
  if (!root) return;
  if (window.top !== window || new URLSearchParams(location.search).has('widget')) return root.remove();

  const canvas = root.querySelector('canvas'), ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const END = calm ? 1.1 : 4.6, OUT = calm ? .4 : .7, TAU = Math.PI * 2;
  const clamp = v => Math.max(0, Math.min(1, v));
  const span = (t, from, to) => clamp((t - from) / (to - from));
  const ease = v => v * v * (3 - 2 * v);
  const out = v => 1 - (1 - v) ** 3;
  const cyan = a => `rgba(111,214,255,${a})`, ice = a => `rgba(214,244,255,${a})`;

  // Real readings, not decoration.
  const stored = test => { try { return Object.keys(localStorage).some(k => k.startsWith('jarvis.') && test(localStorage.getItem(k) || '')); } catch { return false; } };
  const checks = [
    ['CORE', 'ONLINE'],
    ['MEMORY VAULT', stored(() => true) ? 'MOUNTED' : 'NEW'],
    ['VOICE INTERFACE', window.SpeechRecognition || window.webkitSpeechRecognition ? 'READY' : 'TEXT ONLY'],
    ['DESKTOP LINK', stored(v => /"remote":"[^"]/.test(v)) ? 'PAIRED' : 'NOT PAIRED'],
    ['UPLINK', navigator.onLine ? 'ONLINE' : 'OFFLINE'],
  ];
  const specks = Array.from({ length: 150 }, (_, i) => ({ a: i * 2.39996, d: 1.3 + ((i * 37) % 100) / 38, s: .4 + ((i * 53) % 100) / 90, w: ((i * 29) % 100) / 100 }));

  let W = 0, H = 0, R = 0, dpr = 1, start = 0, leaving = 0, done = false;
  function size() {
    dpr = Math.min(devicePixelRatio || 1, 2); W = root.clientWidth; H = root.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    R = Math.min(W * .17, H * .148);
  }
  function finish() {
    if (done) return;
    done = true; root.remove();
    removeEventListener('resize', size); removeEventListener('keydown', skip, true);
  }
  const skip = e => { e?.preventDefault?.(); e?.stopPropagation?.(); if (!leaving) leaving = performance.now(); };

  function ring(cx, cy, r, from, sweep, width, alpha) {
    if (sweep <= 0 || alpha <= 0) return;
    ctx.beginPath(); ctx.arc(cx, cy, r, from, from + sweep); ctx.lineWidth = width; ctx.strokeStyle = cyan(alpha); ctx.stroke();
  }
  function glow(cx, cy, r, stops) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const [at, color] of stops) g.addColorStop(at, color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
  }

  function draw(t, fade) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * .46, light = calm ? 1 : ease(span(t, .25, 3.2));
    const breath = 1 + Math.sin(t * 3.2) * .025 * light, r = R * (.55 + .45 * out(span(t, .2, 2.8))) * breath * (1 + fade * .35);
    ctx.globalCompositeOperation = 'lighter';

    // The core, brightening slowly out of the dark.
    glow(cx, cy, r * 3.4, [[0, `rgba(30,110,255,${.34 * light})`], [.4, `rgba(20,70,190,${.13 * light})`], [1, 'rgba(0,0,0,0)']]);
    glow(cx, cy, r * 1.05, [[0, ice(light)], [.2, `rgba(150,225,255,${.9 * light})`], [.55, `rgba(40,140,255,${.38 * light})`], [1, 'rgba(0,0,0,0)']]);

    // Reactor coil: eight segments that light one after another.
    const spin = t * .25;
    for (let i = 0; i < 8; i++) {
      const on = calm ? 1 : out(span(t, .9 + i * .13, 1.35 + i * .13));
      if (!on) continue;
      const a = spin + (i / 8) * TAU, gap = .11;
      ctx.beginPath(); ctx.arc(cx, cy, r * .98, a + gap, a + TAU / 8 - gap); ctx.arc(cx, cy, r * .68, a + TAU / 8 - gap * 1.6, a + gap * 1.6, true); ctx.closePath();
      ctx.fillStyle = `rgba(90,190,255,${.3 * on * light + .04})`; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = ice(.75 * on); ctx.stroke();
    }
    ring(cx, cy, r * .5, -spin * 2, TAU * out(span(t, .7, 1.7)), 1.5, .8 * light);
    ring(cx, cy, r * 1.12, -Math.PI / 2, TAU * ease(span(t, 1, 2.2)), 2.5, .85);
    for (let i = 0; i < 3; i++) ring(cx, cy, r * 1.34, spin * 1.6 + i * TAU / 3, TAU * .24 * out(span(t, 1.35, 2.3)), 6, .42);
    for (let i = 0; i < 2; i++) ring(cx, cy, r * 1.58, -spin * 1.1 + i * Math.PI, TAU * .36 * out(span(t, 1.65, 2.7)), 1.2, .7);
    const ticks = Math.floor(90 * ease(span(t, 1.5, 3)));
    ctx.beginPath();
    for (let i = 0; i < ticks; i++) {
      const a = -Math.PI / 2 + (i / 90) * TAU + spin * .3, from = r * 1.72, to = r * (i % 5 ? 1.77 : 1.86);
      ctx.moveTo(cx + Math.cos(a) * from, cy + Math.sin(a) * from); ctx.lineTo(cx + Math.cos(a) * to, cy + Math.sin(a) * to);
    }
    ctx.lineWidth = 1; ctx.strokeStyle = cyan(.5); ctx.stroke();
    ring(cx, cy, r * 2.08, spin * .7, TAU * .62 * out(span(t, 2, 3.2)), 1, .25);
    ring(cx, cy, r * 2.08, spin * .7 + TAU * .7, TAU * .18 * out(span(t, 2.2, 3.2)), 3, .5);

    // Sparks drawn into the core.
    if (!calm) for (const p of specks) {
      const life = (t * .34 * p.s + p.w) % 1, d = R * (p.d + .4) * (1 - ease(life)) + r * .9, a = p.a + life * 1.9;
      ctx.fillStyle = ice(Math.sin(life * Math.PI) * .7 * span(t, .5, 2));
      ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.6, 1.6);
    }
    // A single scan, and a pulse as everything comes online.
    const scan = span(t, 1.8, 3.1);
    if (!calm && scan > 0 && scan < 1) {
      const y = H * scan, g = ctx.createLinearGradient(0, y - 90, 0, y);
      g.addColorStop(0, cyan(0)); g.addColorStop(1, cyan(.07));
      ctx.fillStyle = g; ctx.fillRect(0, y - 90, W, 90); ctx.fillStyle = cyan(.35); ctx.fillRect(0, y, W, 1);
    }
    const wave = span(t, 3.35, 4.3);
    if (!calm && wave > 0 && wave < 1) ring(cx, cy, r * (1.1 + out(wave) * 4), 0, TAU, 2 * (1 - wave) + .5, .6 * (1 - wave));
    ctx.globalCompositeOperation = 'source-over';

    // Readouts.
    const mono = '11px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    const narrow = W < 620, left = narrow ? 24 : 44, top = H - (checks.length * 18 + (narrow ? 40 : 52));
    ctx.font = mono; ctx.textBaseline = 'middle';
    checks.forEach(([name, value], i) => {
      const at = calm ? 0 : 1.1 + i * .34, n = Math.floor(name.length * span(t, at, at + .25)), ready = t > at + .34 || calm;
      if (!n && !calm) return;
      ctx.textAlign = 'left'; ctx.fillStyle = cyan(.62); ctx.fillText(calm ? name : name.slice(0, n), left, top + i * 18);
      if (ready) { ctx.textAlign = 'right'; ctx.fillStyle = /NOT|OFFLINE|ONLY/.test(value) ? 'rgba(240,201,134,.85)' : ice(.92); ctx.fillText(value, left + 232, top + i * 18); }
    });
    const load = ease(span(t, .5, 3.5)), bw = Math.min(260, W - 80);
    ctx.fillStyle = cyan(.14); ctx.fillRect(cx - bw / 2, H - 26, bw, 2);
    ctx.fillStyle = ice(.85); ctx.fillRect(cx - bw / 2, H - 26, bw * load, 2);
    ctx.textAlign = 'right'; ctx.fillStyle = cyan(.7); ctx.fillText(`${String(Math.round(load * 100)).padStart(3, '0')}%`, W - left, H - 26);

    // Corner brackets.
    const c = out(span(t, .6, 1.6)), m = narrow ? 14 : 26, len = 34 * c;
    ctx.strokeStyle = cyan(.45 * c); ctx.lineWidth = 1.5; ctx.beginPath();
    for (const [x, y, dx, dy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { ctx.moveTo(x, y + dy * len); ctx.lineTo(x, y); ctx.lineTo(x + dx * len, y); }
    ctx.stroke();

    // The name, spreading into place.
    const name = calm ? 1 : out(span(t, 2.35, 3.3));
    if (name > 0) {
      const fs = Math.max(20, Math.min(34, R * .34)), gap = fs * (.25 + .5 * name), letters = 'JARVIS', y = Math.min(cy + R * 2.45, top - 46);
      ctx.font = `200 ${fs}px -apple-system, "Segoe UI", Inter, Roboto, sans-serif`; ctx.textAlign = 'center';
      const widths = [...letters].map(l => ctx.measureText(l).width), total = widths.reduce((a, b) => a + b, 0) + gap * (letters.length - 1);
      let x = cx - total / 2;
      ctx.fillStyle = ice(name);
      [...letters].forEach((l, i) => { ctx.fillText(l, x + widths[i] / 2, y); x += widths[i] + gap; });
      ctx.font = mono; ctx.fillStyle = cyan(.75 * span(t, 3.2, 3.7)); ctx.fillText('ALL SYSTEMS ONLINE', cx, y + fs * .95);
    }
    ctx.fillStyle = 'rgba(160,200,255,.3)'; ctx.font = mono; ctx.textAlign = 'center';
    if (!calm && t > 1) ctx.fillText('tap to skip', cx, 24);
  }

  function frame(now) {
    if (done) return;
    start ||= now;
    const t = Math.min((now - start) / 1000, END);
    if (t >= END && !leaving) leaving = now;
    const fade = leaving ? clamp((now - leaving) / 1000 / OUT) : 0;
    draw(t, ease(fade));
    root.style.opacity = String(1 - ease(fade));
    if (fade >= 1) return finish();
    requestAnimationFrame(frame);
  }

  size();
  addEventListener('resize', size);
  addEventListener('keydown', skip, true);
  root.addEventListener('pointerdown', skip);
  setTimeout(finish, 9000); // never leave the app covered, whatever happens to the animation
  if (document.hidden) finish(); else requestAnimationFrame(frame);
})();
