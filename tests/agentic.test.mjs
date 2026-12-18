import test from 'node:test';
import assert from 'node:assert/strict';

// Node keeps running while a BroadcastChannel is open; let the test process exit.
const RealBC = globalThis.BroadcastChannel;
globalThis.BroadcastChannel = class extends RealBC { constructor(n) { super(n); this.unref(); } };
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const { state, setSecret } = await import('../js/store.js');
const core = await import('../js/core.js');
const tools = await import('../js/tools.js');
const missions = await import('../js/missions.js');
const deck = await import('../js/deck.js');
const google = await import('../js/google.js');
const ai = await import('../js/ai.js');
const appbridge = await import('../js/appbridge.js');

const asked = []; let yes = true;
core.setUI({ confirm: async q => { asked.push(q); return yes; }, go() {}, progress() {} });
const calls = [];
globalThis.fetch = async (url, init) => { const b = JSON.parse(init.body); calls.push(b); return { ok: true, json: async () => ({ ok: true, data: b.action === 'drive.upload' ? { webViewLink: 'https://drive/x' } : true }) }; };
state.settings.bridgeUrl = 'https://script.example/exec'; setSecret('bridge', 'k');
const reset = () => { asked.length = 0; calls.length = 0; yes = true; };

test('without a plan, drafting an email asks; sending always asks', async () => {
  reset(); const ex = tools.executor();
  await ex.run('gmail_draft', { to: 'a@b.com', subject: 's', body: 'b' });
  assert.equal(asked.length, 1);
  await ex.run('gmail_send', { to: 'a@b.com', subject: 's', body: 'b' });
  assert.equal(asked.length, 2);
});

test('one approved plan covers drafts and documents, but sending still asks', async () => {
  reset(); const ex = tools.executor();
  const out = await ex.run('mission_plan', { goal: 'Deck for the team', steps: ['find project', 'make deck', 'email team'], hard_actions: ['email the team'] });
  assert.match(out, /Approved/); assert.equal(asked.length, 1); assert.match(asked[0], /email the team/);
  await ex.run('scratch_put', { key: 'link', value: 'https://canva.example/d/1' });
  await ex.run('gmail_draft', { to: 'team@x.com', subject: 'Deck', body: 'Here: {{scratch:link}}' });
  assert.equal(asked.length, 1); // no new question
  assert.equal(calls.at(-1).args.body, 'Here: https://canva.example/d/1');
  await ex.run('gmail_send', { to: 'team@x.com', subject: 'Deck', body: 'Here: {{scratch:link}}' });
  assert.equal(asked.length, 2); assert.match(asked[1], /Send this email/);
  assert.match(await ex.run('gmail_draft', { to: 'a@b.com', subject: 's', body: '{{scratch:nope}}' }), /no “nope”/);
  assert.equal(missions.get(ex.seen.mission).used > 0, true);
});

test('declining the plan means no mission and nothing pre-approved', async () => {
  reset(); yes = false; const ex = tools.executor();
  assert.match(await ex.run('mission_plan', { goal: 'x', steps: ['a'] }), /declined/);
  assert.equal(ex.seen.mission, '');
  yes = true; await ex.run('gmail_draft', { to: 'a@b.com', subject: 's', body: 'b' }); assert.equal(asked.length, 2);
});

test('a presentation is a real file that can be attached to a draft', async () => {
  reset(); const ex = tools.executor();
  const made = JSON.parse(await ex.run('create_presentation', { title: 'Atlas: Q3 plan', slides: [{ title: 'Atlas' }, { title: 'Why', bullets: ['one', 'two'] }] }));
  assert.equal(made.file, 'Atlas Q3 plan.pptx');
  await ex.run('gmail_draft', { to: 'team@x.com', subject: 'Deck', body: 'Attached', attach: [made.file] });
  const sent = calls.at(-1).args.attachments[0];
  assert.equal(sent.name, made.file);
  assert.equal(Buffer.from(sent.b64, 'base64').subarray(0, 2).toString(), 'PK');
  assert.match(await ex.run('gmail_draft', { to: 'a@b.com', subject: 's', body: 'b', attach: ['nope.pptx'] }), /no file called/);
});

test('the pptx is a valid zip with a correct checksum for every part', () => {
  const bytes = deck.buildPptx({ title: 'T', slides: [{ title: 'A' }, { title: 'B', bullets: ['x & y <z>'], notes: 'n' }] });
  const dv = new DataView(bytes.buffer, bytes.byteOffset); let at = 0, n = 0;
  while (dv.getUint32(at, true) === 0x04034b50) {
    const crc = dv.getUint32(at + 14, true), size = dv.getUint32(at + 18, true), nl = dv.getUint16(at + 26, true);
    const data = bytes.subarray(at + 30 + nl, at + 30 + nl + size);
    assert.equal(deck.crc32(data), crc); at += 30 + nl + size; n++;
  }
  assert.ok(n > 10);
  assert.ok(Buffer.from(bytes).toString('latin1').includes('x &amp; y &lt;z&gt;')); // text is escaped
});

test('an email with an attachment is real multipart MIME', async () => {
  const raw = google.mimeMessage('a@b.com, c@d.com', 'Héllo', 'body text', [{ name: 'd.pptx', mime: deck.PPTX, b64: Buffer.from('PKdata').toString('base64') }], { cc: 'e@f.com' });
  const text = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('latin1');
  assert.match(text, /^To: a@b.com, c@d.com\r\nCc: e@f.com\r\nSubject: =\?UTF-8\?B\?/);
  assert.match(text, /multipart\/mixed; boundary="(jarvis_\w+)"/);
  assert.match(text, /filename="d.pptx"/); assert.match(text, /UEtkYXRh/);
  assert.equal(google.mimeMessage('a@b.com', 's', 'b').includes('multipart'), false); // plain stays plain
  const header = google.mimeMessage('a@b.com', 'x\r\nBcc: evil@x.com', 'b');
  assert.doesNotMatch(Buffer.from(header, 'base64').toString(), /\r\nBcc:/); // no header injection
});

test('old tool results are shortened so long jobs keep their room', () => {
  const big = 'p'.repeat(5000);
  const log = [{ role: 'user', content: 'go' }, ...Array.from({ length: 6 }, (_, i) => [{ role: 'assistant', content: [{ type: 'tool_use', id: `t${i}` }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: big }] }]).flat()];
  ai.compact(log);
  const results = log.filter(m => Array.isArray(m.content) && m.content[0].type === 'tool_result').map(m => m.content[0].content.length);
  assert.deepEqual(results.map(n => n > 1000), [false, false, false, true, true, true]);
});

test('your own apps are found and used through the bridge kit, and risky actions ask', async () => {
  const log = [];
  globalThis.window = globalThis; globalThis.location = { pathname: '/loads/' }; // the kit is a plain browser script
  await import('../bridge-kit/jarvis-bridge.js'); delete globalThis.window;
  globalThis.JarvisBridge.expose({ name: 'Loads', description: 'Freight loads.', actions: {
    list: { description: 'List loads', run: () => ['Reno→Boise'] },
    add: { description: 'Add a load', params: { to: { type: 'string' } }, run: ({ to }) => { log.push(to); return `added ${to}`; } },
    wipe: { description: 'Delete all', risky: true, run: () => { log.push('wiped'); } } } });
  const found = await appbridge.discover(150);
  assert.equal(found[0].name, 'Loads'); assert.equal(found[0].actions.length, 3);
  reset(); const ex = tools.executor();
  assert.match(await ex.run('app_list', {}), /Loads.*Freight loads[\s\S]*wipe \[asks first\]/);
  assert.match(await ex.run('app_do', { app: 'Loads', action: 'add', args: { to: 'Boise' } }), /added Boise/);
  assert.equal(asked.length, 0);
  yes = false; assert.match(await ex.run('app_do', { app: 'Loads', action: 'wipe' }), /declined/); assert.ok(!log.includes('wiped'));
  assert.match(await ex.run('app_do', { app: 'Loads', action: 'nope' }), /no action/);
  appbridge.close();
});

test('a whole mission runs end to end on one approval: plan, deck, draft with attachment, done', async () => {
  const { agent } = await import('../js/agent.js');
  const ledger = await import('../js/ledger.js');
  await ledger.record('memory', 'My boss Marcus likes decks with no more than six slides');
  Object.assign(state.settings, { provider: 'anthropic', webSearch: false }); state.settings.models.anthropic = 'test-model'; setSecret('anthropic', 'k');
  const script = [
    [{ type: 'tool_use', id: 'a', name: 'mission_plan', input: { goal: 'Deck for Marcus', steps: ['make deck', 'draft email'], hard_actions: ['send the email'] } }],
    [{ type: 'tool_use', id: 'b', name: 'create_presentation', input: { title: 'Atlas update', slides: [{ title: 'Atlas' }, { title: 'Status', bullets: ['on track'] }] } }, { type: 'tool_use', id: 'c', name: 'scratch_put', input: { key: 'file', value: 'Atlas update.pptx' } }],
    [{ type: 'tool_use', id: 'd', name: 'gmail_draft', input: { to: 'marcus@x.com', subject: 'Atlas', body: 'Deck attached', attach: ['{{scratch:file}}'] } }],
    [{ type: 'tool_use', id: 'e', name: 'mission_done', input: { summary: 'Deck made and draft saved.' } }],
    [{ type: 'text', text: 'Done: the deck is made and a draft to Marcus is waiting in Gmail.' }],
  ];
  const seenBodies = []; let n = 0;
  const bridge = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('anthropic')) return bridge(url, init);
    seenBodies.push(JSON.parse(init.body));
    const content = script[n++];
    return { ok: true, json: async () => ({ content, stop_reason: content[0].type === 'text' ? 'end_turn' : 'tool_use' }) };
  };
  reset(); await mind_ready();
  const out = await agent('Make a deck about Atlas and email it to Marcus as a draft, using the calendar and Notion for the facts', async () => null);
  globalThis.fetch = bridge;
  assert.match(out[0].say, /draft to Marcus/);
  assert.equal(asked.length, 1); assert.match(asked[0], /Here is my plan/); // one approval for the whole job
  const draft = calls.find(c => c.action === 'mail.draft');
  assert.equal(draft.args.attachments[0].name, 'Atlas update.pptx');
  assert.match(seenBodies[0].system, /no more than six slides/); // memory reached the model
  assert.ok(seenBodies.length === 5 && seenBodies.at(-1).messages.length > seenBodies[0].messages.length);
  assert.equal(missions.all()[0].status, 'done');
});
async function mind_ready() { const m = await import('../js/mind.js'); m.useEmbedder(null); await m.rebuild(); await m.ready(); }
