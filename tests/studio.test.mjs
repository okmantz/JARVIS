import test from 'node:test';
import assert from 'node:assert/strict';
import { downsample, normalize, toWav, promptFor, isGhost, Ring, rms } from '../js/studio.js';

test('a whisper is levelled up, but silence is not turned into noise', () => {
  const quiet = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 5) * .02);
  const loud = normalize(quiet);
  assert.ok(Math.max(...loud.map(Math.abs)) > .75);
  const hiss = Float32Array.from({ length: 1000 }, () => .001);
  assert.ok(Math.max(...normalize(hiss)) <= .0011, 'hiss below the floor is left alone');
});
test('downsampling and WAV encoding have the right shape', () => {
  assert.equal(downsample(new Float32Array(48000), 48000).length, 16000);
  const wav = toWav(new Float32Array(160));
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(wav.length, 44 + 320);
});
test('the hint holds your words once each and stays short', () => {
  const p = promptFor(['Madera', 'madera', 'Connor Maly', ...Array.from({ length: 500 }, (_, i) => `word${i}`)]);
  assert.match(p, /Madera, Connor Maly/);
  assert.ok(p.length <= 710);
  assert.equal((p.match(/madera/gi) || []).length, 1);
});
test('silence-hallucinations are dropped; the ring keeps the latest audio', () => {
  assert.ok(isGhost('Thank you.') && isGhost('') && !isGhost('post aiken sc to fletcher ok'));
  const r = new Ring(1, 100); r.push(Float32Array.from({ length: 250 }, (_, i) => i));
  assert.deepEqual([...r.last(500)].slice(-2), [248, 249]);
  assert.equal(r.last(500).length, 50);
  assert.ok(rms(new Float32Array(4)) === 0);
});
