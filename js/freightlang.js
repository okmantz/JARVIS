// Many ways to say the same thing, for Freight Signal. Pure functions, no browser.
// Pages ("jump to the carrier database"), which postings of a load ("the third and the seventh", "A-C and C-A"),
// which board ("assign it to Connor Maly's board"), compound clicks ("click find trucks and open map") and dropdown choices.
import { similarity, letters } from './phonetic.js';

/* ---------- the grid of postings ---------- */
// A matrix is a 3x3 grid. Reading across, left to right, top to bottom: A-A A-B A-C / B-A B-B B-C / C-A C-B C-C.
export const GRID = ['A-A', 'A-B', 'A-C', 'B-A', 'B-B', 'B-C', 'C-A', 'C-B', 'C-C'];
const LETTER = { see: 'C', sea: 'C', si: 'C', cee: 'C', bee: 'B', be: 'B', ay: 'A', eh: 'A', a: 'A', b: 'B', c: 'C' };
export const gridLetter = w => LETTER[String(w).toLowerCase()] || String(w).toUpperCase();

const ORD_WORDS = { first: 1, second: 2, third: 3, fourth: 4, forth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, eight: 8, ninth: 9, nineth: 9, last: 9 };
const NUM_WORDS = { one: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const ORD_RE = '(?:first|second|third|fourth|forth|fifth|sixth|seventh|eighth|ninth|nineth|last|[1-9](?:st|nd|rd|th))';
const ordValue = w => { w = String(w).toLowerCase(); return ORD_WORDS[w] || (/^[1-9]/.test(w) ? +w[0] : 0); };

const L1 = '(?:[abc]|see|sea|bee|be|ay)';
const LABEL = `(?:${L1}(?:-|\\s?dash\\s?|\\s(?:to\\s)?)${L1}|[abc]{2})`;
const LABELS = `${LABEL}(?:\\s*(?:,|and|&|plus|then)?\\s*${LABEL})*`;
const labelRe = new RegExp(LABEL, 'g');
const toLabels = text => {
  const out = [];
  for (const m of String(text).toLowerCase().replace(/dash/g, ' ').matchAll(labelRe)) {
    const l = m[0].replace(/\bto\b/g, ' ').match(/see|sea|bee|be|ay|[abc]/g).map(gridLetter);
    if (l.length === 2 && !out.includes(l.join('-'))) out.push(l.join('-'));
  }
  return out;
};

/**
 * Which postings of a load does this phrase name?
 * -> { labels: ['A-C','C-A'], rest } | null. `rest` is the phrase without the part that named them.
 * "A-C and C-A", "AC and ca", "the third and the seventh", "3rd through 5th", "first three", "the corners", "top row", "posting 3 and 7".
 */
export function postingSelector(text) {
  let t = ` ${String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ')} `;
  const labels = new Set();
  const cut = (re, fn) => { t = t.replace(re, (...m) => { fn(...m); return ' '; }); };
  const add = (...idx) => idx.flat().forEach(i => { if (i >= 1 && i <= 9) labels.add(GRID[i - 1]); });
  const num = w => ordValue(w) || NUM_WORDS[w] || (/^\d$/.test(w) ? +w : 0);

  // shapes of the grid
  cut(/\b(?:the )?corners?\b(?: postings?)?/g, () => add(1, 3, 7, 9));
  cut(/\b(?:the )?(?:main )?diagonal\b(?: postings?)?/g, () => add(1, 5, 9));
  cut(/\b(?:the )?(top|first|middle|second|bottom|last|third) row\b/g, (m, w) => add(...({ top: [1, 2, 3], first: [1, 2, 3], middle: [4, 5, 6], second: [4, 5, 6], bottom: [7, 8, 9], last: [7, 8, 9], third: [7, 8, 9] }[w])));
  cut(/\b(?:the )?(left|first|middle|center|centre|second|right|last|third) column\b/g, (m, w) => add(...({ left: [1, 4, 7], first: [1, 4, 7], middle: [2, 5, 8], center: [2, 5, 8], centre: [2, 5, 8], second: [2, 5, 8], right: [3, 6, 9], last: [3, 6, 9], third: [3, 6, 9] }[w])));
  // ranges and counts
  cut(new RegExp(`\\b(?:postings? |rows? |numbers? |#)?(${ORD_RE}|[1-9]) ?(?:through|thru|to|-|until) ?(${ORD_RE}|[1-9])(?: postings?| rows?)?\\b`, 'g'), (m, a, b) => { const x = num(a), y = num(b); if (x && y && x <= y && /posting|row|number|#|st|nd|rd|th|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|last/.test(m)) { for (let i = x; i <= y; i++) add(i); } else t += ` ${m} `; });
  cut(/\b(?:the )?first (two|three|four|five|2|3|4|5)(?: postings?| rows?| ones)?\b/g, (m, n) => { for (let i = 1; i <= num(n); i++) add(i); });
  cut(/\b(?:the )?last (two|three|four|five|2|3|4|5)(?: postings?| rows?| ones)?\b/g, (m, n) => { for (let i = 10 - num(n); i <= 9; i++) add(i); });
  // "the third and the seventh", "3rd, 7th", "posting number 3 and number 7"
  const chain = new RegExp(`\\b(?:(?:the )?(?:postings?|rows?|numbers?|no\\.?|#) ?)?(?:the )?(${ORD_RE})(?: (?:postings?|rows?|ones?))?(?:\\s*(?:,|and|&|plus)\\s*(?:the )?(?:(?:postings?|rows?|numbers?|no\\.?|#) ?)?(${ORD_RE})(?: (?:postings?|rows?|ones?))?)*`, 'g');
  cut(chain, m => { for (const w of m.match(new RegExp(ORD_RE, 'g')) || []) add(ordValue(w)); });
  // plain digits and number words only right after the word posting/row/number
  cut(/\b(?:postings?|rows?|numbers?|no\.?|#) ?((?:(?:[1-9]|one|two|three|four|five|six|seven|eight|nine)(?:\s*(?:,|and|&|plus)\s*)?)+)\b/g, (m, list) => { for (const w of list.match(/[1-9]|one|two|three|four|five|six|seven|eight|nine/g) || []) add(num(w)); });
  // the letters, last: "a c", "ac and ca", "a-c, c-a"
  const lab = new RegExp(`(?<![a-z0-9])(${LABELS})(?![a-z0-9-])`, 'g');
  for (const m of [...t.matchAll(lab)]) {
    const found = toLabels(m[1]);
    // two plain letters in a row are a label only with something that shows grids are meant (posting words, a rate, or a second label)
    if (found.length) { found.forEach(l => labels.add(l)); t = t.replace(m[0], ' '); }
  }
  if (!labels.size) return null;
  return { labels: GRID.filter(l => labels.has(l)), rest: t.replace(/\b(?:postings?|rows?|the|of|on)\b(?=\s*$)/g, ' ').replace(/\s+/g, ' ').trim() };
}

/* ---------- pages ---------- */
// Each page: how people say it. `strong` names are Freight Signal's alone; the others could mean something else, so they need "Freight Signal" or being in it.
const PAGE_WORDS = [
  ['carriers', true, ['carrier database', 'carriers database', 'carrier data base', 'carrier db', 'database of carriers', 'carrier list', 'carrier page', 'carrier directory', 'carriers page', 'carriers']],
  ['carriers', false, ['database', 'data base', 'the database']],
  ['customers', true, ['customer database', 'customers database', 'customer list', 'customer page', 'shipper database', 'customers']],
  ['coverdesk', true, ['cover desk', 'coverdesk', 'covering desk', 'coverage desk', 'cover board', 'cover dash']],
  ['covers', true, ['cover log', 'cover history', 'covers log', 'covered loads', 'covered log', 'cover lock', 'cover long']],
  ['spare', true, ['spare load details', 'spare loads', 'spare load', 'spare details', 'spares']],
  ['inquiry', true, ['inquiry log', 'inquiries log', 'inquiry lock', 'inquiries', 'inquiry', 'carrier replies', 'reply log']],
  ['drafts', false, ['drafts', 'draft', 'draft emails', 'drafts folder', 'email drafts']],
  ['trucks', true, ['truck board', 'trucks board', 'truck book', 'available trucks', 'open trucks', 'trucks']],
  ['rescue', true, ['load rescue', 'rescue page', 'auto rescue page', 'rescue']],
  ['lanes', true, ['lane intel', 'lane intelligence', 'lane info', 'lane insights', 'lane intelligent']],
  ['channels', false, ['channels', 'channel']],
  ['team', false, ['team', 'team page', 'my team', 'the team']],
  ['zipmap', true, ['zip map', 'zipmap', 'zip code map', 'zip codes', 'zip page', 'zip code page']],
  ['manual', true, ['user manual', 'users manual', 'the manual', 'manual', 'user guide', 'instructions']],
  ['system', false, ['system settings', 'system page', 'system', 'settings', 'preferences', 'setting']],
  ['account', false, ['account settings', 'account page', 'account', 'appearance', 'profile', 'look and feel', 'my account']],
  ['board', true, ['load board', 'loadboard', 'freight board', 'lane board', 'load bored', 'load boards', 'my loads', 'loads page', 'postings page']],
  ['board', false, ['board', 'bored', 'loads', 'postings']],
  ['home', false, ['freight signal home', 'home page', 'home', 'dashboard', 'main page', 'start page', 'front page', 'overview', 'main screen']],
];
const NAV_VERBS = '(?:jump|jump over|jump back|move|move over|go|go over|go back|go on|get|get me|take me|take us|bring me|bring up|bring|pull|pull up|show|show me|open|open up|navigate|navigate me|switch|flip|head|head over|head back|launch|view|visit|display|load|fetch|click|press|tap|hit|push|select|choose|let me see|let me look at|i want to see|i need to see|i wanna see|take a look at|look at|check|check out|see|back|return|return to|bounce|zoom|scroll|cut|send me|put me|i want|i need|i would like|i\'d like|give me|show us|pop|open me)';
const NAV_RE = new RegExp(`^(?:(?:please|now|just|and|then|ok|okay|alright|so|hey|can you|could you|would you|will you|i need you to|i want you to|go ahead and|let's|lets)\\s+)*(?:${NAV_VERBS})\\b\\s*(?:(?:on|to|over to|back to|up|into|onto|in|at|me|us|us to|me to|the|my|a|an|over|back|out)\\b\\s*)*`, 'i');
const NAV_TAIL = /\s+(?:page|tab|screen|section|area|view|list|button|link|menu|option|window|there|please|now|for me|real quick)$/i;
const IN_APP = /\s+(?:in|on|inside|within|from|of|at|over in|over on)\s+(?:the\s+)?(?:freight ?signal|the app|that app)(?: app)?$/i;

/**
 * "jump to the carrier database", "go back to the load board", "pull up the cover desk in Freight Signal" -> { page, strong } | null
 * `strong` is false for names that could mean something outside Freight Signal ("home", "team", "settings").
 */
export function pageFor(text, { inApp = false } = {}) {
  let t = String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
  const named = /\bfreight ?signal\b/.test(t);
  t = t.replace(/\bfreight ?signal\b'?s?\s*/g, ' ').replace(/^(?:hey |ok |okay )?jarvis[ ,]+/, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\s+(?:in|on|inside|within|from|of|at|over in|over on)$/, '');
  const lead = new RegExp(`^(?:(?:please|now|just|and|then|ok|okay|alright|so|hey|can you|could you|would you|will you|i need you to|i want you to|go ahead and|let's|lets)\\s+)*${NAV_VERBS}\\b`, 'i');
  const hadVerb = lead.test(t);
  t = t.replace(NAV_RE, '').replace(IN_APP, '').replace(NAV_TAIL, '').replace(/\s+(?:in|on|of|from|inside|at)$/, '').replace(/\b(?:in|on|of|from|inside) (?:the )?(?:app|there)$/, '').replace(/^(?:the |my |a |an )+/, '').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > 5) return null;
  // not a page: scrolling, looks, other buttons
  if (/\b(?:up|down|top|bottom|mode|theme|dark|light|background)\b/.test(t)) return null;
  const ctx = inApp || named;
  let best = null;
  const flat = t.replace(/ /g, '');
  for (const [page, strong, names] of PAGE_WORDS) {
    for (const n of names) {
      let s = t === n ? 1 : t === `${n}s` || `${t}s` === n ? .98 : 0;
      if (!s && flat.length >= 6 && n.length >= 5) {
        // "carry her database" for "carrier database": the whole thing has to sound alike, and the first word must too
        const nf = n.replace(/ /g, ''), sim = similarity(flat, nf);
        if (sim >= .86 && similarity(t.split(' ')[0], n.split(' ')[0]) >= .6) s = Math.min(.95, sim);
      }
      if (s && (!best || s > best.score || (s === best.score && strong && !best.strong))) best = { page, strong, score: s };
    }
  }
  if (!best) return null;
  // names that mean something elsewhere ("home", "team", "settings") need Freight Signal named, or to be said while in it
  if (!best.strong && !ctx) return null;
  // and without a verb of going somewhere, only a page you are plainly talking about in Freight Signal
  if (!hadVerb && !ctx) return null;
  return { page: best.page, strong: true, said: t, verb: hadVerb };
}

/* ---------- which board ---------- */
const MOVE_VERB = '(?:assign|a sign|assigned|assigning|sign|put|move|give|send|add|file|switch|transfer|shift|change|set|make|place|drop|hand|pass|push|throw|route|reassign|re-assign|re assign)';
/**
 * "assign it to Connor Maly's board", "move the Reno load to Paul", "change the broker to James Poll", "put it under Ronald"
 * -> { broker: 'connor maly', about: 'it' } | null. The name is as spoken; freight.js matches it to a board.
 */
export function assignTo(text) {
  const t = String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok |okay )?jarvis[ ,]+/, '');
  const lead = '(?:please |now |and |then |can you |could you |go ahead and |i want you to |i need you to )*';
  const NOT_A_BOARD = /^(?:my|your|our|me|you|him|her|them|us|this|that|the|his|its|tomorrow|today|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|noon|midnight|morning|afternoon|evening|\d|an? |dat\b|csv|the (?:top|bottom|end)|reefer|van|flat|step|power|sprinter|high|medium|low|phone|email|e-mail|spare|covered|cover |drafts|upload)/;
  const BAD_ABOUT = /\b(?:pick ?up|delivery|date|time|rate|weight|equipment|priority|contact|note|window|appointment)\b/;
  const done = (broker, about, weak) => {
    broker = broker.replace(/'s$/, '').replace(/\s+/g, ' ').trim();
    if (!broker || NOT_A_BOARD.test(broker) || BAD_ABOUT.test(about || '')) return null;
    return { broker, about: (about || '').trim(), weak };
  };
  let m;
  if ((m = t.match(new RegExp(`^${lead}(?:change|set|switch|make|update|edit) (?:the |its |this load's |that load's )?broker(?: (?:on|for|of) (.+?))? (?:to|as|be) (.+?)(?:'s)?(?: board| tab| list)?$`))))
    return done(m[2], m[1], false);
  // the clearest: says "board" or "tab" or "broker"
  if ((m = t.match(new RegExp(`^${lead}${MOVE_VERB} (.+?) (?:to|onto|on|under|into|in|over to|toward|towards|for) (?:the )?(.+?)(?:'s|s')?(?: board| tab| list| load board| account| name| broker)$`))))
    return done(m[2], m[1], false);
  // "assign it to Connor", "give the Reno load to Paul": the verbs that only ever mean a person
  if ((m = t.match(new RegExp(`^${lead}(?:assign|a sign|assigned|reassign|re-assign|re assign|give|hand|pass|transfer) (.+?) (?:to|over to) (?:the )?(.+?)(?:'s)?$`))))
    return done(m[2], m[1], false);
  // "move the Reno load to Paul", "put it under Ronald Boggs": could be a date or a place, so freight.js checks the name against the boards
  if ((m = t.match(new RegExp(`^${lead}(?:put|move|file|place|switch|send|shift|push|route) (.+?) (?:under|in|on|onto|into|to|over to) (?:the )?(.+?)(?:'s)?$`))))
    return done(m[2], m[1], true);
  return null;
}

/** "connor molly" -> "Connor Maly" among the board names. -> { broker, score } | null */
export function matchBroker(spoken, brokers) {
  const s = String(spoken || '').toLowerCase().replace(/'s\b/g, '').replace(/\b(?:board|tab|broker|the|to|for)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/^(?:unassigned|nobody|no one|none|no broker|no board)$/.test(s)) return { broker: '', score: 1 };
  let best = null;
  for (const b of brokers || []) {
    const full = b.toLowerCase();
    let score = full === s ? 1 : 0;
    if (!score) {
      const bw = full.split(/\s+/), sw = s.split(/\s+/);
      const first = Math.max(0, ...sw.map(w => similarity(w, bw[0]))), last = Math.max(0, ...sw.map(w => similarity(w, bw.at(-1))));
      const whole = similarity(s.replace(/ /g, ''), full.replace(/ /g, ''));
      // a first name alone is enough, a last name alone is enough, the whole name sounding alike is enough
      score = Math.max(whole, first >= .78 ? first * .96 : 0, last >= .8 ? last * .94 : 0);
      if (first >= .78 && last >= .78) score = Math.max(score, .98);
    }
    if (score >= .83 && (!best || score > best.score)) best = { broker: b, score };
  }
  return best;
}

/* ---------- clicking ---------- */
const SPLIT = /\s*(?:,\s*(?:and\s+)?(?:then\s+)?|\band then\b|\bthen\b|\band\b|\bafter that\b|\bfollowed by\b|\bnext\b|>|->|→)\s*/i;
const stepsOf = body => body.split(SPLIT)
  .map(x => x.replace(/^(?:click|press|tap|hit|push|select|choose|pick|use)\s+(?:on\s+)?/i, '').replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+(?:button|tab|link|option|toggle|item|choice|entry|dropdown|drop down|drop-down|menu)$/i, '').trim())
  .filter(Boolean);

/**
 * "click find trucks and open map for California Nevada" -> { steps: ['find trucks', 'open map'], about: '', alt: { steps, about: 'California Nevada' } }
 * `alt` is the same request read as "...for <a load>". freight.js uses it when that last part names a load on the board.
 * "press the download all button" -> { steps: ['download all'] }. null when it isn't a click.
 */
export function clickPlan(text) {
  const t = String(text || '').trim().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
  const m = t.match(/^(?:(?:please|now|and|then|ok|okay|go ahead and|can you|could you)\s+)*(click|press|tap|hit|push|select|choose|open|expand|use|activate|trigger|toggle|pick)(?:\s+(?:on|up))?\s+(.+)$/i);
  if (!m) return null;
  const rest = m[2].trim();
  const cut = rest.match(/^(.*\S)\s+(?:for|on|of|in|at|from|inside|under)\s+(?:the\s+)?(.+?)(?:\s+(?:load|lane|posting|card|row))?$/i);
  const steps = stepsOf(rest);
  if (!steps.length) return null;
  const ui = /\b(?:dropdown|drop down|drop-down|menu|list|page|screen|tab|top|bottom|button)\b/i;
  const alt = cut && !ui.test(cut[2]) && stepsOf(cut[1]).length ? { steps: stepsOf(cut[1]), about: cut[2].trim() } : null;
  return { verb: m[1].toLowerCase(), steps, about: '', alt };
}

/** "choose reefer in the equipment dropdown", "set the broker dropdown to Paul", "select urgent from the show menu" -> { value, label, about } | null */
export function choosePlan(text) {
  const t = String(text || '').trim().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
  let m;
  const KIND = '(?:drop ?down|drop-down|menu|list|selector|select box|picker|filter|box|field)';
  if ((m = t.match(new RegExp(`^(?:please |now |and |then )*(?:choose|select|pick|set|switch to|change to|use|go with)\\s+(.+?)\\s+(?:from|in|on|under|inside|using)\\s+(?:the\\s+)?(.+?)\\s+${KIND}(?:\\s+(?:for|on|of|in)\\s+(.+))?$`, 'i'))))
    return { value: m[1].trim(), label: m[2].trim(), about: (m[3] || '').trim() };
  if ((m = t.match(new RegExp(`^(?:please |now |and |then )*(?:set|change|switch|make|update)\\s+(?:the\\s+)?(.+?)\\s+${KIND}\\s+(?:to|as|equal to)\\s+(.+?)(?:\\s+(?:for|on|of|in)\\s+(.+))?$`, 'i'))))
    return { value: m[2].trim(), label: m[1].trim(), about: (m[3] || '').trim() };
  return null;
}

export const words = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export { letters };
