// Optional AI connectors. JARVIS works without any of these.
import { state, getSecret } from './store.js';

export const PROVIDERS = {
  ollama:     { label: 'Ollama (local, default)', key: false },
  anthropic:  { label: 'Claude (Anthropic API)', key: true },
  openai:     { label: 'ChatGPT (OpenAI API)', key: true },
  gemini:     { label: 'Gemini (Google API)', key: true },
  openrouter: { label: 'OpenRouter (many models)', key: true },
  custom:     { label: 'Custom OpenAI-compatible', key: false },
  none:       { label: 'No AI (built-in skills only)', key: false },
};
const BASE = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openrouter: 'https://openrouter.ai/api/v1',
};
export const status = { online: false, detail: 'Not checked' };
const trim = u => (u || '').replace(/\/+$/, '');

function ollamaTarget() {
  const url = trim(state.settings.urls.ollama);
  // When pointed at the desktop companion's proxy, authenticate with the pairing token.
  const companion = trim(state.settings.remoteUrl);
  const viaCompanion = !!companion && url === `${companion}/ollama`; // never send the token anywhere else
  return { url, headers: viaCompanion ? { Authorization: `Bearer ${getSecret('remote')}` } : {} };
}
function headers(p) {
  const key = getSecret(p);
  if (p === 'anthropic') return { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  return { 'content-type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) };
}
async function check(res) {
  if (res.ok) return res;
  let msg = '';
  try { const j = await res.json(); msg = j.error?.message || j.error || ''; } catch { /* not JSON */ }
  throw new Error(`${res.status} ${msg || res.statusText}`);
}

export async function listModels(p = state.settings.provider) {
  if (p === 'none') return [];
  if (p === 'ollama') {
    const t = ollamaTarget();
    const r = await check(await fetch(`${t.url}/api/tags`, { headers: t.headers, signal: AbortSignal.timeout(4000) }));
    return (await r.json()).models.map(m => m.name);
  }
  if (PROVIDERS[p].key && !getSecret(p)) throw new Error('No API key saved.');
  const base = p === 'anthropic' ? 'https://api.anthropic.com/v1' : p === 'custom' ? trim(state.settings.urls.custom) : BASE[p];
  if (!base) throw new Error('No server address saved.');
  const r = await check(await fetch(`${base}/models${p === 'anthropic' ? '?limit=50' : ''}`, { headers: headers(p), signal: AbortSignal.timeout(8000) }));
  let ids = (await r.json()).data.map(m => m.id.replace(/^models\//, ''));
  if (p === 'openai') ids = ids.filter(i => /^(gpt|o\d|chatgpt)/.test(i) && !/(audio|realtime|tts|transcribe|image|search|embedding)/.test(i));
  return ids.sort();
}

export async function probe() {
  const p = state.settings.provider;
  try {
    if (p === 'none') Object.assign(status, { online: false, detail: 'AI off' });
    else {
      const models = await listModels(p);
      if (!state.settings.models[p] && p === 'ollama' && models[0]) state.settings.models.ollama = models[0];
      const model = state.settings.models[p];
      Object.assign(status, model ? { online: true, detail: model } : { online: false, detail: 'Choose a model in Settings' });
    }
  } catch (e) {
    Object.assign(status, { online: false, detail: p === 'ollama' ? 'Ollama not reachable' : e.message });
  }
  return status;
}

async function readLines(res, onLine) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    lines.forEach(onLine);
  }
  if (buf) onLine(buf);
}

/** messages: [{role:'user'|'assistant', content}] ; onText receives the full text so far. */
export async function chat(messages, { system = '', onText, signal } = {}) {
  const p = state.settings.provider, model = state.settings.models[p];
  if (p === 'none' || !model) throw new Error('No AI model connected.');
  let out = '';
  const push = t => { if (t) { out += t; onText?.(out); } };
  const sig = signal || AbortSignal.timeout(180000);

  if (p === 'ollama') {
    const t = ollamaTarget();
    const res = await check(await fetch(`${t.url}/api/chat`, { method: 'POST', signal: sig, headers: { 'content-type': 'application/json', ...t.headers },
      body: JSON.stringify({ model, stream: true, messages: [{ role: 'system', content: system }, ...messages] }) }));
    await readLines(res, l => { if (l.trim()) { const j = JSON.parse(l); if (j.error) throw new Error(j.error); push(j.message?.content); } });
    return out.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  }
  const sse = fn => l => {
    if (!l.startsWith('data:')) return;
    const d = l.slice(5).trim();
    if (!d || d === '[DONE]') return;
    fn(JSON.parse(d));
  };
  if (p === 'anthropic') {
    const res = await check(await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: sig, headers: headers(p),
      body: JSON.stringify({ model, max_tokens: 4096, system, messages, stream: true }) }));
    await readLines(res, sse(j => { if (j.type === 'error') throw new Error(j.error.message); push(j.delta?.text); }));
    return out.trim();
  }
  const base = p === 'custom' ? trim(state.settings.urls.custom) : BASE[p];
  const res = await check(await fetch(`${base}/chat/completions`, { method: 'POST', signal: sig, headers: headers(p),
    body: JSON.stringify({ model, stream: true, messages: [{ role: 'system', content: system }, ...messages] }) }));
  await readLines(res, sse(j => push(j.choices?.[0]?.delta?.content)));
  return out.trim();
}

export function systemPrompt() {
  const s = state.settings;
  let ctx = '';
  if (s.shareContext) {
    const facts = state.memory.slice(-30).map(m => `- ${m.text}`).join('\n');
    const events = state.events.filter(e => e.at > Date.now()).sort((a, b) => a.at - b.at).slice(0, 8).map(e => `- ${e.title} (${new Date(e.at).toLocaleString()})`).join('\n');
    const tasks = state.tasks.filter(t => !t.done).slice(0, 15).map(t => `- ${t.title}`).join('\n');
    ctx = `\nWhat you know about the user:\n${facts || '- nothing yet'}\nUpcoming:\n${events || '- nothing'}\nOpen tasks:\n${tasks || '- none'}`;
  }
  return `You are JARVIS, a concise, capable personal assistant with a dry British wit. ${s.name ? `The user is ${s.name}. ` : ''}Now: ${new Date().toString()}.
Replies are read aloud, so keep them short unless asked for detail.
If the user wants something DONE, reply with one line per action in exactly this form, then at most one short sentence:
DO: <command>
Valid commands: research <topic> | search <query> | open <site or url> | remind me to <x> <when> | schedule <title> <when> | add task <x> | note <x> | remember <x> | create document about <topic> | create table called <name> with columns <a, b, c> | add row to <table>: <v1, v2> | set a timer for <n> minutes | weather in <city>
Never invent other commands. For questions, just answer.${ctx}`;
}
