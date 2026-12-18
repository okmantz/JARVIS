import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setPlaces, resolve, answer, zipInfo } from '../js/places.js';
import { similarity } from '../js/phonetic.js';

setPlaces(readFileSync(new URL('../data/places/zips.txt', import.meta.url), 'utf8'));

test('remote and misheard places resolve to the right city and state', () => {
  const r = t => { const x = resolve(t); return x && `${x.city}, ${x.st}`; };
  assert.equal(r('aiken sc'), 'Aiken, SC');
  assert.equal(r('aikin south carolina'), 'Aiken, SC');
  assert.equal(r('fletcher okay'), 'Fletcher, OK');
  assert.equal(r('pahrump nevada'), 'Pahrump, NV');
  assert.match(r('st louis mo'), /^(?:Saint|St\.?) Louis, MO$/);
});

test('zip codes and distances come from the zip map', () => {
  assert.match(zipInfo('29803')?.city || '', /Aiken/i);
  assert.match(answer('how far is aiken sc to fletcher ok')?.say || '', /road miles/);
});

test('words that sound alike score high, different words low', () => {
  assert.ok(similarity('california', 'kalifornia') > .8);
  assert.ok(similarity('reno', 'dallas') < .5);
});
