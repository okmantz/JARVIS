import test from 'node:test';
import assert from 'node:assert/strict';
import { postingSelector, pageFor, assignTo, matchBroker, clickPlan, choosePlan } from '../js/freightlang.js';
import { interpret, fixPlaceWords, findLoads } from '../js/freightcmd.js';

test('postings picked by letters, numbers, rows, corners', () => {
  const L = t => postingSelector(t)?.labels;
  assert.deepEqual(L('post AC and ca for 900'), ['A-C', 'C-A']);
  assert.deepEqual(L('the third and the seventh of CA-NV'), ['A-C', 'C-A']);
  assert.deepEqual(L('postings 3 and 7'), ['A-C', 'C-A']);
  assert.deepEqual(L('a to c and c to a'), ['A-C', 'C-A']);
  assert.deepEqual(L('the corners'), ['A-A', 'A-C', 'C-A', 'C-C']);
  assert.deepEqual(L('the top row'), ['A-A', 'A-B', 'A-C']);
  assert.deepEqual(L('first three postings'), ['A-A', 'A-B', 'A-C']);
  assert.equal(L('change the weight to 42000'), undefined);
});

test('"post A-C and C-A for 900 for Kelly Nevada" is a rate on two postings, not a new load', () => {
  const c = interpret('post AC and ca for 900 for Kelly Nevada', { inFreight: true });
  assert.equal(c.op, 'rates'); assert.deepEqual(c.labels, ['A-C', 'C-A']); assert.equal(c.value, 900);
  assert.equal(interpret('post aiken sc to fletcher ok'), null, 'a typed lane is not a rate command');
});

test('many ways to go to a page', () => {
  for (const t of ['jump to the carrier database', 'move to the carrier database', 'show the carrier database in freight signal', 'pull up the carrier database', 'click on the carrier database', 'take me to the carrier database', 'bring up the carrier list'])
    assert.equal(pageFor(t)?.page, 'carriers', t);
  assert.equal(pageFor('go back to the load board')?.page, 'board');
  assert.equal(pageFor('go to team'), null, 'a word that means other things needs Freight Signal named');
  assert.equal(pageFor('go to team in freight signal')?.page, 'team');
  assert.equal(pageFor('what is the weather'), null);
  assert.equal(interpret('jump to the carrier database').page, 'carriers');
});

test('whose board', () => {
  assert.equal(assignTo("assign it to connor maly's board").broker, 'connor maly');
  assert.equal(assignTo('a sign it to Connor Molly').broker, 'connor molly');
  assert.equal(assignTo('assign pickup to tomorrow'), null);
  assert.equal(interpret('add milk to my list'), null);
  const B = ['Connor Maly', 'James Poll', 'Paul Dotolo'];
  assert.equal(matchBroker('connor molly', B).broker, 'Connor Maly');
  assert.equal(matchBroker('paulo', B).broker, 'Paul Dotolo');
  assert.equal(matchBroker('zebra', B), null);
});

test('clicks, compound clicks and dropdown choices', () => {
  const c = clickPlan('click on find trucks and open map for California Nevada');
  assert.deepEqual(c.alt.steps, ['find trucks', 'open map']); assert.equal(c.alt.about, 'California Nevada');
  assert.deepEqual(clickPlan('click find trucks').steps, ['find trucks']);
  assert.equal(choosePlan('choose reefer in the equipment dropdown').value, 'reefer');
  assert.equal(interpret('what can I click on find trucks', { inFreight: true }).op, 'controls');
});

test('speech that hears California as Kelly or County', () => {
  assert.equal(fixPlaceWords('Kelly Nevada'), 'california Nevada');
  assert.equal(fixPlaceWords('county nevada'), 'california nevada');
  const board = { loads: [{ id: 1, originCity: 'Madera', originState: 'CA', destCity: 'Reno', destState: 'NV', rows: [] }, { id: 2, originCity: 'Dallas', originState: 'TX', destCity: 'Reno', destState: 'NV', rows: [] }], brokers: [] };
  assert.deepEqual(findLoads('Kelly Nevada', board).loads.map(l => l.id), [1]);
});
