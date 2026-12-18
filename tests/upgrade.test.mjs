import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const listen = await import('../js/listen.js');
const { parse } = await import('../js/nlu.js');
const brain = await import('../js/brain.js');
const browse = await import('../js/browse.js');
const file = p => new URL(`../${p}`, import.meta.url);

test('the wake word is found and misheard names are fixed', () => {
  assert.equal(listen.stripWake('hey jarvis add milk'), 'add milk');
  assert.match(listen.correct('open chesapeake'), /ChatGPT/);
  assert.match(listen.correct('drive to chesapeake bay'), /chesapeake/i);
  assert.ok(listen.pauseFor('remind me to', 1800) > 1800);
});

test('different wordings mean the same thing', () => {
  for (const say of ['what should i eat for dinner?', 'what do i have to eat?', 'what can i have for food?']) assert.equal(parse(say)?.intent, 'dinner_ideas', say);
  assert.equal(parse('create a business')?.intent, 'business_guide');
  assert.equal(parse('play my gym playlist')?.intent, 'music_playlist');
});

test('built-in knowledge answers, and stays quiet when it does not know', async () => {
  brain.useEntries(readdirSync(file('data/knowledge')).flatMap(n => brain.parsePack(readFileSync(file(`data/knowledge/${n}`), 'utf8'), n.replace('.txt', ''))));
  assert.match((await brain.answer('how do I unclog a drain'))?.say || '', /plunge/i);
  assert.match((await brain.answer('what is the capital of peru'))?.say || '', /lima/i);
  assert.equal(await brain.answer('what did zorblax the unicyclist say to quimby'), null);
});

test('browser requests become steps, and risky clicks are recognised', () => {
  assert.deepEqual(browse.plan('open youtube and search for lofi then click the first video').map(s => s.do), ['goto', 'search', 'first']);
  assert.equal(browse.plan('log into github')[0].do, 'login');
  assert.equal(parse('open youtube and search for lofi').intent, 'browse');
  assert.ok(browse.RISKY.test('Place order'));
  assert.ok(browse.SECRET.test('password'));
});

test('everything the app offers to download or cache exists', () => {
  const list = JSON.parse(readFileSync(file('files.json'), 'utf8'));
  for (const p of list) assert.ok(existsSync(file(p)), p);
  for (const name of readdirSync(file('js'))) if (name.endsWith('.js')) {
    assert.ok(list.includes(`js/${name}`), `files.json is missing js/${name}`);
    assert.ok(readFileSync(file('sw.js'), 'utf8').includes(`'${name.slice(0, -3)}'`), `sw.js is missing ${name}`);
  }
});

const { isName, correct, findWake } = listen;
test('the wake word survives clipped and misspelled hearings, and freight words are fixed', () => {
  for (const w of ['jarvis', 'arvis', 'gervais', 'jervis', 'jar vis', 'hey jarvis']) assert.ok(findWake(w), w);
  assert.equal(correct('delete the madera posting it', {}).includes('posting'), true);
  assert.match(correct('download the see ess vee', {}), /CSV/);
  for (const w of ['service', 'curves', 'harvest', 'I saw a jar this morning']) assert.ok(!findWake(w), w);
});

test('a clipped or whispered name still wakes it, but only when a command follows', async () => {
  const { findWake } = await import('../js/listen.js');
  assert.equal(findWake('harvest post aiken sc to fletcher ok')?.rest, 'post aiken sc to fletcher ok');
  assert.equal(findWake('travis go back to the load board')?.rest, 'go back to the load board');
  assert.equal(findWake('hey jarvik click on find trucks')?.rest, 'click on find trucks');
  for (const t of ['harvest', 'service', 'customer service', 'harvest the crops tomorrow', 'curves', 'I saw a jar this morning'])
    assert.ok(!findWake(t), t);
});
