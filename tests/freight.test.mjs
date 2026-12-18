import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFreight, lanesIn } from '../js/freight.js';
import { parseLane, parseNumber, parsePlace, extractLoads } from '../js/freighttext.js';

const NOW = new Date(2026, 11, 17, 9);
const PAGE = `TQL Load Board
1 pick - 1 drop
Pickup:
Dallas, TX 75201
Pickup Date/Time:
12/17/2026 08:00 - 12:00
Delivery:
Fresno, CA 93721
Weight:
38,000 lbs
Trailer Type:
Van
Book it`;

test('lanes, rates, weights and dates', () => {
  let p = parseLane('Texas to California today', NOW);
  assert.equal(p.from.state, 'TX'); assert.equal(p.to.state, 'CA'); assert.equal(p.date, '12/17/2026');
  p = parseLane('Dallas TX to Fresno, California at $2,400 weight 42k tomorrow', NOW);
  assert.deepEqual([p.from.city, p.to.city, p.rate, p.weight, p.date], ['Dallas', 'Fresno', 2400, 42000, '12/18/2026']);
  assert.equal(parsePlace('west virginia').state, 'WV');
  assert.equal(parsePlace('aiken sc').city, 'Aiken');
  assert.equal(parsePlace('the moon'), null);
  assert.equal(parseNumber('twenty four hundred'), 2400);
  assert.equal(parseNumber('two thousand four hundred'), 2400);
  assert.equal(parseNumber('banana'), null);
});

test('load details are cut out of a page, with labels and values on separate lines', () => {
  const [block] = extractLoads(PAGE);
  assert.match(block, /^1 pick - 1 drop\nPickup: Dallas, TX 75201/);
  assert.match(block, /Trailer Type: Van$/);
  assert.equal(extractLoads(`${PAGE}\n${PAGE}`).length, 2);
});

function rig({ rows = 1, onBoard = true, clipboard = null, settings = { boardUrl: 'https://board.example/loads' } } = {}) {
  const log = [];
  const load = { id: 'L1', title: 'Dallas, TX to Fresno, CA', originCity: 'Dallas', originState: 'TX', destCity: 'Fresno', destState: 'CA', pickup: '12/17/2026', postings: 9, targetRate: '', posted: false };
  const file = { ok: true, filename: 'dat.csv', content: 'Origin City*,Origin State*,Destination City*,Destination State*\nDallas,TX,Fresno,CA\nPlano,TX,Selma,CA', count: 2, withRate: 2, ids: ['p1', 'p2'], problems: [] };
  const fs = { call: async (op, args) => {
    log.push([op, args]);
    if (op === 'read') return { quick: false, warnings: [], loads: [{ fields: { originCity: 'Dallas', originState: 'TX', destCity: 'Fresno', destState: 'CA', pickupEarliest: '12/17/2026 08:00', weight: '38000' }, missing: [] }] };
    if (op === 'add') return { ok: true, load, matrix: 9 };
    if (op === 'export') return file;
    if (op === 'find') return { loads: onBoard ? [load] : [] };
    if (op === 'board') return { loads: [load], brokers: [], stats: { today: 0, week: 0, floor: 50 } };
    return { ok: true, title: load.title };
  } };
  const hands = { available: () => true, call: async (op, args) => {
    log.push([`hands.${op}`, args]);
    if (op === 'rows') return { id: 7, rows: Array.from({ length: rows }, (_, i) => ({ key: `k${i}`, text: `row ${i}` })) };
    if (op === 'open_row' || op === 'page') return { url: 'https://board.example/loads?x=1', text: PAGE, selection: '' };
    if (op === 'tick') return { count: args.keys.length };
    if (op === 'click') return { label: args.text };
    return { id: 9 };
  } };
  const saved = { ...settings }, downloads = [];
  const freight = createFreight({ fs, hands, clipboard: clipboard && (async () => clipboard), now: () => NOW, settings: { get: () => saved, set: p => Object.assign(saved, p) }, download: n => downloads.push(n) });
  const say = async (t, named = true) => (await freight.handle(t, { named }))?.say ?? null;
  return { freight, say, log, saved, downloads, ops: () => log.map(x => x[0]) };
}

test('post a lane: find it, ask weight and rate, confirm, upload, mark posted', async () => {
  const r = rig();
  assert.match(await r.say('Jarvis, post Texas to California today.'), /weight is 38,000.*What should I post/);
  assert.equal(r.freight.expects('42,000'), true);
  assert.equal(r.freight.expects('what time is it'), false);
  assert.match(await r.say('42000', false), /What rate/);
  assert.match(await r.say('twenty four hundred', false), /42,000 pounds, \$2,400. Say “post it”/);
  assert.equal(await r.say('yeah', false), null, 'a stray “yeah” from a phone call posts nothing');
  assert.ok(!r.ops().includes('add'));
  assert.match(await r.say('post it', false), /9 postings/);
  assert.deepEqual(r.log.find(x => x[0] === 'add')[1].rate, 2400);
  assert.equal(r.log.find(x => x[0] === 'add')[1].weight, 42000);
  assert.match(await r.say('upload it to DAT'), /downloaded dat\.csv.*opened DAT/);
  assert.deepEqual(r.downloads, ['dat.csv']);
  assert.ok(r.ops().every(o => !['hands.attach', 'hands.click'].includes(o)), 'nothing is done inside DAT');
  assert.match(await r.say('it’s up'.replace('’', "'")), /Marked as posted/);
  assert.equal(r.ops().at(-1), 'posted');
});

test('several matching loads are offered by number; rate and weight given up front are kept', async () => {
  const r = rig({ rows: 2 });
  assert.match(await r.say('post Texas to California today at 2400 weight 40000'), /Which one/);
  assert.match(await r.say('the second one'), /40,000 pounds, \$2,400/);
  assert.equal(r.log.find(x => x[0] === 'hands.open_row')[1].key, 'k1');
});

test('without a saved board it asks for the details, and pasted details carry on', async () => {
  const r = rig({ settings: {}, onBoard: false });
  assert.match(await r.say('post Texas to California'), /grab this load/);
  assert.match(await r.say('this is my load board'), /Saved https:\/\/board\.example/);
  assert.equal(r.saved.boardUrl, 'https://board.example/loads');
  assert.match(await r.say(extractLoads(PAGE)[0]), /What should I post/);
  assert.match(await r.say('cancel'), /Cancelled/);
});

test('taking down: covered, then a DAT checklist; an unnamed delete needs an exact yes', async () => {
  const r = rig();
  assert.match(await r.say('take down Texas to California'), /covered, or should I delete/);
  assert.match(await r.say('covered at 2200'), /Marked .* covered at \$2,200/);
  assert.match(await r.say('take it off DAT'), /Delete these 2 postings/);
  assert.ok(r.ops().every(o => !['hands.rows', 'hands.tick', 'hands.click'].includes(o)), 'DAT is never read or clicked');
  assert.match(await r.say('it\'s off'), /fully taken down/);
  assert.match(await r.say('delete Texas to California', false), /Say “delete it”/);
  assert.equal(await r.say('sure', false), null);
  assert.ok(!r.ops().includes('delete'));
  assert.match(await r.say('delete it', false), /Deleted/);
});

test('csv commands, and ordinary commands are left alone', async () => {
  const r = rig();
  assert.match(await r.say('download the csvs'), /Downloaded dat\.csv/);
  assert.deepEqual(r.downloads, ['dat.csv']);
  assert.match(await r.say('set the rate on Texas to California to 2600'), /\$2,600/);
  r.freight.reset();
  for (const t of ['what time is it', 'remind me to call Bob at 3', 'delete my last note', 'post a photo to instagram', 'cancel my 3pm timer', 'open rhythm', 'play the next one'])
    assert.equal(await r.say(t), null, t);
});

test('DAT CSV lanes are read by header name', () => {
  assert.deepEqual(lanesIn('"Origin City*",Origin State*,Destination City*,Destination State*,Comment\nDallas,TX,Fresno,CA,"a, b"'), [[{ city: 'Dallas', state: 'TX' }, { city: 'Fresno', state: 'CA' }]]);
});

test('a typed city lane goes into Freight Signal as typed, with no extension or clipboard', async () => {
  const r = rig({ settings: {}, onBoard: false });
  const say = await r.say('Jarvis, post Madera CA to Reno NV');
  assert.match(say, /Added .*9 postings.*no rate yet/);
  assert.ok(r.ops().includes('typeLoad'));
  assert.ok(r.ops().includes('add'), 'a lane you said out loud is added without pressing anything');
  assert.deepEqual(r.log.find(x => x[0] === 'read')[1].text.slice(0, 20), 'Madera CA to Reno NV');
});

test('post a lane with a rate and a broker, all in one sentence', async () => {
  const r = rig({ settings: {}, onBoard: false });
  const board = r.log; // (the rig board has no brokers: a named one is refused politely)
  assert.match(await r.say('post madera ca to reno nv for 900 for connor maly\u2019s board'), /don.t have a board for connor maly/i);
  assert.ok(!r.ops().includes('add'));
  assert.ok(board);
});
