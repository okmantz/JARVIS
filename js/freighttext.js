// Understanding freight talk: lanes, dates, rates, weights and pasted load details. Pure functions, no browser.
export const STATES = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado', CT: 'connecticut', DE: 'delaware', DC: 'district of columbia',
  FL: 'florida', GA: 'georgia', HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa', KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine',
  MD: 'maryland', MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi', MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada',
  NH: 'new hampshire', NJ: 'new jersey', NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio', OK: 'oklahoma', OR: 'oregon',
  PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina', SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia',
  WA: 'washington', WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming',
};
// Longest names first, so "west virginia" is not read as "virginia".
const NAMES = Object.entries(STATES).sort((a, b) => b[1].length - a[1].length);
const title = s => s.replace(/\b[a-z]/g, c => c.toUpperCase());

// Big freight markets you can name without a state. Anything else needs one ("Aiken SC").
const MARKETS = Object.fromEntries(Object.entries({ TX: 'dallas,houston,san antonio,austin,fort worth,el paso,laredo,mcallen,lubbock', CA: 'los angeles,fresno,sacramento,san diego,san francisco,stockton,oakland,bakersfield', IL: 'chicago,joliet', GA: 'atlanta,savannah', TN: 'memphis,nashville,knoxville,chattanooga', NC: 'charlotte,greensboro,raleigh', FL: 'miami,orlando,tampa,jacksonville', AZ: 'phoenix,tucson', CO: 'denver', UT: 'salt lake city', WA: 'seattle,spokane', OR: 'portland', NV: 'las vegas,reno', MO: 'st louis,saint louis', IN: 'indianapolis,fort wayne', OH: 'cleveland,cincinnati,toledo', MI: 'detroit,grand rapids', PA: 'philadelphia,pittsburgh,allentown,harrisburg', NJ: 'newark', MA: 'boston', MD: 'baltimore', MN: 'minneapolis', WI: 'milwaukee', OK: 'oklahoma city,tulsa', AR: 'little rock', LA: 'new orleans,shreveport,baton rouge', AL: 'mobile,montgomery', NE: 'omaha', IA: 'des moines', KY: 'louisville' }).flatMap(([st, list]) => list.split(',').map(c => [c, st])));

/** "texas", "TX", "aiken sc", "dallas, texas" -> { state, city, name }. null when no state is named. */
export function parsePlace(text) {
  const t = String(text || '').toLowerCase().replace(/\bd\.c\./g, 'dc').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:the )?(?:state of )?/, '').replace(/\b([a-z]) ([a-z])$/, (m, a, b) => (STATES[(a + b).toUpperCase()] ? a + b : m));
  if (!t) return null;
  for (const [code, name] of NAMES) {
    if (t === name) return { state: code, city: '', name: title(name) };
    if (t.endsWith(` ${name}`)) { const city = title(t.slice(0, -name.length - 1)); return { state: code, city, name: `${city}, ${code}` }; }
  }
  if (MARKETS[t]) return { state: MARKETS[t], city: title(t), name: `${title(t)}, ${MARKETS[t]}` };
  const words = t.split(' '), code = words.at(-1).toUpperCase();
  if (!STATES[code]) return null;
  const city = title(words.slice(0, -1).join(' '));
  return { state: code, city, name: city ? `${city}, ${code}` : title(STATES[code]) };
}

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** "2400", "$2,400", "42k", "twenty four hundred", "two thousand four hundred" -> a number, or null. */
export function parseNumber(text) {
  const t = String(text || '').toLowerCase().replace(/\$|,/g, '').replace(/-/g, ' ').replace(/\b(?:dollars?|bucks|pounds?|lbs?|and)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const digits = t.match(/^(\d+(?:\.\d+)?) ?(k|thousand|grand|hundred)?$/);
  if (digits) return Math.round(+digits[1] * (digits[2] === 'hundred' ? 100 : digits[2] ? 1000 : 1));
  let total = 0, cur = 0, seen = false;
  for (const w of t.split(' ')) {
    const one = ONES.indexOf(w);
    if (one >= 0) cur += one; else if (w in TENS) cur += TENS[w]; else if (w === 'a') cur += 1;
    else if (w === 'hundred') cur = (cur || 1) * 100; else if (w === 'thousand' || w === 'grand') { total += (cur || 1) * 1000; cur = 0; } else return null;
    seen = true;
  }
  return seen ? total + cur : null;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const fmtDate = d => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
/** Pulls a pickup date out of a phrase. Returns [date or '', the phrase without it]. */
export function takeDate(text, now = new Date()) {
  let date = '';
  const day = n => { const d = new Date(now); d.setDate(d.getDate() + n); return fmtDate(d); };
  const rest = String(text).replace(new RegExp(`\\b(?:(?:for|on|picking up|pickup|pick up) )?(today|tonight|tomorrow|(?:next )?(?:${DAYS.join('|')})|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)\\b`, 'i'), (m, w) => {
    const v = w.toLowerCase();
    if (v === 'today' || v === 'tonight') date = day(0);
    else if (v === 'tomorrow') date = day(1);
    else if (v.includes('/')) {
      const [mo, d, y] = v.split('/').map(Number);
      const when = new Date(y ? (y < 100 ? 2000 + y : y) : now.getFullYear(), mo - 1, d);
      if (!y && now - when > 7 * 864e5) when.setFullYear(when.getFullYear() + 1);
      date = fmtDate(when);
    } else date = day((DAYS.indexOf(v.replace('next ', '')) - now.getDay() + 7) % 7 || 7);
    return ' ';
  });
  return [date, rest.replace(/\s+/g, ' ').trim()];
}

const NUM = '\\$?[\\d][\\d,.]*(?: ?(?:k|thousand|grand|hundred))?';
/** "post Texas to California today at 2400, weight 42k" -> { from, to, date, rate, weight } */
export function parseLane(text, now = new Date()) {
  let t = ` ${String(text).replace(/[?!]+|\.(?=\s|$)/g, ' ')} `.replace(/\s+/g, ' ');
  const out = { from: null, to: null, date: '', rate: 0, weight: 0, noRate: false };
  const take = (re, fn) => { t = t.replace(re, (...m) => { fn(...m); return ' '; }); };
  take(/\b(?:(?:with |and )?no rate|without (?:a )?rate)\b/i, () => { out.noRate = true; });
  take(new RegExp(`\\b(?:(?:with |and )?(?:a )?weight(?: of| at| is)? (${NUM})(?: ?(?:pounds?|lbs?))?|(?:at )?(${NUM}) ?(?:pounds?|lbs?))(?=\\s|,)`, 'i'), (m, a, b) => { out.weight = parseNumber(a || b) || 0; });
  take(new RegExp(`\\b(?:(?:with |and )?(?:a )?rate(?: of| at| is)? (${NUM})|(?:at|for) (${NUM}))(?: dollars| bucks)?(?=\\s|,)(?!\\/)`, 'i'), (m, a, b) => { out.rate = parseNumber(a || b) || 0; });
  take(/\b(?:(?:on|to|in|into) )?(?:freight signal|the (?:load )?board|the freight board)\b|\bon dat\b|\bto dat\b|\bload board\b/gi, () => {});
  [out.date, t] = takeDate(t, now);
  const m = t.trim().replace(/[ ,]+$/, '').match(/^(.*?)\s+(?:to|2|->)\s+(.*)$/i);
  if (m) {
    out.from = parsePlace(m[1].replace(/^.*?\bfrom\s+/i, ''));
    out.to = parsePlace(m[2].replace(/^(?:the )?/i, ''));
  }
  return out;
}

const PICKUP = /^\s*pick ?up(?: date(?:\/time)?)?\s*:/i;
export const looksLikeLoad = text => /(^|\n)\s*pick ?up\s*:/i.test(text) && /(^|\n)\s*delivery\s*:/i.test(text);
/** Cuts the load details out of everything on a page. Pages often put a label and its value on separate lines. */
export function extractLoads(page) {
  const raw = String(page || '').replace(/\r/g, '').split('\n').map(l => l.replace(/\u00a0/g, ' ').trim()).filter(Boolean);
  const lines = [];
  for (let i = 0; i < raw.length; i++) {
    if (/^(?:pick ?up|pick ?up date(?:\/time)?|delivery|weight|trailer type|commodity)\s*:$/i.test(raw[i]) && raw[i + 1] && !/:$/.test(raw[i + 1])) lines.push(`${raw[i]} ${raw[++i]}`);
    else lines.push(raw[i]);
  }
  const starts = [];
  lines.forEach((l, i) => { if (/^pick ?up\s*:/i.test(l)) starts.push(i); });
  const blocks = [];
  let done = -1;
  for (const s of starts) {
    if (s <= done) continue; // a second pickup of a multi-stop load
    let from = s; while (from > 0 && s - from < 3 && (PICKUP.test(lines[from - 1]) || /pick\s*[-–]\s*\d+\s*drop/i.test(lines[from - 1]))) from--;
    let last = -1;
    for (let i = s + 1; i < Math.min(lines.length, s + 25); i++) {
      if (/^pick ?up\s*:/i.test(lines[i]) && last >= 0 && lines.slice(s, i).some(l => /^trailer type\s*:/i.test(l))) break;
      if (/^(?:delivery|weight|trailer type|commodity|delivery date\/time)\s*:/i.test(lines[i])) last = i;
    }
    if (last < 0) continue;
    const block = lines.slice(from, last + 1).join('\n');
    if (looksLikeLoad(block)) { blocks.push(block); done = last; }
  }
  return blocks;
}
