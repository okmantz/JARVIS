// The "computer" faces of Jarvis. Each draws one frame centred on 0,0 inside a 400 x 400 box.
const TAU = Math.PI * 2;
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a))})`;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
// A repeatable pseudo-random number, so the circuitry stays put from frame to frame.
const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function arc(ctx, r, from, len, width, color) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(0, 0, r, from, from + len); ctx.stroke();
}
function ticks(ctx, r, n, long, turn, color) {
  ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + turn, len = i % 6 ? long * .45 : long;
    ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); ctx.lineTo(Math.cos(a) * (r + len), Math.sin(a) * (r + len));
  }
  ctx.stroke();
}
function hexagon(ctx, r, turn = 0) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + turn; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  ctx.closePath();
}
function glow(ctx, r, color, alpha) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, rgb(color, alpha)); g.addColorStop(1, rgb(color, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
}
/** Audio-style bars around a circle, driven by the voice. */
function spectrum(ctx, r, n, t, level, a, b, height) {
  ctx.lineWidth = 2.2;
  for (let k = 0; k < n; k++) {
    const ang = k / n * TAU - Math.PI / 2;
    const w = Math.abs(Math.sin(k * .53 + t * 6) * Math.sin(k * .17 - t * 3.7)) * .8 + Math.abs(Math.sin(k * 1.31 + t * 9)) * .2;
    const h = 2 + w * height * (.15 + level);
    ctx.strokeStyle = rgb(mix(a, b, (Math.sin(ang * 2 + t) + 1) / 2), .3 + w * .5);
    ctx.beginPath(); ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r); ctx.lineTo(Math.cos(ang) * (r + h), Math.sin(ang) * (r + h)); ctx.stroke();
  }
}

export function drawNeural(ctx, { t, level, state, a, b, tiltX, tiltY }) {
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'butt';
  glow(ctx, 190, a, .1 + level * .12);
  // outer bezel
  ticks(ctx, 184, 144, 8, t * .03, rgb(a, .34));
  for (let i = 0; i < 4; i++) arc(ctx, 197, i * TAU / 4 + .22 + Math.sin(t * .2) * .08, TAU / 4 - .44, 2, rgb(a, .55));
  spectrum(ctx, 160, 96, t, level, a, b, 20);
  // circuit traces from the chip to the rim; packets of data travel along them
  const px = tiltX * 6, py = tiltY * 6;
  for (let i = 0; i < 28; i++) {
    const side = i % 4, off = ((i / 4 | 0) - 3) * 15, out = 112 + rnd(i) * 38, bend = 82 + rnd(i + 40) * 18, spread = off * (1.5 + rnd(i + 9));
    ctx.save(); ctx.rotate(side * Math.PI / 2); ctx.translate(px * .4, py * .4);
    const pts = [[off, 62], [off, bend], [spread, bend + Math.abs(spread - off)], [spread, Math.max(out, bend + Math.abs(spread - off) + 8)]];
    ctx.strokeStyle = rgb(mix(a, b, rnd(i + 3)), .34); ctx.lineWidth = 1.1; ctx.beginPath(); pts.forEach(([x, y], k) => ctx[k ? 'lineTo' : 'moveTo'](x, y)); ctx.stroke();
    ctx.fillStyle = rgb(a, .7); ctx.fillRect(pts[3][0] - 2.2, pts[3][1] - 2.2, 4.4, 4.4);
    // packet
    let k = (t * (.25 + rnd(i + 5) * .45) + rnd(i + 11)) % 1; if (state === 'listening') k = 1 - k; // inward while it listens
    const seg = k * 3, at = Math.min(2, seg | 0), f = seg - at;
    const x = pts[at][0] + (pts[at + 1][0] - pts[at][0]) * f, y = pts[at][1] + (pts[at + 1][1] - pts[at][1]) * f;
    ctx.fillStyle = rgb([255, 255, 255], .5 + level * .4); ctx.beginPath(); ctx.arc(x, y, 1.6 + level * 1.4, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // the chip
  ctx.save(); ctx.translate(px, py);
  ctx.fillStyle = rgb(mix(a, [0, 0, 0], .88), .9); ctx.strokeStyle = rgb(a, .9); ctx.lineWidth = 1.6;
  ctx.globalCompositeOperation = 'source-over';
  ctx.beginPath(); ctx.roundRect(-62, -62, 124, 124, 16); ctx.fill(); ctx.stroke();
  ctx.globalCompositeOperation = 'lighter';
  for (let s = 0; s < 4; s++) { ctx.save(); ctx.rotate(s * Math.PI / 2); ctx.fillStyle = rgb(a, .6); for (let i = -4; i <= 4; i++) ctx.fillRect(i * 11 - 2, -68, 4, 6); ctx.restore(); }
  // memory cells that light up as it works
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
    if (x > 1 && x < 6 && y > 1 && y < 6) continue;
    const on = Math.pow(Math.max(0, Math.sin(t * (1 + rnd(x * 8 + y) * 3) + rnd(y * 8 + x) * TAU)), state === 'thinking' ? 2 : 8);
    ctx.fillStyle = rgb(mix(a, b, (x + y) / 14), .08 + on * (.45 + level * .4)); ctx.fillRect(-53 + x * 13.4, -53 + y * 13.4, 11, 11);
  }
  // processor at the heart
  const beat = 1 + Math.sin(t * 2.2) * .03 + level * .14;
  glow(ctx, 62 * beat, a, .55 + level * .3);
  hexagon(ctx, 30 * beat, t * .25); ctx.strokeStyle = rgb([255, 255, 255], .85); ctx.lineWidth = 1.8; ctx.stroke();
  hexagon(ctx, 21 * beat, -t * .4); ctx.fillStyle = rgb(mix(a, b, .35), .5 + level * .4); ctx.fill();
  hexagon(ctx, 9 * beat, t * .7); ctx.fillStyle = rgb([255, 255, 255], .95); ctx.fill();
  ctx.restore();
  // a scanning sweep
  const sweep = t * (state === 'thinking' ? 3 : .7);
  for (let i = 0; i < 16; i++) arc(ctx, 172, sweep - i * .045, .05, 6, rgb(b, .5 * (1 - i / 16)));
  ctx.globalCompositeOperation = 'source-over';
}

export function drawHud(ctx, { t, level, state, a, b, tiltX, tiltY }) {
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'butt';
  glow(ctx, 170, a, .14 + level * .16);
  const speed = state === 'thinking' ? 2.6 : 1;
  ticks(ctx, 186, 180, 9, -t * .04, rgb(a, .4));
  const rings = [[172, 3, 5, .9, .09], [150, 16, 3, .25, -.22], [128, 2, 24, .7, .3], [106, 9, 4, .5, -.5], [84, 2.5, 2, .85, .8]];
  rings.forEach(([r, w, n, alpha, v], i) => {
    ctx.save(); ctx.translate(tiltX * i * 2.4, tiltY * i * 2.4);
    for (let k = 0; k < n; k++) { const gap = TAU / n * (n > 8 ? .34 : .22); arc(ctx, r, k / n * TAU + t * v * speed, TAU / n - gap, w, rgb(mix(a, b, i / 4), alpha * (.55 + .45 * Math.sin(t * 1.7 + k + i) ** 2))); }
    ctx.restore();
  });
  spectrum(ctx, 58, 72, t, level, a, b, 24);
  const beat = 1 + level * .2 + Math.sin(t * 2) * .02;
  glow(ctx, 70 * beat, [255, 255, 255], .28 + level * .3);
  for (let i = 0; i < 3; i++) arc(ctx, 40 * beat, i * TAU / 3 - t * .6, TAU / 3 - .5, 7, rgb(a, .9));
  ctx.fillStyle = rgb([255, 255, 255], .9); ctx.beginPath(); ctx.arc(0, 0, 14 * beat, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

export function drawWave(ctx, { t, level, a, b }) {
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  glow(ctx, 180, a, .1 + level * .14);
  ticks(ctx, 182, 120, 7, t * .02, rgb(a, .3));
  arc(ctx, 174, 0, TAU, 1, rgb(a, .35));
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 168, 0, TAU); ctx.clip();
  for (let l = 0; l < 7; l++) {
    ctx.strokeStyle = rgb(mix(a, b, l / 6), l === 3 ? .95 : .42); ctx.lineWidth = l === 3 ? 2.6 : 1.3; ctx.beginPath();
    for (let x = -170; x <= 170; x += 4) {
      const fade = Math.cos(x / 170 * Math.PI / 2) ** 2;
      const y = fade * (10 + level * 105) * Math.sin(x * (.028 + l * .004) + t * (2.2 + l * .35) + l) * Math.cos(x * .011 - t * 1.3 + l * .6);
      ctx[x === -170 ? 'moveTo' : 'lineTo'](x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  spectrum(ctx, 150, 90, t, level * .8, a, b, 16);
  ctx.globalCompositeOperation = 'source-over';
}
