import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const file = p => new URL(`../${p}`, import.meta.url);
const brain = await import('../js/brain.js');
const { solve } = await import('../js/reason.js');
const { arrange } = await import('../js/webgraph.js');
const { findLinks, loadLinks, lookUp } = await import('../js/sources.js');
const auth = await import('../js/auth.js');
const { cityFromZone, applyConfig, guessDefaults } = await import('../js/autosetup.js');
brain.useEntries(readdirSync(file('data/knowledge')).flatMap(n => brain.parsePack(readFileSync(file(`data/knowledge/${n}`), 'utf8'), n.replace('.txt', ''))));

const now = new Date(2026, 11, 16);
const says = async (q, re) => assert.match((await solve(q, now))?.say || '(no answer)', re, q);

test('everyday maths is worked out exactly', async () => {
  await says('what is 20% of 150', /\b30\b/);
  await says('a $120 jacket is 30% off and then an extra 10% off with 8% sales tax', /\$81\.65/);
  await says('what is the monthly payment on a $25,000 car loan at 7% for 5 years', /\$495\.03/);
  await says('break even with fixed costs of 3000, price $50, unit cost $20', /100 units/);
  await says('position size on a $50,000 account risking 1% with a 20 point stop on MNQ', /12 contracts/);
  await says('solve x^2 - 5x + 6 = 0', /3 or x = 2/);
});

test('logic, ordering, sequences and dates', async () => {
  await says('All men are mortal. Socrates is a man. Is Socrates mortal?', /^Yes/);
  await says('All dogs are animals. Rex is an animal. Is Rex a dog?', /doesn't follow/);
  await says('Tom is taller than Sue. Sue is taller than Bob. Who is the shortest?', /Bob/);
  await says('what comes next 2, 6, 18, 54', /162/);
  await says('what day is July 4 2027', /Sunday/);
});

test('ordinary commands are left alone', async () => {
  for (const q of ['remind me to pay 20% of 150 tomorrow', 'open gmail', 'tell me about the weather', 'add milk to my list', 'how do I unclog a drain'])
    assert.equal(await solve(q, now), null, q);
});

test('every training pack is loaded and searchable', () => {
  assert.ok(brain.entries().length > 8000);
  assert.ok(brain.search('how to jump start a car', 1)[0].title.match(/jump/i));
  assert.equal(brain.search('unlcog toilet', 1)[0].title.match(/toilet|clog/i) !== null, true);
});

test('the knowledge web places every fact and connects them', () => {
  const m = arrange(brain.graph());
  assert.equal(m.nodes.filter(n => n.level === 3).length, brain.entries().length);
  assert.ok(m.links.length > 5000);
  assert.ok(m.nodes.every(n => Number.isFinite(n.x) && Number.isFinite(n.y)));
});

test('the link directory answers “where can I find”', async () => {
  await loadLinks(async () => JSON.parse(readFileSync(file('data/links.json'), 'utf8')));
  assert.ok((await findLinks('recalls')).length);
  assert.ok((await lookUp('where can I find recalls'))?.links.length);
  assert.equal(await lookUp('open gmail'), null);
});

test('a new visitor can start with no account, then add a password', async () => {
  const a = auth.guest();
  assert.equal(auth.me().id, a.id);
  assert.equal(auth.guest().id, a.id);
  await auth.claim({ username: 'sam', email: 's@x.co', password: 'secret1' });
  auth.logout();
  assert.equal((await auth.login('sam', 'secret1')).id, a.id);
});

test('setup guesses what it can', () => {
  assert.equal(cityFromZone('America/Chicago'), 'Chicago');
  assert.equal(cityFromZone('UTC'), '');
  const s = { city: '', units: 'f' };
  guessDefaults(s, 'Europe/Madrid');
  assert.deepEqual([s.city, s.units], ['Madrid', 'c']);
  applyConfig({ googleClientId: 'abc.apps.googleusercontent.com', bridgeUrl: 'javascript:alert(1)', other: 'x' }, s);
  assert.equal(s.googleClientId, 'abc.apps.googleusercontent.com');
  assert.equal(s.bridgeUrl, undefined);
});

test('every import points at a file that exists', () => {
  for (const name of readdirSync(file('js'), { recursive: true }).filter(n => n.endsWith('.js'))) {
    const from = file(`js/${name.replace(/\\/g, '/')}`);
    for (const m of readFileSync(from, 'utf8').matchAll(/^import [^'\n]*from '(\.[^']+)'/gm)) assert.doesNotThrow(() => readFileSync(new URL(m[1], from)), `${name} imports ${m[1]}`);
  }
});
