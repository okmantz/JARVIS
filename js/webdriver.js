// One way to use any website, whichever browser does the work:
//   "jarvis": the browser JARVIS runs on your computer (companion), with saved logins and a live view
//   "mine":   your own Chrome through the JARVIS Hands extension, already signed in to everything
// Both see pages through the same page agent (extension/pageagent.js), so every site works the same way.
// This file adds what a person adds: asking before anything that spends, sends or deletes; remembering each
// site; and turning a job that worked into a recipe that replays without a model.
import { state } from './store.js';
import * as remote from './remote.js';
import * as hands from './hands.js';
import * as sitebook from './sitebook.js';
import { ui } from './core.js';

export const RISKY = /\b(buy|purchase|pay|order|checkout|send|delete|remove|submit|confirm|book|bid|accept|agree|apply|subscribe|transfer|withdraw|post|publish|sign ?up|register|unsubscribe|cancel|download|export|trade|sell|share|invite|authorize|approve|reply|forward|upload|place)\b/i;
// Sites whose terms forbid automated tools. Never opened, never read.
const NEVER = ['dat.com'];
export const hostOf = sitebook.hostOf;
export function blockedReason(url) {
  const host = hostOf(url);
  if (!host) return 'That is not a web address.';
  const list = [...NEVER, ...(state.settings.browserBlocked || [])];
  const hit = list.find(b => host === b || host.endsWith(`.${b}`));
  return hit ? `${host} doesn't allow automated tools (or is on your blocked list), so open it yourself.` : '';
}
const DECLINED = 'The user declined. Do not retry.';
const call = (name, body, opts = {}) => remote.api(`/api/browser/${name}`, body, { timeout: 90000, ...opts });
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- the two browsers ---------- */
const companion = {
  name: 'jarvis',
  ok: () => remote.paired(),
  gate: false, // the companion asks for approval itself, and the app answers
  run: (op, args) => call('act', { op, ...args }),
};
const mine = {
  name: 'mine',
  ok: () => hands.available(),
  gate: true,
  tab: null,
  owned: new Set(), // windows JARVIS opened itself; your own tabs are never navigated away
  async ensureTab() {
    if (this.tab) { const tabs = await hands.hands('tabs').catch(() => []); if (tabs.some(t => t.id === this.tab)) return this.tab; this.tab = null; }
    const tabs = await hands.hands('tabs');
    const t = tabs.find(x => x.active) || tabs[0];
    if (!t) throw new Error('Open a page in Chrome first, or give me an address to open.');
    return (this.tab = t.id);
  },
  async look(args = {}) {
    for (let i = 0; i < 4; i++) { // a page that is still loading refuses for a moment
      try { return await hands.hands('agent', { id: await this.ensureTab(), op: 'look', args }); } catch (e) { if (i === 3) throw e; await sleep(500); }
    }
  },
  async run(op, args) {
    if (op === 'open') {
      const mineStill = this.tab && this.owned.has(this.tab) && (await hands.hands('tabs').catch(() => [])).some(t => t.id === this.tab);
      if (mineStill) await hands.hands('goto', { id: this.tab, url: args.url });
      else { this.tab = (await hands.hands('window', { url: args.url })).id; this.owned.add(this.tab); }
      return this.look();
    }
    if (op === 'look') return this.look({ query: args.query, offset: args.offset });
    if (op === 'back') { await hands.hands('back', { id: await this.ensureTab() }); return this.look(); }
    if (op === 'reload') { const id = await this.ensureTab(); await hands.hands('goto', { id, url: (await this.look({ limit: 1 })).url }); return this.look(); }
    if (op === 'tabs') return { tabs: (await hands.hands('tabs')).map((t, i) => ({ index: i, id: t.id, title: String(t.title).slice(0, 80), url: t.url, current: t.id === this.tab })) };
    if (op === 'switch_tab') { const tabs = await hands.hands('tabs'); const t = tabs[args.index]; if (!t) throw new Error('There is no tab with that number.'); this.tab = t.id; return this.look(); }
    if (op === 'close_tab') { const id = await this.ensureTab(); await hands.hands('close', { id }); this.tab = null; return { closed: true }; }
    const id = await this.ensureTab();
    const { approved, ...clean } = args;
    const out = await hands.hands('agent', { id, op, args: clean });
    if (/^(find|extract|inspect)$/.test(op)) return out;
    await hands.hands('settle', { id }).catch(() => {});
    const snap = await this.look();
    if (out && typeof out === 'object' && Object.keys(out).length) snap.result = out;
    return snap;
  },
  inspect: args => mine.ensureTab().then(id => hands.hands('agent', { id, op: 'inspect', args })),
  async screenshot() { return (await hands.hands('shot', { id: await this.ensureTab() })).image; },
};
let drivers = { jarvis: companion, mine };
/** For tests: swap in fake browsers. */
export const useDrivers = d => { drivers = d; session.driver = null; };

const session = { driver: null, last: null, trace: [], told: new Set(), recorded: null };
const driver = () => session.driver;

/** Choose a browser for this job. `where` is "jarvis", "mine" or empty (the one set in settings, else JARVIS's own, else yours). */
export function choose(where = '') {
  const pref = where || state.settings.browserDriver || 'auto';
  const order = pref === 'mine' ? ['mine'] : pref === 'jarvis' ? ['jarvis'] : ['jarvis', 'mine'];
  const hit = order.map(k => drivers[k]).find(d => d.ok());
  if (!hit) throw new Error(pref === 'mine' ? 'Your own Chrome isn’t connected. Install the JARVIS Hands extension on a computer.' : pref === 'jarvis' ? 'JARVIS’s own browser needs your computer paired (Remote tab).' : 'I need a browser: pair your computer (Remote tab) or install the JARVIS Hands extension.');
  if (session.driver !== hit) { session.driver = hit; session.last = null; }
  return hit;
}
export const active = () => session.driver?.name || null;
export const available = () => drivers.jarvis.ok() || drivers.mine.ok();
export const lastPage = () => session.last;

/* ---------- reading a page ---------- */
const box = e => (e.state?.checked !== undefined ? (e.state.checked ? ' ☑' : ' ☐') : '');
const flags = e => [e.state?.disabled && 'disabled', e.state?.required && 'required', e.state?.invalid && 'invalid', e.state?.expanded !== undefined && (e.state.expanded ? 'open' : 'closed'), e.state?.selected && 'selected', e.offscreen && 'below', e.secret && 'secret'].filter(Boolean);
export function line(e) {
  const f = flags(e), where = e.frame ? ` (frame ${e.frame})` : '';
  const val = e.value !== undefined && e.value !== '' ? ` = “${e.value}”` : '';
  const opts = e.options ? ` [${e.options.join(' | ')}]` : '';
  const ctx = e.ctx ? ` — in “${e.ctx}”` : '';
  const to = e.href ? ` → ${e.href.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70)}` : '';
  return `[${e.ref}] ${e.role} “${e.name}”${box(e)}${val}${opts}${f.length ? ` (${f.join(', ')})` : ''}${ctx}${to}${where}`;
}
/** The model reads this, not JSON: shorter, and it shows what a person would see. */
export function format(snap, { memory = '' } = {}) {
  if (!snap) return 'Nothing came back.';
  const out = [`PAGE: ${snap.title || '(untitled)'} — ${snap.url}${snap.tabs > 1 ? `  [${snap.tabs} tabs]` : ''}${snap.frames > 1 ? `  [${snap.frames} frames]` : ''}`];
  if (snap.modal) out.push(`A dialog is open (“${snap.modal}”): only its controls are listed. Deal with it first.`);
  if (snap.alerts?.length) out.push(`ALERTS: ${snap.alerts.join(' | ')}`);
  if (snap.needs_you) out.push(`WAITING FOR THE USER: ${snap.needs_you} Use browser_ask_user.`);
  if (snap.saved_login) out.push(`A saved login called “${snap.saved_login}” exists for this site (browser_login).`);
  if (snap.result && Object.keys(snap.result).length) out.push(`RESULT: ${JSON.stringify(snap.result).slice(0, 600)}`);
  if (snap.headings?.length) out.push(`HEADINGS: ${snap.headings.join(' | ')}`);
  out.push(`TEXT: ${String(snap.text || '').replace(/\s+/g, ' ').slice(0, 1400)}`);
  out.push(`CONTROLS (${snap.elements?.length || 0} of ${snap.total ?? snap.elements?.length ?? 0}${snap.more ? `, ${snap.more} more: browser_look with offset or query` : ''}):`);
  out.push(...(snap.elements || []).map(line));
  if (snap.scroll) out.push(`SCROLL: ${snap.scroll.max ? Math.round((snap.scroll.y / snap.scroll.max) * 100) : 0}%${snap.scroll.atEnd ? ' (bottom)' : snap.scroll.max ? ' (more below)' : ''}`);
  if (memory) out.push(memory);
  return out.join('\n');
}
const index = snap => new Map((snap?.elements || []).map(e => [e.ref, e]));

/* ---------- finding what the model means ---------- */
async function refFor(drv, a, kind) {
  if (Number.isFinite(a.ref)) return { ref: a.ref, why: index(session.last).get(a.ref) };
  const label = a.target || a.field;
  if (!label) throw new Error('Give the element number (ref) from browser_look, or its label.');
  const found = ((await drv.run('find', { text: label, role: a.role || (a.field ? 'field' : ''), within: a.within || '' })).matches || []).filter(m => !kind || !(kind === 'type' && /^(button|link)$/.test(m.role)));
  if (!found.length) throw new Error(`I can't see “${label}”${a.within ? ` in “${a.within}”` : ''}. Try browser_look with a query, scroll, or dismiss a pop-up.`);
  const top = found.filter(m => m.score === found[0].score);
  if (top.length > 1 && !a.first) throw new Error(`Several controls match “${label}”: ${top.slice(0, 5).map(m => `[${m.ref}]${m.ctx ? ` in “${m.ctx.slice(0, 50)}”` : ''}`).join(', ')}. Use the ref, or add within with words from the right row.`);
  return { ref: found[0].ref, why: found[0] };
}

/* ---------- doing things ---------- */
const STATE_CHANGING = new Set(['click', 'type', 'select', 'check', 'press', 'fill_form', 'open', 'back', 'dismiss']);
const ask = (host, what, ctx) => ui.confirm(`JARVIS wants to ${what}${ctx ? ` (“${ctx.slice(0, 80)}”)` : ''} on ${host}. Allow it?`);

/** Runs one browser action with the approvals a careful person would give it. Returns the page as text. */
export async function step(op, args = {}, seen = {}, { where = '' } = {}) {
  const drv = op === 'open' || !session.driver ? choose(where) : session.driver;
  if (op === 'open') {
    const why = blockedReason(args.url); if (why) throw new Error(why);
    if (!/^https?:\/\//i.test(args.url)) args = { ...args, url: `https://${args.url}` };
  }
  if (op === 'upload' && drv.name === 'mine') throw new Error('Uploading files works in JARVIS’s own browser. In your own Chrome, ask the user to attach it.');
  let ref = null, why = null;
  if (/^(click|type|select|check|hover|upload)$/.test(op)) ({ ref, why } = await refFor(drv, args, op)), (args = { ...args, ref });
  // Your own Chrome has no helper to ask for you, so the app asks before anything that buys, sends, deletes or submits.
  if (drv.gate && (op === 'click' || (op === 'type' && args.submit) || (op === 'press' && args.key === 'Enter'))) {
    const info = await drv.inspect(op === 'press' ? {} : { ref }).catch(() => null);
    if (info?.secret) throw new Error('That is a password or card box. Type it yourself.');
    const risky = info && (RISKY.test(info.label || '') || info.submits || info.download);
    if (risky && !(await ask(info.host, `${op === 'click' ? 'press' : 'submit with'} “${info.label || 'this'}”`, info.ctx))) return DECLINED;
  }
  let snap = await drv.run(op, args);
  if (snap?.needs_approval) {
    if (!(await ask(snap.host, `press “${snap.needs_approval}”`))) return DECLINED;
    snap = await drv.run(op, { ...args, approved: true });
  }
  if (op === 'find') return (snap.matches || []).length ? snap.matches.map(line).join('\n') : 'Nothing matches. Try other words, scroll, or dismiss a pop-up.';
  if (op === 'extract' || op === 'tabs') return JSON.stringify(snap).slice(0, 9000);
  if (op === 'switch_tab' || op === 'close_tab') session.last = snap.elements ? snap : session.last;
  if (!snap?.elements && !snap?.url) return JSON.stringify(snap);
  const before = session.last;
  session.last = snap;
  if (STATE_CHANGING.has(op)) remember(op, args, why, before, snap);
  const host = hostOf(snap.url);
  if (op === 'open') sitebook.visit(snap.url, snap.title);
  const memory = host && !session.told.has(host) ? sitebook.describe(host) : '';
  if (memory) session.told.add(host);
  const changed = before && before.sig && snap.sig === before.sig && STATE_CHANGING.has(op) && op !== 'open' ? 'NOTE: the page looks the same as before that action. It may not have worked, or the result may be below or in another tab.\n' : '';
  return changed + format(snap, { memory });
}

/* ---------- the trace: what worked, in words a recipe can use ---------- */
function remember(op, args, why, before, snap) {
  if (op === 'open') { session.trace.length = 0; session.trace.push({ op: 'open', url: snap.url }); return; }
  const t = why ? { role: why.role, name: why.name, ...(why.ctx ? { ctx: why.ctx } : {}) } : undefined;
  const s = { op };
  if (t) s.target = t;
  if (op === 'type') { s.text = args.text; if (args.submit) s.submit = true; }
  if (op === 'select') s.value = args.value;
  if (op === 'check') s.checked = args.checked !== false;
  if (op === 'press') s.key = args.key;
  if (op === 'fill_form') s.fields = args.fields;
  if (op === 'back' || op === 'dismiss') return;
  session.trace.push(s);
  if (session.trace.length > 80) session.trace.shift();
}
export const trace = () => session.trace.slice();

/** Save what just worked as a routine. Literal values listed in `params` become {{names}}. */
export function saveRecipe({ name, description, params = {}, from = 0 }) {
  const host = hostOf(session.last?.url || session.trace[0]?.url || '');
  if (!host) throw new Error('Do the job on a website first, then save it.');
  let steps = session.trace.slice(Math.max(0, from));
  // A row is found by the changing word (the param), not by its whole text, so the routine works on any row.
  const keyFor = ctx => Object.entries(params).find(([, v]) => v && ctx.toLowerCase().includes(String(v).toLowerCase()))?.[0];
  steps = steps.map(s => { const k = s.target?.ctx && keyFor(s.target.ctx); const t = s.target && { role: s.target.role, name: s.target.name };
    return t ? { ...s, target: k ? { ...t, within: `{{${k}}}` } : s.target.ctx ? { ...t, within: s.target.ctx } : t } : s; });
  const saved = sitebook.saveRecipe(host, { name, description, params, steps: sitebook.parameterize(steps, params) });
  return { host, steps: saved.steps.length, needs: sitebook.needs(saved) };
}

/** Replays a routine, one described step at a time, asking before anything risky just like a live job. */
export async function runRecipe(host, name, params = {}, seen = {}) {
  const r = sitebook.recipe(host, name);
  if (!r) throw new Error(`There is no routine called “${name}” for ${host}.`);
  const missing = sitebook.needs(r).filter(k => params[k] === undefined);
  if (missing.length) throw new Error(`That routine needs: ${missing.join(', ')}.`);
  let page = '';
  for (const [i, raw] of r.steps.entries()) {
    const s = sitebook.fill(raw, params);
    try {
      if (s.op === 'open') page = await step('open', { url: s.url }, seen);
      else if (s.op === 'ask_user') page = await askUser(s.note || 'This step needs you.');
      else {
        const a = { ...(s.target ? { target: s.target.name, role: s.target.role, within: s.target.within } : {}), ...(s.text !== undefined ? { text: s.text } : {}), ...(s.submit ? { submit: true } : {}), ...(s.value !== undefined ? { value: s.value } : {}),
          ...(s.checked !== undefined ? { checked: s.checked } : {}), ...(s.key ? { key: s.key } : {}), ...(s.fields ? { fields: s.fields } : {}), first: true };
        if (s.op === 'type' && s.target) { a.field = s.target.name; delete a.target; delete a.role; }
        page = await step(s.op, a, seen);
      }
      if (page === DECLINED) return `Stopped at step ${i + 1} (${s.op}): the user declined.`;
    } catch (e) { return `The routine stopped at step ${i + 1} of ${r.steps.length} (${s.op}${s.target ? ` “${s.target.name}”` : ''}): ${e.message}\nThe page now:\n${session.last ? format(session.last) : ''}\nFinish this by hand with the browser tools, then save the fixed routine again.`; }
  }
  sitebook.usedRecipe(host, name);
  return `Routine “${name}” finished all ${r.steps.length} steps.\n${page}`;
}

/* ---------- teaching by showing (your own Chrome) ---------- */
export async function teachStart() {
  if (!drivers.mine.ok()) throw new Error('Teaching by showing needs the JARVIS Hands extension in Chrome.');
  session.driver = drivers.mine;
  const id = await drivers.mine.ensureTab();
  await hands.hands('record_start', { id });
  return 'Watching your Chrome tab. Do the job once, then tell me you are done.';
}
export async function teachStop({ name, description = '', params = {} } = {}) {
  const { steps: raw } = await hands.hands('record_stop');
  const steps = [];
  for (const s of raw) {
    const prev = steps.at(-1);
    if (s.op === 'navigate') { if (!steps.length) steps.push({ op: 'open', url: s.url }); continue; } // later pages are the result of clicks
    if (s.op === 'type') { if (prev?.op === 'type' && prev.target?.name === s.target?.name) steps.pop(); steps.push({ op: 'type', target: s.target, text: s.value }); }
    else if (s.op === 'select') steps.push({ op: 'select', target: s.target, value: s.value });
    else if (s.op === 'check') steps.push({ op: 'check', target: s.target, checked: s.checked });
    else if (s.op === 'press') steps.push({ op: 'press', key: s.key });
    else if (s.op === 'secret') steps.push({ op: 'ask_user', note: s.note });
    else if (s.op === 'click') steps.push({ op: 'click', target: s.target });
  }
  if (steps.length < 2) return { saved: false, note: 'I did not see any steps. Try again and do it in the tab I was watching.' };
  const host = hostOf(steps[0].url || '');
  if (!name) return { saved: false, steps, note: 'Tell me what to call this routine.' };
  const r = sitebook.saveRecipe(host, { name, description, params, steps: sitebook.parameterize(steps, params) });
  return { saved: true, host, name: name.toLowerCase(), steps: r.steps.length, needs: sitebook.needs(r) };
}

/* ---------- handing over to the person ---------- */
export async function askUser(reason) {
  const where = session.driver?.name === 'mine' ? 'in your Chrome tab' : 'on the Browser screen';
  if (session.driver?.name !== 'mine') ui.go?.('browser');
  const ok = await ui.confirm(`JARVIS needs you ${where}: ${reason}\n\nDo it, then press OK and I'll carry on.`);
  if (!ok) return DECLINED;
  return session.driver ? format(await session.driver.run('look', {})) : 'Carry on.';
}

/** A picture of the page, for sites that are mostly canvas or images. */
export async function screenshot() {
  const drv = session.driver || choose();
  if (drv.name === 'mine') return drv.screenshot();
  const blob = await call('screen', null, { blob: true, timeout: 20000 });
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
}

/** A page the companion returned outside a normal step (a sign-in), so later steps know where they are. */
export function adopt(snap) { session.driver = drivers.jarvis; session.last = snap; if (snap?.url) sitebook.visit(snap.url, snap.title); return format(snap); }

/** A new job: forget the last page and what was shown, but keep what each site taught us. */
export function newJob() { session.trace.length = 0; session.told.clear(); session.last = null; }
export const _session = session;
export { DECLINED };
