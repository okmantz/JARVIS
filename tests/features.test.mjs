import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const { parse } = await import('../js/nlu.js');
const auth = await import('../js/auth.js');
const jobs = await import('../js/jobs.js');
const ventures = await import('../js/ventures.js');
const ledger = await import('../js/ledger.js');
const { parseReply } = await import('../js/mcp.js');

const now = new Date(2026, 11, 16, 15, 0);
const is = (text, intent, args) => {
  const p = parse(text, now);
  assert.equal(p?.intent, intent, `"${text}" gave ${p?.intent}`);
  for (const [k, v] of Object.entries(args || {})) assert.deepEqual(p.args[k], v, `${text}: ${k}`);
};

test('new commands', () => {
  is('make a 3 day meal plan', 'meal_plan', { days: 3 });
  is('plan my meals for 4 people under $120', 'meal_plan', { people: 4, budget: 120 });
  is('show my shopping list', 'shopping_list');
  is('what should we watch', 'movie_pick', { shows: false });
  is('recommend a tv show', 'movie_pick', { shows: true });
  is('play daft punk', 'music_play', { query: 'daft punk' });
  is('pause the music', 'music_control', { op: 'pause' });
  is('create a business for dog walking', 'business_create', { idea: 'dog walking' });
  is('build a website for my bakery', 'business_create', { idea: 'bakery' });
  is('log decision: wait a week because data is thin', 'log_memory', { kind: 'decision', why: 'data is thin' });
  is('what did i decide about pricing', 'memory_search', { query: 'pricing' });
  is('every weekday at 8am run good morning', 'job_add', { hour: 8, command: 'good morning' });
  is('switch to the gmail tab', 'tab_switch', { name: 'gmail' });
  is('draft replies', 'draft_replies');
  assert.equal(parse('plan my day', now).intent, 'plan_day');
});

test('accounts are separate, and the first one adopts existing data', async () => {
  localStorage.setItem('jarvis.v1', '{"tasks":[]}');
  const { account, recovery } = await auth.signup({ username: 'Owen', email: 'A@B.co', password: 'secret1' });
  assert.equal(account.email, 'a@b.co');
  assert.equal(localStorage.getItem(auth.dataKey()), '{"tasks":[]}');
  assert.equal(localStorage.getItem('jarvis.v1'), null);
  assert.ok(!localStorage.getItem('jarvis.accounts').includes('secret1'));
  auth.logout();
  await assert.rejects(auth.login('owen', 'wrong'));
  await auth.login('a@b.co', 'secret1');
  await assert.rejects(auth.signup({ username: 'owen', email: 'c@d.co', password: 'secret1' }), /taken/);
  await auth.recover('owen', recovery.toLowerCase(), 'another1');
  await auth.login('owen', 'another1');
});

test('autopilot runs once a day, only on its days', () => {
  const job = { on: true, ...jobs.parseJob('every weekday at 2pm run check my email') };
  assert.equal(job.hour, 14);
  assert.equal(jobs.due(job, now), true);
  assert.equal(jobs.due({ ...job, days: [0] }, now), false);
  assert.equal(jobs.due(job, new Date(2026, 11, 16, 13, 59)), false);
});

test('business builder: copy is escaped and the zip is well formed', async () => {
  const v = ventures.draft('window cleaning for <script>alert(1)</script> shops');
  const pages = ventures.site({ ...v, color: '#ffffff' });
  assert.ok(!pages['index.html'].includes('<script>alert'));
  assert.equal(Object.keys(pages).length, 5);
  const bytes = new Uint8Array(await ventures.zip({ 'a.txt': 'hello' }).arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 3, 4]);
});

test('permanent memory records, searches and round-trips', async () => {
  await ledger.record('decision', 'raise prices', { why: 'demand' });
  assert.equal((await ledger.search('prices'))[0].why, 'demand');
  assert.equal(await ledger.importJSONL('not json\n{"id":"x","t":1,"kind":"goal","text":"ship it"}\n'), 1);
});

test('MCP replies parse as JSON or event stream', () => {
  assert.equal(parseReply('{"id":1,"result":{}}', 1).id, 1);
  assert.equal(parseReply('event: message\ndata: {"id":2,"result":{}}\n\n', 2).id, 2);
});

test('the extension only obeys the JARVIS page', async () => {
  let listener;
  const chrome = { runtime: { id: 'me', onMessage: { addListener: f => { listener = f; } } }, tabs: { query: async () => [{ id: 1, url: 'https://example.com/', title: 'Ex' }, { id: 2, url: 'https://okmantz.github.io/JARVIS/', title: 'J' }] } };
  vm.runInNewContext(readFileSync(new URL('../extension/background.js', import.meta.url), 'utf8'), { chrome });
  const ask = (url, op) => new Promise(res => listener({ op }, { id: 'me', url }, res));
  assert.equal((await ask('https://evil.example/', 'tabs')).error, 'Refused');
  assert.equal((await ask('https://okmantz.github.io/OTHER/', 'tabs')).error, 'Refused');
  assert.equal((await ask('https://okmantz.github.io/JARVIS/', 'constructor')).error, 'Refused');
  const ok = await ask('https://okmantz.github.io/JARVIS/#home', 'tabs');
  assert.deepEqual(ok.result.map(t => t.id), [1]);
});

test('sibling apps, screen and overlay phrasings', () => {
  is('what movie should I watch tonight', 'movie_pick', { shows: false });
  is('jarvis what should I make for dinner?', 'dinner_ideas');
  is('create a meal plan for this week', 'meal_plan');
  is('how do I make chicken tikka masala', 'recipe');
  is('movies like Inception', 'movie_like');
  is('play Bohemian Rhapsody by Queen', 'music_play');
  is('create 3 businesses', 'business_many', { count: 3 });
  is("what's on my screen", 'screen_ask');
  is('share my screen', 'screen_share');
});
