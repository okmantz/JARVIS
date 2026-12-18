import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFreight } from '../js/freight.js';
import { setPlaces } from '../js/places.js';

setPlaces(readFileSync(new URL('../data/places/zips.txt', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-17T12:00:00');

// A Freight Signal stand-in that remembers what it was asked.
function rig() {
  const log = [];
  const loads = [
    { id: 'L1', title: 'Madera, CA to Reno, NV', originCity: 'Madera', originState: 'CA', destCity: 'Reno', destState: 'NV', pickup: '12/18/2026', postings: 9, targetRate: '', posted: false, broker: '', rows: [] },
    { id: 'L2', title: 'Dallas, TX to Tulsa, OK', originCity: 'Dallas', originState: 'TX', destCity: 'Tulsa', destState: 'OK', pickup: '12/18/2026', postings: 9, targetRate: '', posted: false, broker: 'Paul Dotolo', rows: [] },
  ];
  const file = { ok: true, filename: 'dat.csv', content: 'Origin City*,Origin State*,Destination City*,Destination State*\nA,TX,B,CA', count: 1, withRate: 0, ids: ['p'], problems: [] };
  const fs = { call: async (op, args) => {
    log.push([op, args]);
    if (op === 'read') return { quick: false, warnings: [], loads: [{ fields: { originCity: 'Aiken', originState: 'SC', destCity: 'Fletcher', destState: 'OK', pickupEarliest: '12/17/2026 08:00', weight: '38000' }, missing: [] }] };
    if (op === 'add') { const l = { id: 'L3', title: 'Aiken, SC to Fletcher, OK', originCity: 'Aiken', originState: 'SC', destCity: 'Fletcher', destState: 'OK', pickup: '12/17/2026', postings: 9, targetRate: '', posted: false, broker: args.broker || '', rows: [] }; loads.push(l); return { ok: true, load: l, matrix: 9 }; }
    if (op === 'export') return file;
    if (op === 'find') return { loads: [] };
    if (op === 'board') return { loads, brokers: ['Connor Maly', 'Paul Dotolo'], stats: { today: 0, week: 0, floor: 50 } };
    if (op === 'click') return { ok: true, clicked: args.text, items: args.text === 'find trucks' ? ['Call list', 'Open map: lane, pickup, drop and route'] : [] };
    return { ok: true, title: 'x', load: loads[0], set: args.labels, missing: [] };
  } };
  const hands = { available: () => false, call: async () => ({}) };
  const freight = createFreight({ fs, hands, clipboard: null, now: () => NOW, settings: { get: () => ({}), set() {} }, download() {} });
  const say = async t => (await freight.handle(t, { named: true }))?.say ?? null;
  return { say, log, ops: () => log.map(x => x[0]), call: op => log.filter(x => x[0] === op).map(x => x[1]) };
}

test('"post aiken sc to fletcher ok" is added at once, then "assign it to connor maly\'s board" moves it', async () => {
  const r = rig();
  assert.match(await r.say('post aiken sc to fletcher ok'), /Added Aiken, SC to Fletcher, OK.*9 postings/);
  assert.deepEqual(r.call('typeLoad')[0].text.slice(0, 20), 'Aiken SC to Fletcher');
  assert.match(await r.say("assign it to connor maly's board"), /broker Connor Maly/);
  assert.equal(r.call('update').at(-1).broker, 'Connor Maly');
  assert.equal(r.call('update').at(-1).id, 'L3');
});

test('a lane, a rate and a board in one sentence', async () => {
  const r = rig();
  assert.match(await r.say("post aiken sc to fletcher ok for 900 for connor molly's board"), /Added .*Connor Maly.*at \$900/);
  assert.equal(r.call('add')[0].broker, 'Connor Maly'); assert.equal(r.call('add')[0].rate, 900);
});

test('"post AC and CA for 900 for Kelly Nevada" prices those two postings of the California Nevada load', async () => {
  const r = rig();
  const said = await r.say('post AC and ca for 900 for Kelly Nevada');   assert.match(said, /Set \$900 on A-C and C-A for Madera, CA to Reno, NV/);
  const a = r.call('rates')[0];
  assert.deepEqual([a.id, a.labels, a.rate], ['L1', ['A-C', 'C-A'], 900]);
  assert.match(await r.say('set the third and the seventh to 950 for california nevada'), /\$950 on A-C and C-A/);
});

test('clicking Find trucks and a menu item on one load, said in one go', async () => {
  const r = rig();
  assert.match(await r.say('click on find trucks and open map for California Nevada'), /Clicked find trucks, then open map/);
  const clicks = r.call('click');
  assert.deepEqual(clicks.map(c => [c.text, c.id]), [['find trucks', 'L1'], ['open map', 'L1']]);
  assert.match(await r.say('click on find trucks'), /Call list, Open map/);
});

test('jump to a page', async () => {
  const r = rig();
  assert.match(await r.say('jump to the carrier database'), /up on Freight Signal/);
  assert.deepEqual(r.call('show')[0], { page: 'carriers' });
});
