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
function clickText(text) {
  const want = text.trim().toLowerCase();
  const name = el => (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '').trim().toLowerCase();
  const all = [...document.querySelectorAll('a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],input[type=submit],input[type=button],summary,label')]
    .filter(el => el.getBoundingClientRect().width > 0);
  const el = all.find(e => name(e) === want) || all.find(e => name(e).includes(want));
  if (!el) return { error: `I don't see “${text}” on that page.` };
  el.click(); return { label: name(el).slice(0, 80) };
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

const OPS = {
  tabs: async () => (await chrome.tabs.query({})).filter(t => web(t.url) && !trusted(t.url)).map(t => ({ id: t.id, title: t.title, url: t.url, active: t.active })),
  open: async ({ url }) => { if (!web(url)) throw new Error('Only web addresses.'); const t = await chrome.tabs.create({ url }); return { id: t.id }; },
  activate: async ({ id }) => { const t = await target(id); await chrome.tabs.update(id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); return true; },
  close: async ({ id }) => { await target(id); await chrome.tabs.remove(id); return true; },
  read: ({ id }) => inPage(id, readPage),
  click: ({ id, text }) => inPage(id, clickText, [String(text)]),
  type: ({ id, text, field }) => inPage(id, typeText, [String(text), String(field || '')]),
  // Only when you ask about your screen: the words on the page you were last on, and a picture if it is visible.
  screen: async () => {
    const tab = await lastPage(); if (!tab) throw new Error('No page open to look at.');
    const page = await inPage(tab.id, readPage).catch(() => ({ title: tab.title, url: tab.url, text: '' }));
    const image = tab.active ? await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 70 }).catch(() => '') : '';
    return { title: page.title, url: page.url, text: page.text, image };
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
