import { parseJob } from './jobs.js';
import { smart, fallback } from './intents.js';
import { parseAsk } from './asks.js';
import { rephrase } from './understand.js';
// Offline language understanding: dates, maths, and command matching. No DOM, no network.

const NUM = { a:1, an:1, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10,
  eleven:11, twelve:12, fifteen:15, twenty:20, thirty:30, 'forty five':45, 'forty-five':45, forty:40, fifty:50, sixty:60, ninety:90 };
const NUM_RE = `(?:\\d+(?:\\.\\d+)?|${Object.keys(NUM).sort((a,b)=>b.length-a.length).join('|')})`;
const toNum = s => NUM[s.toLowerCase()] ?? parseFloat(s);
const DAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const UNIT_MS = { second:1e3, sec:1e3, minute:6e4, min:6e4, hour:36e5, hr:36e5 };

export const tidy = s => s.replace(/\s+/g,' ').replace(/^[\s,.:;-]+|[\s,.:;!?-]+$/g,'').trim();

export function parseDuration(text) {
  const re = new RegExp(`\\b(${NUM_RE})[\\s-]*(second|sec|minute|min|hour|hr)s?\\b`, 'gi');
  let ms = 0, m;
  while ((m = re.exec(text))) ms += toNum(m[1]) * UNIT_MS[m[2].toLowerCase()];
  if (/\bhalf an hour\b/i.test(text)) ms += 18e5;
  return ms;
}

/** Pulls a date/time out of free text. Returns {date, hasTime, rest} (date is null when none). */
export function parseWhen(input, now = new Date()) {
  let rest = ` ${input} `;
  const d = new Date(now); d.setSeconds(0, 0);
  let day = false, time = false, evening = false, m;
  const take = re => { const x = rest.match(re); if (x) rest = rest.replace(x[0], ' '); return x; };

  if ((m = take(new RegExp(`\\bin (${NUM_RE}|half an) (second|minute|min|hour|hr|day|week|month)s?\\b`, 'i')))) {
    const n = /half/i.test(m[1]) ? 0.5 : toNum(m[1]), u = m[2].toLowerCase();
    if (u === 'day' || u === 'week') { d.setDate(d.getDate() + n * (u === 'week' ? 7 : 1)); day = true; }
    else if (u === 'month') { d.setMonth(d.getMonth() + n); day = true; }
    else return { date: new Date(now.getTime() + n * UNIT_MS[u]), hasTime: true, rest: tidy(rest) };
  }

  if (take(/\b(?:the )?day after tomorrow\b/i)) { d.setDate(d.getDate() + 2); day = true; }
  else if (take(/\btomorrow\b/i)) { d.setDate(d.getDate() + 1); day = true; }
  else if (take(/\btonight\b/i)) { day = true; evening = true; }
  else if (take(/\btoday\b/i)) day = true;

  if (!day && (m = take(new RegExp(`\\b(?:on |this |(next) )?(${DAYS.join('|')})\\b`, 'i')))) {
    let diff = (DAYS.indexOf(m[2].toLowerCase()) - d.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    d.setDate(d.getDate() + diff); day = true;
  }
  const monthRe = `(${MONTHS.join('|')}|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?`;
  if (!day && (m = take(new RegExp(`\\b(?:on )?${monthRe} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?\\b`, 'i')))) {
    const mo = MONTHS.findIndex(x => x.startsWith(m[1].toLowerCase().slice(0, 3)));
    d.setFullYear(m[3] ? +m[3] : d.getFullYear(), mo, +m[2]); day = true;
    if (!m[3] && d < now && d.toDateString() !== now.toDateString()) d.setFullYear(d.getFullYear() + 1);
  }
  if (!day && (m = take(/\b(?:on )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    d.setFullYear(m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : d.getFullYear(), +m[1] - 1, +m[2]); day = true;
    if (!m[3] && d < now && d.toDateString() !== now.toDateString()) d.setFullYear(d.getFullYear() + 1);
  }

  if (take(/\b(?:at )?noon\b/i)) { d.setHours(12, 0); time = true; }
  else if (take(/\b(?:at )?midnight\b/i)) { d.setHours(0, 0); time = true; if (!day) d.setDate(d.getDate() + 1); day = true; }
  else if ((m = take(/\b(?:at )?(\d{1,2})(?::(\d{2}))? ?(a\.m\.|p\.m\.|am\b|pm\b)/i)) ||
           (m = take(/\bat (\d{1,2})(?::(\d{2}))?(?: o'?clock)?\b/i)) ||
           (m = take(/\b(\d{1,2}):(\d{2})\b/))) {
    let h = +m[1]; const min = +(m[2] || 0), ap = (m[3] || '').toLowerCase().replace(/\./g, '');
    if (h < 24 && min < 60) {
      if (ap === 'pm' && h < 12) h += 12;
      else if (ap === 'am' && h === 12) h = 0;
      else if (!ap && h < 12 && (evening || /\b(evening|night|afternoon)\b/i.test(rest) || (h >= 1 && h <= 7 && !/\bmorning\b/i.test(rest)))) h += 12;
      d.setHours(h, min); time = true;
    }
  }
  const part = take(/\b(?:in the |this )?(morning|afternoon|evening)\b/i);
  if (!time && (part || evening)) {
    d.setHours(evening ? 20 : { morning: 9, afternoon: 14, evening: 18 }[part[1].toLowerCase()], 0); time = true; day = day || !!part;
  }
  if (!day && !time) return { date: null, hasTime: false, rest: tidy(input) };
  if (time && !day && d <= now) d.setDate(d.getDate() + 1);
  if (!time) d.setHours(9, 0);
  return { date: d, hasTime: time, rest: tidy(rest.replace(/\s(at|on|for|by)\s*$/i, ' ')) };
}

/** Safe arithmetic (no eval). Returns a number or null. */
export function calculate(expr) {
  let s = expr.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/square root of/g, 'sqrt').replace(/to the power of/g, '^').replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3')
    .replace(/multiplied by|\btimes\b|×|(?<=\d)\s*x\s*(?=\d)/g, '*').replace(/divided by|\bover\b|÷/g, '/')
    .replace(/\bplus\b/g, '+').replace(/\bminus\b/g, '-')
    .replace(/(\d+(?:\.\d+)?)\s*(?:%|percent) of/g, '($1/100)*').replace(/(\d+(?:\.\d+)?)\s*(?:%|percent)/g, '($1/100)')
    .replace(/\$/g, '').replace(/\s+/g, '');
  const tokens = s.match(/sqrt|\d*\.?\d+|[-+*/^()]/g);
  if (!tokens || tokens.join('') !== s) return null;
  let i = 0;
  const peek = () => tokens[i], next = () => tokens[i++];
  const atom = () => {
    const t = next();
    if (t === '(') { const v = sum(); if (next() !== ')') throw 0; return v; }
    if (t === 'sqrt') return Math.sqrt(unary());
    const v = Number(t); if (Number.isNaN(v)) throw 0; return v;
  };
  const power = () => { const b = atom(); if (peek() === '^') { next(); return b ** unary(); } return b; };
  const unary = () => { if (peek() === '-') { next(); return -unary(); } if (peek() === '+') { next(); return unary(); } return power(); };
  const prod = () => { let v = unary(); while (peek() === '*' || peek() === '/') v = next() === '*' ? v * unary() : v / unary(); return v; };
  const sum = () => { let v = prod(); while (peek() === '+' || peek() === '-') v = next() === '+' ? v + prod() : v - prod(); return v; };
  try { const v = sum(); return i === tokens.length && Number.isFinite(v) ? Math.round(v * 1e10) / 1e10 : null; }
  catch { return null; }
}

const UNITS = {
  length: { mm:.001, cm:.01, m:1, meter:1, km:1000, kilometer:1000, inch:.0254, inches:.0254, in:.0254, ft:.3048, foot:.3048, feet:.3048, yard:.9144, mile:1609.344 },
  weight: { g:1, gram:1, kg:1000, kilogram:1000, kilo:1000, oz:28.3495, ounce:28.3495, lb:453.592, lbs:453.592, pound:453.592, ton:907185, tonne:1e6 },
  volume: { ml:1, liter:1000, litre:1000, l:1000, cup:236.588, pint:473.176, quart:946.353, gallon:3785.41 },
};
const TEMP = { c:'c', celsius:'c', f:'f', fahrenheit:'f' };
export function convert(value, from, to) {
  const norm = (u, t) => { u = u.toLowerCase().replace(/^degrees? /, ''); return u in t ? u : u.replace(/s$/, ''); };
  const a = norm(from, TEMP), b = norm(to, TEMP);
  if (a in TEMP && b in TEMP) {
    const c = TEMP[a] === 'f' ? (value - 32) * 5 / 9 : value;
    return TEMP[b] === 'f' ? c * 9 / 5 + 32 : c;
  }
  for (const t of Object.values(UNITS)) {
    const x = norm(from, t), y = norm(to, t);
    if (x in t && y in t) return value * t[x] / t[y];
  }
  return null;
}

export const SITES = {
  google:'https://www.google.com', gmail:'https://mail.google.com', youtube:'https://www.youtube.com', github:'https://github.com',
  calendar:'https://calendar.google.com', 'google calendar':'https://calendar.google.com', drive:'https://drive.google.com',
  'google docs':'https://docs.google.com', 'google sheets':'https://sheets.google.com', maps:'https://maps.google.com',
  claude:'https://claude.ai', chatgpt:'https://chatgpt.com', gemini:'https://gemini.google.com', reddit:'https://www.reddit.com',
  twitter:'https://x.com', x:'https://x.com', linkedin:'https://www.linkedin.com', facebook:'https://www.facebook.com',
  instagram:'https://www.instagram.com', netflix:'https://www.netflix.com', spotify:'https://open.spotify.com', amazon:'https://www.amazon.com',
  tradingview:'https://www.tradingview.com', outlook:'https://outlook.live.com', whatsapp:'https://web.whatsapp.com', slack:'https://app.slack.com',
  notion:'https://www.notion.so', discord:'https://discord.com/app', zoom:'https://zoom.us',
  canva:'https://www.canva.com', todoist:'https://app.todoist.com', zapier:'https://zapier.com/app', trello:'https://trello.com', figma:'https://www.figma.com',
  'google slides':'https://slides.google.com', 'google drive':'https://drive.google.com', meet:'https://meet.google.com', 'new doc':'https://docs.new', 'new sheet':'https://sheets.new', 'new slides':'https://slides.new', 'new meeting':'https://meet.new', 'new form':'https://forms.new',
  calendly:'https://calendly.com', hubspot:'https://app.hubspot.com', gohighlevel:'https://app.gohighlevel.com', kalshi:'https://kalshi.com',
};
const q = encodeURIComponent;
export const ENGINES = {
  google: s => `https://www.google.com/search?q=${q(s)}`,
  youtube: s => `https://www.youtube.com/results?search_query=${q(s)}`,
  images: s => `https://www.google.com/search?tbm=isch&q=${q(s)}`,
  news: s => `https://news.google.com/search?q=${q(s)}`,
  maps: s => `https://www.google.com/maps/search/${q(s)}`,
  amazon: s => `https://www.amazon.com/s?k=${q(s)}`,
  reddit: s => `https://www.reddit.com/search/?q=${q(s)}`,
  github: s => `https://github.com/search?q=${q(s)}`,
  wikipedia: s => `https://en.wikipedia.org/w/index.php?search=${q(s)}`,
  scholar: s => `https://scholar.google.com/scholar?q=${q(s)}`,
  spotify: s => `https://open.spotify.com/search/${q(s)}`,
};

const list = s => s.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(tidy).filter(Boolean);
const cells = s => s.split(s.includes(',') ? /\s*,\s*/ : /\s+and\s+/i).map(tidy);

/** "every monday at 9" -> {repeat:'week', text:'monday at 9'} */
export function parseRepeat(input) {
  let repeat = '', text = input;
  const swap = (re, kind, to = ' ') => { if (!repeat && re.test(text)) { repeat = kind; text = text.replace(re, to); } };
  swap(/\b(?:every|each) weekday\b|\bon weekdays\b/i, 'weekday');
  swap(new RegExp(`\\b(?:every|each) (${DAYS.join('|')})s?\\b`, 'i'), 'week', ' $1 ');
  swap(/\b(?:(?:every|each) (?:single )?(?:day|morning|evening|night)|daily|nightly)\b/i, 'day', /\b(?:morning|evening|night)\b/i.test(input) ? ` ${input.match(/\b(morning|evening|night)\b/i)[1].replace(/night/i, 'evening')} ` : ' ');
  swap(/\b(?:(?:every|each) week|weekly)\b/i, 'week');
  swap(/\b(?:(?:every|each) month|monthly)\b/i, 'month');
  return { repeat, text: tidy(text) };
}

export const CURRENCIES = { usd:'USD', dollar:'USD', dollars:'USD', eur:'EUR', euro:'EUR', euros:'EUR', gbp:'GBP', pound:'GBP', pounds:'GBP', sterling:'GBP', jpy:'JPY', yen:'JPY', cad:'CAD', aud:'AUD', chf:'CHF', franc:'CHF', francs:'CHF', cny:'CNY', yuan:'CNY', inr:'INR', rupee:'INR', rupees:'INR', mxn:'MXN', peso:'MXN', pesos:'MXN', brl:'BRL', sek:'SEK', nok:'NOK', dkk:'DKK', pln:'PLN', nzd:'NZD', sgd:'SGD', hkd:'HKD', krw:'KRW' };
const COINS = { bitcoin:'bitcoin', btc:'bitcoin', ethereum:'ethereum', eth:'ethereum', solana:'solana', sol:'solana', dogecoin:'dogecoin', doge:'dogecoin', xrp:'ripple', cardano:'cardano', ada:'cardano', litecoin:'litecoin', ltc:'litecoin' };
export const LANGS = { spanish:'es', french:'fr', german:'de', italian:'it', portuguese:'pt', dutch:'nl', japanese:'ja', chinese:'zh-CN', mandarin:'zh-CN', korean:'ko', russian:'ru', arabic:'ar', hindi:'hi', polish:'pl', swedish:'sv', turkish:'tr', greek:'el' };
const money = s => +String(s).replace(/[$,]/g, '');
const AMT = '\\$?\\s?([\\d,]+(?:\\.\\d{1,2})?)';
const rx = (src, flags = 'i') => new RegExp(src, flags);
const grab = m => ({ query: tidy(m[1]) });

// Checked before the general rules below, so each pattern is deliberately narrow.

// Apps, businesses, memory, tabs and autopilot. Checked before the general patterns.
const APP_IDS = { 'freight signal': 'freight', foodie: 'foodie', 'movie night': 'movies', rhythm: 'rhythm', eden: 'eden', 'eden video': 'eden', 'eden studio': 'eden', pilot: 'pilot', sovereign: 'sovereign', chess: 'chess', 'chess coach': 'chess', 'chess-coach': 'chess', lingua: 'lingua', rstl: 'rstl', 'beneath the deep': 'rstl' };
const KIND = k => k.toLowerCase().replace(/s$/, '');
const num = v => v ? +String(v).replace(/,/g, '') : null;
const DIETS = ['vegetarian', 'vegan', 'pescatarian', 'keto', 'gluten-free', 'dairy-free'];
const POWER = [
  ['job_add', /^(?:every|each) .+?\b(?:run|do) .+$/i, m => parseJob(m[0])],
  ['job_list', /^(?:show|list|open)(?: me)? (?:my )?(?:autopilot|scheduled (?:jobs|commands))$/i],
  ['approvals', /^(?:show|review|open)(?: me)? (?:my |the )?approvals$/i],
  ['launch_app', /^(?:open|launch|start) (freight signal|foodie|movie night|rhythm|eden(?: video| studio)?|pilot|sovereign|chess(?:[ -]coach)?|lingua|rstl|beneath the deep)(?: app)?$/i, m => ({ app: APP_IDS[m[1].toLowerCase()] })],
  ['meal_plan', /^(?:(?:make|create|build|generate|plan|do)(?: me)?(?: a| an| my| the| this week'?s)?(?: (\d+)[- ]day)?(?: [a-z-]+)? meal ?plan|plan (?:my |our |this week'?s )?(?:meals|dinners))\b(.*)$/i, m => ({ days: Math.min(14, num(m[1]) || num(m[0].match(/(\d+) days?/i)?.[1]) || 7), budget: num(m[0].match(/\$\s?([\d,]+)/)?.[1]), people: num(m[0].match(/for (\d+)(?: people)?\b(?! days?)/i)?.[1]), diets: DIETS.filter(d => m[0].toLowerCase().includes(d)) })],
  ['shopping_list', /^(?:(?:show|open|get|make|create|build|read)(?: me)?(?: my| the| a)? |what(?:'s| is) on (?:my |the )?)(?:shopping|grocery) list$/i],
  ['movie_pick', /^(?:what (?:should|can|do) (?:i|we) watch\b(.*)|(?:recommend|suggest|find|pick)(?: me| us)?(?: a| an| some| the)?(.*?)\b(movies?|films?|shows?|series)\b(.*)|(?:pick|choose) (?:something|a movie) .*)$/i, m => ({ query: m[0], shows: /\b(shows?|series)\b/i.test(m[0]) })],
  ['music_control', /^(pause|resume|skip|next|previous)(?: (?:the|this))?(?: (?:music|song|track))$/i, m => ({ op: m[1].toLowerCase() === 'skip' ? 'next' : m[1].toLowerCase() })],
  ['music_play', /^play (?!.*\b(?:youtube|spotify|video|game|chess)\b)(?:me )?(?:some )?(.+?)(?: (?:on|in) rhythm)?$/i, m => ({ query: tidy(m[1]).replace(/^music by |^songs? by /i, '') })],
  ['edit_video', /^(?:edit|cut|trim|clip)(?: a| my| this)? video\b.*$/i],
  ['pilot_send', /^(?:send|push|launch|set ?up)(?: (.+?))? (?:to|in) pilot$/i, m => ({ name: /^(?:it|this|that)$/i.test(m[1] || '') ? '' : m[1] || '' })],
  ['business_list', /^(?:show|list|open)(?: me)? (?:my )?(?:businesses|ventures)$/i],
  ['business_next', /^work on (.+)$/i, m => ({ name: m[1] })],
  ['business_create', /^(?:create|start|build|launch|make|write)(?: me)?(?: a| an| the)?(?: whole| full| complete| new)? (?:business plan|business|company|startup|side hustle|venture|website|sales funnel|funnel|ads?(?: copy)?|ad campaign)(?: (?:and|plus) [a-z ]+?)? (?:for|around|about|selling|called)[: ] ?(?:a |an |my )?(.+)$/i, m => ({ idea: m[1] })],
  ['business_create', /^(?:create|start|build|launch)(?: me)? an? (.+?) (?:business|company|startup)$/i, m => ({ idea: `${m[1]} business` })],
  ['sovereign_mission', /^(?:give|send|tell) sovereign (?:a |the |this )?(?:mission|goal|to)\s*:?\s*(.+)$/i, m => ({ goal: m[1] })],
  ['sovereign_status', /^(?:sovereign status|how is sovereign doing|check (?:on )?sovereign)$/i],
  ['log_memory', /^log (?:a |an |my |this )?(decision|trade|lead|meal|win|idea|goal)\s*:?\s+(.+?)(?:\s+because\s+(.+))?$/i, m => ({ kind: KIND(m[1]), text: m[2], why: m[3] || '' })],
  ['log_memory', /^i(?:'ve)? decided (?:to |that )?(.+?)(?:\s+because\s+(.+))?$/i, m => ({ kind: 'decision', text: m[1], why: m[2] || '' })],
  ['memory_search', /^(?:what did (?:i|we) (?:decide|say|log) (?:about|on)|why did (?:i|we)|search (?:my )?memory for) (.+?)\??$/i, m => ({ query: m[1] })],
  ['memory_search', /^(?:show|list)(?: me)? (?:my |recent )*(decisions|trades|leads|meals|wins|ideas|goals|memory|history)$/i, m => ({ query: '', kind: /memory|history/i.test(m[1]) ? '' : KIND(m[1]) })],
  ['draft_replies', /^(?:draft|write|prepare)(?: me)? (?:the |my |some )?(?:email )?(?:replies|responses)(?: (?:to|for) .*)?$/i],
  ['compose', /^(tweet|linkedin(?: post)?|whatsapp(?: message)?|reddit(?: post)?)\s*:\s*(.+)$/i, m => ({ app: { tweet: 'x', linkedin: 'linkedin', whatsapp: 'whatsapp', reddit: 'reddit' }[m[1].split(' ')[0].toLowerCase()], body: m[2] })],
  ['tabs_list', /^(?:list|show)(?: me)? (?:my |the )?(?:open )?tabs$/i],
  ['tab_switch', /^(?:switch|go|jump) to (?:the |my )?(.+?) tab$/i, m => ({ name: m[1] })],
  ['tab_close', /^close (?:the |my )?(.+?) tab$/i, m => ({ name: m[1] })],
  ['tab_type', /^type (.+?) (?:in|into|on) (?:the |my )?(.+?) tab$/i, m => ({ text: m[1], name: m[2] })],
  ['tab_click', /^(?:click|press|tap) (.+?) (?:in|on) (?:the |my )?(.+?) tab$/i, m => ({ target: m[1], name: m[2] })],
  ['suggest', /^(?:suggest (?:something|tasks?|a task)(?: to do)?|what should i do (?:next|now))\??$/i],
  ['deep_research', /^(?:deep research|research deeply|do (?:a )?deep (?:dive|research) (?:on|into))\s+(.+)$/i, m => ({ topic: m[1] })],
];
const PRO = [
  ['undo', /^undo(?: (?:that|it|last(?: action)?))?$/i],
  ['clear_chat', /^(?:clear|reset|wipe) (?:the |this |my )?(?:chat|conversation)$/i],
  ['clear_done', /^(?:clear|delete|remove) (?:all )?(?:my )?(?:completed|done|finished) tasks$/i],
  ['widget', /^(?:(?:open|show|launch) (?:the |a )?(?:floating )?widget|pop (?:me )?out|float(?: mode)?)$/i],
  ['plan_day', /^(?:plan (?:out )?my day|help me plan (?:my day|today))$/i],
  ['find_all', /^(?:search|find in|look through) (?:my stuff|everything|my data) (?:for )?(.+)$/i, grab],
  ['find_all', /^find (.+?) in (?:my stuff|everything|my data)$/i, grab],
  ['habit_add', /^(?:(?:track|add|new|create|start) (?:a |the |my )?(?:new )?habit(?: of| called)?|start tracking) (.+)$/i, m => ({ name: tidy(m[1]) })],
  ['habit_log', /^(?:log|check off|did|complete|mark) (?:my |the )?habit (.+)$/i, grab],
  ['habit_log', /^(?:log|i did) (?:my )?(.+?) habit$/i, grab],
  ['habits_show', /^(?:show|list|check|how are)(?: me)?(?: my)? habits(?: doing)?$/i],
  ['expense_add', rx(`^(?:i )?(?:just )?(?:spent|paid) ${AMT}(?: dollars| bucks)? (?:on |for |at )(.+)$`), m => ({ amount: money(m[1]), what: tidy(m[2]) })],
  ['expense_add', rx(`^(?:add|log|record) (?:an? )?expense (?:of )?${AMT}(?: dollars)?(?: (?:on |for |at )?(.+))?$`), m => ({ amount: money(m[1]), what: tidy(m[2] || 'Expense') })],
  ['expense_total', /^(?:how much (?:have i spent|did i spend|money have i spent)|what(?: have|'ve) i spent|(?:show|list)(?: me)?(?: my)? (?:expenses|spending))(?: (?:on|for) (?!today|this)(.+?))?(?: (today|this week|this month|this year))?\??$/i, m => ({ on: m[1] ? tidy(m[1]) : '', span: (m[2] || 'this month').toLowerCase() })],
  ['contact_add', /^(?:save|add|new|create) (?:a )?contact:? (.+)$/i, m => ({ text: m[1] })],
  ['contact_add', /^(?!remember|note)(.+?)(?:'s|’s) (?:phone |cell )?(number|phone|email)(?: address)? is (\S.*)$/i, m => ({ text: `${m[1]} ${m[3]}` })],
  ['contacts_show', /^(?:show|list|open)(?: me)?(?: my)? contacts$/i],
  ['call_name', /^(?:call|phone|dial) (?!\+?[\d(])(.+)$/i, m => ({ name: tidy(m[1]) })],
  ['text_name', /^(?:send (?:a )?)?(?:text|sms)(?: message)? (?:to )?(?!\+?[\d(])(.+?) (?:saying|that says) (.+)$/i, m => ({ name: tidy(m[1]), body: m[2] })],
  ['world_time', /^(?:what(?:'s| is) the time|what time is it|time) in (.+?)\??$/i, m => ({ city: tidy(m[1]) })],
  ['days_until', /^how (?:many days|long) (?:until|till|til|to) (.+?)\??$/i, (m, now) => {
    let text = m[1];
    if (/^christmas$/i.test(text)) text = 'December 25';
    else if (/^(?:new year'?s?(?: day| eve)?)$/i.test(text)) text = /eve/i.test(text) ? 'December 31' : 'January 1';
    else if (/^halloween$/i.test(text)) text = 'October 31';
    const w = parseWhen(text, now); return w.date ? { label: tidy(m[1]), at: w.date.getTime() } : null; }],
  ['currency', rx(`^(?:convert |what(?:'s| is) |how much is )?${AMT}\\s*([a-z]+) (?:to|in|into) ([a-z]+)\\??$`), m => {
    const from = CURRENCIES[m[2].toLowerCase()], to = CURRENCIES[m[3].toLowerCase()];
    return from && to ? { amount: money(m[1]), from, to } : null; }],
  ['currency', rx(`^(?:convert |what(?:'s| is) |how much is )?\\$\\s?([\\d,]+(?:\\.\\d{1,2})?) (?:to|in|into) ([a-z]+)\\??$`), m => {
    const to = CURRENCIES[m[2].toLowerCase()]; return to ? { amount: money(m[1]), from: 'USD', to } : null; }],
  ['crypto', /^(?:(?:what(?:'s| is) )?(?:the )?(?:price of )?)([a-z]+)(?: price)?(?: right now| today)?\??$/i, m => {
    const id = COINS[m[1].toLowerCase()]; return id && /price/i.test(m[0]) ? { id, name: m[1] } : null; }],
  ['translate', /^translate (.+?) (?:in)?to ([a-z]+)$/i, m => LANGS[m[2].toLowerCase()] ? { text: tidy(m[1].replace(/^["“]|["”]$/g, '')), lang: m[2].toLowerCase() } : null],
  ['translate', /^how (?:do you|do i|would you) say (.+?) in ([a-z]+)\??$/i, m => LANGS[m[2].toLowerCase()] ? { text: tidy(m[1].replace(/^["“]|["”]$/g, '')), lang: m[2].toLowerCase() } : null],
  ['news', /^(?:(?:show|get|read|what(?:'s| is| are))(?: me)? )?(?:the )?(?:latest )?(?:tech )?(?:news|headlines)(?: (?:about|on|for) (.+?))?(?: today)?\??$/i, m => ({ topic: m[1] ? tidy(m[1]) : '' })],
  ['summarize_url', /^(?:summari[sz]e|read|tl;?dr)(?: (?:this |the )?(?:page|article|site|link))?:? ((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?)$/i, m => ({ url: m[1] })],
  ['tip', rx(`^(?:what(?:'s| is) )?(?:(\\d{1,2})\\s?(?:%|percent) )?(?:a )?tip (?:on|for) ${AMT}(?: (?:at|with) (\\d{1,2})\\s?(?:%|percent))?\\??$`), m => ({ bill: money(m[2]), pct: +(m[1] || m[3] || 20) })],
  ['split_bill', rx(`^split ${AMT}(?: dollars)? (?:between|among|by|with) (\\d+)(?: people| ways)?$`), m => +m[2] > 0 ? { total: money(m[1]), n: +m[2] } : null],
  ['choose', /^(?:choose|pick|decide)(?: between| from)?:? (.+?(?:,| or | and ).+)$/i, m => ({ options: m[1].split(/\s*,\s*|\s+or\s+|\s+and\s+/i).map(tidy).filter(Boolean) })],
  ['random', /^(?:give me a |pick a )?random number(?: (?:between|from) (-?\d+) (?:and|to) (-?\d+))?$/i, m => ({ lo: +(m[1] ?? 1), hi: +(m[2] ?? 100) })],
  ['stopwatch', /^(start|stop|check|reset) (?:the |a )?stopwatch$/i, m => ({ op: m[1].toLowerCase() })],
  ['joke', /^(?:tell me |give me )?(?:a )?joke$/i],
  ['alarm', /^(?:wake me(?: up)?|set (?:an? )?alarm)(?: for| at)? (.+)$/i, (m, now) => {
    const r = parseRepeat(m[1]), w = parseWhen(/^\d{1,2}(:\d{2})?\s*([ap]\.?m\.?)?\b/i.test(r.text) ? `at ${r.text}` : r.text, now);
    return w.date ? { title: 'Wake up', at: w.date.getTime(), repeat: r.repeat } : null; }],

  // Google
  ['gmail_check', /^(?:check|read)(?: me)?(?: my| the)? (?:new |unread |latest )?(?:e-?mails?|gmail|inbox)$|^(?:show|get)(?: me)?(?: my| the)? (?:new |unread |latest )?e-?mails?$|^(?:do i have )?(?:any )?(?:new|unread) (?:e-?mails?|mail)\??$/i],
  ['gmail_search', /^(?:search|look in) (?:my )?(?:gmail|e-?mails?|inbox) (?:for )?(.+)$/i, grab],
  ['drive_search', /^(?:search|look in) (?:my )?(?:google )?drive (?:for )?(.+)$/i, grab],
  ['drive_search', /^find (.+?) (?:in|on) (?:my )?(?:google )?drive$/i, grab],
  ['drive_recent', /^(?:show|list|open)(?: me)?(?: my)? (?:recent )?(?:google )?drive(?: files)?$/i],
  ['drive_summary', /^(?:read|summari[sz]e) (?:the )?(?:(?:file|doc|document) )?(.+?) (?:from|in|on) (?:my )?(?:google )?drive$/i, grab],
  ['gdoc_create', /^(?:create|make|write|start|new) (?:me )?(?:a )?(?:new )?google (doc|document|sheet|spreadsheet)(?: (?:called|named|about|on|for))? ?(.*)$/i, m => ({ type: /sheet/i.test(m[1]) ? 'spreadsheet' : 'document', topic: tidy(m[2]) })],
  ['drive_save', /^(?:save|upload|send|export) (?:the )?(?:(?:document|doc) )?(.*?) (?:to|into) (?:my )?(?:google )?(?:drive|docs)$/i, grab],
  ['sheet_add', /^(?:add|append) (?:a )?(?:row )?to (?:the |my )?google sheet (.+?)\s*(?::|with )\s*(.+)$/i, m => ({ sheet: tidy(m[1]), values: cells(m[2]) })],
  ['sheet_add', /^add (?:a )?row to (?:the |my )?(.+?) google sheet\s*(?::|with )\s*(.+)$/i, m => ({ sheet: tidy(m[1]), values: cells(m[2]) })],
  ['sheet_read', /^(?:read|show|open) (?:the |my )?google sheet (.+)$/i, m => ({ sheet: tidy(m[1]) })],

  // Other apps
  ['notion_search', /^(?:search|look in) (?:my )?notion (?:for )?(.+)$/i, grab],
  ['notion_save', /^(?:save|send|export|copy) (?:the )?(?:(?:document|doc) )?(.*?) (?:to|into) (?:my )?notion$/i, grab],
  ['notion_create', /^(?:create|make|new) (?:a )?notion page(?: (?:called|named|about|for))? (.+?)(?:\s*:\s*(.+))?$/i, m => ({ title: tidy(m[1]), body: m[2] || '' })],
  ['notion_add', /^add (.+?) to (?:my |the )?(?:notion page (.+)|(.+?) (?:page )?(?:in|on) notion)$/i, m => ({ text: tidy(m[1]), page: tidy(m[2] || m[3]) })],
  ['canva_list', /^(?:show|list|search|open)(?: me)?(?: my)? canva(?: designs)?(?: for (.+))?$/i, m => ({ query: m[1] ? tidy(m[1]) : '' })],
  ['canva_create', /^(?:create|make|design|start|new) (?:me )?(?:a |an )?canva (.+)$/i, m => ({ what: tidy(m[1]) })],
  ['canva_create', /^(?:create|make|design|start) (?:me )?(?:a |an )?(.+?) (?:in|with|on) canva$/i, m => ({ what: tidy(m[1]) })],
  ['todoist_add', /^add (.+?) to (?:my )?todoist$/i, m => ({ text: tidy(m[1]) })],
  ['todoist_show', /^(?:show|list|check)(?: me)?(?: my)? todoist(?: tasks)?$/i],
  ['github', /^(?:show|list|check)(?: me)?(?: my)? (?:github )?(repos|repositories|issues)(?: on github)?$/i, m => ({ what: /issue/i.test(m[1]) ? 'issues' : 'repos' })],
  ['message', /^(?:(?:post|send)(?: a message)? (?:to|on|in) )?(slack|discord|telegram)\s*(?:me\s+)?(?::|saying |that says |message )\s*(.+)$/i, m => ({ app: m[1].toLowerCase(), text: m[2] })],
  ['message', /^(?:post|send) (.+?) (?:to|on) (slack|discord|telegram)$/i, m => ({ app: m[2].toLowerCase(), text: m[1] })],
  ['webhook', /^(?:trigger|fire) (?:the )?(?:(?:webhook|automation|zap) )?(.+?)(?: (?:with|saying) (.+))?$/i, m => ({ name: tidy(m[1]), data: m[2] || '' })],
  ['webhook', /^run (?:the )?(?:webhook|automation|zap) (.+?)(?: (?:with|saying) (.+))?$/i, m => ({ name: tidy(m[1]), data: m[2] || '' })],
];
// Last resort: encyclopedia questions. An AI, when connected, takes these instead.
const LAST = [
  ['fact', /^(?:who|what)(?: is| are| was| were|'s) (?!(?:my|your|our|this|that|it|the (?:best|matter|plan|difference))\b)(.+?)\??$/i, m => ({ topic: tidy(m[1]).replace(/^(?:a|an|the) /i, '') })],
  ['fact', /^tell me about (?!(?:my|your|our)\b)(.+?)\??$/i, m => ({ topic: tidy(m[1]) })],
];

// Ordered: first match wins. Each entry is [intent, regex, (match, now) => args | null].
const R = [
  ['routine_add', /^(?:when|whenever) i say ["“']?(.+?)["”']?\s*(?:,|then\b|:)\s*(.+)$/i, m => ({ phrase: tidy(m[1]), commands: tidy(m[2]) })],
  ['routine_add', /^(?:create|add|make) (?:a )?routine (?:called |named )?(.+?)\s*(?::|that does |to )\s*(.+)$/i, m => ({ phrase: tidy(m[1]), commands: tidy(m[2]) })],
  ['help', /^(?:help|what can you do|commands|show commands)\??$/i],
  ['stop', /^(?:stop|be quiet|quiet|shut up|silence|cancel that|never ?mind)$/i],
  ['briefing', /^(?:good (?:morning|afternoon|evening)|brief me|(?:give me )?(?:my |the )?(?:daily )?briefing|what'?s my day(?: like| look like)?)\b.*$/i],
  ['time', /^(?:what(?:'s| is) the time|what time is it)\b.*$/i],
  ['date', /^(?:what(?:'s| is) (?:the |today'?s )date|what day is (?:it|today))\b.*$/i],
  ['remote', /^(?:on|using) (?:my |the )?(?:computer|desktop|pc|laptop|mac)[,:]?\s+(.+)$/i, m => ({ command: tidy(m[1]) })],
  ['remote', /^(.+?)\s+(?:on|from) (?:my |the )(?:computer|desktop|pc|laptop|mac)$/i, m => ({ command: tidy(m[1]) })],
  ['remote', /^(lock|sleep) (?:my |the )?(?:computer|desktop|pc|laptop|mac)$/i, m => ({ command: m[1].toLowerCase() })],
  ['remote', /^put (?:my |the )?(?:computer|desktop|pc|laptop|mac) to sleep$/i, () => ({ command: 'sleep' })],
  ['timer', /^(?:set |start |create )?(?:a |an )?(.*?)\s*timer\b\s*(?:for )?(.*)$/i, m => {
    const ms = parseDuration(`${m[1]} ${m[2]}`); return ms ? { ms, label: tidy(`${m[1]} ${m[2]}`) } : null; }],
  ['focus', /^(?:start |begin )?(?:a )?(?:focus|pomodoro)(?: mode| session| timer)?(?: for (.+))?$/i, m => ({ ms: (m[1] && parseDuration(m[1])) || 25 * 6e4 })],
  ['remind', /^(?:remind me|set (?:a )?reminder)\b\s*(?:to |about |that |for )?(.+)$/i, (m, now) => remindArgs(m[1], now)],
  ['remind', /^((?:every|each) .+?|daily .+?),? remind me (?:to |about )?(.+)$/i, (m, now) => remindArgs(`${m[2]} ${m[1]}`, now)],
  ['event', /^(?:schedule|book|put|add|create|set up|plan)\s+(?:an? |the )?(?:new )?(?:(?:event|appointment)\s*(?:called |named |for |to )?)(.+?)(?: (?:on|to|in) (?:my )?calendar)?$/i, evt],
  ['event', /^(?:schedule|book)\s+(?:an? )?(.+)$/i, evt],
  ['event', /^(?:add|put)\s+(.+?)\s+(?:on|to|in) (?:my )?calendar(.*)$/i, (m, now) => evt([0, `${m[1]} ${m[2]}`], now)],
  ['navigate', /^(?:go to|show|open)(?: me)?(?: my| the)? (home|dashboard|tasks|calendar|documents|docs|tables|research|trackers|connect|remote|browser|settings|notes) (?:page|tab|view|panel)$/i, m => ({ view: m[1].toLowerCase() })],
  ['agenda', /^(?:show|open|what'?s on|check|list)(?: me)?(?: my)? (?:calendar|schedule|agenda|events|reminders)\b.*$/i],
  ['task_add', /^(?:add|put)\s+(.+?)\s+(?:to|on) (?:my |the )?(?:to[- ]?do|task|tasks|shopping|grocery|todo)(?: list)?$/i, m => ({ titles: list(m[1]) })],
  ['task_add', /^(?:add|create|new) (?:a )?(?:task|to[- ]?do)[:,]?\s+(?:to |called )?(.+)$/i, m => ({ titles: [tidy(m[1])] })],
  ['task_done', /^(?:complete|finish|check off|mark off)\s+(?:the )?(?:task )?(.+)$/i, m => ({ query: tidy(m[1]) })],
  ['task_done', /^mark\s+(.+?)\s+(?:as )?(?:done|complete|completed)$/i, m => ({ query: tidy(m[1]) })],
  ['tasks_show', /^(?:show|open|list|read|what(?:'s| is| are))(?: me)?(?: on)?(?: my| the)? (?:to[- ]?do|todo|task)(?:s| list)?\b.*$/i],
  ['table_create', /^(?:create|make|build|new|start)\s+(?:me )?(?:a |an )?(?:new )?(?:table|spreadsheet|tracker)\s*(?:(?:called|named|for|of)\s+)?(.*?)(?:\s+with (?:the )?(?:columns|headers|fields)?\s*:?\s*(.+))?$/i,
    m => ({ name: tidy(m[1]) || 'Untitled table', columns: m[2] ? list(m[2]) : [] })],
  ['row_add', /^add (?:a )?row (?:to|in) (?:the )?(.+?)(?: table)?\s*(?::|with )\s*(.+)$/i, m => ({ table: tidy(m[1]), values: cells(m[2]) })],
  ['doc_create', /^(?:create|make|write|draft|start|new)\s+(?:me )?(?:a |an )?(?:new )?(document|doc|report|proposal|letter|meeting notes|plan|essay|outline|memo)\b\s*(?:(?:called|named|titled|about|on|for)\s+)?(.*)$/i,
    m => ({ kind: m[1].toLowerCase(), topic: tidy(m[2]) })],
  ['note', /^(?:take (?:a )?note|note(?: down)?|make (?:a )?note|jot (?:this )?down|new note)\b[:,]?\s*(?:that |of )?(.+)$/i, m => ({ text: m[1].trim() })],
  ['remember', /^remember(?: that)?[:,]?\s+(.+)$/i, m => ({ text: m[1].trim() })],
  ['recall', /^(?:what do you (?:remember|know)(?: about)?|recall)\s*(.*?)\??$/i, m => ({ query: tidy(m[1]).replace(/^me$/i, '') })],
  ['forget', /^forget (?:about |that )?(.+)$/i, m => ({ query: tidy(m[1]) })],
  ['research', /^(?:(?:do|start|run) (?:some |a )?(?:deep )?research (?:on|about|into)|(?:deep )?research|look into|investigate|find (?:me )?(?:articles|papers|sources|information|info) (?:on|about)|dig into)\s+(.+)$/i, m => ({ topic: tidy(m[1]) })],
  ['weather', /^(?:(?:what'?s|how'?s|show|get|check)(?: me)? (?:the )?)?(?:weather|forecast|temperature)(?: like)?(?: (?:in|for|at) (.+?))?(?: today| right now)?\??$/i, m => ({ city: m[1] ? tidy(m[1]) : '' })],
  ['convert', /^(?:convert |what(?:'s| is) |how much is )?(-?\d+(?:\.\d+)?)\s*(?:degrees? )?([a-z]+)\s+(?:to|in|into)\s+(?:degrees? )?([a-z]+)\??$/i,
    m => { const out = convert(+m[1], m[2], m[3]); return out == null ? null : { value: +m[1], from: m[2], to: m[3], out }; }],
  ['calc', /^(?:calculate|compute|what(?:'s| is)|how much is)?\s*([-\d(.$s].*?)\??=?$/i, m => {
    const v = calculate(m[1]); return v == null || !/[+*/^%x×÷]|\d\s*-|sqrt|square|plus|minus|times|divided|percent|over|power|cubed/i.test(m[1]) ? null : { expr: tidy(m[1]), value: v }; }],
  ['define', /^(?:define|what does (?=.+ mean))\s*(.+?)(?: mean)?\??$/i, m => ({ word: tidy(m[1]) })],
  ['email', /^(?:send |write |draft |compose )?(?:an )?e-?mail (?:to )?(\S+@\S+|[\w .'-]+?)(?:\s+(?:about|subject|regarding)\s+(.+?))?(?:\s+(?:saying|that says)\s+(.+))?$/i,
    m => ({ to: tidy(m[1]), subject: m[2] ? tidy(m[2]) : '', body: m[3] || '' })],
  ['text', /^(?:send a )?(?:text|sms|message) (?:to )?(\+?[\d() -]{7,})(?:\s+(?:saying\s+)?(.+))?$/i, m => ({ to: m[1].replace(/[^\d+]/g, ''), body: m[2] || '' })],
  ['call', /^(?:call|dial|phone) (\+?[\d() -]{7,})$/i, m => ({ to: m[1].replace(/[^\d+]/g, '') })],
  ['directions', /^(?:directions|navigate|take me|drive|route)(?: me)? (?:to )?(.+)$/i, m => ({ place: tidy(m[1]) })],
  ['play', /^(?:play|listen to)\s+(.+?)(?:\s+on (youtube|spotify))?$/i, m => ({ query: tidy(m[1]), engine: (m[2] || 'youtube').toLowerCase() })],
  ['search', /^(?:search|look up) (google|youtube|images|news|maps|amazon|reddit|github|wikipedia|scholar) (?:for )?(.+)$/i, m => ({ engine: m[1].toLowerCase(), query: tidy(m[2]) })],
  ['search', /^(?:search(?: for)?|google|look up)\s+(.+?)(?: on (google|youtube|amazon|reddit|github|wikipedia|maps))?$/i, m => ({ engine: (m[2] || 'google').toLowerCase(), query: tidy(m[1]) })],
  ['navigate', /^(?:go to|show|open)(?: me)?(?: my| the)? (home|dashboard|tasks|calendar|documents|docs|tables|research|trackers|connect|remote|browser|settings|notes)(?: (?:page|tab|view|panel))?$/i, m => ({ view: m[1].toLowerCase() })],
  ['open', /^(?:open|launch|go to|pull up|visit)\s+(?:up )?(.+)$/i, m => {
    const name = tidy(m[1]).toLowerCase().replace(/^(?:the|my) /, '');
    if (SITES[name]) return { name, url: SITES[name] };
    if (/^(?:https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(name)) return { name, url: /^http/.test(name) ? name : `https://${name}` };
    return null; }],
  ['coin', /^flip a coin$/i], ['dice', /^roll (?:a |the )?(?:die|dice)$/i],
  ['password', /^(?:generate|create|make)(?: me)? (?:a )?(?:secure |strong )?password$/i],
];

function remindArgs(input, now) {
  const r = parseRepeat(input), w = parseWhen(r.text, now);
  let at = w.date?.getTime() ?? null;
  if (r.repeat && at == null) at = parseWhen('at 9am', now).date.getTime();
  return { title: w.rest.replace(/^(?:to|about|that) /i, '') || 'Reminder', at, ...(r.repeat ? { repeat: r.repeat } : {}) };
}

function evt(m, now) {
  const r = parseRepeat(m[1]);
  const w = parseWhen(r.text, now);
  const title = w.rest.replace(/^(?:called|named|for) /i, '') || 'Event';
  return { title: title[0].toUpperCase() + title.slice(1), at: w.date?.getTime() ?? null, duration: parseDuration(w.rest) || 36e5, ...(r.repeat ? { repeat: r.repeat } : {}) };
}

export const clean = text => text.trim()
  .replace(/^(?:(?:hey|ok|okay|yo)[ ,]+)?jarvis\b[ ,.!:]*/i, '')
  .replace(/^(?:(?:can|could|would|will) you |please |i need you to |i want you to )+/i, '')
  .replace(/[ ,]+(?:please|for me|jarvis)[.!?]*$/i, '')
  .replace(/[.!]+$/, '').trim();

export function parse(text, now = new Date()) {
  const cleaned = clean(text);
  if (!cleaned) return null;
  const s = rephrase(cleaned, now);
  // Routine definitions contain other commands, so they are matched first.
  const routine = R.filter(r => r[0] === 'routine_add');
  if (!routine.some(r => r[1].test(s))) { const x = parseAsk(s) || smart(s); if (x) return { ...x, text: s }; }
  const match = rules => {
    for (const [intent, re, fn] of rules) {
      const m = s.match(re);
      if (!m) continue;
      const args = fn ? fn(m, now) : {};
      if (args) return { intent, args, text: s };
    }
    return null;
  };
  const found = match([...routine, ...POWER, ...PRO, ...R]);
  if (found) return found;
  const other = fallback(s);
  return other ? { ...other, text: s } : match(LAST);
}

const VERB = '(?:open|search|research|remind|create|make|set|start|schedule|add|play|lock|take a note|note|show|check|email|flip|roll|do research|look up|google|summari[sz]e|translate|log|track|plan|save|post|send|trigger|read)';
/** "open gmail and then remind me..." -> two commands. Free-text commands are left whole. */
export function split(text) {
  const s = clean(text);
  if (/^(?:when|whenever) i say|routine/i.test(s)) return [s];
  const free = /^(?:note|take (?:a )?note|make (?:a )?note|remember|remind|email|text|draft|send|post|slack|discord|telegram|translate)\b/i.test(s);
  const re = free ? new RegExp(`\\s*(?:\\band then\\b|;)\\s*(?=${VERB}\\b)`, 'i')
    : new RegExp(`\\s*(?:;|,? \\b(?:and then|and also|then|and)\\b)\\s+(?=${VERB}\\b)`, 'i');
  return s.split(re).map(x => x.trim()).filter(Boolean);
}
