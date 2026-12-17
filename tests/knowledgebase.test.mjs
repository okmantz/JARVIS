// The reference tables, playbooks and judgment rules added in the December 2026 knowledge update.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const file = p => new URL(`../${p}`, import.meta.url);
const read = p => readFileSync(file(p), 'utf8');
const brain = await import('../js/brain.js');
const think = await import('../js/think.js');
const ai = await import('../js/ai.js');

brain.useEntries(readdirSync(file('data/knowledge')).filter(n => n.endsWith('.txt')).flatMap(n => brain.parsePack(read(`data/knowledge/${n}`), n.replace('.txt', ''))));
const tables = readdirSync(file('data/reference')).filter(n => n.endsWith('.txt')).map(n => n.replace('.txt', ''));
const ref = Object.fromEntries(tables.map(n => [n, brain.parsePack(read(`data/reference/${n}.txt`), n)]));
for (const [n, list] of Object.entries(ref)) brain.useReference(n, list);
think.usePlaybooks(think.parsePlaybooks(read('data/agent/playbooks.txt')));

test('a third header field is read as the source link', () => {
  const [e] = brain.parsePack('## Title | some keys | https://example.org/page\nBody text.', 't');
  assert.equal(e.url, 'https://example.org/page');
  assert.equal(brain.parsePack('## Old | keys\nBody', 't')[0].url, undefined);
});

test('every reference table is wired up, well formed and linked', () => {
  assert.deepEqual(tables.sort(), Object.keys(brain.REFERENCE).sort());
  for (const [n, list] of Object.entries(ref)) {
    assert.ok(list.length > 0, n);
    for (const e of list) {
      assert.ok(e.title && e.keys && e.text.length > 20, `${n}: ${e.title}`);
      assert.match(e.url || '', /^https:\/\/\S+$/, `${n}: ${e.title} has no link`);
    }
  }
});

test('the updates add more than 10,000 new entries', () => {
  const added = Object.values(ref).reduce((a, l) => a + l.length, 0)
    + ['judgment', 'civics'].reduce((a, n) => a + brain.parsePack(read(`data/knowledge/${n}.txt`), n).length, 0)
    + think.playbooks().length;
  assert.ok(added > 10000, `only ${added}`);
});

test('reference tables answer only the questions that point at them', async () => {
  const says = async (q, re) => assert.match((await brain.answer(q))?.say || '(no answer)', re, q);
  await says('what is the population of houston', /Houston is a city in Texas/);
  await says('when is thanksgiving', /November 26, 2026/);
  await says('when is martin luther king jr day', /January 18, 2027/);
  await says('what is the boiling point of tungsten', /Tungsten/);
  await says('which airport is LAX', /Los Angeles/);
  await says('what currency does japan use', /yen/i);
  await says('what is the shrug emoji', /🤷/);
  const hit = await brain.answer('what is the population of houston');
  assert.match(hit.url, /^https:\/\/www\.geonames\.org\//);
  // Only the general explainers look at an everyday question, and the cooking notes still answer it.
  assert.deepEqual(brain.referenceFor('how do I boil an egg'), ['explainers']);
  assert.match((await brain.answer('how do I boil an egg')).pack, /^cooking|^food/);
});

test('the wider update answers commands, APIs, packages, cocktails and big topics', async () => {
  const says = async (q, pack, re) => { const a = await brain.answer(q); assert.equal(a?.pack, pack, q); assert.match(a.say, re, q); assert.match(a.url, /^https:\/\//, q); };
  await says('how do I extract a tar.gz file', 'commands', /tar x/);
  await says('list files sorted by size in terminal', 'commands', /ls -lS/);
  await says('is there a free api for weather', 'apis', /weather/i);
  await says('what is the pandas python package', 'pypackages', /pip install pandas/);
  await says('how do you make a vesper', 'cocktails', /Gin/);
  await says('what is the standard model', 'explainers', /quarks/);
  await says('why is the sky blue', 'explainers', /scatter/);
  await says('what is habeas corpus', 'explainers', /detention/);
  await says('explain the spanish subjunctive', 'explainers', /que/);
  assert.equal(await brain.answer('what is a flibbertigibbet zorp'), null);
});

test('the AI gets reference notes as context', async () => {
  const notes = await brain.context('public holidays in spain 2027');
  assert.ok(notes.some(n => /Spain/.test(n.title)), notes.map(n => n.title).join(', '));
});

test('everyday jobs get a plan, and money or outward steps wait for a yes', () => {
  const plan = q => think.match(q)?.goal;
  assert.equal(plan('help me dispute a charge on my credit card'), 'Dispute a credit card charge');
  assert.equal(plan('how do I cancel my netflix subscription'), 'Cancel a subscription');
  assert.equal(plan('I need to renew my passport'), 'Renew a US passport');
  assert.equal(plan('my phone got stolen what do i do'), 'Handle a lost phone');
  assert.equal(plan('what is the capital of france'), undefined);
  assert.equal(plan('how to make pancakes'), undefined);
  const pb = think.byGoal('Dispute a credit card charge');
  assert.ok(pb.steps.some(s => s.approve && /submit the dispute/i.test(s.text)));
  assert.match(think.describe(pb), /check with you first/);
  assert.ok(think.asTasks(pb).some(t => /needs your OK/.test(t)));
  for (const p of think.playbooks()) assert.ok(p.steps.length >= 2 && p.done, p.goal);
});

test('every model is told how to decide and when to ask', () => {
  const sys = ai.systemPrompt({ playbook: think.brief(think.byGoal('File taxes')) });
  assert.match(sys, /get the user's yes/);
  assert.match(sys, /A tested playbook for "File taxes"/);
  assert.match(sys, /\[ask the user first\] Review the return/);
});
