import test from 'node:test';
import assert from 'node:assert/strict';
import { learnFrom, correctionOf, remember } from '../js/speechlearn.js';
import { correct } from '../js/listen.js';

test('what was heard vs what was meant becomes a word fix', () => {
  assert.deepEqual(learnFrom('post ac and ca for 900 for kelly nevada', 'post ac and ca for 900 for california nevada'), [{ wrong: 'kelly', right: 'california' }]);
  assert.deepEqual(learnFrom('jump to the carrier data base', 'jump to the carrier database'), [{ wrong: 'data base', right: 'database' }]);
  assert.deepEqual(learnFrom('open the cover desk', 'open the cover desk'), []);
  assert.deepEqual(learnFrom('post madera ca to reno nv', 'cancel everything now'), [], 'unrelated words are not learned');
});

test('a spoken correction is understood, and the fix is applied next time', () => {
  assert.equal(correctionOf('no, I said post madera ca to reno nv'), 'post madera ca to reno nv');
  assert.equal(correctionOf('post madera ca'), null);
  const fixes = {};
  remember(fixes, learnFrom('assign it to connor molly', 'assign it to connor maly'));
  assert.equal(correct('assign it to connor molly', { fixes }), 'assign it to connor maly');
});
