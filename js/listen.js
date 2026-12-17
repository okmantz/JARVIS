// The thinking behind listening: wake word, pauses, and mishearings. Pure text functions, no browser APIs.

// Browsers rarely spell "Jarvis" the same way twice.
const NAMES = 'jarvis|jarvas|jarves|jarvus|jarvi|jervis|jervas|javis|jarviss|jarbis|garvis|travis|charvis|jarvey|jar vis|jarv';
const WAKE = new RegExp(`(?:^|\\b)(?:(?:hey|hi|ok|okay|yo)[ ,]+)?(?:${NAMES})(?:'s)?\\b[ ,.!?:]*`, 'i');

/** Finds the wake word. Returns { rest } with whatever followed it (or preceded it, as in "what time is it, Jarvis"). */
export function findWake(text) {
  const m = String(text || '').match(WAKE);
  if (!m) return null;
  const after = text.slice(m.index + m[0].length).trim();
  const before = text.slice(0, m.index).trim();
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
export const VOCABULARY = ['Jarvis', 'ChatGPT', 'Claude', 'Gemini', 'Ollama', 'GitHub', 'Gmail', 'YouTube', 'Notion', 'Canva', 'Slack', 'Discord', 'Telegram', 'Todoist', 'Tailscale',
  'Rhythm', 'Foodie', 'Pilot', 'Eden', 'Lingua', 'Sovereign', 'TradingView', 'Pine', 'Kalshi', 'remind', 'schedule', 'calendar', 'research', 'business', 'funnel', 'website', 'playlist', 'email', 'draft'];

// Without the wake word, only act on speech that is plainly aimed at an assistant.
const ASK = /^(?:please )?(?:what(?:'s| is| are| time| should| can| do)|who(?:'s| is)|when(?:'s| is)|where(?:'s| is)|how (?:do|much|many|is|are|long|can)|can you|could you|would you|will you|open|play|pause|resume|stop|skip|next|remind me|set (?:a )?(?:timer|alarm|reminder)|add|schedule|create|make|show|research|search|look up|find|tell me|give me|start|launch|turn|draft|write|email|check|go to|help me|i need you|let'?s)\b/i;
export const soundsLikeAsk = text => ASK.test(String(text || '').trim()) && String(text).trim().split(/\s+/).length >= 2;
