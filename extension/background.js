// The only privileged part. It answers JARVIS and nothing else.
const ALLOWED = [/^https:\/\/okmantz\.github\.io\/JARVIS\//, /^http:\/\/(localhost|127\.0\.0\.1):8765\//];
const trusted = url => ALLOWED.some(re => re.test(url || ''));
const web = url => /^https?:\/\//i.test(url || '');
const APP = 'https://okmantz.github.io/JARVIS/';
const panelPage = url => !!url && url.startsWith(`chrome-extension://${chrome.runtime.id}/panel.html`);

/** The page you were last on, not counting Jarvis itself. */
async function lastPage() {
  const tabs = (await chrome.tabs.query({})).filter(t => web(t.url) && !trusted(t.url));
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
// ---- freight: load board and DAT pages. Self-contained, like everything that runs inside a page. ----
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
function tickRows(keys) {
  let count = 0;
  for (const key of keys) {
    const row = [...document.querySelectorAll('tr,[role=row],li,[class*=row i],[class*=load i],[class*=card i],[class*=posting i],[class*=shipment i]')].find(el => el.innerText === key);
    const box = row?.querySelector('input[type=checkbox],[role=checkbox]');
    if (!box) continue;
    if (!(box.checked || box.getAttribute('aria-checked') === 'true')) box.click();
    count++;
  }
  return { count };
}
function pageText() {
  return { url: location.href, title: document.title, selection: String(getSelection() || ''), text: (document.body?.innerText || '').slice(0, 60000) };
}
function attachFile(name, content) {
  const inputs = [...document.querySelectorAll('input[type=file]')].filter(i => !i.disabled);
  const input = inputs.find(i => /csv/i.test(i.accept)) || inputs.find(i => !i.accept);
  if (!input) return { error: 'There is no place for a CSV on this page. Open DAT’s bulk upload window, then ask me again.' };
  const data = new DataTransfer();
  data.items.add(new File([content], name, { type: 'text/csv' }));
  input.files = data.files;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return { attached: true };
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
  tabs: async () => (await chrome.tabs.query({})).filter(t => web(t.url) && !trusted(t.url)).map(t => ({ id: t.id, title: t.title, url: t.url, active: t.active })),
  open: async ({ url }) => { if (!web(url)) throw new Error('Only web addresses.'); const t = await chrome.tabs.create({ url }); return { id: t.id }; },
  activate: async ({ id }) => { const t = await target(id); await chrome.tabs.update(id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); return true; },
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
  // Freight: search a board, open a load, read it, and hand DAT its bulk-upload file.
  rows: async ({ url, lanes, date }) => { const t = await tabFor(url); return { id: t.id, ...(await inPage(t.id, findRows, [lanes, date || '', STATE_NAMES])) }; },
  open_row: async ({ id, key }) => {
    const before = new Set((await chrome.tabs.query({})).map(t => t.id));
    await act(id, openRow, [String(key)]);
    const opened = (await chrome.tabs.query({})).find(t => !before.has(t.id) && web(t.url));
    if (opened) await settle(opened.id);
    return inPage(opened?.id || id, pageText);
  },
  page: async ({ url }) => { const t = await tabFor(url); return inPage(t.id, pageText); },
  tick: ({ id, keys }) => inPage(id, tickRows, [keys.map(String)]),
  attach: async ({ url, name, content }) => {
    const t = await tabFor(url);
    await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); // so you see what happens
    await act(t.id, attachFile, [String(name), String(content)]);
    return { id: t.id };
  },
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
  if (!trusted(sender.url)) { send({ error: 'Refused' }); return false; }
  // From Jarvis: what it is doing and saying, mirrored to the floating panels.
  if (msg?.event) { chrome.runtime.sendMessage({ toPanel: msg.event }).catch(() => {}); send({}); return false; }
  if (!Object.hasOwn(OPS, msg?.op)) { send({ error: 'Refused' }); return false; }
  OPS[msg.op](msg.args || {}, sender).then(result => send({ result }), e => send({ error: e.message }));
  return true;
});
