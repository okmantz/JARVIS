// Minimal MCP client (Streamable HTTP), so any compatible tool server can give Jarvis new abilities.
let seq = 0;
const sessions = new Map();
async function rpc(server, method, params, notify = false) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (server.token) headers.authorization = `Bearer ${server.token}`;
  if (sessions.get(server.url)) headers['mcp-session-id'] = sessions.get(server.url);
  const id = notify ? undefined : ++seq;
  let res;
  try { res = await fetch(server.url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }), signal: AbortSignal.timeout(30000) }); }
  catch { throw new Error(`I couldn't reach ${server.name}. It may not allow browser apps.`); }
  if (res.headers.get('mcp-session-id')) sessions.set(server.url, res.headers.get('mcp-session-id'));
  if (!res.ok) throw new Error(`${server.name} answered ${res.status}.`);
  if (notify) return null;
  const msg = parseReply(await res.text(), id);
  if (!msg) throw new Error(`${server.name} sent nothing back.`);
  if (msg.error) throw new Error(msg.error.message);
  return msg.result;
}
export function parseReply(text, id) {
  const chunks = /^\s*\{/.test(text) ? [text] : text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5));
  for (const c of chunks) { try { const j = JSON.parse(c); if (j.id === id) return j; } catch { /* keep looking */ } }
  return null;
}
export async function connect(server) {
  sessions.delete(server.url);
  await rpc(server, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'jarvis', version: '3' } });
  await rpc(server, 'notifications/initialized', {}, true).catch(() => {});
  return (await rpc(server, 'tools/list', {})).tools || [];
}
export async function call(server, name, args) {
  if (!sessions.has(server.url)) await connect(server);
  const r = await rpc(server, 'tools/call', { name, arguments: args });
  return (r.content || []).map(c => c.text || `[${c.type}]`).join('\n').slice(0, 8000);
}
