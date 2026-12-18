// Freight work by voice: find a load, post it, price it, take it down, move the CSV to DAT.
// Freight Signal does the freight logic and the extension works the websites; this file is the conversation.
// Nothing here is sent to an AI model.
import { parseLane, parseNumber, takeDate, extractLoads, looksLikeLoad, fmtDate } from './freighttext.js';
import { interpret, findLoads, tidySpeech, fixPlaceWords } from './freightcmd.js';
import { matchBroker } from './freightlang.js';

const LIFETIME = 10 * 60000;
const DAT_HOME = 'https://one.dat.com/';
const money = n => `$${Math.round(n).toLocaleString('en-US')}`;
const lbs = n => `${Math.round(n).toLocaleString('en-US')} pounds`;
const CANCEL = /^(?:cancel|cancel (?:that|it|the load)|never ?mind|forget it|stop)$/i;
const CONFIRM = /^(?:post it|yes,? post it|confirm|yes,? confirm|do it)$/i;          // enough on their own
const YES = /^(?:yes|yeah|yep|sure|correct|go ahead|ok|okay)$/i;                  // only with "Jarvis", a tap or typing
const KEEP = /^(?:keep(?: it)?|same|leave it|no change|that'?s fine|keep the weight)$/i;
const NO_RATE = /^(?:no rate|skip(?: it| the rate)?|none|without (?:a )?rate|no)$/i;
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const choiceOf = t => {
  const m = t.toLowerCase().match(/^(?:the )?(?:number |load |option )?(first|second|third|fourth|fifth|sixth|last|one|two|three|four|five|six|\d)(?: one| load)?$/);
  if (!m) return null;
  if (m[1] === 'last') return -1;
  const i = ORDINAL.indexOf(m[1]);
  return i >= 0 ? i : (parseNumber(m[1]) || 0) - 1;
};

const HELP = [
  'Post Texas to California today · Post the load I copied',
  'Change the California Nevada rate to 900 · Raise it by 50',
  'Move pickup to tomorrow 8am · Change the weight to 42,000 · Make it a reefer',
  'Mark this load covered at 750 · Delete the Reno posting · Undo',
  'Download the CSV for Paul Dotolo’s board · Upload it to DAT',
  'Shuffle the postings · Start carrier outreach · Start auto rescue up to 900',
  'Find carriers in that area · Call list · Truck check · Open rate view',
  'Add $2600 rate to A-C and C-A of Madera CA to Reno NV · Change the target rate to 800 · Make it a sprinter van',
  'Post Madera CA to Reno NV for Paul’s board · Copy the details · Scroll down in Freight Signal',
  'Dark mode in Freight Signal · Click Download all · Sort by pickup date · Collapse all loads',
  'Show Paul’s board · Open the cover log · How many covers today',
];

export function createFreight({ fs, hands, settings, download, clipboard = null, copy = null, open: openPage = null, now = () => new Date(), progress = () => {}, away = () => false }) {
  let undoAt = 0;
  let fsAt = 0; // when a Freight Signal command last worked: screen commands (scroll, dark mode, click) then mean that app
  const inFreight = () => away() || (fsAt > 0 && +now() - fsAt < LIFETIME);
  const CHANGES = new Set(['delete', 'cover', 'deletePosting', 'update', 'reprice', 'confirmTarget', 'datAvg', 'matrix', 'reshuffle', 'rescue', 'add', 'rates']);
  const bridge = fs;
  fs = { ...bridge, call: async (op, args) => { const r = await bridge.call(op, args); if (CHANGES.has(op) && r?.ok !== false) undoAt = +now(); return r; } };

  let s = null; // the question Jarvis is waiting on
  let last = null; // the load or file worked on most recently
  const ask = (step, data, say, extra = {}) => { s = { step, data, at: +now() }; return { say, ...extra }; };
  const done = (say, extra = {}) => { s = null; return { say, ...extra }; };
  const live = () => (s && +now() - s.at < LIFETIME ? s : (s = null));
  const cfg = () => settings.get();
  const origin = url => { try { return new URL(url).origin; } catch { return ''; } };

  /* ---------- finding the load ---------- */
  async function post(lane, text) {
    const want = { from: lane.from, to: lane.to, date: lane.date || fmtDate(now()) };
    const data = { want, weight: lane.weight, rate: lane.rate, noRate: lane.noRate, broker: lane.broker };
    if (hands.available() && cfg().boardUrl) {
      progress('Searching the load board…');
      const found = await hands.call('rows', { url: cfg().boardUrl, lanes: [[want.from, want.to]], date: want.date });
      if (found.rows.length === 1) return open({ ...data, tab: found.id }, found.rows[0]);
      if (found.rows.length > 1) {
        const rows = found.rows.slice(0, 6);
        return ask('pick', { ...data, tab: found.id, rows }, `I see ${found.rows.length} loads from ${want.from.name} to ${want.to.name}. Which one? Say first, second and so on.`, { list: rows.map((r, i) => `${i + 1}. ${r.text.slice(0, 160)}`) });
      }
      return (await fromClipboard(data)) || (await alreadyOnBoard(want, lane.date))
        || asTyped(data, `I didn’t find a ${want.from.name} to ${want.to.name} load for ${want.date} on the load board page, so I used the lane as you said it.`)
        || needDetails(data, `I don’t see a ${want.from.name} to ${want.to.name} load for ${want.date} on the load board page.`);
    }
    // TQL Load Manager on the desktop: copy the load there and the clipboard has it.
    const copied = await fromClipboard(data);
    if (copied) return copied;
    const there = await alreadyOnBoard(want, lane.date);
    if (there) return there;
    // Nothing to search and nothing copied: Freight Signal reads "madera ca to reno nv" by itself, so type that into its paste box.
    const typed = await asTyped(data, '');
    if (typed) return typed;
    const why = !hands.available() ? 'I can’t search your load board without the JARVIS Hands extension. Copy the load and say “post the load I copied”.' : 'I don’t know which page is your load board yet: open it and say “this is my load board”, or copy the load and say “post the load I copied”.';
    return needDetails(data, why, text);
  }
  /** City-level lanes ("Madera CA to Reno NV") go to Freight Signal's paste box as typed. State-only lanes need real load details. */
  function asTyped(data, note) {
    const { from, to, date } = data.want;
    if (!(from.city && to.city)) return null;
    return read({ ...data, auto: true, pre: note ? [note] : [] }, `${from.city} ${from.state} to ${to.city} ${to.state} ${date}`.trim());
  }
  /** Load details sitting on the clipboard that match the lane asked for. */
  async function fromClipboard(data) {
    if (!clipboard) return null;
    let text = '';
    try { text = await clipboard(); } catch { return null; }
    if (!looksLikeLoad(text || '')) return null;
    const r = await fromPage(data, text);
    return r && s?.step !== 'details' ? r : null;
  }
  async function alreadyOnBoard(want, date) {
    let loads = [];
    try { loads = (await fs.call('find', { from: want.from, to: want.to, pickup: date || undefined })).loads || []; } catch { return null; }
    if (loads.length !== 1) return null;
    const file = await exportFor([loads[0].id]);
    last = { id: loads[0].id, title: loads[0].title, file };
    return ask('upload', { file }, `${loads[0].title} is already on your board${loads[0].targetRate ? ` at ${money(loads[0].targetRate)}` : ''}. Say “upload it to DAT” or “download it”.`);
  }
  function needDetails(data, why) {
    const { from, to } = data.want, typed = from.city && to.city;
    return ask('details', data, `${why} Open the load and say “grab this load”, or paste its details here.${typed ? ` Or say “post it as typed” to use ${from.name} to ${to.name}.` : ''}`);
  }
  async function open(data, row) {
    progress('Opening the load…');
    const page = await hands.call('open_row', { id: data.tab, key: row.key });
    return fromPage(data, page.text) || needDetails(data, 'I opened it, but I don’t see “Pickup:” and “Delivery:” details on the page.');
  }
  /** Picks the block on a page that fits the lane asked for. */
  function fromPage(data, text) {
    const blocks = extractLoads(text);
    if (!blocks.length) return null;
    const fits = b => {
      const at = (label, p) => !p || new RegExp(`(^|\\n)${label}:[^\\n]*\\b${p.state}\\b`, 'i').test(b);
      return at('Pickup', data.want?.from) && at('Delivery', data.want?.to);
    };
    const match = blocks.filter(fits);
    if (match.length === 1 || (blocks.length === 1 && !data.want)) return read(data, match[0] || blocks[0]);
    if (!match.length) return needDetails(data, 'The load on that page is a different lane.');
    return needDetails(data, `There are ${match.length} matching loads on that page. Select the one you want first.`);
  }

  /* ---------- the questions ---------- */
  async function read(data, text) {
    progress('Reading it in Freight Signal…');
    try { await fs.call('typeLoad', { text }); } catch { /* an older Freight Signal, or no tab to type in: reading still works */ }
    const { loads } = await fs.call('read', { text });
    if (!loads.length) return needDetails(data, 'Freight Signal couldn’t read that as a load.');
    if (loads.length > 1) return done('That is more than one load. Paste them on the Freight Signal load board, or give me one at a time.');
    const load = loads[0];
    if (load.missing?.length) return needDetails(data, `The load is missing ${load.missing.join(', ')}.`);
    const f = load.fields, notes = [...(data.pre || [])];
    if (data.want?.date && f.pickupEarliest && takeDate(f.pickupEarliest, now())[0] !== data.want.date) notes.push(`Note: it picks up ${f.pickupEarliest}, not ${data.want.date}.`);
    return next({ ...data, fields: f, quick: load.quick, notes, warnings: load.warnings });
  }
  function next(data) {
    const f = data.fields, lane = `${f.originCity}, ${f.originState} to ${f.destCity}, ${f.destState}`;
    // A lane you said out loud ("post Aiken SC to Fletcher OK") is added right away: no weight or rate quiz. Say the rate any time after.
    if (data.auto && !data.asked) return add({ ...data, weightDone: true, noRate: !data.rate });
    if (!data.weight && !data.weightDone) {
      if (cfg().weight) data = { ...data, weight: +cfg().weight };
      else return ask('weight', data, `Got ${lane}. ${[...data.notes].join(' ')} The weight is ${lbs(+f.weight)}. What should I post? Say a number, or “keep it”.`);
    }
    if (!data.rate && !data.noRate) return ask('rate', data, `What rate for ${lane}? Say a number, or “no rate”.`);
    const weight = data.weight || +f.weight;
    return ask('confirm', data, `${lane}, picking up ${f.pickupEarliest}, ${lbs(weight)}, ${data.rate ? money(data.rate) : 'no rate'}. Say “post it” or “cancel”.`,
      { list: [...data.notes, ...(data.warnings || [])] });
  }
  async function add(data, force = false) {
    progress('Adding it to Freight Signal…');
    const changed = data.weight && data.weight !== +data.fields.weight;
    const r = await fs.call('add', { fields: data.fields, weight: data.weight || undefined, rate: data.rate || undefined, noRate: data.noRate, force, broker: data.broker || undefined, rebuildDetails: data.quick && changed });
    if (r.duplicate) return ask('duplicate', data, `${r.error} Say “post it anyway” or “cancel”.`);
    if (!r.ok) return done(r.error);
    try { await fs.call('typeLoad', { text: '', clear: true }); } catch { /* nothing to clear */ }
    last = { id: r.load.id, title: `${r.load.originCity}, ${r.load.originState} to ${r.load.destCity}, ${r.load.destState}` };
    const file = await fs.call('export', { ids: [r.load.id] });
    if (!file.ok) return done(`Added to Freight Signal, but the CSV failed: ${file.error}`);
    last.file = file;
    const trouble = [r.note, ...file.problems.slice(0, 3)].filter(Boolean);
    return ask('upload', { file, id: r.load.id }, `Added ${last.title}${data.broker ? ` to ${data.broker}’s board` : ''} with ${r.matrix} posting${r.matrix > 1 ? 's' : ''}${data.rate ? ` at ${money(data.rate)}` : ', no rate yet'}. The DAT file is ready. Say “upload it to DAT” or “download it”.`, { list: trouble });
  }

  /* ---------- DAT ---------- */
  // DAT forbids automated tools without its written approval, so Jarvis never reads or clicks a DAT page. It makes the
  // file, opens DAT, and says exactly what to do there; the upload and the deletes are yours.
  async function exportFor(ids) {
    const file = await fs.call('export', { ids });
    if (!file.ok) throw new Error(file.error);
    return file;
  }
  const datLink = () => ({ name: 'Open DAT', url: cfg().datUrl || DAT_HOME });
  async function openDat() {
    if (!hands.available()) return false;
    try { await hands.call('open', { url: datLink().url }); return true; } catch { return false; }
  }
  async function upload(file) {
    download(file.filename, file.content);
    const opened = await openDat();
    return ask('live', { file }, `I downloaded ${file.filename} (${file.count} posting${file.count > 1 ? 's' : ''}, ${file.withRate} with a rate)${opened ? ' and opened DAT' : ''}. Drop it into DAT’s bulk upload, then say “it’s up”.`, { links: [datLink()] });
  }
  const saveFile = (file, problems = []) => { download(file.filename, file.content); return done(`Downloaded ${file.filename}: ${file.count} posting${file.count > 1 ? 's' : ''}.`, { list: problems.slice(0, 5) }); };

  /* ---------- taking down ---------- */
  async function askRemove(load, how, rate, named = false) {
    if (how === 'covered') return remove(load, 'cover', rate);
    if (how === 'delete' && named) return remove(load, 'delete'); // you asked by name, and "undo" brings it back
    if (how === 'delete') return ask('delete', { load }, `Delete ${load.title}, ${load.postings} posting${load.postings > 1 ? 's' : ''}? Say “delete it” or “cancel”.`);
    return ask('how', { load }, `${load.title}: was it covered, or should I delete it?`);
  }
  async function remove(load, op, rate, carrier) {
    // The city pairs have to be read before the load leaves the board: DAT shows the nearby cities too.
    const file = await fs.call('export', { ids: [load.id] });
    const r = await fs.call(op, { id: load.id, rate: rate || undefined, carrier: carrier || undefined });
    if (r.ok === false) return done(r.error);
    const lanes = file.ok ? lanesIn(file.content) : [[{ state: load.originState, city: load.originCity }, { state: load.destState, city: load.destCity }]];
    last = { title: load.title, lanes, undo: true };
    const said = op === 'cover' ? `Marked ${r.title} covered${rate ? ` at ${money(rate)}` : ''}.` : `Deleted ${r.title}.`;
    return ask('dat_down', { lanes, title: r.title }, `${said} Say “undo” to bring it back. The postings are still on DAT: say “take it off DAT” and I’ll open DAT and list them.`);
  }
  async function datList(data) {
    const opened = await openDat();
    const pairs = data.lanes.map(([from, to]) => `${from.city}, ${from.state} → ${to.city}, ${to.state}`);
    return ask('dat_down', data, `${opened ? 'I opened DAT. ' : ''}Delete ${pairs.length === 1 ? 'this posting' : `these ${pairs.length} postings`} there, then say “it’s off”.`, { list: pairs.slice(0, 12), links: [datLink()] });
  }

  /* ---------- answers to a waiting question ---------- */
  async function answer(t, { named }) {
    const { step, data } = s;
    if (CANCEL.test(t)) return done('Cancelled.');
    const yes = named && YES.test(t);
    const change = t.match(/^(?:change |set |make )?(?:the )?(weight|rate)(?: to| is)? (.+)$/i);
    if (change && data.fields) { const v = parseNumber(change[2]); if (v) return next({ ...data, [change[1].toLowerCase()]: v, noRate: false }); }
    if (step === 'pick') { const i = choiceOf(t); if (i != null) { const row = data.rows.at(i); if (row) return open(data, row); } return null; }
    if (step === 'which') { const i = choiceOf(t); if (i != null && data.loads.at(i)) return askRemove(data.loads.at(i), data.how, data.rate, named); return null; }
    if (step === 'choose') {
      if (/^(?:all(?: of (?:them|those))?|both|every one)$/i.test(t)) return data.cmd.op === 'cover' ? { say: 'Covering is one load at a time. Which one?' } : apply(data.cmd, { how: 'all', loads: data.loads }, data.named);
      const i = choiceOf(t); return i != null && data.loads.at(i) ? apply(data.cmd, { how: 'lane', loads: [data.loads.at(i)] }, data.named) : null;
    }
    if (step === 'cover') return /^(?:yes,? mark it|mark it|confirm)$/i.test(t) || yes ? remove(data.load, 'cover', data.cmd.rate, data.cmd.carrier) : null;
    if (step === 'delete_many') {
      if (!(/^(?:delete them|yes,? delete(?: them)?|confirm)$/i.test(t) || yes)) return null;
      const lanes = [];
      for (const l of data.loads) { const file = await fs.call('export', { ids: [l.id] }); if (file.ok) lanes.push(...lanesIn(file.content)); await fs.call('delete', { id: l.id }); }
      last = { lanes, undo: true };
      return ask('dat_down', { lanes }, `Deleted ${data.loads.length} load${data.loads.length === 1 ? '' : 's'}. “Undo” brings back one at a time. Say “take it off DAT” for the DAT list.`);
    }
    if (step === 'details') {
      if (/^post (?:it )?as typed$/i.test(t) && data.want.from.city && data.want.to.city) {
        const { from, to, date } = data.want;
        return read(data, `${from.city} ${from.state} to ${to.city} ${to.state} ${date}`);
      }
      return null;
    }
    if (step === 'weight') {
      if (KEEP.test(t)) return next({ ...data, weightDone: true });
      const v = parseNumber(t);
      if (v == null) return null;
      const weight = v < 100 ? v * 1000 : v; // "forty two" means 42,000
      return weight >= 100 && weight <= 80000 ? next({ ...data, weight }) : { say: 'That weight is outside 100 to 80,000 pounds. What should I post?' };
    }
    if (step === 'rate') {
      if (NO_RATE.test(t)) return next({ ...data, noRate: true });
      const v = parseNumber(t.replace(/^(?:post (?:it )?at|at|rate) /i, ''));
      return v > 0 ? next({ ...data, rate: v }) : null;
    }
    if (step === 'confirm') return CONFIRM.test(t) || yes ? add(data) : null;
    if (step === 'duplicate') return /^post it anyway$/i.test(t) ? add(data, true) : null;
    if (step === 'upload') {
      if (/^(?:upload(?: it| that| the csv| the file)?(?: to| on(?:to)?)?(?: dat)?|put it on dat|send it to dat)$/i.test(t) || yes) return upload(data.file);
      if (/^download(?: it| that| the csv| the file)?$/i.test(t)) return saveFile(data.file);
      return null;
    }
    if (step === 'live') {
      if (/^(?:it'?s (?:up|posted|live)|it is (?:up|posted|live)|posted|uploaded|done)$/i.test(t)) { await fs.call('posted', { ids: data.file.ids }); return done('Marked as posted in Freight Signal.'); }
      return null;
    }
    if (step === 'how') {
      const cov = t.match(/^(?:it'?s |it was )?covered(?: at (.+))?$/i);
      if (cov) return remove(data.load, 'cover', cov[1] ? parseNumber(cov[1]) : 0);
      return /^delete(?: it)?$/i.test(t) ? askRemove(data.load, 'delete') : null;
    }
    if (step === 'delete') return /^(?:delete it|yes,? delete(?: it)?|confirm)$/i.test(t) || yes ? remove(data.load, 'delete') : null;
    if (step === 'dat_down') {
      if (/^(?:(?:take|pull) (?:it|them) (?:off|down)(?: (?:of |from )?dat)?|remove (?:it |them )?from dat)$/i.test(t) || yes) return datList(data);
      if (/^(?:it'?s (?:off|gone|down)|they'?re (?:off|gone|down)|done|deleted them)$/i.test(t)) return done('Good. That load is fully taken down.');
      return null;
    }
    return null;
  }

  /* ---------- anything on the board, by name ---------- */
  const money0 = n => (n ? money(n) : 'no rate');
  const line = (l, i) => `${i + 1}. ${l.title}, ${l.pickup}${l.targetRate ? `, ${money(l.targetRate)}` : ''}`;
  const names = loads => (loads.length === 1 ? loads[0].title : `${loads.length} loads`);
  const linkTo = (name, url) => (url ? [{ name, url }] : []);
  async function visit(url) { if (!url) return false; try { if (openPage && openPage(url)) return true; if (hands.available()) { await hands.call('open', { url }); return true; } } catch { /* the link is still offered */ } return false; }
  /** Screen commands need the new Freight Signal; say so plainly if it is still the old one. */
  async function screen(op, args) {
    try { return await fs.call(op, args); } catch (e) {
      if (/unknown|not supported|know that/i.test(e.message)) return { ok: false, error: 'This Freight Signal is too old for that. Upload the new Freight Signal files to GitHub and hard-refresh it (Ctrl+Shift+R).' };
      return { ok: false, error: e.message };
    }
  }
  async function show(args) { try { return (await fs.call('show', args)).ok !== false; } catch { return false; } }


  /** Click buttons and menu items, pick from dropdowns, read what a menu holds: on one load when you name it. */
  async function controlOp(cmd) {
    let id = '', steps = cmd.steps || [cmd.text], scopeNote = '';
    const scopeWords = cmd.alt?.about || cmd.about || '';
    if (scopeWords) {
      const board = await fs.call('board');
      known = [...(board.brokers || []), ...board.loads.flatMap(l => [l.originCity, l.destCity])].filter(Boolean);
      const f = findLoads(scopeWords, board, last?.id);
      if (cmd.alt && f.loads.length && f.how !== 'unknown') { steps = cmd.alt.steps; }
      if (f.loads.length && (f.how === 'lane' || f.how === 'implied' || f.how === 'ordinal' || f.how === 'broker') && f.how !== 'broker') {
        const pick = f.loads.find(l => l.id === last?.id) || f.loads[0];
        id = pick.id; last = { id, title: pick.title };
        if (f.loads.length > 1) scopeNote = ` (on ${pick.title}, the first of ${f.loads.length} matches)`;
      } else if (!cmd.alt && f.how === 'unknown') return done(`I couldn’t match “${f.words}” to a load on your board.`, { list: board.loads.slice(0, 8).map(line) });
    } else if (last?.id) id = last.id;
    if (cmd.op === 'choose') {
      const r = await screen('choose', { label: cmd.label, value: cmd.value, id: id || undefined });
      if (r.ok === false) return done(r.error, { list: (r.options || []).slice(0, 12) });
      return done(`Set ${r.label || cmd.label} to ${r.chose || cmd.value}${scopeNote}.`);
    }
    if (cmd.op === 'controls') {
      const r = await screen('controls', { text: cmd.text, id: id || undefined });
      if (r.ok === false) return done(r.error, { list: (r.options || []).slice(0, 14) });
      return done(r.name ? `${r.name} has ${r.items.length} choice${r.items.length === 1 ? '' : 's'}${scopeNote}.` : `${r.items.length} things to click${scopeNote}.`, { list: r.items.slice(0, 24) });
    }
    const did = [];
    for (const step of steps) {
      const r = await screen('click', { text: step, id: id || undefined });
      if (r.ok === false) return done(`${did.length ? `${did.join(', then ')}. Then ` : ''}${r.error}`, { list: (r.options || []).slice(0, 14) });
      did.push(`${r.clicked || step}`);
      if (r.items?.length && steps.length === 1) return done(`Opened ${r.clicked || step}${scopeNote}. It has: ${r.items.slice(0, 12).join(', ')}. Say which one to click.`, { list: r.items.slice(0, 24) });
    }
    return done(`Clicked ${did.join(', then ')}${scopeNote}.`);
  }

  async function command(cmd, named) {
    const { op } = cmd;
    fsAt = +now();
    if (op === 'help') return done('Here is what I can do on Freight Signal.', { list: HELP });
    if (op === 'check') {
      const b = await fs.call('board');
      return done(`Connected. I can see ${b.loads.length} load${b.loads.length === 1 ? '' : 's'} on your Freight Signal board.`, { list: b.loads.slice(0, 10).map(line) });
    }
    if (op === 'undo') {
      const r = await fs.call('undo');
      if (!r.ok) return done(r.error);
      return done(`Undone: ${r.title}. If DAT already has the change, upload the file again.`);
    }
    if (op === 'stats') { const { stats } = await fs.call('board'); return done(`${stats.today} covered today, ${stats.week} of ${stats.floor} this week.`); }
    if (op === 'laneScan') { const r = await fs.call('laneScan'); return done(`Lane scan drafted ${r.created} e-mail${r.created === 1 ? '' : 's'}. Nothing was sent; they are in Drafts.`); }
    if (op === 'addBroker') { const r = await fs.call('addBroker', { name: cmd.name }); return done(r.ok ? `Added a board for ${cmd.name}.` : r.error); }
    if (op === 'page') { return done(await show({ page: cmd.page }) ? 'It’s up on Freight Signal.' : 'Open Freight Signal in a tab so I can show you.'); }
    if (op === 'scroll') { const r = await screen('scroll', { dir: cmd.dir, pages: cmd.pages, to: cmd.to, text: cmd.text }); return done(r.ok === false ? r.error : 'Scrolled.'); }
    if (op === 'appearance') { const r = await screen('appearance', cmd.look); return done(r.ok === false ? r.error : (r.said || 'Done.'), { list: r.note ? [r.note] : [] }); }
    if (op === 'view') { const r = await screen('view', cmd.view); return done(r.ok === false ? r.error : (r.said || 'Done.')); }
    if (op === 'setting') { const r = await fs.call('setting', { key: cmd.key, value: cmd.value }); return done(r.ok === false ? r.error : (r.said || 'Changed that setting.')); }
    if (op === 'click' || op === 'choose' || op === 'controls') return controlOp(cmd);
    if (op === 'fill') { const r = await screen('fill', { label: cmd.label, value: cmd.value }); return done(r.ok === false ? r.error : `Typed it into ${r.filled || cmd.label}.`); }
    if (op === 'csv' && cmd.broker && !cmd.about) cmd = { ...cmd, about: `${cmd.broker} board` };

    const board = await fs.call('board');
    known = [...(board.brokers || []), ...board.loads.flatMap(l => [l.originCity, l.destCity])].filter(Boolean);
    let found = findLoads(cmd.about, board, last?.id);
    if (cmd.brokerOnly || (op === 'show' && found.how === 'broker')) {
      if (found.how !== 'broker') return null;
      await show({ page: 'board', broker: found.broker });
      return done(`Showing ${found.broker || 'unassigned'}: ${found.loads.length} load${found.loads.length === 1 ? '' : 's'}.`);
    }
    // "download the csvs" and "upload the csv" with no load named mean the whole board.
    if ((op === 'csv' || op === 'upload') && found.how === 'implied') {
      if (op === 'upload' && /\b(?:it|that)\b/i.test(cmd.about) && last?.file) return upload(last.file);
      found = { how: 'all', loads: board.loads };
    }
    if (!board.loads.length) return done('Your Freight Signal board is empty.');
    if (found.how === 'unknown') return cmd.strong ? done(`I couldn’t match “${found.words}” to a load on your board.`, { list: board.loads.slice(0, 8).map(line) }) : null;
    if (!found.loads.length) return done(found.how === 'broker' ? `${found.broker || 'Unassigned'} has no loads.` : `I don’t see ${(found.places || []).join(' to ') || 'that load'} on your board.`, { list: board.loads.slice(0, 8).map(line) });

    if (op === 'csv' || op === 'upload') {
      const args = found.how === 'all' ? {} : found.how === 'broker' ? { broker: found.broker } : { ids: found.loads.map(l => l.id) };
      if (cmd.posting) args.posting = cmd.posting;
      const file = await fs.call('export', args);
      if (!file.ok) return done(file.error);
      last = { id: found.loads.length === 1 ? found.loads[0].id : last?.id, file };
      return op === 'upload' ? upload(file) : saveFile(file, file.problems);
    }
    const many = found.how === 'all' || found.how === 'broker';
    if (found.loads.length > 1 && !many) return ask('choose', { cmd, named, loads: found.loads.slice(0, 6) }, 'Which one? Say first, second, or “all of them”.', { list: found.loads.slice(0, 6).map(line) });
    return apply(cmd, found, named);
  }

  async function apply(cmd, found, named) {
    const { op } = cmd, loads = found.loads, load = loads[0], id = load.id;
    const one = loads.length === 1;
    if (one) last = { id, title: load.title };
    const each = async (name, args = {}) => { const out = []; for (const l of loads) { progress(`${l.title}…`); out.push(await fs.call(name, { id: l.id, ...args })); } return out; };
    const failed = out => out.filter(r => r.ok === false).map(r => r.error);

    if (op === 'delete' || op === 'takedown') {
      if (cmd.posting) {
        if (!one) return done('Name the load that posting belongs to.');
        const r = await fs.call('deletePosting', { id, label: cmd.posting });
        if (!r.ok) return done(r.error);
        last = { id, title: load.title, lanes: [r.lane], undo: true };
        return ask('dat_down', { lanes: [r.lane], title: r.title }, `Deleted posting ${r.title}. Say “undo” to bring it back, or “take it off DAT”.`);
      }
      if (found.how === 'all' || found.how === 'broker' || !one) return ask('delete_many', { loads }, `Delete ${loads.length} load${one ? '' : 's'}${found.broker ? ` from ${found.broker}’s board` : ''}? Say “delete them” or “cancel”.`, { list: loads.slice(0, 10).map(line) });
      return askRemove(load, op === 'delete' ? 'delete' : '', 0, named);
    }
    if (op === 'cover') {
      if (!one) return ask('choose', { cmd, named, loads: loads.slice(0, 6) }, 'Which one was covered?', { list: loads.slice(0, 6).map(line) });
      if (!named) return ask('cover', { load, cmd }, `Mark ${load.title} covered${cmd.rate ? ` at ${money(cmd.rate)}` : ''}? Say “yes, mark it”.`);
      return remove(load, 'cover', cmd.rate, cmd.carrier);
    }
    if (op === 'rates') {
      if (!one) return ask('choose', { cmd, named, loads: loads.slice(0, 6) }, 'Which load?', { list: loads.slice(0, 6).map(line) });
      const r = await fs.call('rates', { id, labels: cmd.labels, rate: cmd.clear ? undefined : cmd.value, clear: cmd.clear || undefined });
      if (r.ok === false) return done(r.error);
      const what = cmd.clear ? `Cleared the rate on ${cmd.labels.join(' and ')}` : `Set ${money(cmd.value)} on ${cmd.labels.join(' and ')}`;
      const miss = r.missing?.length ? ` (no posting ${r.missing.join(', ')})` : '';
      return refreshed(loads, `${what} for ${load.title}${miss}.${r.note ? ` ${r.note}` : ''}`, [], load.posted);
    }
    if (op === 'update' || op === 'reprice' || op === 'confirmTarget' || op === 'datAvg') return change(cmd, loads);
    if (op === 'reshuffle' || op === 'matrix') {
      const out = await each(op, { wider: cmd.wider });
      if (one && failed(out).length) return done(failed(out)[0]);
      return refreshed(loads, `${op === 'matrix' ? 'Built the matrix for' : 'Reshuffled'} ${names(loads)}.`, failed(out));
    }
    if (op === 'outreach' || op === 'truckCheck') {
      const out = await each(op, { wave2: cmd.wave2 });
      const made = out.reduce((n, r) => n + (r.created || 0), 0);
      return done(`${made} ${op === 'outreach' ? 'outreach' : 'truck-check'} draft${made === 1 ? '' : 's'} for ${names(loads)}. Nothing was sent; they are in Drafts.`,
        { list: one ? [out[0].detail, ...(out[0].to || [])].filter(Boolean) : failed(out) });
    }
    if (op === 'rescue') {
      const out = await each('rescue', { on: cmd.on, maxRate: cmd.maxRate || undefined, fast: cmd.fast });
      if (!cmd.on) return done(`Auto Rescue stopped on ${names(loads)}.`);
      return done(`Auto Rescue ${out[0].already ? 'is already working' : 'started on'} ${names(loads)}${cmd.maxRate ? `, up to ${money(cmd.maxRate)}` : ''}. It only drafts, and it runs while Freight Signal is open.`);
    }
    if (!one) return ask('choose', { cmd, named, loads: loads.slice(0, 6) }, 'Which load?', { list: loads.slice(0, 6).map(line) });
    if (op === 'carriers') {
      const r = await fs.call('carriers', { id, phones: cmd.phones });
      await show({ page: 'board', id });
      const list = [...r.trucks.map(t => `Truck: ${t.name} ${t.phone} (${t.where})`), ...r.carriers.map(c => `${c.name} ${c.phone || c.email}${c.why ? `: ${c.why}` : ''}`)];
      return done(list.length ? `For ${r.title}: ${r.carriers.length} carriers${r.trucks.length ? ` and ${r.trucks.length} open trucks` : ''}, best first.` : `Nobody in your carrier database fits ${r.title} yet.`,
        { list, links: [...linkTo('Carriers near pickup (Maps)', r.mapsUrl), ...linkTo('DAT Find Trucks', r.datUrl)] });
    }
    if (op === 'datTrucks' || op === 'link') {
      const r = await fs.call('links', { id });
      const [url, label] = op === 'datTrucks' ? [r.findTrucks, 'DAT Find Trucks'] : cmd.link === 'rateView' ? [r.rateView, 'RateView'] : cmd.link === 'route' ? [r.route, 'the route'] : [r.maps, 'carriers near the pickup'];
      if (!url) return done(`I can’t build that link for ${r.title}; check its city and state.`);
      return done(`${await visit(url) ? 'Opened' : 'Here is'} ${label} for ${r.title}.`, { links: linkTo(label, url) });
    }
    if (op === 'details') {
      const r = await fs.call('details', { id });
      if (cmd.copy && copy) { try { await copy(r.text); return done(`Copied the details for ${r.title}.`); } catch { /* show them instead */ } }
      return done(`${r.title}:`, { list: r.text.split('\n').filter(x => x.trim()) });
    }
    if (op === 'replies') {
      const r = await fs.call('replies', { id });
      return done(r.replies.length ? `${r.replies.length} repl${r.replies.length === 1 ? 'y' : 'ies'} on ${r.title}.` : `No replies on ${r.title} yet.`, { list: r.replies.map(q => `${q.from}${q.rate ? `, ${money(+q.rate)}` : ''}`) });
    }
    if (op === 'saveSpare') { await fs.call('saveSpare', { id }); return done(`Saved ${load.title} to Spare Load Details.`); }
    if (op === 'show') return done(await show({ page: 'board', id }) ? `There’s ${load.title}.` : 'Open Freight Signal in a tab so I can show you.');
    return null;
  }

  /** Rate, weight, dates and the rest, on one load or several. */
  async function change(cmd, loads) {
    const { op, field, value } = cmd;
    let args = {}, said = '';
    if (op === 'update') {
      if (field === 'rate') [args, said] = [{ rate: value }, `rate ${money(value)}`];
      else if (field === 'clearRate') [args, said] = [{ clearRate: true }, 'no rate'];
      else if (field === 'weight') [args, said] = [{ weight: value }, lbs(value)];
      else if (field === 'pickup' || field === 'delivery') [args, said] = [field === 'pickup' ? { pickup: cmd.date || undefined, pickupTime: cmd.time || undefined } : { delivery: cmd.date || undefined, deliveryTime: cmd.time || undefined }, `${field} ${[cmd.date, cmd.time].filter(Boolean).join(' ')}`];
      else if (field === 'broker') {
        const b = await fs.call('board');
        const hit = matchBroker(value, b.brokers || [])?.broker ?? findLoads(value, b).broker;
        if (hit == null) return cmd.weak ? null : done(`I don’t have a broker called ${value}. Say “add a broker ${value}” first.`, { list: (b.brokers || []).map(x => `${x}’s board`) });
        [args, said] = [{ broker: hit }, `broker ${hit || 'unassigned'}`];
      } else if (field === 'equip' && cmd.text) [args, said] = [{ equipText: cmd.text }, `equipment ${cmd.text}`];
      else [args, said] = [{ [field]: value }, field === 'note' ? `note “${value}”` : `${field === 'equip' ? 'equipment' : field} ${value}`];
    }
    const name = op === 'reprice' ? 'reprice' : op === 'confirmTarget' ? 'confirmTarget' : op === 'datAvg' ? 'datAvg' : 'update';
    const extra = op === 'reprice' ? { step: cmd.step } : op === 'datAvg' ? { rate: value } : args;
    const out = [];
    for (const l of loads) out.push(await fs.call(name, { id: l.id, ...extra }));
    const bad = out.filter(r => r.ok === false).map(r => r.error);
    if (bad.length === out.length) return done(bad[0]);
    if (op === 'datAvg') return done(`Saved a DAT average of ${money(value)} on ${names(loads)}.`);
    if (op === 'confirmTarget') return done(`Target confirmed on ${names(loads)}.`);
    if (op === 'reprice') said = `${cmd.step > 0 ? 'up' : 'down'} ${money(Math.abs(cmd.step))}${out[0].load ? `, now ${money0(out[0].load.targetRate)}` : ''}`;
    const onDat = op === 'reprice' || ['rate', 'clearRate', 'weight', 'pickup', 'equip', 'contact'].includes(field);
    if (!onDat || (field === 'pickup' && !cmd.date)) return done(`${names(loads)}: ${said}.`, { list: bad });
    const after = out.find(r => r.load)?.load;
    if (after && (field === 'pickup' || field === 'delivery')) {
      const day = v => { const m = String(v || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}:\d{2}))?/); return m ? `${m[3]}${m[1].padStart(2, '0')}${m[2].padStart(2, '0')}${(m[4] || '').padStart(5, '0')}` : ''; };
      const up = `${after.pickup} ${after.pickupTime?.match(/\d{1,2}:\d{2}/)?.[0] || ''}`, down = day(after.delivery);
      if (down && day(up) && down < day(up)) said += `. Careful: delivery (${after.delivery}) is now before pickup, so say the new delivery date too`;
    }
    return refreshed(loads, `${names(loads)}: ${said}.`, bad, out.some(r => r.load?.posted));
  }

  /** Something DAT can see changed: have the new file ready. */
  async function refreshed(loads, said, problems = [], onDat = loads.some(l => l.posted)) {
    const file = await fs.call('export', { ids: loads.map(l => l.id) });
    if (!file.ok) return done(said, { list: [...problems, file.error] });
    last = { id: loads.length === 1 ? loads[0].id : last?.id, title: loads[0].title, file, undo: true };
    return ask('upload', { file }, onDat ? `${said} DAT still shows the old version until you upload again. Say “upload it to DAT”.` : `${said} The new DAT file is ready. Say “upload it to DAT”.`, { list: problems });
  }

  /* ---------- new requests ---------- */
  async function start(t, named) {
    let m;
    if (/^(?:post|add|paste|read|use|grab) (?:the |that |this )?(?:load )?(?:(?:that )?i (?:just )?copied|(?:from |on )?(?:the |my )?clipboard)(?: load)?$|^paste (?:it|the load)(?: in)?$/i.test(t)) {
      if (!clipboard) return done('I can’t read the clipboard here. Paste the load into the command box.');
      let text = '';
      try { text = await clipboard(); } catch { return done('The browser blocked the clipboard. Allow it for this page, or paste the load into the command box.'); }
      if (!looksLikeLoad(text || '')) return done('What you copied has no “Pickup:” and “Delivery:” lines. In Load Manager, select the load details, copy, and ask again.');
      const w = live()?.step === 'details' ? s.data : {};
      return fromPage(w, text);
    }
    if (looksLikeLoad(t)) { const w = live()?.step === 'details' ? s.data : {}; return fromPage(w, t) || read(w, t); }
    if (/^(?:grab|read|get|use|post|pull) (?:this|the|that) load(?: (?:on (?:my |the )?screen|from (?:this|the) page))?$/i.test(t)) {
      if (!hands.available()) return done('Reading another tab needs the JARVIS Hands extension. Copy the load details and paste them here.');
      progress('Reading the page…');
      const page = await hands.call('page', { url: cfg().boardUrl || '' });
      const w = live()?.step === 'details' ? s.data : {};
      return fromPage(w, page.selection && looksLikeLoad(page.selection) ? page.selection : page.text)
        || done('I don’t see load details with “Pickup:” and “Delivery:” on that page. Open the load, or select its text, and ask again.');
    }
    if (/^this is (?:my |the )?dat(?: upload)?(?: page)?$/i.test(t)) return done(`I never read DAT pages, so there is nothing to teach me. When it’s time, I open ${DAT_HOME} for you.`);
    if (/^this is (?:my |the )?load ?board$/i.test(t)) {
      if (!hands.available()) return done('I need the JARVIS Hands extension to see which page you mean.');
      const page = await hands.call('page', {});
      settings.set({ boardUrl: page.url.split(/[?#]/)[0] });
      return done(`Saved ${origin(page.url)} as your load board.`);
    }
    if ((m = t.match(/^(?:always )?(?:post|set) (?:the )?weight (?:as |at |to )?([\w ,.]+?)(?: from now on| every time)?$/i)) && /always|from now on|every time/i.test(t)) {
      const v = parseNumber(m[1]); if (v) { settings.set({ weight: v }); return done(`I’ll post ${lbs(v)} from now on. Say “stop changing the weight” to undo that.`); }
    }
    if (/^(?:stop changing (?:the )?weights?|ask me (?:about )?the weight)$/i.test(t)) { settings.set({ weight: 0 }); return done('I’ll ask about the weight again.'); }

    let cmd = !looksLikeLoad(t) && interpret(t, { hasLast: !!(last?.id || last?.undo), now: now(), inFreight: inFreight() });
    if (cmd?.op === 'undo' && !(now() - undoAt < 600000)) cmd = null;
    if (cmd) { const r = await command(cmd, named); if (r) { fsAt = +now(); return r; } }

    if (/^(?:upload|put|send) (?:the |my |all (?:the )?)?(?:dat )?(?:csvs?|files?|loads|postings)(?: (?:to|on|onto) dat)?$/i.test(t) && /dat|csv/i.test(t)) return upload(await exportFor());
    if (/^(?:upload|put) (?:it|that)(?: (?:to|on|onto))? dat$/i.test(t) && last?.file) return upload(last.file);
    if (/^(?:(?:take|pull) (?:it|them) (?:off|down)(?: (?:of |from )?dat)?|remove (?:it|them) from dat)$/i.test(t) && last?.lanes) return datList(last);

    if (/^(?:what(?:'s| is)|show(?: me)?|list|read)(?: me)? (?:on )?(?:my |the )?(?:freight |load )board$|^freight status$|^(?:show|list) (?:my )?(?:loads|postings)$/i.test(t)) {
      const { loads } = await fs.call('find', {});
      return done(loads.length ? `${loads.length} load${loads.length > 1 ? 's' : ''} on the board.` : 'Your Freight Signal board is empty.',
        { list: loads.slice(0, 15).map(l => `${l.title}, ${l.pickup}${l.targetRate ? `, ${money(l.targetRate)}` : ''}${l.posted ? '' : ' (not uploaded yet)'}`) });
    }
    if ((m = t.match(/^(?:re ?)?post (.+)$|^(?:find|pull up|grab|get|load)(?: me)? (?:the |a )?load (?:from )?(.+)$/i))) {
      let phrase = fixPlaceWords(m[1] || m[2]), broker = '', rate = 0;
      const board = await fs.call('board').catch(() => ({ brokers: [], loads: [] }));
      // "... and assign it to Connor Maly's board", "... for Connor Maly's board", "... on Paul's tab"
      const tail = phrase.match(/(?:[ ,]+(?:and |then )?(?:assign|put|move|give|file)(?: it| that)?)?\s+(?:for|on|onto|to|under|in)\s+(?:the\s+)?([a-z.'-]+(?: [a-z.'-]+){0,2}?)(?:'s|s)?\s+(?:board|tab|list)$/i)
        || phrase.match(/[ ,]+(?:and |then )?(?:assign|put|move|give|file)(?: it| that)? (?:to|under|on|onto) (?:the )?([a-z.'-]+(?: [a-z.'-]+){0,2}?)(?:'s|s)?$/i);
      if (tail) {
        const hit = matchBroker(tail[1], board.brokers || []);
        if (!hit?.broker) return done(`I don’t have a board for ${tail[1]}.`, { list: (board.brokers || []).map(x => `${x}’s board`) });
        broker = hit.broker; phrase = phrase.slice(0, tail.index);
      }
      // "... for 900", "... at $900"
      const rm = phrase.match(/\s+(?:for|at|with|rate(?: of)?|priced at)\s+(\$?\d[\d,]*(?:\.\d+)?(?: ?k\b| ?grand)?)(?: dollars| bucks)?(?= |$)/i);
      if (rm) { rate = parseNumber(rm[1]) || 0; phrase = phrase.slice(0, rm.index) + phrase.slice(rm.index + rm[0].length); }
      let lane = parseLane(phrase.trim(), now());
      // "post madera ca to reno nv for connor maly" (no word "board"): the last words may be a broker, not a place
      if (!broker && lane.from && lane.to && (board.brokers || []).length) {
        const bm = phrase.match(/\s+(?:for|to|under)\s+(?:the\s+)?([a-z .'-]+?)(?:'s|s)?$/i);
        const hit = bm && matchBroker(bm[1], board.brokers);
        if (hit?.broker && hit.score >= .9) { const l2 = parseLane(phrase.slice(0, bm.index).trim(), now()); if (l2.from && l2.to) { lane = l2; broker = hit.broker; } }
      }
      if (rate && !lane.rate) lane = { ...lane, rate };
      if (lane.from && lane.to) { fsAt = +now(); return post({ ...lane, broker }, t); }
    }
    return null;
  }

  async function handle(text, { named = true } = {}) {
    const raw = String(text || '').trim();
    const t = looksLikeLoad(raw) ? raw : tidySpeech(raw);
    try {
      if (live() && !looksLikeLoad(t)) { const r = await answer(t, { named }); if (r) return r; }
      const r = await start(t, named);
      if (r === null) undoAt = 0; // you moved on to something else: "undo" is about that now
      return r;
    } catch (e) {
      return { say: e.message };
    }
  }

  /** Is this an answer to the question Jarvis just asked? Lets you reply without saying "Jarvis" again. */
  function expects(text) {
    if (!live() || +now() - s.at > 90000) return false;
    const t = String(text || '').trim().replace(/[.!?]+$/, ''), n = parseNumber(t);
    if (CANCEL.test(t)) return true;
    switch (s.step) {
      case 'weight': return KEEP.test(t) || n != null;
      case 'rate': return NO_RATE.test(t) || n > 0;
      case 'confirm': return CONFIRM.test(t) || /^(?:change |set |make )?(?:the )?(?:weight|rate) /i.test(t);
      case 'pick': case 'which': return choiceOf(t) != null;
      case 'details': return /^(?:grab (?:this|the) load|post (?:it )?as typed)$/i.test(t);
      case 'duplicate': return /^post it anyway$/i.test(t);
      case 'choose': return choiceOf(t) != null || /^(?:all|both)\b/i.test(t);
      case 'cover': return /^(?:yes,? mark it|mark it)$/i.test(t);
      case 'delete_many': return /^delete them$/i.test(t);
      case 'upload': return /^(?:upload|download|put it on dat|send it to dat)/i.test(t);
      case 'live': return /^(?:it'?s (?:up|posted|live)|posted|uploaded)$/i.test(t);
      case 'how': return /^(?:(?:it'?s |it was )?covered\b|delete(?: it)?$)/i.test(t);
      case 'delete': return /^delete it$/i.test(t);
      case 'dat_down': return /^(?:(?:take|pull) (?:it|them) (?:off|down)|remove (?:it |them )?from dat|(?:it'?s|they'?re) (?:off|gone|down))/i.test(t);
      default: return false;
    }
  }
  /** Names Freight Signal knows, so the microphone can listen for them. */
  let known = [];
  const words = () => known;
  return { handle, expects, words, pending: () => live()?.step || '', reset: () => { s = null; } };
}

/** Origin/destination pairs in a DAT CSV, found by its header names. */
export function lanesIn(csv) {
  const rows = String(csv).trim().split('\n').map(l => (l.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g) || []).map(c => c.replace(/,$/, '').replace(/^"|"$/g, '')));
  const at = re => rows[0].findIndex(h => re.test(h));
  const oc = at(/^origin city/i), os = at(/^origin state/i), dc = at(/^dest.*city/i), ds = at(/^dest.*state/i);
  return rows.slice(1).map(r => [{ city: r[oc], state: r[os] }, { city: r[dc], state: r[ds] }]);
}
