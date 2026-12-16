// Notion, Canva, Todoist, GitHub, Slack, Discord, Telegram and any webhook.
import { state, getSecret } from './store.js';
import * as remote from './remote.js';

const trim = u => (u || '').replace(/\/+$/, '');
async function json(url, opts = {}, name = 'Service') {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(20000), ...opts }); }
  catch { throw new Error(`I couldn't reach ${name}.`); }
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = j.message || j.error?.message || j.error || msg; } catch { /* not JSON */ }
    throw new Error(`${name} ${res.status}: ${msg}`);
  }
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { text }; }
}

/* ---------- Notion (needs a relay: the companion, or the included Cloudflare Worker) ---------- */
function relay() {
  if (state.settings.relayUrl) return { base: `${trim(state.settings.relayUrl)}/notion`, key: getSecret('relay') };
  if (remote.paired()) return { base: `${remote.base()}/api/notion`, key: getSecret('remote') };
  return null;
}
export const notionReady = () => !!(getSecret('notion') && relay());
function notion(path, method = 'GET', body) {
  const r = relay();
  if (!getSecret('notion')) throw new Error('Add your Notion token in Connect first.');
  if (!r) throw new Error('Notion needs a relay: pair your computer, or add a relay address in Connect.');
  return json(r.base + path, { method, body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${r.key}`, 'X-Notion-Token': getSecret('notion'), 'content-type': 'application/json' } }, 'Notion');
}
const titleOf = p => (p.title || Object.values(p.properties || {}).find(v => v.type === 'title')?.title || []).map(t => t.plain_text).join('') || '(untitled)';
export async function notionSearch(query = '') {
  const j = await notion('/v1/search', 'POST', { query, page_size: 10 });
  return j.results.map(p => ({ id: p.id, title: titleOf(p), url: p.url, type: p.object }));
}
const text = s => [{ type: 'text', text: { content: s.slice(0, 1900) } }];
export function blocks(markdown) {
  return markdown.split('\n').filter(l => l.trim()).slice(0, 95).map(l => {
    let m;
    if ((m = l.match(/^(#{1,3}) (.*)/))) { const t = `heading_${m[1].length}`; return { type: t, [t]: { rich_text: text(m[2]) } }; }
    if ((m = l.match(/^\s*[-*] (.*)/))) return { type: 'bulleted_list_item', bulleted_list_item: { rich_text: text(m[1]) } };
    if ((m = l.match(/^\s*\d+\. (.*)/))) return { type: 'numbered_list_item', numbered_list_item: { rich_text: text(m[1]) } };
    return { type: 'paragraph', paragraph: { rich_text: text(l) } };
  });
}
const notionId = s => String(s || '').replace(/-/g, '').match(/[0-9a-f]{32}/i)?.[0];
export async function notionCreate(title, body = '') {
  const parent = notionId(state.settings.notionParent);
  if (!parent) throw new Error('Choose a parent page for new Notion pages in Connect.');
  const p = await notion('/v1/pages', 'POST', { parent: { page_id: parent }, properties: { title: { title: text(title) } }, children: blocks(body) });
  return { id: p.id, url: p.url, title };
}
export async function notionAppend(pageName, body) {
  let id = notionId(pageName), url;
  if (!id) {
    const hit = (await notionSearch(pageName)).find(p => p.type === 'page');
    if (!hit) throw new Error(`No Notion page found called ${pageName}. Share it with your integration first.`);
    ({ id, url } = hit);
  }
  await notion(`/v1/blocks/${id}/children`, 'PATCH', { children: blocks(body) });
  return { id, url };
}
export async function notionRead(id) {
  const j = await notion(`/v1/blocks/${notionId(id)}/children?page_size=100`);
  return j.results.map(b => (b[b.type]?.rich_text || []).map(t => t.plain_text).join('')).filter(Boolean).join('\n');
}

/* ---------- Canva (through the desktop companion, which keeps the client secret) ---------- */
export const canvaStatus = () => remote.api('/api/canva/status');
export const canvaLogin = () => remote.api('/api/canva/login', {});
export const canvaList = async (query = '') => (await remote.api(`/api/canva/designs?query=${encodeURIComponent(query)}`, null, { timeout: 20000 })).designs;
export const canvaCreate = async (title, preset) => (await remote.api('/api/canva/designs', { title, preset }, { timeout: 20000 })).design;

/* ---------- Todoist ---------- */
const todo = (path, body) => {
  if (!getSecret('todoist')) throw new Error('Add your Todoist token in Connect first.');
  return json(`https://api.todoist.com/api/v1${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${getSecret('todoist')}`, 'content-type': 'application/json' } }, 'Todoist');
};
export const todoistList = async () => ((await todo('/tasks?limit=20')).results || []).map(t => ({ title: t.content, due: t.due?.string || '' }));
export const todoistAdd = text => todo('/tasks/quick', { text });

/* ---------- GitHub ---------- */
export async function github(path) {
  const key = getSecret('github');
  if (!key) throw new Error('Add a GitHub token in Connect first.');
  return json(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json' } }, 'GitHub');
}
export const githubRepos = async () => (await github('/user/repos?sort=pushed&per_page=10')).map(r => ({ title: r.full_name, url: r.html_url, note: r.description || '' }));
export const githubIssues = async () => (await github('/issues?filter=all&per_page=15')).map(i => ({ title: `${i.repository?.name || ''} #${i.number} ${i.title}`, url: i.html_url }));

/* ---------- Messaging and automations ---------- */
export async function slack(message) {
  const url = getSecret('slack');
  if (!/^https:\/\/hooks\.slack\.com\//.test(url)) throw new Error('Add your Slack incoming webhook address in Connect first.');
  // Slack's webhook sends no CORS headers: a form post goes through but the reply can't be read.
  await fetch(url, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ payload: JSON.stringify({ text: message }) }) });
}
export async function discord(message) {
  const url = getSecret('discord');
  if (!/^https:\/\/(ptb\.|canary\.)?discord(app)?\.com\/api\/webhooks\//.test(url)) throw new Error('Add your Discord webhook address in Connect first.');
  await json(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: message.slice(0, 2000), allowed_mentions: { parse: [] } }) }, 'Discord');
}
export async function telegram(message) {
  const key = getSecret('telegram'), chat = state.settings.telegramChat;
  if (!key || !chat) throw new Error('Add your Telegram bot token and chat ID in Connect first.');
  await json(`https://api.telegram.org/bot${key}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: message }) }, 'Telegram');
}
export const findWebhook = name => {
  const s = name.toLowerCase().trim();
  return state.settings.webhooks.find(w => w.name.toLowerCase() === s) || state.settings.webhooks.find(w => w.name.toLowerCase().includes(s));
};
/** Zapier, Make, n8n, IFTTT, Home Assistant: the door to every other app. */
export async function runWebhook(hook, data = '') {
  const body = JSON.stringify({ text: data, source: 'jarvis', at: new Date().toISOString() });
  try {
    const res = await fetch(hook.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`${hook.name} answered ${res.status}.`);
    return (await res.text()).slice(0, 500);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    await fetch(hook.url, { method: 'POST', mode: 'no-cors', body }); // no CORS on their side: send blind
    return '';
  }
}
