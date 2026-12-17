// Businesses Jarvis builds for you: plan, website, funnel, ads and a roadmap. Works from templates; AI rewrites the copy.
import { state, save, uid } from './store.js';
import { slug, markdown } from './util.js';
import { accentPair } from './theme.js';

const FIELDS = ['name', 'tagline', 'audience', 'problem', 'solution', 'offer', 'price', 'leadMagnet', 'cta'];
const title = s => s.replace(/\b\w/g, c => c.toUpperCase());

export function parseIdea(text) {
  const idea = String(text).trim().replace(/[.!?]+$/, '');
  const aud = idea.match(/\bfor\s+(.+)$/i)?.[1];
  const what = aud ? idea.slice(0, idea.toLowerCase().lastIndexOf(' for ')) : idea;
  return { idea, what: what || idea, audience: aud || 'busy people who want it handled' };
}
export function draft(text) {
  const { idea, what, audience } = parseIdea(text);
  const core = what.replace(/^(?:a|an|the)\s+/i, '').replace(/\s+(?:business|company|service|startup)$/i, '');
  const name = title(core).split(/\s+/).slice(0, 3).join(' ') + ' Co';
  const local = /clean|lawn|detail|wash|repair|plumb|paint|landscap|moving|salon|barber|photo/i.test(idea);
  return {
    name, idea, audience,
    tagline: `${title(core)}, done properly for ${audience}`,
    problem: `${title(audience)} lose time and money because getting reliable ${core} is slow, inconsistent or confusing.`,
    solution: `A focused ${core} offer with a clear scope, a fast start and one person accountable for the result.`,
    offer: local ? `${title(core)} package, booked online` : `${title(core)} Starter Program`,
    price: local ? 149 : 497,
    leadMagnet: `The ${title(core)} checklist: 7 things to get right before you spend a dollar`,
    cta: local ? 'Get a free quote' : 'Book a free call',
  };
}
export async function writeCopy(v, ai) {
  if (!ai?.status.online) return v;
  try {
    const text = await ai.chat([{ role: 'user', content: `Business idea: ${v.idea}\nReturn only JSON with these keys: ${FIELDS.join(', ')}. price is a number in USD. Be specific and plain. No income claims, fake testimonials or invented statistics.` }]);
    const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    for (const k of FIELDS) if (k === 'price' ? +j[k] > 0 : typeof j[k] === 'string' && j[k].trim()) v[k] = k === 'price' ? +j[k] : j[k].trim().slice(0, 600);
  } catch { /* keep the template copy */ }
  return v;
}

export const plan = v => `# ${v.name} — business plan
*${v.tagline}*

## The problem
${v.problem}

## The offer
${v.solution}

- **Product:** ${v.offer}
- **Price to test:** $${v.price}
- **Free lead magnet:** ${v.leadMagnet}

## Customer
${v.audience}

## How customers arrive
1. **Direct outreach:** 20 personal messages a day to people who fit the customer above.
2. **Paid traffic:** a $10–$20 a day test on one platform, sent to the lead-magnet page.
3. **Automation:** every new lead gets the checklist, then a follow-up on day 1, 3 and 7.

## Numbers to watch
- Cost per lead, lead-to-call rate, call-to-sale rate, refund rate
- Break-even on ads: one sale pays for about $${Math.round(v.price * .6)} of testing

## First 30 days
- Week 1: talk to 10 potential customers, adjust the offer, publish the site
- Week 2: start outreach, run the first ad test
- Week 3: deliver for the first customers, ask what nearly stopped them
- Week 4: keep the best channel, drop the worst, raise the price if most say yes

## Before you launch
Check the licences, insurance, tax registration and advertising rules that apply where you operate.
`;

export const ads = v => `# ${v.name} — ad copy

## Facebook / Instagram
**Primary text:** ${v.problem} Here is a simpler way: ${v.offer}.
**Headline:** ${v.tagline}
**Button:** ${v.cta}

**Primary text (lead magnet):** Free: ${v.leadMagnet}.
**Headline:** Read this before you buy
**Button:** Download

## Google Search
- Headlines: ${v.name} | ${v.offer.slice(0, 30)} | ${v.cta}
- Description: ${v.solution.slice(0, 88)}

## Short video (30 seconds)
1. Hook: "If you're one of the ${v.audience}, stop doing this the hard way."
2. Problem: ${v.problem}
3. Fix: ${v.solution}
4. Ask: ${v.cta}.

## Outreach message
Hi [name], I'm starting ${v.name}. I help ${v.audience}. Would a short call about [their specific situation] be useful? No pitch if it isn't a fit.
`;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(v, heading, body, color = v.color || accentPair()[0]) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)} | ${esc(v.name)}</title><meta name="description" content="${esc(v.tagline)}">
<style>:root{--a:${color}}*{box-sizing:border-box;margin:0}body{font:17px/1.65 system-ui,sans-serif;background:#0a0c12;color:#eef1f7}main{max-width:920px;margin:0 auto;padding:0 22px}nav{display:flex;justify-content:space-between;padding:22px 0;font-weight:600}a{color:var(--a)}section{padding:52px 0;border-top:1px solid #232838}h1{font-size:clamp(34px,6vw,60px);line-height:1.08;font-weight:700;letter-spacing:-.02em;margin-bottom:18px}h2{font-size:28px;margin-bottom:14px}p,li{color:#b7bfd1}.btn{display:inline-block;background:var(--a);color:#08101c;padding:14px 28px;border-radius:999px;font-weight:650;text-decoration:none;border:0;font-size:16px;margin-top:22px;cursor:pointer}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}.card{background:#121624;border:1px solid #232838;border-radius:18px;padding:22px}input{width:100%;padding:13px;margin-top:10px;border-radius:12px;border:1px solid #2b3247;background:#0d111c;color:inherit;font:inherit}footer{padding:40px 0;color:#6d768c;font-size:13px}</style></head><body><main><nav><span>${esc(v.name)}</span><a href="index.html">Home</a></nav>
${body}
<footer>© ${new Date().getFullYear()} ${esc(v.name)}. Results vary and are not guaranteed.</footer></main></body></html>`;
}
// The form posts nowhere until you connect one (Formspree, a webhook, PILOT). It says so instead of pretending.
const optin = v => `<form id="f"><input name="name" placeholder="Your name" required><input name="email" type="email" placeholder="Email" required><button class="btn">${esc(v.cta)}</button><p id="note"></p></form>
<script>document.getElementById('f').addEventListener('submit',function(e){var u=this.getAttribute('data-endpoint');e.preventDefault();var n=document.getElementById('note');if(!u){n.textContent='This form is not connected yet. Add your form address as data-endpoint.';return}fetch(u,{method:'POST',mode:'no-cors',body:new FormData(this)}).then(function(){location.href='thank-you.html'},function(){n.textContent='Something went wrong. Please try again.'})});</script>`;

export function site(v) {
  return {
    'index.html': page(v, v.tagline, `<section style="border:0"><h1>${esc(v.tagline)}</h1><p>${esc(v.solution)}</p><a class="btn" href="start.html">${esc(v.cta)}</a></section>
<section><h2>The problem</h2><p>${esc(v.problem)}</p></section>
<section><h2>How it works</h2><div class="cards"><div class="card"><h3>1. Tell us what you need</h3><p>A short form or call.</p></div><div class="card"><h3>2. Get a clear plan</h3><p>Scope, price and timing up front.</p></div><div class="card"><h3>3. We deliver</h3><p>One person accountable from start to finish.</p></div></div></section>
<section><h2>${esc(v.offer)}</h2><p>From $${esc(v.price)}.</p><a class="btn" href="start.html">${esc(v.cta)}</a></section>`),
    'free.html': page(v, v.leadMagnet, `<section style="border:0"><h1>${esc(v.leadMagnet)}</h1><p>Free. No spam, unsubscribe any time.</p>${optin({ ...v, cta: 'Send it to me' })}</section>`),
    'start.html': page(v, v.offer, `<section style="border:0"><h1>${esc(v.offer)}</h1><p>${esc(v.solution)}</p>${optin(v)}</section>`),
    'thank-you.html': page(v, 'Thank you', `<section style="border:0"><h1>Got it. Thank you.</h1><p>We will be in touch shortly.</p></section>`),
    'plan.html': page(v, 'Business plan', `<section style="border:0">${markdown(plan(v))}</section>`),
  };
}

const STEPS = ['Talk to 10 potential customers', 'Publish the website and connect the lead form', 'Send 20 outreach messages', 'Run a small ad test', 'Deliver for the first customer and ask for honest feedback'];
export async function create(idea, ai) {
  const v = { id: uid(), created: Date.now(), color: accentPair()[0], ...await writeCopy(draft(idea), ai) };
  state.ventures.unshift(v);
  const now = new Date(); now.setHours(17, 0, 0, 0);
  STEPS.forEach((t, i) => state.tasks.push({ id: uid(), title: `${v.name}: ${t}`, done: false, due: now.getTime() + (i * 5 + 2) * 864e5, venture: v.id, created: Date.now() }));
  state.docs.unshift({ id: uid(), title: `${v.name} — business plan`, body: plan(v), updated: Date.now() }, { id: uid(), title: `${v.name} — ads`, body: ads(v), updated: Date.now() });
  save();
  return v;
}

/** A square ad image, drawn on the device. */
export function adImage(v, size = 1080) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), color = v.color || accentPair()[0];
  x.fillStyle = '#090b12'; x.fillRect(0, 0, size, size);
  const g = x.createRadialGradient(size * .8, size * .15, 0, size * .8, size * .15, size * .9);
  g.addColorStop(0, color + '66'); g.addColorStop(1, color + '00'); x.fillStyle = g; x.fillRect(0, 0, size, size);
  const wrap = (text, px, weight, y, fill, max = 5) => {
    x.font = `${weight} ${px}px system-ui, sans-serif`; x.fillStyle = fill;
    const lines = ['']; for (const w of text.split(' ')) { const t = `${lines.at(-1)} ${w}`.trim(); if (x.measureText(t).width > size - 180 && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = t; }
    lines.slice(0, max).forEach((l, i) => x.fillText(l, 90, y + i * px * 1.2));
    return y + Math.min(lines.length, max) * px * 1.2;
  };
  wrap(v.name.toUpperCase(), 34, 600, 140, color, 1);
  const y = wrap(v.tagline, 82, 750, 300, '#f4f6fb');
  wrap(v.offer, 38, 400, y + 40, '#aab3c8', 3);
  x.fillStyle = color; x.beginPath(); x.roundRect(90, size - 210, Math.min(size - 180, x.measureText(v.cta).width + 120), 100, 50); x.fill();
  x.fillStyle = '#08101c'; x.font = '650 38px system-ui, sans-serif'; x.fillText(v.cta, 140, size - 147);
  return c;
}

/* ---------- zip (stored, no compression) ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let offset = 0;
  const bytes = (...n) => new Uint8Array(n.flatMap(([v, len]) => Array.from({ length: len }, (_, i) => (v >>> (8 * i)) & 255)));
  for (const [name, content] of Object.entries(files)) {
    const n = enc.encode(name), d = typeof content === 'string' ? enc.encode(content) : content, crc = crc32(d);
    const common = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
    parts.push(bytes([0x04034b50, 4], ...common), n, d);
    dir.push(bytes([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), n);
    offset += 30 + n.length + d.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), count = dir.length / 2;
  return new Blob([...parts, ...dir, bytes([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [offset, 4], [0, 2])], { type: 'application/zip' });
}
export const bundle = v => zip({ ...Object.fromEntries(Object.entries(site(v)).map(([k, t]) => [`site/${k}`, t])), 'business-plan.md': plan(v), 'ads.md': ads(v) });
export function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Publishes the site into a GitHub repo you own (then turn on Pages for it). */
export async function publish(v, repo, token) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Give me the repo as owner/name.');
  const folder = slug(v.name) || 'site';
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' };
  for (const [file, html] of Object.entries(site(v))) {
    if (file === 'plan.html') continue; // your plan stays private
    const url = `https://api.github.com/repos/${repo}/contents/${folder}/${file}`;
    const old = await fetch(url, { headers }).then(r => r.ok ? r.json() : null);
    const content = btoa(String.fromCharCode(...new TextEncoder().encode(html)));
    const r = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ message: `Publish ${v.name}: ${file}`, content, ...(old?.sha ? { sha: old.sha } : {}) }) });
    if (!r.ok) throw new Error(`GitHub refused to save ${file} (${r.status}). Check the repo name and that your token can write to it.`);
  }
  const [owner, name] = repo.split('/');
  return `https://${owner}.github.io/${name}/${folder}/`;
}
