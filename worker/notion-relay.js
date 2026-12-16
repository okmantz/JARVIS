// Optional Cloudflare Worker so Notion works without your computer being on.
// Notion's API can't be called from a web page, so this forwards requests from JARVIS.
//
// Set two variables on the Worker:
//   RELAY_KEY       a long random string (mark it as a secret); enter the same one in JARVIS
//   ALLOWED_ORIGIN  https://okmantz.github.io
// Then put the Worker's address in JARVIS → Connect → Notion → Relay address.
const PATH = /^\/notion(\/v1\/(search|pages|blocks|data_sources|databases|users)(\/[A-Za-z0-9_-]+)*)$/;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGIN || 'https://okmantz.github.io';
    const cors = {
      'Access-Control-Allow-Origin': allowed,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Notion-Token',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    };
    const reply = (status, message) => new Response(JSON.stringify({ message }), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (origin && origin !== allowed) return reply(403, 'Origin not allowed');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!env.RELAY_KEY || request.headers.get('Authorization') !== `Bearer ${env.RELAY_KEY}`) return reply(401, 'Wrong relay key');

    const url = new URL(request.url);
    const match = url.pathname.match(PATH);
    const token = request.headers.get('X-Notion-Token');
    if (!match || !token || !['GET', 'POST', 'PATCH'].includes(request.method)) return reply(404, 'Not found');

    const res = await fetch(`https://api.notion.com${match[1]}${url.search}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2026-03-11', 'Content-Type': 'application/json' },
      body: request.method === 'GET' ? undefined : await request.text(),
    });
    return new Response(res.body, { status: res.status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  },
};
