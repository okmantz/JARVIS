// What did you ask Freight Signal to do, and to which load? Pure functions, no browser.
// Instead of fixed sentences: find the action word, pull out the new value, then match what is left against the loads on your board.
import { STATES, parseNumber, takeDate } from './freighttext.js';

/** Fix what speech recognition gets wrong about freight words, and drop the politeness. */
export function tidySpeech(text) {
  return String(text || '').trim()
    .replace(/[’‘]/g, "'").replace(/[.!?]+$/, '')
    .replace(/^(?:hey |ok |okay )?jarvis[ ,]+/i, '')
    .replace(/^(?:(?:please|now|also|and|go ahead and|can you|could you|would you|i need you to|i want you to|let'?s)[ ,]+)+/i, '')
    .replace(/[ ,]+(?:please|for me|now|real quick)$/i, '')
    .replace(/\b(?:on|in|from|inside) freight ?signal\b/gi, ' ')
    .replace(/\b(?:c[ .]?s[ .]?v(?:'?s)?|see ?s ?v|csb)\b/gi, m => (/s$/i.test(m) && !/^c[ .]?s[ .]?v$/i.test(m) ? 'csvs' : 'csv'))
    .replace(/\bd\.a\.t\.?/gi, 'DAT')
    .replace(/\bcar (?=out ?reach)/gi, 'carrier ').replace(/\bout reach\b/gi, 'outreach')
    .replace(/\bauto[- ]?rescue\b/gi, 'auto rescue').replace(/\bre[- ]shuffle/gi, 'reshuffle')
    // "delete the California Nevada post it" is "posting"
    .replace(/^((?:delete|remove|take down|pull down|cancel|kill|get rid of)\b.*?)\s+(?:post it|posted|post in|post)$/i, '$1 posting')
    .replace(/\s+/g, ' ').trim();
}

const AMBIGUOUS_CODES = new Set(['in', 'or', 'me', 'ok', 'hi', 'la', 'on', 'de', 'co', 'al', 'oh', 'id', 'ma', 'pa', 'mi', 'so']);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const low = s => String(s ?? '').toLowerCase().trim();

/** Every place named in a phrase, in order: [{ city, state, start, end }]. City and the state right after it count as one. */
export function mentions(phrase, loads = []) {
  const text = String(phrase || '');
  const terms = [];
  const addCity = (city, state) => { if (city) terms.push({ re: new RegExp(`\\b${esc(low(city)).replace(/\\?\./g, '\\.?')}\\b`, 'gi'), city: low(city), state, len: city.length + 100 }); };
  for (const l of loads) for (const r of [{ from: `${l.originCity}, ${l.originState}`, to: `${l.destCity}, ${l.destState}` }, ...(l.rows || [])])
    for (const end of [r.from, r.to]) { const [c, s] = String(end).split(',').map(x => x.trim()); addCity(c, s); }
  for (const [code, name] of Object.entries(STATES)) {
    terms.push({ re: new RegExp(`\\b${name}\\b`, 'gi'), city: '', state: code, len: name.length });
    // Two letters: capitals always count, lower case only when it isn't also an English word.
    terms.push({ re: new RegExp(`\\b${code}\\b`, AMBIGUOUS_CODES.has(code.toLowerCase()) ? 'g' : 'gi'), city: '', state: code, len: 2 });
  }
  const found = [];
  for (const t of terms.sort((a, b) => b.len - a.len)) {
    for (const m of text.matchAll(t.re)) {
      const start = m.index, end = start + m[0].length;
      if (!found.some(f => start < f.end && end > f.start)) found.push({ city: t.city, state: t.state, start, end });
    }
  }
  found.sort((a, b) => a.start - b.start);
  const out = [];
  for (const m of found) {
    const prev = out.at(-1);
    if (prev?.city && !m.city && m.state === prev.state && /^[ ,]*$/.test(text.slice(prev.end, m.start))) { prev.end = m.end; continue; }
    out.push({ ...m });
  }
  return out;
}

const fits = (m, city, state) => (m.city ? m.city === low(city) && (!m.state || m.state === state) ? 2 : 0 : m.state === state ? 1 : 0);
function score(ms, from, to) {
  const [fc, fs] = from, [tc, ts] = to;
  if (ms.length === 1) return Math.max(fits(ms[0], fc, fs), fits(ms[0], tc, ts));
  let best = 0;
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = fits(ms[i], fc, fs), b = fits(ms[j], tc, ts);
    if (a && b) best = Math.max(best, 10 + a + b); // both ends beat one end
  }
  return best;
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
// Words that say nothing about which load. Anything left over means "you named something I don't know".
const FILLER = new Set(('a an the this that these those it its them current same my our your all every everything each of on off for to from in at with and '
  + 'load loads posting postings post posts lane lanes freight board signal one ones whole entire please now just new dat csv csvs file files '
  + 'pickup pick up delivery drop rate price weight date time appointment broker carriers carrier trucks truck area there here is as be so').split(' '));

/**
 * Which loads does this phrase mean?
 * -> { loads, how } how: 'lane' | 'broker' | 'all' | 'ordinal' | 'implied' | 'none' | 'unknown'
 */
export function findLoads(phrase, board, lastId = '') {
  const loads = board.loads || [], text = ` ${String(phrase || '')} `;
  let rest = low(text).replace(/'s\b/g, ' ');
  // whose board
  for (const b of board.brokers || []) {
    const names = [b, ...b.split(/\s+/)].filter(n => n.length > 2).map(low);
    const hit = names.find(n => new RegExp(`\\b${esc(n)}(?:s)?\\b`).test(rest));
    if (hit) return { how: 'broker', broker: b, loads: loads.filter(l => low(l.broker) === low(b)) };
  }
  if (/\bunassigned\b/.test(rest)) return { how: 'broker', broker: '', loads: loads.filter(l => !l.broker) };

  const ms = mentions(text, loads);
  const [date, noDate] = takeDate(rest);
  const onDate = list => (date && list.length > 1 ? list.filter(l => String(l.pickup).includes(date)) : list);
  if (ms.length) {
    const rank = rows => {
      const scored = loads.map(l => ({ l, s: rows(l) })).filter(x => x.s > 0);
      const top = Math.max(0, ...scored.map(x => x.s));
      return scored.filter(x => x.s === top && (ms.length < 2 || x.s > 10)).map(x => x.l);
    };
    let hit = rank(l => score(ms, [l.originCity, l.originState], [l.destCity, l.destState]));
    // Not the headline lane? Maybe one of the nearby cities.
    if (!hit.length) hit = rank(l => Math.max(0, ...(l.rows || []).map(r => score(ms, r.from.split(',').map(x => x.trim()), r.to.split(',').map(x => x.trim())))));
    return { how: hit.length ? 'lane' : 'none', loads: onDate(hit), places: ms.map(m => m.city || STATES[m.state]) };
  }
  if (/\b(?:all|every|everything|whole|entire)\b/.test(rest)) return { how: 'all', loads };
  const ord = rest.match(new RegExp(`\\b(${ORDINALS.join('|')}|last)\\b (?:load|one|lane)`));
  if (ord) { const l = ord[1] === 'last' ? loads.at(-1) : loads[ORDINALS.indexOf(ord[1])]; return { how: l ? 'ordinal' : 'none', loads: l ? [l] : [] }; }

  const leftover = noDate.replace(/[^a-z ]+/g, ' ').split(/\s+/).filter(w => w && !FILLER.has(w));
  if (leftover.length) return { how: 'unknown', loads: [], words: leftover.join(' ') };
  if (date) { const l = loads.filter(x => String(x.pickup).includes(date)); return { how: l.length ? 'lane' : 'none', loads: l, places: [date] }; }
  const last = loads.find(l => l.id === lastId);
  return { how: 'implied', loads: last ? [last] : loads };
}

/* ---------- values ---------- */
const NUMBER = '\\$?\\d[\\d,]*(?:\\.\\d+)?(?: ?(?:k\\b|thousand|grand|hundred))?';
const WORD_NUMBER = '(?:(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -]?(?:and )?|(?:hundred|thousand|grand)[ -]?(?:and )?)+';
const AMOUNT = `(?:${NUMBER}|\\b${WORD_NUMBER}\\b)`;
const clock = (h, m, ap) => {
  let hh = +h;
  if (hh > 23 || +(m || 0) > 59) return '';
  if (/^p/i.test(ap || '') && hh < 12) hh += 12; else if (/^a/i.test(ap || '') && hh === 12) hh = 0;
  return `${String(hh).padStart(2, '0')}:${m || '00'}`;
};
/** "8am", "08:00 to 17:00", "8 to 5 pm" -> ["08:00 - 17:00", phrase without it]. A bare number is only a time when asked for one. */
export function takeTime(text, bare = false) {
  const t = String(text).replace(/\bnoon\b/gi, '12:00').replace(/\bmidnight\b/gi, '00:00');
  const one = '(\\d{1,2})(?::(\\d{2}))? ?(a\\.?m\\.?|p\\.?m\\.?)?';
  const re = new RegExp(`(?:\\b(?:at|from|between|to|window(?: of)?) )?\\b${one}(?: ?(?:-|–|to|until|till|and) ?${one})?(?![\\d/,])`, 'gi');
  for (const m of t.matchAll(re)) {
    const [all, h1, m1, a1, h2, m2, a2] = m;
    if (!m1 && !a1 && !m2 && !a2 && !bare) continue;
    let first = clock(h1, m1, a1 || (a2 && +h1 <= +h2 ? a2 : ''));
    let second = h2 ? clock(h2, m2, a2) : '';
    if (second && !a2 && second < first && +h2 < 12) second = clock(+h2 + 12, m2); // "8 to 5"
    if (!first) continue;
    return [second ? `${first} - ${second}` : first, `${t.slice(0, m.index)} ${t.slice(m.index + all.length)}`.replace(/\s+/g, ' ').trim()];
  }
  return ['', t];
}
const EQUIPMENT = [[/power[- ]?only/, 'PO'], [/step[- ]?deck/, 'SD'], [/hot[- ]?shot/, 'HS'], [/conestoga/, 'CN'], [/low[- ]?boy/, 'LB'], [/box truck|straight truck/, 'SB'], [/reefer|refrigerated/, 'R'], [/flat ?bed/, 'F'], [/dry van|\bvan\b/, 'V']];
const PAGES = [[/cover (?:log|history)/, 'covers'], [/cover desk/, 'coverdesk'], [/spare/, 'spare'], [/carrier (?:database|list|page)|^carriers$/, 'carriers'], [/customers?/, 'customers'], [/inquir/, 'inquiry'], [/drafts?/, 'drafts'], [/truck board/, 'trucks'], [/load rescue/, 'rescue'], [/lane intel/, 'lanes'], [/channels?/, 'channels'], [/team/, 'team'], [/zip map/, 'zipmap'], [/user manual/, 'manual'], [/(?:system|settings) ?(?:page)?$/, 'system'], [/^(?:freight signal )?home$/, 'home'], [/(?:load|freight) board|^freight ?signal$/, 'board']];

const NOUNS = /\b(?:load|loads|posting|postings|lane|csv|csvs|dat|freight|carriers?|outreach|auto rescue|reshuffle|covered|truck check|call list|rate ?view|cover log|load board|freight board|broker)\b/i;
const HERE = /\b(?:this|that|it|them|these|those)\b/i;

/**
 * -> { op, about, strong, ...values } or null when this isn't about Freight Signal.
 * `about` is the part that names the load. `strong` means it is clearly freight even without knowing the board.
 */
export function interpret(text, { hasLast = false, now = new Date() } = {}) {
  const raw = tidySpeech(text);
  const t = raw.toLowerCase();
  if (!t || /^(?:re ?)?post\b|^(?:grab|read|get|pull|use) (?:this|the|that) load\b/.test(t) || /^(?:what|how|why|when|who)\b.*\b(?:mean|work|should|would)\b/.test(t)) return null;
  const places = mentions(raw).length;
  const strong = NOUNS.test(t) || places >= 2 || /\b(?!chess\b|white\b)[a-z]+'s (?:board|tab)\b/.test(t) && !/\b(?:chess|vision|mood|score) ?board\b/.test(t);
  const out = (op, extra = {}) => ({ op, about: raw, strong, ...extra });
  // Commands that are only freight when the words say so, or when you are clearly still talking about a load.
  const ok = strong || (hasLast && HERE.test(t));
  let m;

  if (/^(?:(?:are you )?connected to|check|test|connect(?: to)?|can you see|link(?: to)?) (?:the )?freight ?signal(?: connection)?$|^freight signal (?:status|connection)$/i.test(text.trim().replace(/^(?:hey )?jarvis[ ,]+/i, '').replace(/[.?!]+$/, ''))) return out('check', { strong: true });
  if (/^(?:freight(?: signal)? (?:help|commands)|what can you do (?:on|with) freight(?: signal)?)$/.test(t)) return out('help', { strong: true });
  if (/^(?:undo|undo (?:that|it|the last (?:one|change))|(?:bring|put) (?:it|that|them|the load) back|restore (?:it|that|the load))$/.test(t)) return hasLast ? out('undo') : null;
  if (/\bhow many\b.*\bcover|\bmy (?:cover )?(?:pace|numbers)\b|\bcovers (?:today|this week)\b/.test(t) && !/^(?:show|open|go to)\b/.test(t)) return out('stats', { strong: true });

  // ----- files -----
  if ((m = t.match(/^(?:download|export|save|pull|get|give me|send me)\b(.*)\b(?:csvs?|dat files?)\b(.*)$/))) {
    const which = `${raw.slice(raw.search(/\s/) + 1)}`;
    const posting = which.match(/\bposting ([a-c]-[a-c])\b/i)?.[1]?.toUpperCase();
    return out('csv', { about: which.replace(/\bposting [a-c]-[a-c]\b/i, ' ').replace(/\b(?:dat (?:files?)?|csvs?)\b/gi, ' '), posting, strong: true });
  }
  if (/^(?:upload|put|send|push)\b/.test(t) && /\b(?:dat|csvs?)\b/.test(t)) return out('upload', { about: raw.replace(/^\S+\s*/, '').replace(/\b(?:(?:to|on|onto) )?dat\b|\bcsvs?\b/gi, ' '), strong: true });

  // ----- work the load -----
  if (/\bauto rescue\b/.test(t)) {
    const cap = t.match(new RegExp(`\\b(?:up to|max(?:imum)?(?: of| rate)?|cap(?:ped)?(?: at)?|limit(?: of)?) (${AMOUNT})`));
    return out('rescue', { on: !/\b(?:stop|cancel|end|pause|turn off|kill|disable)\b/.test(t), fast: /\bfast\b/.test(t), maxRate: cap ? parseNumber(cap[1]) || 0 : 0,
      about: raw.replace(/\bauto rescue\b/i, ' ').replace(cap ? new RegExp(esc(cap[0]), 'i') : /$^/, ' ').replace(/\b(?:start|stop|cancel|end|pause|turn|enable|disable|run|begin|kill|off|fast)\b/gi, ' ') });
  }
  if (/\breshuffle\b|\bshuffle (?:the |these |those |my |all )?(?:\S+ ){0,4}?(?:postings?|loads?|cities)\b|^shuffle (?:it|them)$/.test(t) && (ok || /postings?|reshuffle/.test(t)))
    return out('reshuffle', { wider: /\bwider\b|further|farther/.test(t), about: raw.replace(/\b(?:re)?shuffle\b|\bwider\b|\bfurther\b|\bfarther\b|\bcities\b|\bnew\b/gi, ' ') });
  if (/\b(?:build|make|create)\b.*\b(?:matrix|3 ?(?:x|by) ?3|nine postings|9 postings)\b/.test(t)) return out('matrix', { about: raw.replace(/\b(?:build|make|create|matrix|3 ?(?:x|by) ?3|nine|9)\b/gi, ' '), strong: true });
  if (/\b(?:lane scan)\b/.test(t)) return out('laneScan', { strong: true });
  if (/\boutreach\b|^(?:e-?mail|draft(?: e-?mails)? to|reach out to)\b.*\bcarriers\b|\bsecond wave\b/.test(t))
    return out('outreach', { wave2: /\b(?:second|another|2nd) (?:wave|round)\b/.test(t), strong: true, about: raw.replace(/\b(?:start|run|do|send|begin|kick off|carrier|carriers|outreach|e-?mail|draft|reach out|second|another|2nd|wave|round)\b/gi, ' ') });
  if (/\btruck check\b|\bwho (?:has|'s got) (?:a )?trucks?\b|\bask (?:my )?carriers\b.*\btrucks?\b/.test(t))
    return out('truckCheck', { strong: true, about: raw.replace(/\b(?:run|do|send|start|truck check|who|has|got|a|trucks?|ask|carriers)\b/gi, ' ') });
  if (/\b(?:dat )?find trucks\b|\b(?:find|search(?: for)?) (?:trucks|carriers) on dat\b/.test(t))
    return out('datTrucks', { strong: true, about: raw.replace(/\b(?:open|dat|find|search|for|trucks|carriers)\b/gi, ' ') });
  if (/\bcall list\b|\bwho (?:should|can) i call\b/.test(t))
    return out('carriers', { phones: true, strong: true, about: raw.replace(/\b(?:show|open|get|pull up|give me|me|call list|who|should|can|i|call)\b/gi, ' ') });
  if (/^(?:find|show|get|pull up|list|search(?: for)?|look for|who are)\b.*\b(?:carriers|trucks)\b/.test(t) && !/database|board|companies hiring/.test(t))
    return out('carriers', { strong: true, about: raw.replace(/\b(?:find|show|get|pull up|list|search|look|who|are|me|some|available|carriers|trucks|near|around|by)\b/gi, ' ') });
  if (/\b(?:copy|read)\b.*\b(?:load )?(?:details|info)\b|^read (?:me )?(?:the |this )?.*\bload$/.test(t) && ok)
    return out('details', { copy: /\bcopy\b/.test(t), about: raw.replace(/\b(?:copy|read|me|load details|load info|details|info|out)\b/gi, ' ') });
  if (/\b(?:repl(?:y|ies|ied)|inquir(?:y|ies)|responses?)\b/.test(t) && /\b(?:any|who|check|show|read)\b/.test(t) && !/e-?mail|text/.test(t) && ok)
    return out('replies', { about: raw.replace(/\b(?:any|who|has|check|show|read|me|the|repl\w+|inquir\w+|responses?|have|we|i|got)\b/gi, ' ') });
  if (/\bsave\b.*\bspare\b/.test(t)) return out('saveSpare', { strong: true, about: raw.replace(/\b(?:save|to|as|a|spare|load details)\b/gi, ' ') });
  if ((m = raw.match(/^(?:add|create|make)(?: a)? (?:new )?broker(?: tab)?(?: named| called| for)? (.+)$/i))) return out('addBroker', { name: m[1].trim(), strong: true });

  // ----- change the load -----
  if ((m = raw.match(/^(?:add|put|set|leave|make)(?: a)? (?:reply )?note(?: (?:on|to|for) (.+?))?\s*(?::|\bsaying\b|\bthat says\b)\s*(.+)$/i)) && (ok || /load|lane/.test(t) || mentions(m[1] || '').length))
    return out('update', { field: 'note', value: m[2].trim(), about: m[1] || '', strong: true });
  if ((m = t.match(/^(?:assign|give|move|transfer)\b (.+?) (?:to|over to) (.+?)(?:'s)?(?: board| tab)?$/)) && !/\b(?:pick ?up|delivery|date|time|rate|weight)\b/.test(t) && (/\b(?:board|broker|tab)\b/.test(t) || (ok && /^(?:assign|give|transfer)/.test(t))))
    return out('update', { field: 'broker', value: m[2], about: raw.slice(t.indexOf(m[1]), t.indexOf(m[1]) + m[1].length) });
  if (/\bconfirm\b.*\btarget\b/.test(t)) return out('confirmTarget', { strong: true, about: raw.replace(/\b(?:confirm|target|rate)\b/gi, ' ') });
  if ((m = t.match(new RegExp(`\\bdat (?:average|avg)\\b.*?(${AMOUNT})`)))) return out('datAvg', { value: parseNumber(m[1]), strong: true, about: raw.replace(new RegExp(esc(m[0]), 'i'), ' ').replace(/\b(?:set|is|to|of|the)\b/gi, ' ') });

  const takes = /^(?:change|set|update|make|move|push|switch|edit|reschedule|bump|raise|increase|lower|drop|decrease|reduce|add|take|put|remove|clear|post)\b/.test(t);
  const rateTalk = /\b(?:rate|price|pay|money)\b/.test(t) || /\$\s?\d/.test(t);
  if (takes && rateTalk && !/\bpick ?up|\bdelivery/.test(t)) {
    if (/^(?:remove|clear|take (?:off|out)|drop)\b.*\b(?:the )?(?:rate|price)\b/.test(t) && !new RegExp(`\\bby ${AMOUNT}`).test(t))
      return ok ? out('update', { field: 'clearRate', about: raw.replace(/\b(?:remove|clear|take|off|out|drop|rate|price)\b/gi, ' ') }) : null;
    const up = /^(?:raise|bump|increase|add|up)\b/.test(t), down = /^(?:lower|drop|decrease|reduce|take)\b/.test(t);
    const by = t.match(new RegExp(`\\bby (${AMOUNT})`)) || (/^(?:add|take)\b/.test(t) ? t.match(new RegExp(`^(?:add|take) (${AMOUNT})`)) : null);
    if (by && (up || down)) {
      const v = parseNumber(by[1]);
      return v && ok ? out('reprice', { step: up ? v : -v, about: raw.replace(new RegExp(esc(by[0]), 'i'), ' ').replace(/\b(?:raise|bump|increase|add|up|lower|drop|decrease|reduce|take|rate|price|pay|money|off|up)\b/gi, ' ') }) : null;
    }
    const all = [...t.matchAll(new RegExp(`\\b(?:from|to|at|of|is) (${AMOUNT})|(\\$ ?\\d[\\d,.]*k?)`, 'g'))];
    const to = [...all].reverse().find(x => !x[0].startsWith('from')) || null;
    const trailing = t.match(new RegExp(`(${AMOUNT})(?: dollars| bucks)?$`));
    const value = parseNumber((to && (to[1] || to[2])) || trailing?.[1] || '');
    if (!value || !(ok || /\b(?:rate|price)\b/.test(t) && places)) return null;
    let about = raw;
    for (const x of t.matchAll(new RegExp(`(?:\\b(?:from|to|at|of|is) )?(?:\\$ ?)?${AMOUNT}(?: dollars| bucks)?`, 'g'))) about = about.replace(new RegExp(esc(x[0]), 'i'), ' ');
    return out('update', { field: 'rate', value, about: about.replace(/\b(?:change|set|update|make|move|switch|edit|bump|raise|increase|lower|decrease|reduce|add|put|post|rate|price|pay|money|a|with|dat)\b/gi, ' ') });
  }
  if (takes && /\bweight\b|\b(?:pounds|lbs)\b/.test(t) && !/every|always|from now on/.test(t)) {
    const v = [...t.matchAll(new RegExp(`(${AMOUNT})(?: ?(?:pounds|lbs))?`, 'g'))].at(-1);
    let value = v ? parseNumber(v[1]) : 0;
    if (value && value < 100) value *= 1000;
    // Right after working a load, "change the weight to 42k" means that load. "My weight" never does.
    const follow = ok || (hasLast && value >= 1000 && !/\bmy weight\b/.test(t));
    if (value >= 100 && value <= 80000 && follow) return out('update', { field: 'weight', value, about: raw.replace(new RegExp(`(?:\\b(?:from|to|at|of|is) )?${esc(v[0])}`, 'i'), ' ').replace(/\b(?:change|set|update|make|switch|edit|weight|pounds|lbs)\b/gi, ' ') });
    return null;
  }
  if (takes && /\b(?:pick ?up|delivery|deliver|drop ?off|appointment|appt)\b/.test(t) && (ok || places)) {
    const kind = /\bdeliver|\bdrop ?off/.test(t) ? 'delivery' : 'pickup';
    let [time, rest] = takeTime(raw, /\btime\b|\bappointment\b|\bappt\b/.test(t));
    const [date, without] = takeDate(rest.replace(/\b(?:to|until|for|on) (?=(?:today|tomorrow|tonight|next |monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}\/))/gi, ''), now);
    if (!date && !time) return null;
    return out('update', { field: kind, date, time, about: without.replace(/\b(?:change|set|update|make|move|push|switch|edit|reschedule|pick ?up|delivery|deliver|drop ?off|date|time|appointment|appt|window|back)\b|\b(?:to|at)\s*$/gi, ' ') });
  }
  if (takes && /\b(?:equipment|trailer|truck type)\b|\b(?:to|a) (?:reefer|flat ?bed|dry van|step ?deck|power ?only|conestoga|hot ?shot)\b/.test(t)) {
    const tail = t.match(/\b(?:to|a|an)\s+([a-z -]+)$/)?.[1] || t;
    const eq = EQUIPMENT.find(([re]) => re.test(tail));
    if (eq && ok) return out('update', { field: 'equip', value: eq[1], about: raw.replace(new RegExp(eq[0].source, 'i'), ' ').replace(/\b(?:change|set|update|make|switch|edit|equipment|trailer|type)\b|\b(?:to|a|an)\s*$/gi, ' ') });
  }
  if ((m = t.match(/\b(high|medium|low) priority\b|\bpriority\b.*?\b(high|medium|low)\b/)) && takes && ok) {
    const value = m[1] || m[2];
    return out('update', { field: 'priority', value: value[0].toUpperCase() + value.slice(1), about: raw.replace(/\b(?:change|set|update|make|mark|priority|high|medium|low)\b|\b(?:to|as)\s*$/gi, ' ') });
  }
  if ((m = t.match(/\bcontact(?: method)?\b.*?\b(phone|e-?mail)\b/)) && takes && ok)
    return out('update', { field: 'contact', value: m[1].startsWith('p') ? 'Phone' : 'Email', about: raw.replace(/\b(?:change|set|update|make|switch|contact|method|phone|e-?mail|by|to)\b/gi, ' ') });

  // ----- off the board -----
  if (/\bcovered\b|^cover (?:this|that|it|the)\b/.test(t) && /^(?:mark|cover|set|it'?s|this|that|the|log|we|i|take)\b/.test(t) && !/cover (?:log|desk)/.test(t)) {
    const rate = t.match(new RegExp(`\\b(?:at|for) (${AMOUNT})`)), who = raw.match(/\b(?:by|with)\s+(.+?)(?= (?:at|for) \$?\d|$)/i);
    const about = raw.replace(rate ? new RegExp(esc(rate[0]), 'i') : /$^/, ' ').replace(who ? who[0] : /$^/, ' ').replace(/\b(?:mark|cover|covered|as|is|it'?s|set|log|we|i|take down|has been|was)\b/gi, ' ');
    return ok || /load/.test(t) ? out('cover', { rate: rate ? parseNumber(rate[1]) || 0 : 0, carrier: who?.[1] || '', about }) : null;
  }
  if ((m = t.match(/^(delete|remove|take down|pull down|cancel|kill|get rid of|take|pull)\b(.*)$/))) {
    if ((m[1] === 'take' || m[1] === 'pull') && !/\bdown\b/.test(t)) return null;
    if (/\bdat\b/.test(t) && /\b(?:it|them)\b/.test(t)) return null; // the DAT checklist, handled by the conversation
    if (!strong) return null;
    const row = t.match(/\bposting ([a-c]-[a-c])\b/)?.[1]?.toUpperCase();
    return out(m[1].startsWith('delete') || m[1] === 'remove' || m[1] === 'cancel' ? 'delete' : 'takedown', {
      posting: row, about: raw.replace(/^(?:delete|remove|take down|pull down|cancel|kill|get rid of|take|pull)\b/i, ' ').replace(/\bposting [a-c]-[a-c]\b/i, ' ').replace(/\bdown\b/gi, ' ') });
  }

  // ----- look around -----
  if ((m = t.match(/^(?:show(?: me)?|open|go to|pull up|take me to|switch to|bring up|view|check|see)\s+(?:the |my )?(.+?)$/))) {
    const what = m[1];
    if (/rate ?view|market rate/.test(what)) return out('link', { link: 'rateView', about: raw.replace(/^.*?(?:rate ?view|market rate)/i, ' '), strong: true });
    if (/\bmap\b|\broute\b|companies/.test(what) && (ok || places) && !/zip map|world map/.test(what)) return out('link', { link: /route/.test(what) ? 'route' : 'maps', about: what.replace(/\b(?:map|route|companies|for|of)\b/g, ' ') });
    const page = PAGES.find(([re]) => re.test(what));
    if (page && !/loads? (?:from|to)\b/.test(what)) return out('page', { page: page[1], about: what, strong: true });
    if (/'s (?:board|loads|tab)$|\bboard$/.test(what)) return out('show', { about: what, brokerOnly: true, strong: /'s/.test(what) });
    if (/\b(?:load|lane)$/.test(what)) return out('show', { about: what, strong: true });
  }
  return null;
}
