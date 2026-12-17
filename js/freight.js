// Freight work by voice: find a load, post it, price it, take it down, move the CSV to DAT.
// Freight Signal does the freight logic and the extension works the websites; this file is the conversation.
// Nothing here is sent to an AI model.
import { parseLane, parsePlace, parseNumber, takeDate, extractLoads, looksLikeLoad, fmtDate } from './freighttext.js';

const LIFETIME = 10 * 60000;
const DAT_UPLOAD = 'https://one.dat.com/';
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

export function createFreight({ fs, hands, settings, download, now = () => new Date(), progress = () => {} }) {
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
    const data = { want, weight: lane.weight, rate: lane.rate, noRate: lane.noRate };
    if (hands.available() && cfg().boardUrl) {
      progress('Searching the load board…');
      const found = await hands.call('rows', { url: cfg().boardUrl, lanes: [[want.from, want.to]], date: want.date });
      if (found.rows.length === 1) return open({ ...data, tab: found.id }, found.rows[0]);
      if (found.rows.length > 1) {
        const rows = found.rows.slice(0, 6);
        return ask('pick', { ...data, tab: found.id, rows }, `I see ${found.rows.length} loads from ${want.from.name} to ${want.to.name}. Which one? Say first, second and so on.`, { list: rows.map((r, i) => `${i + 1}. ${r.text.slice(0, 160)}`) });
      }
      return needDetails(data, `I don’t see a ${want.from.name} to ${want.to.name} load for ${want.date} on the load board page.`);
    }
    const why = !hands.available() ? 'I can’t search your load board without the JARVIS Hands extension.' : 'I don’t know which page is your load board yet: open it and say “this is my load board”.';
    return needDetails(data, why, text);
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
    const { loads } = await fs.call('read', { text });
    if (!loads.length) return needDetails(data, 'Freight Signal couldn’t read that as a load.');
    if (loads.length > 1) return done('That is more than one load. Paste them on the Freight Signal load board, or give me one at a time.');
    const load = loads[0];
    if (load.missing?.length) return needDetails(data, `The load is missing ${load.missing.join(', ')}.`);
    const f = load.fields, notes = [];
    if (data.want?.date && f.pickupEarliest && takeDate(f.pickupEarliest, now())[0] !== data.want.date) notes.push(`Note: it picks up ${f.pickupEarliest}, not ${data.want.date}.`);
    return next({ ...data, fields: f, quick: load.quick, notes, warnings: load.warnings });
  }
  function next(data) {
    const f = data.fields, lane = `${f.originCity}, ${f.originState} to ${f.destCity}, ${f.destState}`;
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
    const r = await fs.call('add', { fields: data.fields, weight: data.weight || undefined, rate: data.rate || undefined, noRate: data.noRate, force, rebuildDetails: data.quick && changed });
    if (r.duplicate) return ask('duplicate', data, `${r.error} Say “post it anyway” or “cancel”.`);
    if (!r.ok) return done(r.error);
    last = { id: r.load.id, title: `${r.load.originCity}, ${r.load.originState} to ${r.load.destCity}, ${r.load.destState}` };
    const file = await fs.call('export', { ids: [r.load.id] });
    if (!file.ok) return done(`Added to Freight Signal, but the CSV failed: ${file.error}`);
    last.file = file;
    const trouble = [r.note, ...file.problems.slice(0, 3)].filter(Boolean);
    return ask('upload', { file, id: r.load.id }, `Added ${last.title} with ${r.matrix} posting${r.matrix > 1 ? 's' : ''}. The DAT file is ready. Say “upload it to DAT” or “download it”.`, { list: trouble });
  }

  /* ---------- DAT ---------- */
  async function exportFor(ids) {
    const file = await fs.call('export', { ids });
    if (!file.ok) throw new Error(file.error);
    return file;
  }
  async function upload(file) {
    if (!hands.available()) { download(file.filename, file.content); return ask('live', { file }, `I can’t put files into DAT without the JARVIS Hands extension, so I downloaded ${file.filename}. Upload it in DAT’s bulk posting tool, then say “it’s up”.`); }
    progress('Attaching the file in DAT…');
    const r = await hands.call('attach', { url: cfg().datUrl || DAT_UPLOAD, name: file.filename, content: file.content });
    return ask('attached', { file, tab: r.id }, `I attached ${file.filename} (${file.count} postings, ${file.withRate} with a rate) in DAT. Check the screen. Say “press upload” if DAT is waiting for it, or “it’s up” once it’s posted.`);
  }
  const saveFile = file => { download(file.filename, file.content); return done(`Downloaded ${file.filename}: ${file.count} posting${file.count > 1 ? 's' : ''}.`); };

  /* ---------- taking down ---------- */
  async function takeDown(lane, how, rate) {
    const loads = (await fs.call('find', { from: lane.from, to: lane.to, pickup: lane.date || undefined })).loads;
    if (!loads.length) return done(`I don’t see ${lane.from.name} to ${lane.to.name} on your Freight Signal board.`);
    if (loads.length > 1) return ask('which', { loads: loads.slice(0, 6), how, rate }, 'Which one?', { list: loads.slice(0, 6).map((l, i) => `${i + 1}. ${l.title}, ${l.pickup}${l.targetRate ? `, ${money(l.targetRate)}` : ''}`) });
    return askRemove(loads[0], how, rate);
  }
  async function askRemove(load, how, rate) {
    if (how === 'covered') return remove(load, 'cover', rate);
    if (how === 'delete') return ask('delete', { load }, `Delete ${load.title}, ${load.postings} posting${load.postings > 1 ? 's' : ''}? This can’t be undone. Say “delete it” or “cancel”.`);
    return ask('how', { load }, `${load.title}: was it covered, or should I delete it?`);
  }
  async function remove(load, op, rate) {
    // The city pairs have to be read before the load leaves the board: DAT shows the nearby cities too.
    const file = await fs.call('export', { ids: [load.id] });
    const r = await fs.call(op, { id: load.id, rate: rate || undefined });
    const lanes = file.ok ? lanesIn(file.content) : [[{ state: load.originState, city: load.originCity }, { state: load.destState, city: load.destCity }]];
    last = { title: load.title, lanes };
    const said = op === 'cover' ? `Marked ${r.title} covered${rate ? ` at ${money(rate)}` : ''}.` : `Deleted ${r.title}.`;
    return ask('dat_down', { lanes, title: r.title }, `${said} The postings are still on DAT. Say “take it off DAT” if you want me to select them there.`);
  }
  async function datSelect(data) {
    if (!hands.available()) return done('Removing postings on DAT needs the JARVIS Hands extension. Delete them in DAT’s posting list.');
    progress('Looking for them on DAT…');
    const found = await hands.call('rows', { url: cfg().datUrl || DAT_UPLOAD, lanes: data.lanes });
    if (!found.rows.length) return done('I don’t see those postings on the DAT page. Open your DAT posting list and say “take it off DAT” again.', { keep: true });
    const ticked = await hands.call('tick', { id: found.id, keys: found.rows.map(r => r.key) });
    if (!ticked.count) return done(`I found ${found.rows.length} matching rows on DAT but no checkboxes to select. Remove them there.`, { list: found.rows.slice(0, 9).map(r => r.text.slice(0, 120)) });
    return ask('dat_delete', { tab: found.id }, `I selected ${ticked.count} posting${ticked.count > 1 ? 's' : ''} on DAT. Check them, then say “delete them” or “cancel”.`, { list: found.rows.slice(0, 9).map(r => r.text.slice(0, 120)) });
  }

  /* ---------- answers to a waiting question ---------- */
  async function answer(t, { named }) {
    const { step, data } = s;
    if (CANCEL.test(t)) return done('Cancelled.');
    const yes = named && YES.test(t);
    const change = t.match(/^(?:change |set |make )?(?:the )?(weight|rate)(?: to| is)? (.+)$/i);
    if (change && data.fields) { const v = parseNumber(change[2]); if (v) return next({ ...data, [change[1].toLowerCase()]: v, noRate: false }); }
    if (step === 'pick') { const i = choiceOf(t); if (i != null) { const row = data.rows.at(i); if (row) return open(data, row); } return null; }
    if (step === 'which') { const i = choiceOf(t); if (i != null && data.loads.at(i)) return askRemove(data.loads.at(i), data.how, data.rate); return null; }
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
    if (step === 'attached' || step === 'live') {
      if (step === 'attached' && /^(?:press|click|hit) upload$/i.test(t)) {
        const r = await hands.call('click', { id: data.tab, text: 'Upload' });
        return ask('live', data, `I pressed “${r.label}”. Check that DAT accepted the file, then say “it’s up”.`);
      }
      if (/^(?:it'?s (?:up|posted|live)|it is (?:up|posted|live)|posted|uploaded|done)$/i.test(t)) { await fs.call('posted', { ids: data.file.ids }); return done('Marked as posted in Freight Signal.'); }
      return null;
    }
    if (step === 'how') {
      const cov = t.match(/^(?:it'?s |it was )?covered(?: at (.+))?$/i);
      if (cov) return remove(data.load, 'cover', cov[1] ? parseNumber(cov[1]) : 0);
      return /^delete(?: it)?$/i.test(t) ? askRemove(data.load, 'delete') : null;
    }
    if (step === 'delete') return /^(?:delete it|yes,? delete(?: it)?|confirm)$/i.test(t) || yes ? remove(data.load, 'delete') : null;
    if (step === 'dat_down') return /^(?:(?:take|pull) (?:it|them) (?:off|down)(?: (?:of |from )?dat)?|remove (?:it |them )?from dat)$/i.test(t) || yes ? datSelect(data) : null;
    if (step === 'dat_delete') {
      if (/^(?:delete them|delete it|yes,? delete(?: them)?|confirm)$/i.test(t) || yes) {
        const r = await hands.call('click', { id: data.tab, text: 'Delete' });
        return done(`I pressed “${r.label}” on DAT. If DAT asks you to confirm, that one is yours.`);
      }
      return null;
    }
    return null;
  }

  /* ---------- new requests ---------- */
  async function start(t) {
    let m;
    if (looksLikeLoad(t)) { const w = live()?.step === 'details' ? s.data : {}; return fromPage(w, t) || read(w, t); }
    if (/^(?:grab|read|get|use|post|pull) (?:this|the|that) load(?: (?:on (?:my |the )?screen|from (?:this|the) page))?$/i.test(t)) {
      if (!hands.available()) return done('Reading another tab needs the JARVIS Hands extension. Copy the load details and paste them here.');
      progress('Reading the page…');
      const page = await hands.call('page', { url: cfg().boardUrl || '' });
      const w = live()?.step === 'details' ? s.data : {};
      return fromPage(w, page.selection && looksLikeLoad(page.selection) ? page.selection : page.text)
        || done('I don’t see load details with “Pickup:” and “Delivery:” on that page. Open the load, or select its text, and ask again.');
    }
    if ((m = t.match(/^this is (?:my |the )?(load ?board|dat(?: upload)?(?: page)?)$/i))) {
      if (!hands.available()) return done('I need the JARVIS Hands extension to see which page you mean.');
      const page = await hands.call('page', {});
      const isDat = /dat/i.test(m[1]) && !/load/i.test(m[1]);
      settings.set({ [isDat ? 'datUrl' : 'boardUrl']: page.url.split(/[?#]/)[0] });
      return done(`Saved ${origin(page.url)} as your ${isDat ? 'DAT page' : 'load board'}.`);
    }
    if ((m = t.match(/^(?:always )?(?:post|set) (?:the )?weight (?:as |at |to )?([\w ,.]+?)(?: from now on| every time)?$/i)) && /always|from now on|every time/i.test(t)) {
      const v = parseNumber(m[1]); if (v) { settings.set({ weight: v }); return done(`I’ll post ${lbs(v)} from now on. Say “stop changing the weight” to undo that.`); }
    }
    if (/^(?:stop changing (?:the )?weights?|ask me (?:about )?the weight)$/i.test(t)) { settings.set({ weight: 0 }); return done('I’ll ask about the weight again.'); }

    if ((m = t.match(/^(?:download|export|save)(?: me)? (?:the |my |all (?:the )?)?(?:(.+?) )?(?:dat )?(?:csvs?|dat files?)(?: for (.+))?$/i))) {
      const which = m[2] || m[1];
      if (!which || /^(?:dat|all|everything|whole board)$/i.test(which)) { const file = await exportFor(); return saveFile(file); }
      const lane = parseLane(which, now());
      if (!lane.from || !lane.to) return null;
      const loads = (await fs.call('find', { from: lane.from, to: lane.to })).loads;
      if (!loads.length) return done(`I don’t see ${lane.from.name} to ${lane.to.name} on the board.`);
      return saveFile(await exportFor(loads.map(l => l.id)));
    }
    if (/^(?:upload|put|send) (?:the |my |all (?:the )?)?(?:dat )?(?:csvs?|files?|loads|postings)(?: (?:to|on|onto) dat)?$/i.test(t) && /dat|csv/i.test(t)) return upload(await exportFor());
    if (/^(?:upload|put) (?:it|that)(?: (?:to|on|onto))? dat$/i.test(t) && last?.file) return upload(last.file);
    if (/^(?:(?:take|pull) (?:it|them) (?:off|down)(?: (?:of |from )?dat)?|remove (?:it|them) from dat)$/i.test(t) && last?.lanes) return datSelect(last);

    if ((m = t.match(/^(?:take down|pull down|remove|delete|cancel|cover|mark)\s+(.+)$/i))) {
      let rest = m[1], how = /^(?:delete|cancel)/i.test(t) ? 'delete' : /^cover/i.test(t) ? 'covered' : '', rate = 0;
      const cov = rest.match(/\b(?:as |is )?covered(?: at (\S+))?/i);
      if (cov) { how = 'covered'; rate = cov[1] ? parseNumber(cov[1]) || 0 : 0; rest = rest.replace(cov[0], ' '); }
      else if (how === 'covered') { const at = rest.match(/\bat (\$?[\d,]+)/i); if (at) { rate = parseNumber(at[1]); rest = rest.replace(at[0], ' '); } }
      const lane = parseLane(rest.replace(/\b(?:the |my )?(?:postings?|loads?)\b(?: (?:for|from))?/gi, ' ').trim(), now());
      if (lane.from && lane.to) return takeDown(lane, how, rate);
      return null;
    }
    if (/^(?:what(?:'s| is)|show(?: me)?|list|read)(?: me)? (?:on )?(?:my |the )?(?:freight |load )board$|^freight status$|^(?:show|list) (?:my )?(?:loads|postings)$/i.test(t)) {
      const { loads } = await fs.call('find', {});
      return done(loads.length ? `${loads.length} load${loads.length > 1 ? 's' : ''} on the board.` : 'Your Freight Signal board is empty.',
        { list: loads.slice(0, 15).map(l => `${l.title}, ${l.pickup}${l.targetRate ? `, ${money(l.targetRate)}` : ''}${l.posted ? '' : ' (not uploaded yet)'}`) });
    }
    if ((m = t.match(/^(?:change|set|update) (?:the )?(rate|weight) (?:on|for|of) (.+) to (\$?[\w ,.]+)$/i))) {
      const lane = parseLane(m[2], now()), v = parseNumber(m[3]);
      if (!lane.from || !lane.to || !v) return null;
      const { loads } = await fs.call('find', { from: lane.from, to: lane.to });
      if (loads.length !== 1) return done(loads.length ? `There are ${loads.length} ${lane.from.name} to ${lane.to.name} loads. Change it on the load board.` : 'I don’t see that lane on the board.');
      await fs.call('update', { id: loads[0].id, [m[1].toLowerCase()]: v });
      last = { title: loads[0].title, file: await exportFor([loads[0].id]) };
      return ask('upload', { file: last.file }, `${loads[0].title} now has ${m[1].toLowerCase() === 'rate' ? money(v) : lbs(v)}. DAT still shows the old one until you upload again. Say “upload it to DAT”.`);
    }
    if ((m = t.match(/^(?:re ?)?post (.+)$|^(?:find|pull up|grab|get|load)(?: me)? (?:the |a )?load (?:from )?(.+)$/i))) {
      const lane = parseLane(m[1] || m[2], now());
      if (lane.from && lane.to) return post(lane, t);
    }
    return null;
  }

  async function handle(text, { named = true } = {}) {
    const raw = String(text || '').trim();
    const t = looksLikeLoad(raw) ? raw : raw.replace(/^(?:hey |ok |okay )?jarvis[ ,]+/i, '').replace(/^(?:please |can you |could you )+/i, '').replace(/[.!?]+$/, '').replace(/\s+please$/i, '').trim();
    try {
      if (live() && !looksLikeLoad(t)) { const r = await answer(t, { named }); if (r) return r; }
      return await start(t);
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
      case 'upload': return /^(?:upload|download|put it on dat|send it to dat)/i.test(t);
      case 'attached': case 'live': return /^(?:(?:press|click|hit) upload|it'?s (?:up|posted|live)|posted|uploaded)$/i.test(t);
      case 'how': return /^(?:(?:it'?s |it was )?covered\b|delete(?: it)?$)/i.test(t);
      case 'delete': return /^delete it$/i.test(t);
      case 'dat_down': return /^(?:(?:take|pull) (?:it|them) (?:off|down)|remove (?:it |them )?from dat)/i.test(t);
      case 'dat_delete': return /^delete (?:them|it)$/i.test(t);
      default: return false;
    }
  }
  return { handle, expects, pending: () => live()?.step || '', reset: () => { s = null; } };
}

/** Origin/destination pairs in a DAT CSV, found by its header names. */
export function lanesIn(csv) {
  const rows = String(csv).trim().split('\n').map(l => (l.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g) || []).map(c => c.replace(/,$/, '').replace(/^"|"$/g, '')));
  const at = re => rows[0].findIndex(h => re.test(h));
  const oc = at(/^origin city/i), os = at(/^origin state/i), dc = at(/^dest.*city/i), ds = at(/^dest.*state/i);
  return rows.slice(1).map(r => [{ city: r[oc], state: r[os] }, { city: r[dc], state: r[ds] }]);
}
