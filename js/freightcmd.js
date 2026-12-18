// What did you ask Freight Signal to do, and to which load? Pure functions, no browser.
// Instead of fixed sentences: find the action word, pull out the new value, then match what is left against the loads on your board.
import { STATES, parseNumber, takeDate, parseLane } from './freighttext.js';
import { similarity } from './phonetic.js';
import { STATE_NICKNAMES } from './states.js';
import { postingSelector, pageFor, assignTo, clickPlan, choosePlan } from './freightlang.js';

const GRID_LETTER = w => ({ see: 'C', sea: 'C', bee: 'B', be: 'B' }[String(w).toLowerCase()] || String(w).toUpperCase());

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
    // "this post it", "all the post ins": nobody means "post it" after those words
    .replace(/\b(this|that|the|these|those|each|every|all|first|second|third|fourth|fifth|last|other|which)\s+(?:post[ -]?its?|post in|post ?ing it)\b/gi, '$1 posting')
    .replace(/\b(all|the|these|those|every|both|nine|9|three|3|other)\s+(?:post[ -]?ins|post ings|post inks?)\b/gi, '$1 postings')
    // spoken grid names: "posting b c", "posting bc", "posting b dash c", "posting be see" -> "posting B-C"
    .replace(/\b(postings?|rows?)\s+(a|b|c|see|sea|bee|be)\s*(?:-|dash|to)?\s*(a|b|c|see|sea|bee|be)\b/gi, (m, w, a, b) => `${w} ${GRID_LETTER(a)}-${GRID_LETTER(b)}`)
    .replace(/\b(postings?|rows?)\s+([abc])([abc])\b/gi, (m, w, a, b) => `${w} ${a.toUpperCase()}-${b.toUpperCase()}`)
    // "upload it to that", "take it off dad": the site is DAT
    .replace(/\b((?:upload|put|send|push|take|pull|remove|delete)\b.*?\b(?:to|on|onto|off|from|of))\s+(?:that|dad|debt|date|dot|dat's)$/i, '$1 DAT')
    .replace(/\s+/g, ' ').trim();
}

/** What is left of a phrase once the command words are gone: just the part that names the load. */
export const tidyAbout = x => String(x || '').replace(/\b(?:post|posting|postings|the|rate|price|of|for|on|in|to|at|with|and|load|lane|a|an|just|only|please)\b/gi, m => (/^(?:of|for|on|in|to|at|with|and)$/i.test(m) ? ' ' : /^(?:post|posting|postings|rate|price|load|lane|just|only|please)$/i.test(m) ? ' ' : m)).replace(/\s+/g, ' ').trim();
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


const SURE_NICK = new Set(['cali', 'calli', 'kali', 'callie', 'calif', 'califor', 'cally', 'colly', 'nevadah', 'texes', 'tennesse', 'kentuckey', 'illinoy']);
const CODE_WORDS = new Set(Object.keys(STATES).map(c => c.toLowerCase()));
/**
 * Speech writes "California Nevada" as "Kelly Nevada" or "County Nevada". Put a state name where a word sounds like one,
 * and where a word sounds like a city that is on the board, put that city. Only words that are not ordinary words are touched.
 */
export function fixPlaceWords(text, cities = []) {
  const src = String(text || '');
  const toks = [...src.matchAll(/[A-Za-z']+/g)];
  const stateWords = new Set(Object.values(STATES).flatMap(n => n.split(' ')));
  const isState = w => stateWords.has(w) || (CODE_WORDS.has(w) && !AMBIGUOUS_CODES.has(w));
  const names = Object.entries(STATES).filter(([c]) => c.length === 2).map(([, n]) => n);
  const cityWords = [...new Set(cities.map(c => low(c)).filter(c => c.length >= 5 && !c.includes(' ')))];
  let out = '', at = 0;
  toks.forEach((m, i) => {
    const w = m[0].toLowerCase(), prev = toks[i - 1]?.[0].toLowerCase(), nxt = toks[i + 1]?.[0].toLowerCase();
    let rep = '';
    const nick = STATE_NICKNAMES[w];
    if (nick && (SURE_NICK.has(w) || isState(prev || '') || isState(nxt || ''))) rep = STATES[nick];
    else if (w.length >= 6 && !isState(w) && !stateWords.has(w)) {
      const sn = names.find(n => !n.includes(' ') && similarity(w, n) >= .88);
      const cw = cityWords.find(c => c !== w && similarity(w, c) >= .9);
      rep = sn || cw || '';
    }
    if (rep) { out += src.slice(at, m.index) + rep; at = m.index + m[0].length; }
  });
  return out + src.slice(at);
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
// Words that say nothing about which load. Anything left over means "you named something I don't know".
const FILLER = new Set(('a an the this that these those it its them current same my our your all every everything each of on off for to from in at with and '
  + 'load loads posting postings post posts lane lanes freight board signal one ones whole entire please now just new dat csv csvs file files '
  + 'pickup pick up delivery drop rate price weight date time appointment broker carriers carrier trucks truck area there here is as be so '
  + 'target equipment equip trailer type reply note priority contact method dollars bucks details info expand open collapse').split(' '));

/**
 * Which loads does this phrase mean?
 * -> { loads, how } how: 'lane' | 'broker' | 'all' | 'ordinal' | 'implied' | 'none' | 'unknown'
 */
export function findLoads(phrase, board, lastId = '') {
  const loads = board.loads || [];
  const text = ` ${fixPlaceWords(String(phrase || ''), loads.flatMap(l => [l.originCity, l.destCity]))} `;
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
const EQUIPMENT = [[/sprinter|cargo van/, 'SV'], [/power[- ]?only/, 'PO'], [/step[- ]?deck/, 'SD'], [/hot[- ]?shot/, 'HS'], [/conestoga/, 'CN'], [/low[- ]?boy/, 'LB'], [/box truck|straight truck/, 'SB'], [/reefer|refrigerated/, 'R'], [/flat ?bed/, 'F'], [/dry van|\bvan\b/, 'V']];
const PAGES = [[/account(?: settings)?|appearance|profile|look and feel/, 'account'], [/cover (?:log|history)/, 'covers'], [/cover desk/, 'coverdesk'], [/spare/, 'spare'], [/carrier (?:database|list|page)|^carriers$/, 'carriers'], [/customers?/, 'customers'], [/inquir/, 'inquiry'], [/drafts?/, 'drafts'], [/truck board/, 'trucks'], [/load rescue/, 'rescue'], [/lane intel/, 'lanes'], [/channels?/, 'channels'], [/team/, 'team'], [/zip map/, 'zipmap'], [/user manual/, 'manual'], [/(?:system|settings) ?(?:page)?$/, 'system'], [/^(?:freight signal )?home$/, 'home'], [/(?:load|freight) board|^freight ?signal$/, 'board']];

const NOUNS = /\b(?:load|loads|posting|postings|lane|csv|csvs|dat|freight|carriers?|outreach|auto rescue|reshuffle|covered|truck check|call list|rate ?view|cover log|load board|freight board|broker)\b/i;
const HERE = /\b(?:this|that|it|them|these|those)\b/i;
// Grid names as people say them: "A-C", "a c", "ac", "a dash c", "see a" (C-A).
const L1 = '(?:[abc]|see|sea|bee|be)';
const LABEL = `(?:${L1}(?:-| |\\s?dash\\s?)${L1}|[abc]{2})`;
const LABELS = `${LABEL}(?:\\s*(?:,|and|&|plus)\\s*${LABEL})*`;
const LABEL_AT = new RegExp(`\\b(?:postings?|rows?)\\s+(${LABELS})(?![a-z0-9])|\\b(?:to|on|for|in)\\s+(?:the\\s+)?(?:postings?\\s+|rows?\\s+)?(${LABELS})(?![a-z0-9])`);
/** "a-c and c-a" -> ['A-C', 'C-A'] */
export function gridLabels(text) {
  const out = [];
  for (const m of String(text).toLowerCase().replace(/dash/g, ' ').matchAll(new RegExp(LABEL, 'g'))) {
    const l = m[0].match(/see|sea|bee|be|[abc]/g).map(GRID_LETTER);
    if (l.length === 2 && !out.includes(l.join('-'))) out.push(l.join('-'));
  }
  return out;
}
// Words that only mean a Freight Signal load, so "change the target rate to 800" works with no load named and nothing worked on yet.
const FS_SPECIFIC = /\b(?:target rate|dat rate|equipment|reply note|copy (?:the )?(?:load )?details|pick ?up (?:date|time)|delivery (?:date|time)|(?:the )?(?:a|b|c)-[abc]\b)/i;

/**
 * -> { op, about, strong, ...values } or null when this isn't about Freight Signal.
 * `about` is the part that names the load. `strong` means it is clearly freight even without knowing the board.
 */
export function interpret(text, { hasLast = false, now = new Date(), inFreight = false } = {}) {
  const raw = tidySpeech(text);
  const t = raw.toLowerCase();
  // Screen commands ("scroll down", "light mode", "click Download all") only mean Freight Signal when you say so, or when it is the page you are on.
  const ctx = inFreight || /\bfreight\b/i.test(String(text || '')) || (/^(?:click|press|tap|hit|push)\b/.test(t) && /\b(?:find trucks|call list|truck check|open map|download all|rate ?view|carriers?|loads?|postings?|lane|board|add load)\b/.test(t));
  // "post A-C and C-A for 900 for California Nevada": an existing load's postings get a rate, nothing new is typed in
  if (/^(?:re ?)?post\b/.test(t)) {
    const sel = postingSelector(t.replace(/^(?:re ?)?post\s+/, ''));
    const amt = t.match(new RegExp(`\\b(?:for|at|with|of)\\s+(${AMOUNT})\\b(?!\\s*(?:miles|mi\\b|pounds|lbs))`));
    // "post madera ca to reno nv for 900" is a new load (the "ca" there is a state), not a rate on posting C-A
    const typed = amt && (() => { const l = parseLane(fixPlaceWords(t.replace(/^(?:re ?)?post\s+/, '').slice(0, Math.max(0, amt.index - 5)) + ' ').trim()); return l.from?.city && l.to?.city && l.from.city.split(' ').length <= 2; })();
    if (sel?.labels.length && amt && !typed && !/\b(?:csv|dat|upload)\b/.test(t)) {
      const value = parseNumber(amt[1]) || 0;
      if (value > 0) {
        const about = tidyAbout(sel.rest.replace(/^post\b/, ' ').replace(new RegExp(esc(amt[0]), 'i'), ' '));
        return { op: 'rates', about, strong: true, labels: sel.labels, value, clear: false };
      }
    }
  }
  if (!t || /^(?:re ?)?post\b|^(?:grab|read|get|pull|use) (?:this|the|that) load\b/.test(t) || /^(?:what|how|why|when|who)\b.*\b(?:mean|work|should|would)\b/.test(t)) return null;
  const places = mentions(raw).length;
  const strong = NOUNS.test(t) || FS_SPECIFIC.test(t) || places >= 2 || /\b(?!chess\b|white\b)[a-z]+'s (?:board|tab)\b/.test(t) && !/\b(?:chess|vision|mood|score) ?board\b/.test(t);
  const out = (op, extra = {}) => ({ op, about: raw, strong, ...extra });
  // Commands that are only freight when the words say so, or when you are clearly still talking about a load.
  const ok = strong || (hasLast && HERE.test(t));
  let m;

  if (/^(?:(?:are you )?connected to|check|test|connect(?: to)?|can you see|link(?: to)?) (?:the )?freight ?signal(?: connection)?$|^freight signal (?:status|connection)$/i.test(text.trim().replace(/^(?:hey )?jarvis[ ,]+/i, '').replace(/[.?!]+$/, ''))) return out('check', { strong: true });
  if (/^(?:freight(?: signal)? (?:help|commands)|what can you do (?:on|with) freight(?: signal)?)$/.test(t)) return out('help', { strong: true });
  if (/^(?:undo|undo (?:that|it|the last (?:one|change))|(?:bring|put) (?:it|that|them|the load) back|restore (?:it|that|the load))$/.test(t)) return hasLast ? out('undo') : null;
  if (/\bhow many\b.*\bcover|\bmy (?:cover )?(?:pace|numbers)\b|\bcovers (?:today|this week)\b/.test(t) && !/^(?:show|open|go to)\b/.test(t)) return out('stats', { strong: true });

  // ----- going to a page, said any way you like -----
  { const pg = pageFor(String(text || '').replace(/^(?:hey |ok |okay )?jarvis[ ,]+/i, ''), { inApp: inFreight });
    if (pg) return out('page', { page: pg.page, about: pg.said, strong: true }); }
  // ----- whose board a load is on -----
  { const a = assignTo(raw);
    if (a && (!a.weak || ok || mentions(a.about).length || /\b(?:load|board)\b/.test(t)))
      return out('update', { field: 'broker', value: a.broker, weak: !!a.weak, about: a.about === 'it' ? '' : a.about, strong: !a.weak }); }
  // ----- on screen: scroll, look, buttons (only when it's Freight Signal you mean) -----
  if (ctx) {
    if ((m = t.match(/^(?:scroll|go|jump|page|move)(?: (?:the )?(?:page|screen))?(?: all the way)? (up|down)(?: (?:a )?(little|bit|lot|page|screen|way))?(?: a (little|bit|lot))?$/)) || (m = t.match(/^page (up|down)$/))) {
      const amount = m[2] || m[3] || '', pages = /little|bit/.test(amount) ? 0.35 : /lot|way/.test(amount) || /all the way/.test(t) ? 1.8 : 0.85;
      return out('scroll', { dir: m[1], pages, strong: true });
    }
    if ((m = t.match(/^(?:scroll|go|jump|take me|get me|back)(?: (?:to|up to|down to))?(?: the)? (top|bottom)(?: of (?:the |this )?(?:page|screen|board))?$/))) return out('scroll', { to: m[1], strong: true });
    if ((m = t.match(/^scroll (?:to|down to|up to) (.+)$/))) return out('scroll', { text: m[1].replace(/^the /, ''), strong: true });
    // looks
    const look = {};
    let said = false;
    if (/\b(?:flip|toggle|swap)\b.*\b(?:theme|mode|colors?|colours?|light|dark)\b|\bother mode\b/.test(t)) { look.mode = 'toggle'; said = true; }
    else if ((m = t.match(/\b(light|dark|auto|automatic)(?: ?mode| theme)\b|\b(?:switch|go|change|set|turn|make it)\b.*?\b(?:to )?(light|dark|auto(?! ?rescue))\b(?! (?:blue|green|red|gold))/)) && !/\b(?:background|skin|accent|icon|picture)\b/.test(t)) { look.mode = (m[1] || m[2]).replace('automatic', 'auto'); said = true; }
    if ((m = t.match(/\b(?:background|backdrop|scene|wallpaper)\b.*?\b(?:to|as|with)\s+(?:the |a |an )?(.+?)(?: background| scene)?$|^(?:use|show|put on|switch to|set) (?:the |a )?(.+?) (?:background|scene|wallpaper)$/))) { look.bg = (m[1] || m[2]).trim(); said = true; }
    else if (/\b(?:no|remove|turn off|hide)(?: the)? (?:background|backdrop|scene|wallpaper)\b/.test(t)) { look.bg = 'plain'; said = true; }
    if ((m = t.match(/\b(?:theme|skin|color scheme|colour scheme|look)\b.*?\b(?:to|as)\s+(?:the |a )?(.+?)(?: theme| skin)?$/)) && !look.mode && !look.bg && !/\b(?:light|dark)$/.test(m[1])) { look.skin = m[1].trim(); said = true; }
    if ((m = t.match(/\b(?:accent(?: colou?r)?|(?:highlight|button) colou?r)\b.*?\b(?:to|as)\s+(.+?)$/))) { look.accent = m[1].replace(/^(?:the |a )/, '').trim(); said = true; }
    if ((m = t.match(/\b(?:icon|avatar|profile (?:picture|pic|photo|icon)|picture|photo|pic)\b.*?\b(?:to|as)\s+(?:the |a |an |my )?(.+?)(?: piece| icon| picture)?$/)) && !/\bbackground\b/.test(t)) { look.pic = m[1].trim(); said = true; }
    if (/\b(?:turn|switch)\b.*\b(?:animations?|motion|effects)\b.*\boff\b|\b(?:stop|no|disable)\b.*\b(?:animations?|motion|effects)\b|\b(?:turn|switch)\b.*\boff\b.*\b(?:animations?|motion|effects)\b/.test(t)) { look.motion = false; said = true; }
    else if (/\b(?:turn|switch)\b.*\bon\b.*\b(?:animations?|motion|effects)\b|\b(?:animations?|motion|effects)\b.*\bon\b|\b(?:enable|start)\b.*\b(?:animations?|motion|effects)\b/.test(t)) { look.motion = true; said = true; }
    if (/\b(?:compact|collapse|shrink|narrow)\b.*\bsidebar\b|\bsidebar\b.*\bcompact\b/.test(t)) { look.sidebar = 'compact'; said = true; }
    else if (/\b(?:full|expand|widen|open)\b.*\bsidebar\b|\bsidebar\b.*\bfull\b/.test(t)) { look.sidebar = 'full'; said = true; }
    if ((m = t.match(/\b(?:text|font) size\b.*?\b(?:to )?(small|default|normal|medium|large|big|bigger|larger)\b|\b(bigger|larger|smaller) (?:text|font)\b/))) { const v = m[1] || m[2]; look.size = /small/.test(v) ? 'sm' : /large|big/.test(v) ? 'lg' : 'md'; said = true; }
    if (said) return out('appearance', { look, strong: true });
    // pressing and typing
    if ((m = t.match(/^(?:what(?:'s| is| are)(?: all)?(?: (?:in|inside|under|on))?|what can i (?:click|press|do)(?: (?:in|on|inside|under))?|show(?: me)?(?: (?:what's|what is))?(?: (?:in|inside))?|list|read(?: me)?|open and (?:show|read|list)|look (?:in|inside|at)|see)(?: (?:all )?(?:of )?(?:the )?)?(?: ?(?:options|choices|items|buttons|controls|everything))?(?: (?:in|inside|under|on|of|from))? ?(?:the )?(.*?)(?: (?:dropdown|drop down|drop-down|menu|options|choices|buttons|controls))?$/)) && /\b(?:dropdown|drop down|drop-down|menu|options|choices|controls|buttons|click)\b/.test(t))
      return out('controls', { text: m[1].replace(/\b(?:the|all|of|what|is|in)\b/g, ' ').replace(/\s+/g, ' ').trim(), strong: true });
    const ch = choosePlan(raw);
    if (ch) return out('choose', { value: ch.value, label: ch.label, about: ch.about, strong: true });
    const cp = clickPlan(raw);
    if (cp && /^(?:click|press|tap|hit|push|select|pick|toggle|choose)$/.test(cp.verb)) {
      const first = cp.steps[0].toLowerCase();
      const page = !cp.alt && cp.steps.length === 1 && PAGES.find(([re]) => re.test(first));
      if (page) return out('page', { page: page[1], about: cp.steps[0], strong: true });
      return out('click', { steps: cp.steps, text: cp.steps.at(-1), about: '', alt: cp.alt, strong: true });
    }
    if ((m = raw.match(/^(?:type|enter|put|fill(?: in)?|write)\s+["“]?(.+?)["”]?\s+(?:in|into|in the|into the|on the)\s+(?:the\s+)?(.+?)(?: box| field| input| bar)?(?: (?:on|for|of) (?:the )?(.+))?$/i)) && !/\b(?:load|lane)s?$/i.test(m[2]))
      return out('fill', { value: m[1], label: m[2], about: m[3] || '', strong: true });
  }
  // the board on screen: search, filter, sort, fold
  if (ctx || /\b(?:board|lanes?|loads?)\b/.test(t)) {
    if (/^(?:clear|reset|remove)(?: the)? (?:search|filter|filters)(?: box)?$|^(?:show|bring back)(?: me)? (?:everything|all (?:the )?loads|all of them)$/.test(t)) return out('view', { view: { filter: '', quick: '' }, strong: true });
    const QUICK = [[/need(?:s)?(?: my)? attention|urgent/, 'attention'], [/ready to book|hot/, 'hot'], [/(?:pick ?up )?closing/, 'closing'], [/aging|old|no inquiries past/, 'aging'], [/weather/, 'weather'], [/no (?:target )?rate/, 'norate'], [/no inquir/, 'noinquiry']];
    if ((m = t.match(/^(?:show|filter|display)(?: me)?(?: only)?(?: the)? (?:loads? |lanes? )?(?:that |which )?(?:are |have |with )?(.+?)(?: loads?| lanes?)?$/)) && !/\b(?:board|page|desk|log|map|manual|settings|carriers?)\b/.test(m[1])) {
      const hit = QUICK.find(([re]) => re.test(m[1]));
      if (hit) return out('view', { view: { quick: hit[1] }, strong: true });
    }
    if ((m = t.match(/^sort\b(?: the)?(?: (?:loads?|board|lanes?))?(?: by| on)? ?(.*)$/)) && (ctx || /\b(?:board|loads?|lanes?)\b/.test(t) || /pick ?up|date|board order/.test(m[1]))) {
      const w = m[1];
      const sortBy = /board order|default|original|normal/.test(w) ? '' : /latest|newest|last|descending|furthest/.test(w) ? 'pickupDesc' : /pick ?up|date|soonest|earliest|first|next/.test(w) ? 'pickup' : null;
      if (sortBy !== null) return out('view', { view: { sortBy }, strong: true });
    }
    if ((m = t.match(/^(collapse|fold|close|shrink|expand|unfold|open|unroll)(?: up)? (?:all|every|each)(?: of)?(?: the)?(?: loads?| lanes?| cards?)?$/))) return out('view', { view: { collapse: /^(?:collapse|fold|close|shrink)/.test(m[1]) ? 'all' : 'none' }, strong: true });
    if ((m = raw.match(/^(?:search|filter|find|look)(?: (?:the )?(?:board|loads?|lanes?))?(?: for| to| by| on)? (.+)$/i)) && !/\b(?:carriers?|trucks?|csvs?|dat|rate ?view|google|youtube)\b/i.test(m[1]) && (ctx || /\b(?:board|lanes?)\b/.test(t)) && !/^(?:find|look) (?:me )?(?:a|an|some|the best)\b/i.test(raw))
      return out('view', { view: { filter: m[1].replace(/^(?:the |any |all )/i, '').trim() }, strong: true });
  }
  // settings that live on the System page
  if ((m = t.match(/^(?:turn|switch|set)\s+(on|off)\s+(?:the\s+)?(?:(?:posting|post|putting)\s+)?(?:the\s+)?target rate\s+(?:on|in)\s+(?:the\s+)?(?:dat|csv)(?: file| csv)?$/)) || (m = t.match(/^(?:turn|switch)\s+(?:the\s+)?(?:(?:posting|post)\s+)?(?:the\s+)?target rate\s+(?:on|in)\s+(?:the\s+)?(?:dat|csv)(?: file)?\s+(on|off)$/)))
    return out('setting', { key: 'postTargetOnDat', value: m[1] === 'on', strong: true });
  if ((m = t.match(/^(?:use|make it|post|switch to|set (?:it )?to)\s+(three|3|nine|9)(?: postings?| per load)?(?: only| per load)?$/)) && /post/.test(t))
    return out('setting', { key: 'matrixLayout', value: /^(?:three|3)/.test(m[1]) ? 'diag3' : 'grid9', strong: true });

  // ----- files -----
  // "download all", "download paul's board": the board as a CSV even without saying CSV
  if ((m = t.match(/^(?:download|export|get|pull)\s+(?:me\s+)?(?:(?:all|every|everything|the whole board|the board|all (?:of )?(?:the |my )?(?:postings|loads))|(?:(.+?)(?:'s|s)\s+(?:board|tab|postings|loads)))(?:\s+(?:to|as|into)\s+(?:a\s+)?(?:csv|dat file))?$/)) && (ctx || /\b(?:board|postings)\b/.test(t)))
    return out('csv', { about: '', all: !m[1], broker: m[1] || '', strong: true });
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
  if (/\bconfirm\b.*\btarget\b/.test(t)) return out('confirmTarget', { strong: true, about: raw.replace(/\b(?:confirm|target|rate)\b/gi, ' ') });
  if ((m = t.match(new RegExp(`\\bdat (?:average|avg)\\b.*?(${AMOUNT})`)))) return out('datAvg', { value: parseNumber(m[1]), strong: true, about: raw.replace(new RegExp(esc(m[0]), 'i'), ' ').replace(/\b(?:set|is|to|of|the)\b/gi, ' ') });

  const takes = /^(?:change|set|update|make|move|push|switch|edit|reschedule|bump|raise|increase|lower|drop|decrease|reduce|add|take|put|remove|clear|post)\b/.test(t);
  const rateTalk = /\b(?:rate|price|pay|money)\b/.test(t) || /\$\s?\d/.test(t);
  // A rate on certain postings of a load: "add $2600 rate to A-C and C-A of Madera CA to Reno NV", "set the third and the seventh to 950 for CA NV", "clear the rate on posting B-C"
  if (takes && !/\bpick ?up|\bdelivery|\bweight\b|\bequipment\b|\bpriority\b|\bnote\b/.test(t)) {
    const lab = t.match(LABEL_AT);
    let labels = lab ? gridLabels(lab[1] || lab[2]) : [], rest = lab ? t.slice(0, lab.index) + ' ' + t.slice(lab.index + lab[0].length) : t, aboutSrc = lab ? raw.slice(0, lab.index) + ' ' + raw.slice(lab.index + lab[0].length) : raw;
    if (!labels.length) { const sel = postingSelector(t); if (sel?.labels.length && !/^(?:post|re ?post)\b/.test(t)) { labels = sel.labels; rest = sel.rest; aboutSrc = sel.rest; } }
    const said = /\b(?:rate|rates|\$\s?\d|dollars|bucks|price)\b/.test(t) || (lab == null && labels.length && /\b(?:to|at|for)\s+\$?\d/.test(rest));
    if (labels.length && (said || /^(?:clear|remove)\b/.test(t))) {
      const amount = rest.match(new RegExp(AMOUNT, 'i'));
      const clear = /^(?:remove|clear|take (?:off|out)|delete|drop)\b/.test(t) && !amount;
      const value = amount ? parseNumber(amount[0]) || 0 : 0;
      if (clear || value > 0) {
        let about = aboutSrc;
        if (amount) about = about.replace(new RegExp(AMOUNT, 'i'), ' ');
        about = about.replace(/\b(?:add|put|set|change|update|make|give|apply|clear|remove|take|off|out|delete|drop|rate|rates|price|dollars?|bucks|posting|postings|row|rows|new)\b/gi, ' ')
          .replace(/^(?:\s|of|on|for|in|to|at|with|the|a|and|,)+/i, '').replace(/(?:\s|of|on|for|in|to|at|with|the|a|and|,)+$/i, '');
        return out('rates', { labels, value, clear, strong: true, about });
      }
    }
  }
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
  if (takes && /\b(?:equipment|trailer|truck type)\b|\b(?:to|a|an) (?:sprinter(?: van)?|cargo van|reefer|flat ?bed|dry van|step ?deck|power ?only|conestoga|hot ?shot|box truck)\b/.test(t)) {
    const eq = EQUIPMENT.find(([re]) => re.test(t));
    if (eq && ok) return out('update', { field: 'equip', value: eq[1], about: raw.replace(new RegExp(`\\b(?:to |into |a |an )*(?:${eq[0].source})(?: trailer| truck)?`, 'i'), ' ').replace(/\b(?:change|set|update|make|switch|edit|equipment|trailer|type|truck type|back|again|van|truck)\b/gi, ' ').replace(/\s+/g, ' ') });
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
