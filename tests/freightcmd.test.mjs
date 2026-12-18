import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpret, findLoads, takeTime, tidySpeech } from '../js/freightcmd.js';
import { createFreight } from '../js/freight.js';

const NOW = new Date(2026, 11, 17, 9);
const load = (id, from, to, broker = '', extra = {}) => {
  const [originCity, originState] = from.split(', '), [destCity, destState] = to.split(', ');
  return { id, title: `${from} to ${to}`, originCity, originState, destCity, destState, pickup: '12/17/2026', postings: 9, targetRate: 775, broker, rows: [{ from, to }], ...extra };
};
const BOARD = {
  loads: [load('A', 'Madera, CA', 'Reno, NV', '', { rows: [{ from: 'Madera, CA', to: 'Reno, NV' }, { from: 'Fresno, CA', to: 'Sparks, NV' }] }),
    load('B', 'Dallas, TX', 'Fresno, CA', 'Paul Dotolo'), load('C', 'Aiken, SC', 'Fletcher, OK', 'James Poll')],
  brokers: ['Connor Maly', 'James Poll', 'Paul Dotolo', 'Ronald Boggs'], stats: { today: 2, week: 11, floor: 50 },
};
const ids = (phrase, last) => findLoads(phrase, BOARD, last).loads.map(l => l.id);

test('a load is found by the way you say it', () => {
  assert.deepEqual(ids('the California Nevada posting'), ['A']);
  assert.deepEqual(ids('Fresno to Sparks'), ['A']);
  assert.deepEqual(ids('the Reno load'), ['A']);
  assert.deepEqual(ids('Texas to California'), ['B']);
  assert.deepEqual(ids("Paul Dotolo's board"), ['B']);
  assert.deepEqual(ids("paul's"), ['B']);
  assert.deepEqual(ids('this load', 'C'), ['C']);
  assert.deepEqual(ids('all postings'), ['A', 'B', 'C']);
  assert.equal(findLoads('Nevada to California', BOARD).how, 'none');
  assert.equal(findLoads('the Boise load', BOARD, 'A').how, 'unknown', 'a place it does not know never falls back to the last load');
});

test('speech mishearings and times', () => {
  assert.equal(tidySpeech('delete the California Nevada post it'), 'delete the California Nevada posting');
  assert.equal(takeTime('to 8 to 5 pm', true)[0], '08:00 - 17:00');
  assert.equal(takeTime('at 7:30am')[0], '07:30');
});

test('what was asked', () => {
  const op = t => interpret(t, { hasLast: true, now: NOW });
  assert.deepEqual([op('change the California Nevada rate from $800 to 900').field, op('change the California Nevada rate from $800 to 900').value], ['rate', 900]);
  assert.equal(op('raise the rate on this load by 50').step, 50);
  assert.equal(op('drop it by $25 on the rate').step, -25);
  assert.equal(op('change the weight to 42k').value, 42000);
  const p = op('move pickup on Texas to California to tomorrow at 8am');
  assert.deepEqual([p.field, p.date, p.time], ['pickup', '12/18/2026', '08:00']);
  assert.equal(op('make this load a reefer').value, 'R');
  assert.equal(op('start car outreach on this load').op, 'outreach');
  assert.equal(op("download csv for Paul Dotolo's board").op, 'csv');
  assert.equal(op('shuffle postings').op, 'reshuffle');
  assert.equal(op('start auto rescue up to 900').maxRate, 900);
  assert.equal(op('find carriers in that area').op, 'carriers');
  assert.equal(op('mark this load as covered at 750').rate, 750);
});

test('other commands are not taken over', () => {
  for (const t of ['shuffle my playlist', 'delete my last note', 'set a timer for 5 minutes', 'change the theme to dark', 'raise the volume by 10', 'move my dentist appointment to friday',
    'open youtube', 'show my tasks', 'update my profile', 'what is the exchange rate', 'take down a note', 'cancel my 3pm reminder', 'add milk to my list', 'download my data', 'find me a restaurant near me'])
    assert.equal(interpret(t, { hasLast: true, now: NOW }), null, t);
});

function rig(extra = {}) {
  const log = [], downloads = [];
  const csv = 'Origin City*,Origin State*,Destination City*,Destination State*\nMadera,CA,Reno,NV';
  const fs = { call: async (op, args) => {
    log.push([op, args]);
    if (op === 'board') return BOARD;
    if (op === 'export') return { ok: true, filename: 'dat.csv', content: csv, count: 9, withRate: 9, ids: ['p'], problems: [] };
    if (op === 'outreach') return { ok: true, created: 4, detail: 'Ranked', to: [] };
    return { ok: true, title: 'Madera, CA to Reno, NV' };
  } };
  const freight = createFreight({ fs, hands: { available: () => false }, now: () => NOW, settings: { get: () => ({}), set: () => {} }, download: n => downloads.push(n), ...extra });
  const say = async (t, named = true) => (await freight.handle(t, { named }))?.say ?? null;
  const sent = op => log.filter(x => x[0] === op).map(x => x[1]);
  return { say, sent, downloads, freight };
}

test('the two commands that failed now work', async () => {
  const r = rig();
  assert.match(await r.say('change the California Nevada rate from $800 to 900'), /rate \$900.*upload/);
  assert.deepEqual(r.sent('update')[0], { id: 'A', rate: 900 });
  assert.match(await r.say('delete the California Nevada post it'), /Deleted.*undo/);
  assert.deepEqual(r.sent('delete')[0].id, 'A');
  assert.match(await r.say('undo'), /Undone/);
});

test('boards, batches and follow-ups', async () => {
  const r = rig();
  assert.match(await r.say("download csv for Paul Dotolo's board"), /Downloaded/);
  assert.deepEqual(r.sent('export')[0], { broker: 'Paul Dotolo' });
  await r.say('download csv for all postings');
  assert.deepEqual(r.sent('export')[1], {});
  assert.match(await r.say('start carrier outreach on the Texas load'), /4 outreach drafts/);
  await r.say('mark this load as covered');
  assert.equal(r.sent('cover')[0].id, 'B');
  assert.match(await r.say('delete all postings'), /Delete 3 loads/);
  assert.equal(r.sent('delete').length, 0, 'nothing goes until you say so');
  await r.say('delete them');
  assert.equal(r.sent('delete').length, 3);
});

test('an unnamed voice cannot cover or delete on its own', async () => {
  const r = rig();
  await r.say('delete the Reno load', false);
  await r.say('mark the Reno load covered', false);
  assert.equal(r.sent('delete').length + r.sent('cover').length, 0);
});

test('a load copied from Load Manager is picked up', async () => {
  const text = 'Pickup: Dallas, TX 75201\nPickup Date/Time: 12/17/2026 08:00\nDelivery: Fresno, CA 93721\nWeight: 38,000 lbs\nTrailer Type: Van';
  const log = [];
  const freight = createFreight({ clipboard: async () => text, hands: { available: () => false }, now: () => NOW, settings: { get: () => ({}), set: () => {} }, download: () => {},
    fs: { call: async op => { log.push(op); return op === 'read' ? { loads: [{ fields: { originCity: 'Dallas', originState: 'TX', destCity: 'Fresno', destState: 'CA', pickupEarliest: '12/17/2026', weight: '38000' }, missing: [] }] } : { loads: [] }; } } });
  assert.match((await freight.handle('post Texas to California today')).say, /38,000.*What should I post/);
  assert.match((await freight.handle('post the load I copied')).say, /What should I post/);
});

test('delete all asks even with one load, and undo belongs to the last thing you did', async () => {
  const r = rig();
  await r.say('delete the Reno load');
  assert.match(await r.say('undo'), /Undone/);
  await r.say('delete the Reno load');
  assert.equal(await r.say('what time is it'), null);
  assert.equal(await r.say('undo'), null);
  assert.match(await r.say("delete everything on James Poll's board"), /Delete 1 load .*“delete them”/);
});

test('Freight Signal fields work with no load named and no earlier load', () => {
  let c = interpret('change the target rate to 800');
  assert.equal(c.op, 'update'); assert.equal(c.field, 'rate'); assert.equal(c.value, 800);
  c = interpret('change the equipment to a sprinter van');
  assert.equal(c.field, 'equip'); assert.equal(c.value, 'SV'); assert.equal(c.about.trim().replace(/\s+/g, ' '), 'the');
});

test('rates on named postings: A-C and C-A', () => {
  const c = interpret('add $2600 rate to A-C and C-A of madera ca to reno nv');
  assert.equal(c.op, 'rates'); assert.deepEqual(c.labels, ['A-C', 'C-A']); assert.equal(c.value, 2600); assert.equal(c.about, 'madera ca to reno nv');
  assert.equal(interpret('put 2500 rate on posting see a of madera to reno').labels.join(), 'C-A');
  const x = interpret('clear the rate on posting b c of madera to reno');
  assert.equal(x.clear, true); assert.deepEqual(x.labels, ['B-C']);
});

test('screen commands only mean Freight Signal when you say so or are already there', () => {
  assert.equal(interpret('scroll down'), null);
  assert.equal(interpret('scroll down', { inFreight: true }).op, 'scroll');
  assert.equal(interpret('switch to dark mode in freight signal').look.mode, 'dark');
  assert.equal(interpret('change the theme to dark'), null);
  assert.equal(interpret('sort by pickup date on freight signal').view.sortBy, 'pickup');
  assert.equal(interpret('download paul dotolo\'s board').broker, 'paul dotolo');
});
