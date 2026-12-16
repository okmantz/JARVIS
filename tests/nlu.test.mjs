import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, split, parseWhen, parseDuration, calculate, convert } from '../js/nlu.js';

const now = new Date(2026, 11, 16, 15, 0); // Wed 16 Dec 2026, 3pm
const is = (text, intent, args = {}) => {
  const p = parse(text, now);
  assert.equal(p?.intent, intent, `${text} -> ${p?.intent}`);
  for (const [k, v] of Object.entries(args)) assert.deepEqual(p.args[k], v, `${text}: ${k}`);
};

test('commands', () => {
  is('Jarvis, do research on heat pumps', 'research', { topic: 'heat pumps' });
  is('can you research on AI agents please', 'research');
  is('find me articles about freight', 'research', { topic: 'freight' });
  is('open gmail', 'open');
  is('open the tasks page', 'navigate', { view: 'tasks' });
  is('search youtube for welding', 'search', { engine: 'youtube', query: 'welding' });
  is('google best boots', 'search', { engine: 'google', query: 'best boots' });
  is('play lo-fi on spotify', 'play', { engine: 'spotify' });
  is('add milk and eggs to my shopping list', 'task_add', { titles: ['milk', 'eggs'] });
  is('mark milk as done', 'task_done', { query: 'milk' });
  is('show my tasks', 'tasks_show');
  is('create a table called Leads with columns name, phone, and status', 'table_create', { name: 'Leads', columns: ['name', 'phone', 'status'] });
  is('add row to Leads: Ana, 555-0100, warm', 'row_add', { table: 'Leads', values: ['Ana', '555-0100', 'warm'] });
  is('write a proposal for the Q1 rollout', 'doc_create', { kind: 'proposal', topic: 'the Q1 rollout' });
  is('create a document about solar panels', 'doc_create', { topic: 'solar panels' });
  is('take a note that the door sticks', 'note', { text: 'the door sticks' });
  is('remember that my code is in the blue folder', 'remember');
  is('what do you remember about my code', 'recall');
  is("what's the weather in Austin, Texas", 'weather', { city: 'Austin, Texas' });
  is('set a 10 minute timer', 'timer', { ms: 600000 });
  is('set a timer for five minutes', 'timer', { ms: 300000 });
  is('good morning', 'briefing');
  is('what time is it', 'time');
  is('lock my computer', 'remote', { command: 'lock' });
  is('on my computer, open spotify', 'remote', { command: 'open spotify' });
  is('when I say movie time, open netflix', 'routine_add', { phrase: 'movie time', commands: 'open netflix' });
  is('what is 18% of 2450', 'calc', { value: 441 });
  is('convert 70 f to c', 'convert');
  is('email sam@example.com about lunch saying see you', 'email', { to: 'sam@example.com', subject: 'lunch', body: 'see you' });
  is('call 555-010-2000', 'call');
});

test('scheduling', () => {
  const r = parse('remind me to call Sam tomorrow at 3pm', now);
  assert.equal(r.args.title, 'call Sam');
  assert.deepEqual(new Date(r.args.at), new Date(2026, 11, 17, 15, 0));
  const e = parse('schedule lunch with Ana Friday at noon', now);
  assert.equal(e.args.title, 'Lunch with Ana');
  assert.deepEqual(new Date(e.args.at), new Date(2026, 11, 18, 12, 0));
  assert.equal(parse('add dentist to my calendar on December 22 at 9:30am', now).args.title, 'Dentist');
  assert.equal(parse('remind me in 20 minutes to stretch', now).args.at, now.getTime() + 12e5);
  assert.equal(parse('remind me to water plants', now).args.at, null);
  assert.equal(parseWhen('at 5', now).date.getHours(), 17);
  assert.equal(parseWhen('at 9am', now).date.getDate(), 17);
  assert.equal(parseWhen('January 3', now).date.getFullYear(), 2027);
});

test('splitting keeps free text whole', () => {
  assert.equal(split('open gmail and then open calendar').length, 2);
  assert.equal(split('research cats and dogs').length, 1);
  assert.equal(split('add milk and eggs to my list').length, 1);
  assert.equal(split('note buy paint and open the windows').length, 1);
  assert.equal(split('when I say go, open gmail and then open github').length, 1);
});

test('maths is safe', () => {
  assert.equal(calculate('2 + 3 * 4'), 14);
  assert.equal(calculate('square root of 81'), 9);
  assert.equal(calculate('1,200 times 3'), 3600);
  assert.equal(calculate('alert(1)'), null);
  assert.equal(calculate('1/0'), null);
  assert.equal(Math.round(convert(212, 'f', 'celsius')), 100);
  assert.equal(convert(1, 'mile', 'kg'), null);
  assert.equal(parseDuration('1 hour 30 minutes'), 54e5);
});

test('unknown input is not guessed', () => assert.equal(parse('why is the sky blue', now), null));

test('extended skills', () => {
  is('remind me every weekday at 9am to check email', 'remind', { repeat: 'weekday' });
  is('log habit reading', 'habit_log');
  is('spent 12.50 on lunch', 'expense_add');
  is('plan my day', 'plan_day');
  is('100 usd to eur', 'currency');
  is('check my email', 'gmail_check');
  is('search my drive for budget', 'drive_search');
  is('search notion for roadmap', 'notion_search');
  is('create a canva presentation', 'canva_create');
  is('trigger new lead with Ana', 'webhook');
  is('float', 'widget');
  is('undo', 'undo');
});
