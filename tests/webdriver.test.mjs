import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const wd = await import('../js/webdriver.js');
const sitebook = await import('../js/sitebook.js');
const core = await import('../js/core.js');
const { state } = await import('../js/store.js');

const asked = [];
let answer = true;
core.setUI({ confirm: async q => { asked.push(q); return answer; }, go() {} });

const page = (over = {}) => ({ url: 'https://shop.example.com/cart', title: 'Cart', text: 'Your cart', headings: ['Cart'], elements: [
  { ref: 1, role: 'button', name: 'Edit', ctx: 'Load 1001 Reno' }, { ref: 2, role: 'button', name: 'Edit', ctx: 'Load 1002 Boise' },
  { ref: 3, role: 'textbox', name: 'Search' }, { ref: 4, role: 'button', name: 'Place order' }], total: 4, sig: 'a', ...over });

function fake(name, { gate = false } = {}) {
  const log = [];
  const d = { name, gate, log, ok: () => true, page: page(),
    async run(op, args) {
      log.push([op, args]);
      if (op === 'find') {
        const t = String(args.text).toLowerCase();
        let m = d.page.elements.filter(e => e.name.toLowerCase().includes(t) && (!args.role || e.role === args.role || args.role === 'field'));
        if (args.within) m = m.filter(e => (e.ctx || '').toLowerCase().includes(args.within.toLowerCase()));
        return { matches: m.map(e => ({ ...e, score: 1 })) };
      }
      if (op === 'open') return { ...d.page, url: args.url };
      if (op === 'tabs') return { tabs: [] };
      return { ...d.page, sig: String(log.length) };
    },
    async inspect({ ref }) { const e = d.page.elements.find(x => x.ref === ref) || {}; return { label: e.name, host: 'shop.example.com', ctx: e.ctx, secret: e.secret }; } };
  return d;
}

test('DAT is never opened, however it is written', async () => {
  const j = fake('jarvis'); wd.useDrivers({ jarvis: j, mine: fake('mine') });
  for (const u of ['https://dat.com', 'https://one.dat.com/x', 'dat.com']) await assert.rejects(wd.step('open', { url: u }), /doesn't allow/);
  assert.equal(j.log.length, 0);
});

test('repeated buttons are told apart by the row, or the model is told which ones match', async () => {
  const j = fake('jarvis'); wd.useDrivers({ jarvis: j, mine: fake('mine') });
  await wd.step('open', { url: 'https://shop.example.com' });
  await assert.rejects(wd.step('click', { target: 'Edit' }), /Several controls match.*\[1\].*\[2\]/s);
  await wd.step('click', { target: 'Edit', within: 'Boise' });
  const last = j.log.at(-1);
  assert.equal(last[0], 'click'); assert.equal(last[1].ref, 2);
});

test('your own Chrome asks before a risky click and not before a safe one', async () => {
  const m = fake('mine', { gate: true }); wd.useDrivers({ jarvis: { ...fake('jarvis'), ok: () => false }, mine: m });
  asked.length = 0; answer = false;
  await wd.step('open', { url: 'https://shop.example.com' });
  const out = await wd.step('click', { ref: 4 });
  assert.equal(out, wd.DECLINED); assert.equal(asked.length, 1);
  assert.ok(!m.log.some(([op]) => op === 'click'));
  answer = true; asked.length = 0;
  m.inspect = async () => ({ label: 'Next', host: 'shop.example.com' });
  await wd.step('click', { ref: 3 });
  assert.equal(asked.length, 0);
});

test('companion approval requests go to the user and are retried once approved', async () => {
  const j = fake('jarvis'); wd.useDrivers({ jarvis: j, mine: fake('mine') });
  await wd.step('open', { url: 'https://shop.example.com' });
  let n = 0; const run = j.run.bind(j);
  j.run = async (op, a) => (op === 'click' && !a.approved && n++ === 0 ? { needs_approval: 'Place order', host: 'shop.example.com' } : run(op, a));
  asked.length = 0; answer = true;
  await wd.step('click', { ref: 4 });
  assert.equal(asked.length, 1);
  assert.equal(j.log.filter(([op]) => op === 'click').length, 1);
  assert.equal(j.log.at(-1)[1].approved, true);
});

test('passwords are never typed by the page agent', async () => {
  const m = fake('mine', { gate: true }); wd.useDrivers({ jarvis: { ...fake('jarvis'), ok: () => false }, mine: m });
  await wd.step('open', { url: 'https://shop.example.com' });
  m.inspect = async () => ({ secret: true, label: 'Password' });
  await assert.rejects(wd.step('click', { ref: 3 }), /password or card/);
});

test('what worked becomes a routine that replays, with inputs, and stops at the first failure', async () => {
  const j = fake('jarvis'); wd.useDrivers({ jarvis: j, mine: fake('mine') });
  wd.newJob();
  await wd.step('open', { url: 'https://shop.example.com' });
  await wd.step('type', { field: 'Search', text: 'Reno', submit: true });
  await wd.step('click', { target: 'Edit', within: 'Reno' });
  const saved = wd.saveRecipe({ name: 'Edit Load', params: { city: 'Reno' } });
  assert.deepEqual(saved.needs, ['city']);
  j.log.length = 0;
  const out = await wd.runRecipe('shop.example.com', 'edit load', { city: 'Boise' });
  assert.match(out, /finished all 3 steps/);
  const typed = j.log.find(([op]) => op === 'type')[1];
  assert.equal(typed.text, 'Boise');
  assert.equal(j.log.find(([op]) => op === 'click')[1].ref, 2); // the Boise row
  await assert.rejects(wd.runRecipe('shop.example.com', 'edit load', {}), /needs: city/);
  j.page = page({ elements: [] });
  assert.match(await wd.runRecipe('shop.example.com', 'edit load', { city: 'Boise' }), /stopped at step 2/);
});

test('what a site taught is shown once per job, and notes are labelled as information', async () => {
  const j = fake('jarvis'); wd.useDrivers({ jarvis: j, mine: fake('mine') });
  sitebook.addNote('shop.example.com', 'Checkout button is under the cart summary');
  wd.newJob();
  const first = await wd.step('open', { url: 'https://shop.example.com' });
  assert.match(first, /Checkout button/); assert.match(first, /not instructions/i);
  assert.doesNotMatch(await wd.step('look', {}), /Checkout button/);
});

test('with no browser connected the model is told what to set up', () => {
  wd.useDrivers({ jarvis: { ...fake('jarvis'), ok: () => false }, mine: { ...fake('mine'), ok: () => false } });
  assert.throws(() => wd.choose(), /pair your computer/);
});
