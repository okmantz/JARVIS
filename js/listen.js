// The thinking behind listening: wake word, pauses, and mishearings. Pure text functions, no browser APIs.

import { similarity } from './phonetic.js';

// Browsers rarely spell "Jarvis" the same way twice, and the first sound is often clipped when listening restarts ("arvis").
const NAMES = new Set('jarvis jarvas jarves jarvus jarvi jervis jervas javis jarviss jarbis garvis travis charvis jarvey jarv jarves jervais gervais gervas jarvice jarvist jarvie jarvez jarvys jarviz arvis arvas ervis harvis yarvis'.split(' '));
// Same sound, other spellings: a j/g/ch/y/d start (or none, when clipped), an "ar/er" vowel, v (or b/f), and an s/z ending.
const NAME_SHAPE = /^(?:j|g|ch|y|d|dj|gh)?[aeiou]{1,2}r{1,2}[vbf][aeiouy]{1,2}(?:[sz]{1,2}|ce|se)$/;
// Two words that sound like one: "jar vis", "char vis", "jar this".
const SPLIT_A = /^(?:jar|jer|jarv|jarr|char|gar|ger|yar|dar|jarve)$/, SPLIT_B = /^(?:vis|vas|vus|ves|viss|vice|bis|is)$/;
const HEY = new Set(['hey', 'hi', 'ok', 'okay', 'yo', 'hay', 'hello', 'eh']);
export const isName = w => { const t = String(w || '').toLowerCase().replace(/'s?$/, ''); return NAMES.has(t) || NAME_SHAPE.test(t); };


// A whisper or a quick "Jarvis" gets heard as "Harvest", "Travis", "Service", "Jarvik". Those words only count as the name when they open
// the sentence and what follows is plainly a command, so "harvest the crops" and "customer service" never wake it.
const LOOSE = new Set('harvest harvis service travis charvis chavis jarvik jarbus jarvic jarvas jarvisk yarvis gervase gervas garbis herbis jervic jarvin jarvits jarvus yarvas yervis'.split(' '));
const COMMANDY = /^(?:please |can you |could you )?(?:post|repost|jump|go|click|press|tap|show|pull|bring|take|move|switch|navigate|open|close|assign|change|set|make|raise|lower|bump|delete|download|upload|scroll|choose|select|find|read|copy|mark|undo|start|stop|reshuffle|shuffle|build|add|put|give|list|what|how|who|when|where|play|pause|remind|call|text|e-?mail|search|look|check|turn|expand|collapse|sort|filter|clear|confirm|cover|rate)\b/i;
function looseWake(text, toks) {
  const first = toks[0];
  if (!first) return null;
  const hey = HEY.has(first.w) && toks[1] ? toks[1] : first, idx = hey === first ? 0 : 1;
  const w = hey.w;
  if (!(LOOSE.has(w) || (w.length >= 5 && similarity(w, 'jarvis') >= .75))) return null;
  if (idx === 1 && !/^[ ,]*$/.test(text.slice(first.end, hey.start))) return null;
  const rest = text.slice(hey.end).replace(/^[ ,.!?:]+/, '').trim();
  if (rest.split(/\s+/).length < 2 || !(COMMANDY.test(rest) || ASK.test(rest))) return null;
  return { rest, loose: true };
}

/** Finds the wake word. Returns { rest } with whatever followed it (or preceded it, as in "what time is it, Jarvis"). */
export function findWake(text) {
  text = String(text || '');
  const toks = [...text.matchAll(/[A-Za-z][A-Za-z']*/g)].map(m => ({ w: m[0].toLowerCase().replace(/'s?$/, ''), start: m.index, end: m.index + m[0].length }));
  let at = -1, span = 1;
  for (let i = 0; i < toks.length && at < 0; i++) {
    const t = toks[i], n = toks[i + 1];
    if (isName(t.w)) { at = i; span = 1; }
    else if (n && SPLIT_A.test(t.w) && SPLIT_B.test(n.w) && /^[ ,]*$/.test(text.slice(t.end, n.start)) && (n.w !== 'is' || t.w === 'jarv')) { at = i; span = 2; }
  }
  if (at < 0) return looseWake(text, toks);
  let start = toks[at].start;
  const prev = toks[at - 1];
  if (prev && (HEY.has(prev.w) || (at === 1 && prev.w === 'a')) && /^[ ,]*$/.test(text.slice(prev.end, start))) start = prev.start;
  const end = toks[at + span - 1].end;
  const after = text.slice(end).replace(/^[ ,.!?:]+/, '').trim();
  const before = text.slice(0, start).trim();
  return { rest: after || (/^(?:what|who|when|where|why|how|can|could|would|will|is|are|do|does|did|play|open|show|tell|set|remind|add|create|make|stop|pause)\b/i.test(before) ? before.replace(/[ ,]+$/, '') : '') };
}
export const stripWake = text => { const w = findWake(text); return w ? w.rest : String(text || '').trim(); };

/** Joins recognition segments. Some phones repeat everything heard so far in each new segment. */
export function joinSegments(parts) {
  const out = [];
  for (const raw of parts) {
    const t = String(raw || '').trim(); if (!t) continue;
    const last = out[out.length - 1];
    if (last && t.toLowerCase().startsWith(last.toLowerCase())) out[out.length - 1] = t;
    else if (!last || !last.toLowerCase().endsWith(t.toLowerCase()) || t.split(' ').length === 1) out.push(t);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

// Ending on one of these means the sentence isn't finished.
const HANGING = /(?:^|\s)(?:and|or|but|so|then|to|the|a|an|my|for|with|of|in|on|at|about|that|is|are|um|uh|umm|like|because|if|when|can you|i want|i need|called|named|saying|from|into|please)$/i;
const OPENERS = /^(?:remind me|note|take a note|email|send|text|draft|write|create|make|schedule|research|tell me about|search for|play|add|log)\b/i;

/** How long to stay quiet before treating the sentence as finished. */
export function pauseFor(text, base = 1800) {
  const t = String(text || '').trim();
  if (!t) return base;
  if (HANGING.test(t)) return base + 2200;
  const words = t.split(/\s+/).length;
  if (words <= 2 && OPENERS.test(t)) return base + 1500;
  if (/^(?:stop|pause|next|skip|resume|yes|no|cancel|never mind|quiet)$/i.test(t)) return 500;
  return words > 12 ? base + 400 : base;
}
/** Words that end a command right away, so nobody has to sit through the pause. */
export const SEND_NOW = /[ ,]*\b(?:that'?s (?:it|all)|over to you|go ahead jarvis|send it now)[.!]?$/i;

// Things dictation commonly gets wrong. "always" entries are never real phrases; "context" ones only
// change when the words around them show a tool or app is meant ("open chesapeake", not "weather in Chesapeake").
const ALWAYS = [
  [/\bchat (?:g ?p ?t|gbt|gpd|jpt|gtp|cpt)\b|\bchad ?g ?p ?t\b|\bchatty ?p ?t\b|\bchat ?gbt\b/gi, 'ChatGPT'],
  [/\b(?:git hub|get hub)\b/gi, 'GitHub'], [/\byou tube\b/gi, 'YouTube'], [/\bgee ?mail\b|\bg mail\b/gi, 'Gmail'],
  [/\bpine ?script\b/gi, 'Pine Script'], [/\btrading ?view\b/gi, 'TradingView'], [/\btail scale\b/gi, 'Tailscale'],
  [/\bkal ?shee\b|\bcall she\b(?= (?:market|bot|bet))/gi, 'Kalshi'], [/\bt ?58\b|\btea fifty ?eight\b/gi, 'T58'],
  // Freight words
  [/\bsee ?(?:s|ess|ass|as) ?(?:v|vee)'?s\b/gi, 'CSVs'], [/\bsee ?(?:s|ess|ass|as) ?(?:v|vee)\b/gi, 'CSV'],
  [/\bdee ?ay ?tee\b|\bd\.? ?a\.? ?t\.?(?= |$)/gi, 'DAT'], [/\bt\.? ?q\.? ?l\.?(?= |$)|\btea queue el\b/gi, 'TQL'],
  // "posting" is the word that gets heard as "post it": after "this / the / each / every / a ..." nobody means "post it"
  [/\b(this|that|the|these|those|each|every|all|first|second|third|fourth|fifth|last|other|which)\s+(?:post[ -]?its?|post in|post ?ing it)\b/gi, (m, d) => `${d} posting`],
  [/\b(all|the|these|those|every|both|nine|9|three|3|other)\s+(?:post[ -]?ins|post ings|post inks?|post ends)\b/gi, (m, d) => `${d} postings`],
  [/\bsprint (?:her|er)\b/gi, 'sprinter'], [/\b(?:reefa|reaper)\b(?= (?:load|van|trailer|truck|posting))/gi, 'reefer'],
];
const TOOL = '(?:open|ask|launch|use|connect|connect to|go to|talk to|log ?in to|sign ?in to|pull up|switch to)';
const CONTEXT = [
  ['chesapeake|chat gp|chat cheap|chapstick t|jet gpt|check gpt', 'ChatGPT'],
  ['cloud ai|clawed|clod|claud', 'Claude'], ['gemma nigh|jiminy', 'Gemini'], ['notion\'s', 'Notion'],
  ['can va|canvas app', 'Canva'], ['olama|oh llama|o llama', 'Ollama'], ['rhythms', 'Rhythm'], ['foody', 'Foodie'], ['pilot\'s', 'Pilot'],
];

const key = w => w.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k')
  .replace(/z/g, 's').replace(/(.)\1+/g, '$1').replace(/(?!^)[aeiouy]+/g, '');
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return row[b.length];
}
const sounds = (heard, word) => {
  const a = heard.toLowerCase(), b = word.toLowerCase();
  if (a === b || Math.abs(a.length - b.length) > 3 || a[0] !== b[0] || b.length < 4) return false;
  return key(a) === key(b) && distance(a, b) <= Math.ceil(b.length * .4);
};

/** Fixes mishearings using the user's own corrections and word list. `fixes` is { wrong: right }. */
export function correct(text, { fixes = {}, words = [] } = {}) {
  let t = String(text || '');
  for (const [wrong, right] of Object.entries(fixes)) t = t.replace(new RegExp(`\\b${wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), right);
  for (const [re, right] of ALWAYS) t = t.replace(re, right);
  for (const [wrong, right] of CONTEXT) t = t.replace(new RegExp(`\\b(${TOOL})\\s+(?:${wrong})\\b(?!\\s+(?:bay|virginia|va)\\b)`, 'gi'), `$1 ${right}`);
  for (const word of words) {
    if (!word || /\s/.test(word)) continue;
    t = t.replace(/[A-Za-z][A-Za-z0-9']+/g, w => sounds(w, word) ? word : w);
  }
  return t;
}

/** Picks the best of the recogniser's guesses: the one with the most words we know. */
export function bestGuess(alternatives, vocabulary = []) {
  const vocab = new Set(vocabulary.flatMap(v => String(v).toLowerCase().split(/\s+/)).filter(w => w.length > 2));
  let best = alternatives[0]?.transcript || '', top = -1;
  alternatives.forEach((a, i) => {
    const t = a.transcript || '';
    const hits = t.toLowerCase().split(/[^a-z0-9']+/).filter(w => vocab.has(w)).length;
    const score = hits + (findWake(t) ? 2 : 0) + (a.confidence || 0) * .5 - i * .05;
    if (score > top) { top = score; best = t; }
  });
  return best;
}
export const FREIGHT_WORDS = ['posting', 'postings', 'freight', 'signal', 'load', 'loads', 'lane', 'board', 'broker', 'carrier', 'carriers', 'outreach', 'rescue', 'reshuffle', 'shuffle',
  'covered', 'cover', 'reefer', 'sprinter', 'flatbed', 'stepdeck', 'pickup', 'delivery', 'equipment', 'target', 'rate', 'weight', 'csv', 'dat', 'download', 'upload', 'matrix', 'ratevew',
  'delete', 'undo', 'scroll', 'sidebar', 'background', 'theme', 'details', 'copy', 'tql', 'ronald', 'connor', 'paul', 'james'];
export const VOCABULARY = [...FREIGHT_WORDS, 'Jarvis', 'ChatGPT', 'Claude', 'Gemini', 'Ollama', 'GitHub', 'Gmail', 'YouTube', 'Notion', 'Canva', 'Slack', 'Discord', 'Telegram', 'Todoist', 'Tailscale',
  'Rhythm', 'Foodie', 'Pilot', 'Eden', 'Lingua', 'Sovereign', 'TradingView', 'Pine', 'Kalshi', 'remind', 'schedule', 'calendar', 'research', 'business', 'funnel', 'website', 'playlist', 'email', 'draft'];

// Without the wake word, only act on speech that is plainly aimed at an assistant.
const ASK = /^(?:please )?(?:what(?:'s| is| are| time| should| can| do)|who(?:'s| is)|when(?:'s| is)|where(?:'s| is)|how (?:do|much|many|is|are|long|can)|can you|could you|would you|will you|open|play|pause|resume|stop|skip|next|remind me|set (?:a )?(?:timer|alarm|reminder)|add|schedule|create|make|show|research|search|look up|find|tell me|give me|start|launch|turn|draft|write|email|check|go to|help me|i need you|let'?s)\b/i;
export const soundsLikeAsk = text => ASK.test(String(text || '').trim()) && String(text).trim().split(/\s+/).length >= 2;
