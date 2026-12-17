// Reasoning without a language model: word problems worked step by step, equations, logic, ordering,
// sequences, dates, comparisons and follow-up questions. Every solver is strict: if it isn't sure what
// was asked it returns null, so ordinary commands are never hijacked.
import * as brain from './brain.js';

const NUM_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const N = '(-?\\$?\\s?\\d[\\d,]*(?:\\.\\d+)?\\s?[kKmM]?)';
export const num = s => { const m = String(s).replace(/[$,\s]/g, '').match(/^(-?[\d.]+)([km])?$/i); return m ? +m[1] * ({ k: 1e3, m: 1e6 }[(m[2] || '').toLowerCase()] || 1) : NaN; };
const re = (src, flags = 'i') => new RegExp(src.replace(/N/g, N), flags);
const fmt = (n, d = 2) => Number(n.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d });
const usd = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(+n.toFixed(2)) ? 0 : 2, maximumFractionDigits: 2 });
const out = (say, steps = []) => ({ say, list: steps.length ? steps : undefined });
const rate = s => num(s) / 100;

const normalise = text => String(text || '').trim()
  .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)\b(?=\s+(?:years?|months?|weeks?|days?|hours?|minutes?|people|percent|items?|miles?))/gi, w => NUM_WORDS[w.toLowerCase()])
  .replace(/\bper cent\b|\bpercent\b/gi, '%').replace(/\bdollars?\b|\bbucks\b/gi, '').replace(/\s+/g, ' ').replace(/[?.!]+$/, '').trim();

/* ---------- money and everyday maths ---------- */
function percentages(s) {
  let m;
  if ((m = s.match(re('^(?:what(?:\'s| is) |how much is |calculate )?N ?% of N$')))) {
    const p = num(m[1]), x = num(m[2]); return out(`${fmt(p)}% of ${fmt(x)} is ${fmt(x * p / 100)}.`, [`${fmt(p)}% = ${fmt(p / 100, 4)}`, `${fmt(p / 100, 4)} × ${fmt(x)} = ${fmt(x * p / 100)}`]);
  }
  if ((m = s.match(re('(?:percent(?:age)? |% )?(?:change|increase|decrease|difference|growth) (?:from|between) N (?:to|and) N$')))) {
    const a = num(m[1]), b = num(m[2]); if (!a) return null; const c = (b - a) / Math.abs(a) * 100;
    return out(`That is a ${fmt(Math.abs(c))}% ${c >= 0 ? 'increase' : 'decrease'}.`, [`Change: ${fmt(b)} − ${fmt(a)} = ${fmt(b - a)}`, `Divide by the starting value: ${fmt(b - a)} ÷ ${fmt(a)} = ${fmt(c)}%`]);
  }
  if ((m = s.match(re('^(?:what %(?:age)? (?:of N )?is N|N is what %(?:age)? of N)(?: of N)?$')))) {
    const v = m.slice(1).filter(Boolean).map(num); if (v.length < 2) return null;
    const [whole, part] = /^what/i.test(s) ? (m[1] ? [v[0], v[1]] : [v[1], v[0]]) : [v[1], v[0]];
    if (!whole) return null;
    return out(`${fmt(part)} is ${fmt(part / whole * 100)}% of ${fmt(whole)}.`, [`${fmt(part)} ÷ ${fmt(whole)} × 100 = ${fmt(part / whole * 100)}`]);
  }
  // discounts, stacked discounts and tax
  if (/\b(off|discount|sale)\b/i.test(s) && /%/.test(s) && !/\btip\b/i.test(s)) {
    const price = s.match(re('(?:\\$\\s?|(?:on|for|item|costs?|price(?:d)? (?:is|at)?|is) )N(?! ?%)')) || s.match(re('% off (?:of |a |an )?N(?! ?%)'));
    const offs = [...s.matchAll(re('(\\d+(?:\\.\\d+)?) ?%(?= (?:off|discount))|(?:extra|another|additional|then) (\\d+(?:\\.\\d+)?) ?%', 'gi'))].map(x => +(x[1] || x[2]));
    if (price && offs.length) {
      let p = num(price[1]); const start = p, steps = [];
      for (const d of offs) { steps.push(`${d}% off ${usd(p)} saves ${usd(p * d / 100)}, leaving ${usd(p * (1 - d / 100))}`); p *= 1 - d / 100; }
      const tax = s.match(/(\d+(?:\.\d+)?) ?% (?:sales )?tax/i);
      if (tax) { steps.push(`${tax[1]}% tax adds ${usd(p * tax[1] / 100)}`); p *= 1 + tax[1] / 100; }
      return out(`You pay ${usd(p)}, saving ${usd(start - (tax ? p / (1 + tax[1] / 100) : p))}.`, steps);
    }
  }
  if ((m = s.match(re('(?:sales )?tax (?:of )?(\\d+(?:\\.\\d+)?) ?% on N$'))) || (m = s.match(re('(\\d+(?:\\.\\d+)?) ?% (?:sales )?tax on N$')))) {
    const r = m[1] / 100, p = num(m[2]); return out(`Tax is ${usd(p * r)}, so the total is ${usd(p * (1 + r))}.`, [`${usd(p)} × ${fmt(1 + r, 4)} = ${usd(p * (1 + r))}`]);
  }
  if (/\btip\b/i.test(s) && (m = s.match(re('(?:on|for) (?:a )?N(?: bill| check)?')))) {
    const bill = num(m[1]), pct = +(s.match(/(\d+(?:\.\d+)?) ?%/)?.[1] || 20), people = +(s.match(/(\d+) (?:people|ways|of us)/i)?.[1] || 1);
    const tip = bill * pct / 100;
    return out(`Tip ${usd(tip)}, total ${usd(bill + tip)}${people > 1 ? `, ${usd((bill + tip) / people)} each` : ''}.`, [`${pct}% of ${usd(bill)} = ${usd(tip)}`, ...(people > 1 ? [`Split ${people} ways: ${usd((bill + tip) / people)}`] : [])]);
  }
  return null;
}

function finance(s) {
  let m;
  const years = () => { const y = s.match(/(\d+(?:\.\d+)?)[- ]?(?:years?|yrs?)/i); if (y) return +y[1]; const mo = s.match(/(\d+)[- ]?months?/i); return mo ? mo[1] / 12 : NaN; };
  const apr = () => { const r = s.match(/(\d+(?:\.\d+)?) ?%/); return r ? r[1] / 100 : NaN; };
  // loan or mortgage payment
  if (/\b(loan|mortgage|finance|borrow|car payment|monthly payment)\b/i.test(s) && /\b(payment|per month|monthly|a month|pay)\b/i.test(s)) {
    const amt = s.match(re('(?:loan|mortgage|finance|borrow(?:ing)?|of|on) (?:of |a |an )?N(?! ?(?:%|years?|months?|yrs?|[- ](?:year|month)))')) || s.match(re('\\$\\s?N'));
    const t = years(), r = apr();
    if (amt && t && !Number.isNaN(r)) {
      const P = num(amt[1]), n = Math.round(t * 12), i = r / 12, pay = i ? P * i / (1 - (1 + i) ** -n) : P / n;
      return out(`About ${usd(pay)} a month. Over ${n} months you pay ${usd(pay * n)}, of which ${usd(pay * n - P)} is interest.`, [`Monthly rate: ${fmt(r * 100)}% ÷ 12 = ${fmt(i * 100, 4)}%`, `Payment = P × i ÷ (1 − (1+i)^−n) with P ${usd(P)} and n ${n}`, 'Taxes, insurance and fees are not included.']);
    }
  }
  // compound growth, with optional monthly contributions
  if (/\b(invest|grow|compound|save|saving|deposit|be worth|interest)\b/i.test(s) && !Number.isNaN(apr()) && years()) {
    const monthly = s.match(re('N (?:a|per|each|every) month')), lump = s.match(re('(?:invest(?:ed)?|deposit|have|start(?:ing)? with|on|of) N(?! ?(?:%|years?|(?:a|per|each|every) month))')) || (monthly ? null : s.match(re('\\$\\s?N')));
    const P = lump ? num(lump[1]) : 0, C = monthly ? num(monthly[1]) : 0, r = apr(), t = years();
    if (P || C) {
      const simple = /\bsimple interest\b/i.test(s), n = Math.round(t * 12), i = r / 12;
      const fv = simple ? P * (1 + r * t) : P * (1 + i) ** n + (i ? C * ((1 + i) ** n - 1) / i : C * n);
      const put = P + C * n;
      return out(`After ${fmt(t)} years you would have about ${usd(fv)}: ${usd(put)} you put in and ${usd(fv - put)} growth.`, [simple ? 'Simple interest: P × (1 + r × t)' : `Compounded monthly at ${fmt(r * 100)}% a year`, ...(C ? [`${usd(C)} added every month for ${n} months`] : []), 'Assumes a steady return; real returns vary.']);
    }
  }
  // how long to reach a savings goal
  if ((m = s.match(re('how long (?:will it take |does it take |would it take |until i |to )?(?:to )?(?:sav(?:e|ing)|pay(?:ing)? off|reach) (?:up )?N'))) || (m = s.match(re('^(?:if i )?sav(?:e|ing) N (?:a|per|each) (?:month|week).{0,30}how long.{0,20}?N')))) {
    const per = s.match(re('N (?:a|per|each|every) (month|week|day|year)'));
    if (per) {
      const goal = num(/^(?:if i )?sav/i.test(s) && m[2] ? m[2] : m[1]), each = num(per[1]), unit = per[2].toLowerCase(), r = /pay/i.test(s) ? (apr() || 0) / 12 : 0;
      if (!each || !goal) return null;
      let n = goal / each;
      if (r && unit === 'month') { if (each <= goal * r) return out(`At ${usd(each)} a month the balance never goes down: interest alone is ${usd(goal * r)} a month.`); n = -Math.log(1 - r * goal / each) / Math.log(1 + r); }
      n = Math.ceil(n - 1e-9);
      const long = unit === 'month' && n >= 12 ? ` (${Math.floor(n / 12)} year${n >= 24 ? 's' : ''}${n % 12 ? ` ${n % 12} month${n % 12 > 1 ? 's' : ''}` : ''})` : unit === 'week' && n >= 52 ? ` (about ${fmt(n / 52, 1)} years)` : '';
      return out(`${n} ${unit}${n === 1 ? '' : 's'}${long}.`, [r ? `Includes ${fmt(r * 1200)}% APR` : `${usd(goal)} ÷ ${usd(each)} = ${fmt(goal / each)}`]);
    }
  }
  // hourly <-> salary
  if ((m = s.match(re('N (?:an|per|a|/) ?(?:hour|hr)\\b.{0,30}?(?:a year|per year|yearly|annual(?:ly)?|salary)'))) || (m = s.match(re('(?:salary|annual|yearly) (?:of|for|from) N (?:an|per|a|/) ?(?:hour|hr)')))) {
    const h = num(m[1]), y = h * 2080;
    return out(`${usd(h)} an hour is about ${usd(y)} a year, or ${usd(y / 12)} a month, before tax.`, ['40 hours a week × 52 weeks = 2,080 hours']);
  }
  if ((m = s.match(re('^(?:what(?:\'s| is) |how much is )?N (?:a|per) year(?: salary)? (?:an|per|to|in) ?(?:an )?(?:hour|hourly)')))) {
    const y = num(m[1]); return out(`${usd(y)} a year is about ${usd(y / 2080)} an hour, or ${usd(y / 12)} a month, before tax.`, [`${usd(y)} ÷ 2,080 hours`]);
  }
  // margin, markup, break-even
  if (/\b(margin|markup|profit)\b/i.test(s) && (m = s.match(re('(?:cost(?:s)?(?: me)?|buy (?:it |for )?(?:at )?)(?: is)? N.{0,30}?(?:sell(?:s|ing)?(?: it)?(?: for| at)?|price(?:d)?(?: is| at)?) N')))) {
    const c = num(m[1]), p = num(m[2]); if (!c || !p) return null;
    return out(`Profit ${usd(p - c)} each: ${fmt((p - c) / p * 100)}% margin, ${fmt((p - c) / c * 100)}% markup.`, ['Margin is profit ÷ price', 'Markup is profit ÷ cost']);
  }
  if (/break[- ]?even/i.test(s)) {
    const fixed = s.match(re('(?:fixed costs?|overhead)(?: (?:is|are|of))? N')), price = s.match(re('(?:price|sell(?:ing)?(?: (?:at|for))?)(?: is| of)? N')), cost = s.match(re('(?:variable cost|cost per (?:unit|item)|each costs?|unit cost)(?: is| of)? N'));
    if (fixed && price && cost) {
      const f = num(fixed[1]), p = num(price[1]), c = num(cost[1]);
      if (p <= c) return out('You never break even: each sale loses money because the price is at or below the cost per unit.');
      return out(`You break even at ${Math.ceil(f / (p - c))} units (${usd(Math.ceil(f / (p - c)) * p)} in sales).`, [`Each sale contributes ${usd(p)} − ${usd(c)} = ${usd(p - c)}`, `${usd(f)} ÷ ${usd(p - c)} = ${fmt(f / (p - c))}`]);
    }
  }
  return null;
}

function work(s) {
  let m;
  // rate per mile
  if (/per mile|\brpm\b/i.test(s) && (m = s.match(re('\\$\\s?N'))) ) {
    const miles = s.match(re('N[- ]?(?:loaded )?miles?')), empty = s.match(re('N[- ]?(?:deadhead|empty)')) || s.match(re('deadhead(?: of| is)? N'));
    if (miles) {
      const pay = num(m[1]), mi = num(miles[1]), dead = empty ? num(empty[1]) : 0; if (!mi) return null;
      return out(`${usd(pay / mi)} per loaded mile${dead ? `, ${usd(pay / (mi + dead))} including ${fmt(dead)} deadhead miles` : ''}.`, [`${usd(pay)} ÷ ${fmt(mi)} miles`]);
    }
  }
  // position size from account, risk and stop
  if (/\b(position size|how many contracts|how many shares|size (?:my|the) (?:trade|position))\b/i.test(s)) {
    const acct = s.match(re('N account')) || s.match(re('account(?: of| is| size)? N')), riskPct = s.match(/risk(?:ing)? (\d+(?:\.\d+)?) ?%/i) || s.match(/(\d+(?:\.\d+)?) ?% risk/i), riskAmt = s.match(re('risk(?:ing)? \\$\\s?N'));
    const pts = s.match(re('N[- ]?(?:point|pt|tick)s? stop')) || s.match(re('stop (?:of |is )?N ?(?:points?|pts?|ticks?)'));
    const dollarStop = s.match(re('stop(?: loss)? (?:of |is )?\\$\\s?N'));
    const risk = riskAmt ? num(riskAmt[1]) : acct && riskPct ? num(acct[1]) * riskPct[1] / 100 : 0;
    const sym = s.match(/\b(mes|mnq|mym|m2k|mgc|mcl|es|nq|ym|rty|gc|cl)\b/i)?.[1].toLowerCase();
    const POINT = { es: 50, mes: 5, nq: 20, mnq: 2, ym: 5, mym: .5, rty: 50, m2k: 5, gc: 100, mgc: 10, cl: 1000, mcl: 100 };
    const isTick = pts && /tick/i.test(pts[0]), TICK = { es: .25, mes: .25, nq: .25, mnq: .25, ym: 1, mym: 1, rty: .1, m2k: .1, gc: .1, mgc: .1, cl: .01, mcl: .01 };
    const per = dollarStop ? num(dollarStop[1]) : pts && sym ? num(pts[1]) * (isTick ? TICK[sym] : 1) * POINT[sym] : 0;
    if (risk && per) {
      const n = Math.floor(risk / per + 1e-9);
      return out(n ? `${n} contract${n === 1 ? '' : 's'}${sym ? ` of ${sym.toUpperCase()}` : ''}, risking ${usd(n * per)} of your ${usd(risk)} limit.` : `None: one contract risks ${usd(per)}, more than your ${usd(risk)} limit.`,
        [`Risk budget ${usd(risk)}`, `Risk per contract ${usd(per)}`, 'Commissions and slippage are not included.']);
    }
  }
  if (/\b(expectancy|expected value)\b/i.test(s)) {
    const wr = s.match(/(\d+(?:\.\d+)?) ?% (?:win(?: rate)?|winners)/i) || s.match(/win rate(?: of| is)? (\d+(?:\.\d+)?) ?%/i), win = s.match(re('(?:average |avg )?win(?:ner)?(?: of| is)? \\$\\s?N')), loss = s.match(re('(?:average |avg )?los[se](?:r)?(?: of| is)? \\$\\s?N'));
    if (wr && win && loss) {
      const p = wr[1] / 100, e = p * num(win[1]) - (1 - p) * num(loss[1]);
      return out(`Expectancy is ${usd(e)} per trade, ${e > 0 ? 'positive' : 'not profitable'}.`, [`${fmt(p * 100)}% × ${usd(num(win[1]))} − ${fmt((1 - p) * 100)}% × ${usd(num(loss[1]))}`]);
    }
  }
  return null;
}

function travel(s) {
  let m;
  if ((m = s.match(re('how long (?:does it take |will it take |would it take |is it )?(?:to )?(?:drive |driving |go |travel |fly )?N miles? at N ?(?:mph|miles (?:per|an) hour)')))) {
    const t = num(m[1]) / num(m[2]); if (!Number.isFinite(t)) return null;
    return out(`${Math.floor(t)} hours ${Math.round((t % 1) * 60)} minutes of driving.`, [`${m[1]} miles ÷ ${m[2]} mph = ${fmt(t)} hours`]);
  }
  if ((m = s.match(re('(?:how fast|what speed|average speed).{0,40}?N miles? in N (hours?|minutes?)')))) {
    const h = num(m[2]) / (/min/i.test(m[3]) ? 60 : 1); return h ? out(`${fmt(num(m[1]) / h, 1)} mph.`, [`${m[1]} miles ÷ ${fmt(h)} hours`]) : null;
  }
  if (/\b(gas|fuel)\b/i.test(s) && /\b(cost|much|price)\b/i.test(s)) {
    const miles = s.match(re('N[- ]?miles?(?! per| a gal)')), mpg = s.match(re('N ?(?:mpg|miles (?:per|a) gallon)')), price = s.match(re('\\$\\s?N(?: (?:a|per) gal(?:lon)?)?'));
    if (miles && mpg && price) {
      const gal = num(miles[1]) / num(mpg[1]); return out(`About ${usd(gal * num(price[1]))} in fuel.`, [`${miles[1]} miles ÷ ${mpg[1]} mpg = ${fmt(gal, 1)} gallons`, `${fmt(gal, 1)} × ${usd(num(price[1]))}`]);
    }
  }
  // which is the better deal
  if (/\b(better (?:deal|value|buy)|cheaper|best value)\b/i.test(s)) {
    const items = [...s.matchAll(re('N ?(oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l|liters?|count|ct|pack|rolls?|items?) (?:for|at) \\$?\\s?N', 'gi'))].map(x => ({ q: num(x[1]), u: x[2].toLowerCase().replace(/s$/, ''), p: num(x[3]) }))
      .concat([...s.matchAll(re('\\$\\s?N (?:for|gets?(?: me)?) N ?(oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l|liters?|count|ct|pack|rolls?|items?)', 'gi'))].map(x => ({ p: num(x[1]), q: num(x[2]), u: x[3].toLowerCase().replace(/s$/, '') })));
    if (items.length >= 2) {
      const per = items.map(i => ({ ...i, unit: i.p / i.q })).sort((a, b) => a.unit - b.unit), best = per[0];
      return out(`${fmt(best.q)} ${best.u} for ${usd(best.p)} is the better deal, ${fmt((1 - best.unit / per[1].unit) * 100, 1)}% cheaper per ${best.u}.`, per.map(i => `${fmt(i.q)} ${i.u} at ${usd(i.p)} = $${i.unit.toFixed(3)} per ${i.u}`));
    }
  }
  if ((m = s.match(re('^(?:what(?:\'s| is) )?(?:the )?(average|mean|median|sum|total|max(?:imum)?|min(?:imum)?) of (.+)$')))) {
    const v = m[2].split(/[\s,]+(?:and )?/).filter(x => x && x !== 'and').map(num); if (v.length < 2 || v.some(Number.isNaN)) return null;
    const kind = m[1].toLowerCase(), sum = v.reduce((a, b) => a + b, 0), sorted = [...v].sort((a, b) => a - b), mid = sorted.length >> 1;
    const value = /average|mean/.test(kind) ? sum / v.length : kind === 'median' ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) : /sum|total/.test(kind) ? sum : /max/.test(kind) ? sorted.at(-1) : sorted[0];
    return out(`The ${kind} is ${fmt(value, 4)}.`, [`${v.length} numbers, adding to ${fmt(sum, 4)}`]);
  }
  if ((m = s.match(re('(?:recipe|it) (?:serves|makes|is for) N.{0,40}?(?:for|serve|make) N')))) {
    const k = num(m[2]) / num(m[1]); return Number.isFinite(k) ? out(`Multiply every ingredient by ${fmt(k, 3)}.`, [`${m[2]} servings ÷ ${m[1]} servings`, `For example 1 cup becomes ${fmt(k, 2)} cups.`, 'Cooking time changes much less than the amounts; check early.']) : null;
  }
  return null;
}

/* ---------- equations ---------- */
function equation(s) {
  const m = s.match(/^(?:solve|what is x if|find x(?: if|:)?|if)\s*:?\s*([\dx\s+\-*/^().=²]+?)(?:,? (?:what is|find|solve for) x| for x)?$/i);
  if (!m || !/x/i.test(m[1]) || (m[1].match(/=/g) || []).length !== 1) return null;
  const side = src => { // polynomial of degree <= 2 as [c, b, a]
    const t = src.toLowerCase().replace(/²/g, '^2').replace(/\s+/g, '').match(/\d+(?:\.\d+)?|x|\^|[-+*/()]/g) || [];
    let i = 0;
    const mul = (p, q) => { const r = [0, 0, 0]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { if (p[a] && q[b]) { if (a + b > 2) throw 0; r[a + b] += p[a] * q[b]; } } return r; };
    const atom = () => {
      const k = t[i++];
      if (k === '(') { const v = sum(); if (t[i++] !== ')') throw 0; return v; }
      if (k === '-') return mul([-1, 0, 0], factor());
      if (k === '+') return factor();
      if (k === 'x') return [0, 1, 0];
      if (k !== undefined && !Number.isNaN(+k)) return [+k, 0, 0];
      throw 0;
    };
    const factor = () => { let v = atom(); if (t[i] === '^') { i++; const e = +t[i++]; if (e !== 2 && e !== 1) throw 0; if (e === 2) v = mul(v, v); } return v; };
    const term = () => {
      let v = factor();
      for (;;) {
        if (t[i] === '*') { i++; v = mul(v, factor()); }
        else if (t[i] === '/') { i++; const d = factor(); if (d[1] || d[2] || !d[0]) throw 0; v = v.map(c => c / d[0]); }
        else if (t[i] === 'x' || t[i] === '(') v = mul(v, factor()); // 3x, 2(x+1)
        else return v;
      }
    };
    const sum = () => { let v = term(); while (t[i] === '+' || t[i] === '-') { const op = t[i++], w = term(); v = v.map((c, k) => op === '+' ? c + w[k] : c - w[k]); } return v; };
    const v = sum(); if (i !== t.length) throw 0; return v;
  };
  try {
    const [l, r] = m[1].split('=').map(side), [c, b, a] = l.map((v, i) => v - r[i]);
    if (!a) return b ? out(`x = ${fmt(-c / b, 6)}.`, [`Collect terms: ${fmt(b, 6)}x = ${fmt(-c, 6)}`, `Divide by ${fmt(b, 6)}`]) : out(c ? 'No value of x makes that true.' : 'Every value of x works.');
    const d = b * b - 4 * a * c, steps = [`Standard form: ${a === 1 ? '' : fmt(a, 4)}x² ${b < 0 ? '−' : '+'} ${fmt(Math.abs(b), 4)}x ${c < 0 ? '−' : '+'} ${fmt(Math.abs(c), 4)} = 0`, `Discriminant b² − 4ac = ${fmt(d, 4)}`];
    if (d < 0) return out('There is no real solution.', steps);
    const roots = [...new Set([(-b + Math.sqrt(d)) / (2 * a), (-b - Math.sqrt(d)) / (2 * a)].map(x => fmt(x, 6)))];
    return out(`x = ${roots.join(' or x = ')}.`, steps);
  } catch { return null; }
}

/* ---------- logic ---------- */
const singular = w => w.toLowerCase().replace(/^(?:an? |the )/, '').replace(/\bmen$/, 'man').replace(/\bpeople$/, 'person').replace(/ies$/, 'y').replace(/(ch|sh|x|ss)es$/, '$1').replace(/([^s])s$/, '$1').trim();
function syllogism(s) {
  const parts = s.split(/(?:[.;]|,(?= (?:and|then|is|does|are|so)\b)|\band\b(?= [A-Z]))\s*/).map(p => p.replace(/^(?:and |if |then |so |therefore )/i, '').trim()).filter(Boolean);
  if (parts.length < 3) return null;
  const rules = [], facts = [];
  for (const p of parts.slice(0, -1)) {
    let m;
    if ((m = p.match(/^(?:all|every|each) (.+?) (?:are|is) (.+)$/i))) rules.push([singular(m[1]), singular(m[2]), true]);
    else if ((m = p.match(/^no (.+?) (?:are|is) (.+)$/i))) rules.push([singular(m[1]), singular(m[2]), false]);
    else if ((m = p.match(/^(.+?) is (?:an? )?(.+)$/i))) facts.push([singular(m[1]), singular(m[2])]);
    else return null;
  }
  const q = parts.at(-1).match(/^is (.+?) (?:an? )?([\w-]+)$/i);
  if (!q || !rules.length || !facts.length) return null;
  const who = singular(q[1]), what = singular(q[2]), chain = [];
  const known = new Map(facts.filter(f => f[0] === who).map(f => [f[1], true]));
  for (let pass = 0; pass < 6; pass++) for (const [a, b, yes] of rules) {
    if (known.get(a) === true && !known.has(b)) { known.set(b, yes); chain.push(`${q[1]} is a ${a}, and ${yes ? 'every' : 'no'} ${a} is ${b}, so ${q[1]} is ${yes ? '' : 'not '}${b}.`); }
  }
  if (known.get(what) === true) return out(`Yes. ${q[1]} is ${what}.`, chain);
  if (known.get(what) === false) return out(`No. ${q[1]} is not ${what}.`, chain);
  return out(`It doesn't follow. The statements don't settle whether ${q[1]} is ${/^is .+? (an? )/i.exec(parts.at(-1))?.[1] || ''}${what}.`, ['A rule like “all A are B” cannot be run backwards: being B does not make something A.', ...chain]);
}
const MORE = { taller: 'short', older: 'young', bigger: 'small', larger: 'small', faster: 'slow', heavier: 'light', richer: 'poor', stronger: 'weak', smarter: 'dumb', higher: 'low', longer: 'short', greater: 'less', hotter: 'cold', warmer: 'cool' };
const LESS = { shorter: 'taller', younger: 'older', smaller: 'bigger', slower: 'faster', lighter: 'heavier', poorer: 'richer', weaker: 'stronger', lower: 'higher', colder: 'hotter', cooler: 'warmer', less: 'greater' };
function ordering(s) {
  const facts = [...s.matchAll(/\b([A-Z][a-z]+|[A-Z]) is (\w+) than ([A-Z][a-z]+|[A-Z])\b/g)];
  if (facts.length < 2) return null;
  let word;
  const edges = [];
  for (const [, a, adj, b] of facts) {
    const up = MORE[adj] ? adj : LESS[adj]; if (!up) return null;
    word ||= up; if (up !== word) return null;
    edges.push(MORE[adj] ? [a, b] : [b, a]); // [greater, lesser]
  }
  const names = [...new Set(edges.flat())];
  const below = (a, seen = new Set()) => { for (const [x, y] of edges) if (x === a && !seen.has(y)) { seen.add(y); below(y, seen); } return seen; };
  if (names.some(n => below(n).has(n))) return out('Those statements contradict each other: they go round in a circle.');
  const order = [...names].sort((a, b) => below(b).size - below(a).size);
  const sure = order.every((n, i) => i === order.length - 1 || below(n).has(order[i + 1]));
  const q = s.slice(s.lastIndexOf(facts.at(-1)[0]) + facts.at(-1)[0].length);
  const asked = q.match(/who(?:'s| is) (?:the )?(\w+)/i)?.[1]?.toLowerCase();
  const top = order.filter(n => !edges.some(e => e[1] === n)), bottom = order.filter(n => !edges.some(e => e[0] === n));
  const wantsLow = asked && (asked === `${MORE[word]}est` || /^(shortest|youngest|smallest|slowest|lightest|poorest|weakest|lowest|coldest|coolest|least)$/.test(asked));
  const answer = wantsLow ? bottom : top;
  const say = sure ? (asked ? `${answer[0]} is the ${asked}.` : `From most to least ${word.replace(/er$/, '')}: ${order.join(', ')}.`)
    : answer.length === 1 && asked ? `${answer[0]} is the ${asked}.` : 'There isn’t enough to order them all.';
  return out(say, sure ? [order.join(` is ${word} than `)] : edges.map(([a, b]) => `${a} is ${word} than ${b}`));
}
function sequence(s) {
  const m = s.match(/(?:next (?:number|term)|what comes next|continue|complete)[^\d-]*((?:-?\d+(?:\.\d+)?\s*,\s*){2,}-?\d+(?:\.\d+)?)/i);
  if (!m) return null;
  const v = m[1].split(',').map(Number), d = v.slice(1).map((x, i) => x - v[i]), same = a => a.every(x => Math.abs(x - a[0]) < 1e-9);
  const give = (n, why) => out(`Next is ${fmt(n, 6)}.`, [why]);
  if (same(d)) return give(v.at(-1) + d[0], `Each step adds ${fmt(d[0], 6)}.`);
  const r = v.slice(1).map((x, i) => x / v[i]);
  if (v.every(Boolean) && same(r)) return give(v.at(-1) * r[0], `Each step multiplies by ${fmt(r[0], 6)}.`);
  if (v.length >= 4 && v.slice(2).every((x, i) => x === v[i] + v[i + 1])) return give(v.at(-1) + v.at(-2), 'Each number is the sum of the two before it.');
  const dd = d.slice(1).map((x, i) => x - d[i]);
  if (dd.length >= 2 && same(dd)) return give(v.at(-1) + d.at(-1) + dd[0], `The gaps grow by ${fmt(dd[0], 6)} each time.`);
  return null;
}

/* ---------- dates ---------- */
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const date = (s, now) => {
  const m = String(s).trim().match(new RegExp(`^(${MONTHS.join('|')}|${MONTHS.map(x => x.slice(0, 3)).join('|')})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`, 'i'));
  if (m) return new Date(+(m[3] || now.getFullYear()), MONTHS.findIndex(x => x.startsWith(m[1].toLowerCase().slice(0, 3))), +m[2], 12);
  if (/^today$/i.test(s)) return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  return null;
};
const longDate = d => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
function dates(s, now) {
  let m;
  if ((m = s.match(/^(?:what|which) day(?: of the week)? (?:is|was|will) (.+?)(?: be| fall on)?$/i))) { const d = date(m[1], now); return d ? out(`${longDate(d)}.`) : null; }
  if ((m = s.match(/^(?:what(?:'s| is) )?(?:the )?(?:date )?(\d+) (days?|weeks?|months?) (from|after|before) (.+)$/i)) || (m = s.match(/^what (?:date|day) (?:is|will it be)(?: in)? (\d+) (days?|weeks?|months?)( from now)?()$/i))) {
    const base = date(m[4] || 'today', now); if (!base) return null;
    const k = +m[1] * (m[3] === 'before' ? -1 : 1);
    if (/month/i.test(m[2])) base.setMonth(base.getMonth() + k); else base.setDate(base.getDate() + k * (/week/i.test(m[2]) ? 7 : 1));
    return out(`${longDate(base)}.`);
  }
  if ((m = s.match(/^how many (days|weeks) (?:are there )?(?:between|from) (.+?) (?:and|to|until) (.+)$/i))) {
    const a = date(m[2], now), b = date(m[3], now); if (!a || !b) return null;
    const days = Math.round(Math.abs(b - a) / 864e5);
    return out(m[1].toLowerCase() === 'weeks' ? `${fmt(days / 7, 1)} weeks (${days} days).` : `${days} days.`, [`${longDate(a)} to ${longDate(b)}`]);
  }
  if ((m = s.match(/(?:how old (?:am i|is someone|would (?:i|someone) be)) (?:if )?(?:i was |they were )?born (?:in|on) (\d{4})$/i))) { const age = now.getFullYear() - +m[1]; return out(`${age - 1} or ${age}, depending on whether the birthday has passed this year.`); }
  if ((m = s.match(/^(?:what time should i (?:go to (?:bed|sleep)|sleep)) (?:if i (?:need|have) to )?(?:to )?(?:wake(?: up)?|get up) at (\d{1,2})(?::(\d{2}))? ?(am|pm)?$/i))) {
    const h = +m[1] % 12 + (/pm/i.test(m[3] || '') ? 12 : 0), wake = h * 60 + +(m[2] || 0);
    const t = mins => { const x = ((wake - mins) % 1440 + 1440) % 1440; return new Date(2000, 0, 1, Math.floor(x / 60), x % 60).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
    return out(`Aim for ${t(7.5 * 60 + 15)} (five sleep cycles), or ${t(9 * 60 + 15)} if you are short on sleep.`, ['A sleep cycle is about 90 minutes', 'Allows 15 minutes to drop off']);
  }
  return null;
}

/* ---------- comparing and choosing ---------- */
const brief = t => (t.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [t]).slice(0, 2).join(' ').trim();
async function compare(s) {
  const m = s.match(/^(?:what(?:'s| is) (?:the )?difference between|compare|difference between) (.+?) (?:and|vs\.?|versus|with|to) (.+)$/i)
    || s.match(/^(?:what(?:'s| is) better,? |which is better,? |should i (?:choose|get|use|pick|do) )(.+?) (?:or|vs\.?|versus) (.+)$/i)
    || s.match(/^(.{3,40}?) (?:vs\.?|versus) (.{3,40})$/i);
  if (!m) return null;
  await brain.load();
  const sides = [m[1], m[2]].map(x => x.replace(/^(?:an? |the )/i, '').trim());
  // One note that is about both sides ("lease vs buy") beats two half-related ones.
  const both = brain.search(sides.join(' '), 3).find(h => h.coverage >= .99 && h.inTitle >= 2);
  if (both) return { say: both.text, title: both.title };
  const found = sides.map(x => brain.search(x, 3).find(h => h.coverage === 1 && h.inHead >= 1));
  if (!found[0] && !found[1]) return null;
  const same = found[0] && found[1] && found[0].id === found[1].id;
  if (same) return { say: found[0].text, title: found[0].title };
  const list = sides.map((x, i) => `${x[0].toUpperCase()}${x.slice(1)}: ${found[i] ? brief(found[i].text) : 'I don’t have notes on this one.'}`);
  const choosing = /better|should i/i.test(s);
  return { say: choosing ? `It depends on what you need. Here is each side, then how to decide.` : `Here they are side by side.`,
    list: choosing ? [...list, 'Decide by writing your top two needs (cost, time, risk, effort) and scoring both against them.', 'If they tie, pick the one that is easier to undo.'] : list };
}

/* ---------- follow-ups ---------- */
let last = null;
/** Remembers what was just explained, so “tell me more” and “why” have something to point at. */
export function remember(topic) { last = topic ? { ...topic, seen: new Set([...(last?.title === topic.title ? last.seen : []), topic.id].filter(Boolean)) } : null; }
export const lastTopic = () => last;
async function followUp(s) {
  if (!last || !/^(?:tell me more|more(?: info| details?)?|go on|continue|explain(?: more| that| further)?|why(?: is that)?|how so|what else|and then|(?:can you )?(?:elaborate|expand)(?: on that)?|(?:give me )?an example|what about that)$/i.test(s)) return null;
  await brain.load();
  const hit = brain.search(`${last.title} ${last.title} ${brain.entries().find(e => e.id === last.id)?.keys || ''}`, 12).find(h => !last.seen.has(h.id) && h.coverage >= .25);
  if (!hit) return { say: `That’s what I have on ${last.title}. Say “research ${last.title.toLowerCase()}” and I’ll look further.` };
  last = { ...last, id: hit.id, seen: new Set([...last.seen, hit.id]) };
  return { say: hit.text, title: hit.title, list: undefined };
}

const SOLVERS = [percentages, finance, work, travel, equation, syllogism, ordering, sequence];

/** Returns {say, list?, title?} when it can work the question out, otherwise null. */
export async function solve(text, now = new Date()) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 600) return null;
  // Things that are clearly instructions to do something are never treated as puzzles.
  if (/^(?:remind|note|take (?:a )?note|remember|add|schedule|email|text|send|post|create|make|log|every|when i say|research|search|open|play|set (?:a|an) |spent|i spent|paid|save contact|split)\b/i.test(raw)) return null;
  const s = normalise(raw);
  for (const f of SOLVERS) { const r = f(s); if (r) return r; }
  return dates(s, now) || await followUp(s) || await compare(s);
}
