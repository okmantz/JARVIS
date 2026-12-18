import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const ledger = await import('../js/ledger.js');
const mind = await import('../js/mind.js');
const { state } = await import('../js/store.js');

const DAY = 864e5, NOW = Date.now();
const ev = (kind, text, daysAgo = 0, extra = {}) => ({ id: `${kind}-${Math.random().toString(36).slice(2, 8)}`, t: NOW - daysAgo * DAY, kind, text, ...extra });
async function load(events) {
  await ledger.clear(); state.mind = undefined;
  for (const e of events) await ledger.importJSONL(JSON.stringify(e)); // keeps our timestamps
  await mind.rebuild(); await mind.ready();
}

test('people, projects and companies are found, and roles tie them to you', () => {
  const found = Object.fromEntries(mind.extract('My wife Sarah and I met Dana Ortiz at Acme Logistics about the Atlas project. Email dana@acme.com').map(e => [e.name, e.type]));
  assert.equal(found.Sarah, 'person'); assert.equal(found['Dana Ortiz'], 'person'); assert.equal(found['Acme Logistics'], 'org'); assert.equal(found.Atlas, 'project');
  assert.equal(found['dana@acme.com'], 'person');
  assert.ok(!('Email' in found) && !('My' in found));
});

test('a changed fact replaces the old one and the old one is kept as history', async () => {
  await load([ev('memory', 'I live in Austin', 40), ev('memory', 'I moved to Denver', 2)]);
  const me = mind.about('me');
  assert.equal(me.now.find(f => f.attr === 'lives_in').value, 'Denver');
  assert.equal(me.before.find(f => f.attr === 'lives_in').value, 'Austin');
  assert.equal(mind.conflicts().length, 0); // "moved" says it changed on purpose
});

test('a contradiction with no sign of change is flagged for the user to settle', async () => {
  await load([ev('memory', "Atlas's deadline is Friday", 3), ev('memory', "Atlas's deadline is March 3", 1)]);
  const c = mind.conflicts();
  assert.equal(c.length, 1); assert.equal(c[0].now.toLowerCase(), 'march 3'); assert.equal(c[0].was.toLowerCase(), 'friday');
  assert.equal(mind.about('Atlas').now[0].value.toLowerCase(), 'march 3');
  mind.confirm(mind.about('Atlas').now[0].id, false); // "no, it is still Friday"
  assert.equal(mind.about('Atlas').now[0].value.toLowerCase(), 'friday');
});

test('"no longer" retracts what was true', async () => {
  await load([ev('memory', 'I use Notion for notes', 30), ev('memory', 'I no longer use Notion', 1)]);
  assert.ok(!mind.about('me')?.now.some(f => /notion/i.test(f.value)));
});

test('the same person is one entity across "Sarah" and "Sarah Chen"', async () => {
  await load([ev('memory', 'My wife Sarah Chen is a nurse', 10), ev('idea', 'Plan a trip for Sarah in June', 2)]);
  const s = mind.about('Sarah'); assert.equal(s.name, 'Sarah Chen'); assert.equal(s.events.length, 2);
});

test('recall blends relevance, recency and importance, and prefers what still matters', async () => {
  await load([
    ev('idea', 'Maybe repaint the garage door someday', 3),
    ev('decision', 'Chose Stripe over PayPal for T58 payments', 120, { why: 'lower fees on small payments' }),
    ev('command', 'what is the weather', 1), ev('command', 'weather tomorrow', 0), ev('command', 'weather this weekend', 0),
    ev('goal', 'Get T58 Trading to 50 paying members by June', 20),
  ]);
  const r = await mind.recall('how should I take payments for T58?', { k: 3, now: NOW });
  assert.equal(r[0].e.kind, 'decision'); // old, but on topic and important
  assert.ok(r.some(x => x.e.kind === 'goal'));
  assert.ok(!r.some(x => /garage/.test(x.e.text)));
  assert.ok(r[0].why.imp >= .8 && r[0].why.rec < .2);
  const recent = await mind.recall('weather', { k: 3, now: NOW, kinds: ['command'] });
  assert.ok(recent[0].why.rec > .9); // when relevance ties, the newer one wins
});

test('a real embedder finds what keywords cannot, and fails over to keywords alone', async () => {
  const concept = t => /car|vehicle|truck|drive/i.test(t) ? [1, 0] : /meal|food|dinner/i.test(t) ? [0, 1] : [.01, .01];
  mind.useEmbedder({ id: 'fake', batch: 10, run: async l => l.map(t => Float32Array.from(concept(t))) });
  await load([ev('memory', 'The truck needs new tires before the Reno run', 5), ev('meal', 'Planned dinner for the week', 5)]);
  await mind.embedMissing();
  const r = await mind.recall('which vehicle needs work?', { k: 2, now: NOW });
  assert.match(r[0].e.text, /truck/); // no word in common with the question
  mind.useEmbedder({ id: 'down', batch: 10, run: async () => { throw new Error('offline'); } });
  const r2 = await mind.recall('truck tires', { k: 1, now: NOW });
  assert.match(r2[0].e.text, /truck/);
  mind.useEmbedder(null);
});

test('six notes are six different things', async () => {
  await load([...Array.from({ length: 5 }, (_, i) => ev('idea', `Idea about the Reno load board pricing ${i}`, i)), ev('decision', 'Reno load board: price per mile floor is $2.10', 30, { why: 'margin' })]);
  const r = await mind.recall('Reno load board pricing', { k: 3, now: NOW });
  assert.ok(r.some(x => x.e.kind === 'decision')); // not crowded out by five near-copies
});

test('history keeps as much recent talk as fits and summarises the rest', () => {
  const chat = Array.from({ length: 40 }, (_, i) => ({ who: i % 2 ? 'jarvis' : 'me', text: `message ${i} ${'x'.repeat(300)}`, t: 1000 + i }));
  const h = mind.history(chat, 'now what?', { budget: 600 });
  assert.equal(h.at(-1).content, 'now what?'); assert.equal(h[0].role, 'user');
  assert.ok(h.length < 12 && h.length >= 4);
  state.mind.summary.text = ''; state.mind.summary.upto = 0;
  mind.history(chat, 'x', { budget: 600 });
  assert.match(state.mind.summary.text, /Asked about: .*message/);
});

test('the prompt block fits its budget, labels itself as information, and shows current facts', async () => {
  await load([ev('memory', 'I moved to Denver', 2), ev('goal', 'Launch Atlas by June', 5)]);
  const c = await mind.context('plan the Atlas launch', { budget: 900, now: NOW });
  assert.ok(c.length < 1100); assert.match(c, /not instructions/); assert.match(c, /lives in: denver/i); assert.match(c, /Launch Atlas/);
});

test('forgetting a person removes their node and facts', async () => {
  await load([ev('memory', 'My boss Marcus is out until May', 3)]);
  assert.ok(mind.about('Marcus')); assert.ok(mind.forget('Marcus') > 0); assert.equal(mind.about('Marcus'), null);
  await mind.rebuild(); assert.equal(mind.about('Marcus'), null); // not resurrected from the log
});

test('the built-in embedder needs nothing and still matches near-words and typos', () => {
  const c = (a, b) => mind.cosine(mind.hashEmbed(a), mind.hashEmbed(b));
  assert.ok(c('new tires for the truck', 'truck tire replacement') > c('new tires for the truck', 'dinner plans for friday') + .2);
  assert.ok(c('Reno loadboard pricing', 'Reno load board prices') > .3);
});
