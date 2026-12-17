import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const { parse } = await import('../js/nlu.js');
const folders = await import('../js/folders.js');
const { state } = await import('../js/store.js');
const bible = await import('../js/bible.js');
const fs = await import('node:fs');

test('everyday questions reach the live data', () => {
  const cases = { 'what basketball teams are playing tonight': 'games', 'what does the weather look like tomorrow': 'weather', 'will it rain tomorrow in Austin': 'weather',
    'open foodie': 'launch_app', 'open chess coach': 'launch_app' };
  for (const [say, intent] of Object.entries(cases)) assert.equal(parse(say)?.intent, intent, say);
});

test('folders nest, match by name and keep research when dropped', () => {
  const { folder } = folders.create('Work/Freight');
  assert.equal(folders.path(folder), 'Work / Freight');
  const item = { id: 'r1', topic: 'diesel prices' };
  state.research.push(item);
  folders.move(item, folder);
  assert.equal(folders.items(folder.id).length, 1);
  folders.drop(folder);
  assert.equal(state.research.length, 1);
  assert.equal(folders.byId(item.folder).name, 'Work'); // moved up one level
});

test('every language pack has words, conversations and grammar', () => {
  for (const file of fs.readdirSync('data/lang')) {
    const c = JSON.parse(fs.readFileSync(`data/lang/${file}`, 'utf8'));
    assert.ok(c.words.length > 100 && c.conversations.length && c.grammar.length, file);
  }
});

test('bible references parse', () => {
  assert.ok(bible.parseRef('John 3:16'));
});
