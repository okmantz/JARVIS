// The only privileged part. It answers JARVIS and nothing else.
const ALLOWED = [/^https:\/\/okmantz\.github\.io\/JARVIS\//, /^http:\/\/(localhost|127\.0\.0\.1):8765\//];
const trusted = url => ALLOWED.some(re => re.test(url || ''));
const web = url => /^https?:\/\//i.test(url || '');
// DAT forbids automated tools without its written approval: JARVIS may open a DAT tab for you, but never reads or clicks in one.
const offLimits = url => { try { return /(^|\.)dat\.com$/i.test(new URL(url).hostname); } catch { return false; } };
const APP = 'https://okmantz.github.io/JARVIS/';
const panelPage = url => !!url && url.startsWith(`chrome-extension://${chrome.runtime.id}/panel.html`);

/** The page you were last on, not counting Jarvis itself. */
async function lastPage() {
  const tabs = (await chrome.tabs.query({})).filter(t => web(t.url) && !trusted(t.url) && !offLimits(t.url));
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0) || b.active - a.active)[0];
}
async function jarvisTab() {
  const found = (await chrome.tabs.query({})).find(t => trusted(t.url));
  if (found) return found;
  const tab = await chrome.tabs.create({ url: APP, active: false, pinned: true });
  await new Promise(resolve => {
    const done = () => { chrome.tabs.onUpdated.removeListener(watch); setTimeout(resolve, 1500); };
    const watch = (id, info) => { if (id === tab.id && info.status === 'complete') done(); };
    chrome.tabs.onUpdated.addListener(watch); setTimeout(done, 15000);
  });
  return tab;
}

async function target(id) {
  const tab = await chrome.tabs.get(id);
  if (!web(tab.url)) throw new Error('I can only work in ordinary web pages.');
  if (trusted(tab.url)) throw new Error('I won’t operate my own page.');
  if (offLimits(tab.url)) throw new Error('DAT doesn’t allow automated tools, so I don’t read or click on it. That part is yours.');
  return tab;
}
const inPage = async (id, func, args = []) => {
  await target(id);
  const [r] = await chrome.scripting.executeScript({ target: { tabId: id }, func, args });
  if (r?.error) throw new Error(r.error.message || String(r.error));
  if (r?.result?.error) throw new Error(r.result.error);
  return r?.result;
};

// These run inside the other page, so they must be self-contained.
function readPage() {
  const seen = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const label = el => (el.getAttribute('aria-label') || el.innerText || el.placeholder || el.name || el.title || '').trim().slice(0, 80);
  return {
    title: document.title, url: location.href, text: (document.body?.innerText || '').slice(0, 6000),
    controls: [...document.querySelectorAll('a[href],button,[role=button],input,textarea,select,[contenteditable=true]')].filter(seen).slice(0, 80)
      .map(el => ({ kind: el.tagName.toLowerCase(), label: label(el) })).filter(c => c.label),
  };
}
function clickText(text, dry) {
  const want = text.trim().toLowerCase();
  const name = el => (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '').trim().toLowerCase();
  const all = [...document.querySelectorAll('a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],input[type=submit],input[type=button],summary,label')]
    .filter(el => el.getBoundingClientRect().width > 0);
  const el = all.find(e => name(e) === want) || all.find(e => name(e).includes(want));
  if (!el) return { error: `I don't see “${text}” on that page.` };
  if (dry) return { label: name(el).slice(0, 80) || text, host: location.host, submits: el.type === 'submit' && !!el.form && !el.form.querySelector('input[type=search]') && el.form.getAttribute('role') !== 'search' };
  el.scrollIntoView({ block: 'center' }); el.click(); return { label: name(el).slice(0, 80) };
}
function typeText(text, field) {
  const usable = el => el && !el.disabled && !el.readOnly && el.getBoundingClientRect().width > 0
    && !(el.tagName === 'INPUT' && /password|hidden|file|checkbox|radio|submit|button/i.test(el.type))
    && !/cc-|card.?number|cvv|cvc|ssn|password|one-time-code/i.test(`${el.autocomplete} ${el.name} ${el.id} ${el.getAttribute('aria-label')}`);
  const selector = 'textarea,input,[contenteditable=true],[role=textbox]';
  const list = [...document.querySelectorAll(selector)].filter(usable);
  const want = (field || '').toLowerCase();
  const el = want ? list.find(e => `${e.getAttribute('aria-label')} ${e.placeholder} ${e.name} ${e.labels?.[0]?.innerText}`.toLowerCase().includes(want))
    : (document.activeElement?.matches?.(selector) && usable(document.activeElement) ? document.activeElement : list.find(e => e.tagName === 'TEXTAREA' || e.isContentEditable) || list[0]);
  if (!el) return { error: 'I found nowhere safe to type on that page.' };
  el.focus();
  if (el.isContentEditable) document.execCommand('insertText', false, text);
  else {
    Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return { typed: true };
}

// Open the first real result on a results page.
function firstResult() {
  const picks = ['a#video-title', '[data-component-type=s-search-result] h2 a', '[data-component-type=s-search-result] a.a-link-normal', '#search a h3', '.s-item__link', '.mw-search-result-heading a', 'main article a[href]', 'main h2 a[href]', 'main h3 a[href]', 'main a[href]'];
  for (const sel of picks) {
    const el = [...document.querySelectorAll(sel)].find(e => e.getBoundingClientRect().width > 0 && (e.innerText || e.title || '').trim().length > 3);
    if (el) { (el.closest('a') || el).click(); return { label: (el.innerText || el.title).trim().slice(0, 80) }; }
  }
  return { error: 'I couldn’t find a first result here.' };
}
function searchPage(text) {
  const el = [...document.querySelectorAll('input[type=search],[role=searchbox],input[name=q],input[name=s],input[name*=search i],input[placeholder*=search i],input[aria-label*=search i],textarea[name=q]')].find(e => e.getBoundingClientRect().width > 0 && !e.disabled);
  if (!el) return { error: 'I can’t find a search box on this page.' };
  el.focus();
  Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const go = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true });
  if (el.dispatchEvent(go)) el.form?.requestSubmit();
  return { searched: true };
}
function pressEnter() {
  const el = document.activeElement || document.body;
  if (el.matches?.('input[type=password]')) return { error: 'That is a password box. Press Enter yourself.' };
  if (el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))) el.form?.requestSubmit();
  return { pressed: true };
}
function scrollPage(dir) { window.scrollBy({ top: (dir === 'up' ? -1 : 1) * innerHeight * .85, behavior: 'smooth' }); return { scrolled: true }; }
// ---- freight: your load board. Self-contained, like everything that runs inside a page. ----
const STATE_NAMES = { AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado', CT: 'connecticut', DE: 'delaware', DC: 'district of columbia', FL: 'florida', GA: 'georgia', HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa', KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine', MD: 'maryland', MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi', MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new hampshire', NJ: 'new jersey', NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio', OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina', SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia', WA: 'washington', WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming' };

/** Rows on the page that run from one place to another. `lanes` is [[from, to], …]; a place is { state, city }. */
function findRows(lanes, date, names) {
  const at = (text, p, start) => {
    const rest = text.slice(start);
    const hit = [new RegExp(`\\b${p.state}\\b`), new RegExp(`\\b${names[p.state]}\\b`, 'i')].map(re => re.exec(rest)).filter(Boolean).sort((a, b) => a.index - b.index)[0];
    if (!hit || (p.city && !text.toLowerCase().includes(p.city.toLowerCase()))) return -1;
    return start + hit.index + hit[0].length;
  };
  const fitsDate = text => {
    if (!date) return true;
    const [m, d] = date.split('/').map(Number), seen = [...text.matchAll(/\b(\d{1,2})\/(\d{1,2})\b/g)];
    return !seen.length || seen.some(x => +x[1] === m && +x[2] === d);
  };
  const fits = el => {
    const text = el.innerText || '';
    if (text.length < 8 || text.length > 700 || !el.getBoundingClientRect().width) return false;
    return fitsDate(text) && lanes.some(([from, to]) => { const i = at(text, from, 0); return i >= 0 && at(text, to, i) >= 0; });
  };
  const all = [...document.querySelectorAll('tr,[role=row],li,[class*=row i],[class*=load i],[class*=card i],[class*=posting i],[class*=shipment i]')].filter(fits);
  const inner = all.filter(el => !all.some(o => o !== el && el.contains(o)));
  return { rows: inner.slice(0, 40).map(el => ({ key: el.innerText, text: el.innerText.replace(/\s+/g, ' ').trim() })) };
}
function openRow(key, find) {
  const row = [...document.querySelectorAll('tr,[role=row],li,[class*=row i],[class*=load i],[class*=card i],[class*=posting i],[class*=shipment i]')].find(el => el.innerText === key);
  if (!row) return { error: 'That load is no longer on the page.' };
  row.scrollIntoView({ block: 'center' });
  // A details link if there is one; otherwise the row itself. Never a button that books, deletes or sends.
  const link = [...row.querySelectorAll('a[href],button,[role=button]')].find(e => /detail|view|open|\b\d{5,}\b/i.test(e.innerText || e.getAttribute('aria-label') || ''));
  (link || row).click();
  return { opened: true };
}
function pageText() {
  return { url: location.href, title: document.title, selection: String(getSelection() || ''), text: (document.body?.innerText || '').slice(0, 60000) };
}
/** The tab for a saved address (same site), or the page you were last on. */
async function tabFor(url) {
  if (!url) { const t = await lastPage(); if (!t) throw new Error('No page open to look at.'); return t; }
  const origin = new URL(url).origin;
  const same = (await chrome.tabs.query({})).filter(t => web(t.url) && !trusted(t.url) && new URL(t.url).origin === origin)
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  if (!same.length) throw new Error(`Open ${new URL(url).host} in a tab first (and sign in), then ask me again.`);
  return same.find(t => t.url.startsWith(url)) || same[0];
}

/** Waits for a page that may be loading after a click or a new address. */
async function settle(id) {
  await new Promise(r => setTimeout(r, 500));
  for (let i = 0; i < 60; i++) { if ((await chrome.tabs.get(id)).status === 'complete') break; await new Promise(r => setTimeout(r, 250)); }
  await new Promise(r => setTimeout(r, 600));
}
const act = async (id, func, args) => { const r = await inPage(id, func, args); await settle(id); return r; };


// ---- the universal page agent (pageagent.js): the same eyes and hands on every site ----
const STEP = 1000, MAX_FRAMES = 6;
const frameMap = new Map(); // tab id -> the frame ids of the last look, main frame first
const runAgent = (op, args) => (globalThis.__jv ? globalThis.__jv.run(op, args) : { error: 'The page agent is not loaded on this page. Reload the tab.' });
async function ensureAgent(id) {
  await target(id);
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => !!globalThis.__jv });
    if (!r?.result) await chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, files: ['pageagent.js'] });
  } catch (e) { throw new Error(`I can't work in that tab: ${e.message}`); }
}
async function inFrame(id, frameId, op, args) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId: id, frameIds: [frameId] }, func: runAgent, args: [op, args] });
  const out = r?.result;
  if (!out) throw new Error('That part of the page did not answer.');
  if (out.error) throw new Error(out.error);
  return out;
}
/** Looks in every frame of the tab and numbers what it sees: frame N's controls start at N * 1000. */
async function lookAll(id, op, args) {
  await ensureAgent(id);
  const results = await chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, func: runAgent, args: [op, args] });
  const ok = results.filter(r => r.result && !r.result.error).sort((a, b) => a.frameId - b.frameId);
  const main = ok.find(r => r.frameId === 0);
  if (!main) throw new Error(results[0]?.result?.error || 'I could not read that page.');
  const frames = [0], merged = op === 'find' ? { matches: [...main.result.matches] } : { ...main.result };
  for (const r of ok) {
    if (r.frameId === 0 || frames.length >= MAX_FRAMES) continue;
    const list = op === 'find' ? r.result.matches : r.result.elements;
    if (!list?.length) continue;
    const k = frames.push(r.frameId) - 1;
    const shifted = list.slice(0, 60).map(e => ({ ...e, ref: k * STEP + e.ref, frame: k }));
    if (op === 'find') merged.matches.push(...shifted); else { merged.elements.push(...shifted); merged.total += r.result.total; if (r.result.text) merged.text = `${merged.text}\n[frame ${k}] ${r.result.text}`.slice(0, 5000); }
  }
  frameMap.set(id, frames);
  if (op === 'find') merged.matches.sort((a, b) => (b.score || 0) - (a.score || 0));
  else merged.frames = frames.length;
  return merged;
}
/** Runs one action on the control a look numbered, in whichever frame holds it. */
async function agentOp(id, op, args) {
  if (op === 'look' || op === 'find') return lookAll(id, op, args);
  await ensureAgent(id);
  const ref = args?.ref;
  if (typeof ref === 'number' && ref >= STEP) {
    const frameId = frameMap.get(id)?.[Math.floor(ref / STEP)];
    if (frameId === undefined) throw new Error('That part of the page is gone. Look at the page again.');
    return inFrame(id, frameId, op, { ...args, ref: ref % STEP });
  }
  return inFrame(id, 0, op, args);
}
let recording = null; // { tabId, steps } while you are teaching JARVIS a routine
const clean = (v, n = 120) => String(v ?? '').slice(0, n);
function stepFrom(rec) {
  const t = rec.target ? { role: clean(rec.target.role, 30), name: clean(rec.target.name, 80), ...(rec.target.ctx ? { ctx: clean(rec.target.ctx, 60) } : {}) } : undefined;
  return { op: clean(rec.op, 12), ...(t ? { target: t } : {}), ...(rec.value !== undefined ? { value: clean(rec.value, 500) } : {}), ...(rec.key ? { key: clean(rec.key, 12) } : {}), ...(rec.checked !== undefined ? { checked: !!rec.checked } : {}), ...(rec.note ? { note: clean(rec.note, 100) } : {}) };
}
chrome.tabs.onUpdated?.addListener((id, info, tab) => {
  if (recording && id === recording.tabId && info.url && web(info.url)) recording.steps.push({ op: 'navigate', url: clean(info.url, 300) });
});

const OPS = {
  // A separate window for Jarvis to work in, so your own tabs are left alone.
  window: async ({ url }) => { if (!web(url)) throw new Error('Only web addresses.'); const w = await chrome.windows.create({ url, focused: true, width: 1200, height: 860 }); const id = w.tabs[0].id; await settle(id); return { id }; },
  goto: async ({ id, url }) => { if (!web(url)) throw new Error('Only web addresses.'); await target(id); await chrome.tabs.update(id, { url, active: true }); await settle(id); return true; },
  back: async ({ id }) => { await target(id); await chrome.tabs.goBack(id); await settle(id); return true; },
  probe: ({ id, text }) => inPage(id, clickText, [String(text), true]),
  first: ({ id }) => act(id, firstResult, []),
  search: ({ id, text }) => act(id, searchPage, [String(text)]),
  enter: ({ id }) => act(id, pressEnter, []),
  scroll: ({ id, dir }) => inPage(id, scrollPage, [String(dir)]),
  // The universal page agent: look, find, click, type, select, check, press, scroll, wait, fill_form, extract, inspect, dismiss...
  settle: async ({ id }) => { await target(id); await settle(id); return true; },
  agent: ({ id, op, args }) => agentOp(id, String(op), args || {}),
  // A picture of a tab, for pages a person would judge by eye (canvas editors, charts).
  shot: async ({ id }) => {
    const tab = await target(id);
    await chrome.tabs.update(id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true });
    await new Promise(r => setTimeout(r, 250));
    return { image: await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 70 }) };
  },
  // Teach by showing: you do it once in a tab, JARVIS keeps the steps (never what you type into a password or card box).
  record_start: async ({ id }) => {
    const tab = await target(id); await ensureAgent(id);
    recording = { tabId: id, steps: [{ op: 'navigate', url: clean(tab.url, 300) }] };
    await inFrame(id, 0, 'record', { on: true });
    return { recording: true };
  },
  record_stop: async () => {
    if (!recording) return { steps: [] };
    const { tabId, steps } = recording; recording = null;
    await inFrame(tabId, 0, 'record', { on: false }).catch(() => {});
    return { steps };
  },
  tabs: async () => (await chrome.tabs.query({})).filter(t => web(t.url) && !trusted(t.url)).map(t => ({ id: t.id, title: t.title, url: t.url, active: t.active })),
  open: async ({ url }) => { if (!web(url)) throw new Error('Only web addresses.'); const t = await chrome.tabs.create({ url }); return { id: t.id }; },
  activate: async ({ id }) => { const t = await chrome.tabs.get(id); if (!web(t.url) || trusted(t.url)) throw new Error('I can’t switch to that tab.'); await chrome.tabs.update(id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); return true; },
  close: async ({ id }) => { await target(id); await chrome.tabs.remove(id); return true; },
  read: ({ id }) => inPage(id, readPage),
  click: ({ id, text }) => act(id, clickText, [String(text), false]),
  type: ({ id, text, field }) => inPage(id, typeText, [String(text), String(field || '')]),
  // Only when you ask about your screen: the words on the page you were last on, and a picture if it is visible.
  screen: async () => {
    const tab = await lastPage(); if (!tab) throw new Error('No page open to look at.');
    const page = await inPage(tab.id, readPage).catch(() => ({ title: tab.title, url: tab.url, text: '' }));
    const image = tab.active ? await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 70 }).catch(() => '') : '';
    return { title: page.title, url: page.url, text: page.text, image };
  },
  // Freight: search your load board, open a load and read it. (DAT is off limits, see offLimits above.)
  rows: async ({ url, lanes, date }) => { const t = await tabFor(url); return { id: t.id, ...(await inPage(t.id, findRows, [lanes, date || '', STATE_NAMES])) }; },
  open_row: async ({ id, key }) => {
    const before = new Set((await chrome.tabs.query({})).map(t => t.id));
    await act(id, openRow, [String(key)]);
    const opened = (await chrome.tabs.query({})).find(t => !before.has(t.id) && web(t.url));
    if (opened) await settle(opened.id);
    return inPage(opened?.id || id, pageText);
  },
  page: async ({ url }) => { const t = await tabFor(url); return inPage(t.id, pageText); },
  focus: async (_, sender) => { await chrome.tabs.update(sender.tab.id, { active: true }); await chrome.windows.update(sender.tab.windowId, { focused: true }); return true; },
};

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (sender.id !== chrome.runtime.id) return false;
  // From the floating panel (our own page): pass what you typed to Jarvis.
  if (msg?.panel) {
    if (!panelPage(sender.url)) return false;
    const event = msg.panel === 'ask' ? { event: 'ask', text: String(msg.text || '').slice(0, 2000) } : msg.panel === 'talk' ? { event: 'talk' } : null;
    jarvisTab().then(async tab => {
      if (event) await chrome.tabs.sendMessage(tab.id, event);
      else { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); }
      send({ ok: true });
    }).catch(e => send({ error: e.message }));
    return true;
  }
  if (msg?.toPanel) return false;
  // From the page agent in the tab you are teaching with: what you did, minus anything secret.
  if (msg?.recq) { send({ on: !!recording && recording.tabId === sender.tab?.id }); return false; }
  if (msg?.rec) { if (recording && recording.tabId === sender.tab?.id && recording.steps.length < 300 && msg.rec) recording.steps.push(stepFrom(msg.rec)); send({}); return false; }
  if (!trusted(sender.url)) { send({ error: 'Refused' }); return false; }
  // From Jarvis: what it is doing and saying, mirrored to the floating panels.
  if (msg?.event) { chrome.runtime.sendMessage({ toPanel: msg.event }).catch(() => {}); send({}); return false; }
  if (!Object.hasOwn(OPS, msg?.op)) { send({ error: 'Refused' }); return false; }
  OPS[msg.op](msg.args || {}, sender).then(result => send({ result }), e => send({ error: e.message }));
  return true;
});
