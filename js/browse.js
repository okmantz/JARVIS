// Jarvis driving a browser window of its own, one plain step at a time, with or without AI.
// It needs the JARVIS Hands extension. It never types passwords or card numbers, and asks before anything that commits you.
import { hands, available } from './hands.js';
import { findSite, fill } from './webapps.js';

/** Clicking something labelled like this spends money, sends, deletes or agrees to terms: always ask first. */
export const RISKY = /\b(?:buy|pay|order|check ?out|purchase|place|delete|remove|send|submit|post|publish|share|confirm|transfer|withdraw|deposit|book|reserve|apply|subscribe|unsubscribe|accept|agree|sign ?up|register|create account|authori[sz]e|allow|follow|connect|invite)\b/i;
export const SECRET = /\b(?:password|passcode|pin|cvv|cvc|card number|credit card|debit card|social security|ssn|security code|one[- ]time code|verification code|routing number|account number)\b/i;

const VERB = 'search|look up|look for|find|click|tap|press|open|type|enter|fill|put|scroll|go back|go to|log ?in|sign ?in|read|summari[sz]e|select|choose|pick|wait|add';
const SPLIT = new RegExp(`\\s*(?:,\\s*(?:and\\s+)?(?:then\\s+)?|\\s+and\\s+then\\s+|\\s+then\\s+|\\s+and\\s+)(?=(?:${VERB})\\b)`, 'i');

function siteUrl(name) {
  const n = name.trim().replace(/^(?:the |my )/i, '').replace(/ (?:website|site|page|dot com)$/i, '').replace(/ dot /gi, '.');
  if (/^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:\/\S*)?$/i.test(n)) return { url: /^http/i.test(n) ? n : `https://${n}`, name: n };
  const s = findSite(n);
  if (s) return { url: s.url, name: s.name, search: s.search };
  return { url: `https://www.google.com/search?q=${encodeURIComponent(n)}`, name: n };
}

/** "go to youtube and search lofi then click the first video" -> a list of steps, or null if it isn't a browsing request. */
export function plan(text) {
  const parts = String(text).replace(/[.!?]+$/, '').split(SPLIT).map(s => s.trim()).filter(Boolean);
  const steps = [];
  let site = null;
  for (const [i, part] of parts.entries()) {
    let m;
    if ((m = part.match(/^(?:log ?in|sign ?in)(?: ?to| into| on)? (.+)$/i))) { site = siteUrl(m[1]); steps.push({ do: 'login', ...site }); }
    else if ((m = part.match(i ? /^(?:go to|open|visit) (.+)$/i : /^(?:go to|open|visit|browse(?: to)?|navigate to|pull up) (.+)$/i)) && !/^(?:the )?(?:first|second|third|top|next) /i.test(m[1])) { site = siteUrl(m[1]); steps.push({ do: 'goto', ...site }); }
    else if ((m = part.match(/^(?:search(?: for)?|look up|look for|find) (.+?)(?: (?:on|in) (?:it|there|the site))?$/i))) steps.push({ do: 'search', q: m[1], url: site?.search ? fill(site.search, m[1]) : site ? '' : `https://www.google.com/search?q=${encodeURIComponent(m[1])}` });
    else if (/^(?:click|tap|open|press|pick|choose|select) (?:on )?(?:the )?(?:first|top) (?:one|result|video|link|item|product|option)$/i.test(part)) steps.push({ do: 'first' });
    else if (/^(?:press|hit) (?:the )?enter(?: key)?$/i.test(part)) steps.push({ do: 'enter' });
    else if ((m = part.match(/^(?:click|tap|press|select|choose|pick) (?:on )?(?:the )?(.+?)(?: (?:button|link|tab|option))?$/i))) steps.push({ do: 'click', target: m[1] });
    else if ((m = part.match(/^add (?:it|that|this|(?:the )?first one) to (?:the |my )?(cart|basket|bag)$/i))) steps.push({ do: 'click', target: `add to ${m[1]}` });
    else if ((m = part.match(/^(?:type|enter|put|write) (.+?) (?:in|into|on) (?:the )?(.+?)(?: (?:box|field))?$/i))) steps.push({ do: 'type', text: m[1], field: m[2] });
    else if ((m = part.match(/^fill (?:in |out )?(?:the )?(.+?)(?: (?:box|field))? (?:with|as) (.+)$/i))) steps.push({ do: 'type', text: m[2], field: m[1] });
    else if ((m = part.match(/^(?:type|enter|write) (.+)$/i))) steps.push({ do: 'type', text: m[1], field: '' });
    else if ((m = part.match(/^scroll (?:(?:the )?page )?(down|up)$/i))) steps.push({ do: 'scroll', dir: m[1].toLowerCase() });
    else if (/^go back$/i.test(part)) steps.push({ do: 'back' });
    else if (/^(?:read|summari[sz]e)(?: (?:it|this|that|the page|the article))?(?: (?:to me|out loud))?$|^what(?:'s| is) on (?:this|the) page$/i.test(part)) steps.push({ do: 'read' });
    else if ((m = part.match(/^wait(?: (\d+))?(?: seconds?)?$/i))) steps.push({ do: 'wait', s: Math.min(30, +m[1] || 3) });
    else return null;
  }
  return steps.length ? steps : null;
}

let tab = null, pending = [];
export const active = () => tab != null;
export const waiting = () => pending.length > 0;

async function ensure(url) {
  if (tab != null) {
    try { await hands('goto', { id: tab, url }); return; } catch { tab = null; }
  }
  tab = (await hands('window', { url })).id;
}
const label = s => ({ goto: `open ${s.name}`, login: `open ${s.name} to sign in`, search: `search for ${s.q}`, first: 'open the first result', click: `click ${s.target}`, type: `type into ${s.field || 'the page'}`, scroll: `scroll ${s.dir}`, back: 'go back', read: 'read the page', enter: 'press Enter', wait: 'wait' })[s.do];

/** Runs the steps. Stops, and remembers the rest, whenever it is the person's turn. */
export async function run(steps, { confirm, progress = () => {} }) {
  const done = [];
  pending = [];
  if (!available()) {
    const first = steps.find(s => s.url);
    const rest = steps.filter(s => s !== first).map(label);
    return { needHands: true, url: (steps.find(s => s.do === 'search' && s.url) || first)?.url, rest };
  }
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    progress(`Step ${i + 1} of ${steps.length}: ${label(s)}…`);
    try {
      if (s.do === 'goto') await ensure(s.url);
      else if (s.do === 'login') {
        await ensure(s.url);
        await hands('click', { id: tab, text: 'sign in' }).catch(() => hands('click', { id: tab, text: 'log in' }).catch(() => {}));
        pending = steps.slice(i + 1);
        return { done: [...done, `opened ${s.name}`], yourTurn: `Sign in to ${s.name} in the window I opened. I never type passwords.${pending.length ? ' Then say “continue”.' : ''}` };
      } else if (s.do === 'search') {
        if (s.url) await ensure(s.url);
        else { if (tab == null) throw new Error('I have no page open yet.'); await hands('search', { id: tab, text: s.q }); }
      } else if (tab == null) throw new Error('I have no page open yet. Say “go to” and a site first.');
      else if (s.do === 'first') await hands('first', { id: tab });
      else if (s.do === 'click') {
        // Ask about what is really on the button, not only about the words used to describe it.
        const found = await hands('probe', { id: tab, text: s.target });
        if ((RISKY.test(found.label) || RISKY.test(s.target) || found.submits) && !await confirm(`Click “${found.label}” on ${found.host}? This may spend money, send or change something.`)) return { done, stopped: `I left “${found.label}” alone.` };
        await hands('click', { id: tab, text: s.target });
      } else if (s.do === 'type') {
        if (SECRET.test(s.field) || SECRET.test(s.text)) return { done, yourTurn: 'That looks like a password, code or card detail. Type it yourself; I won’t.' };
        await hands('type', { id: tab, text: s.text, field: s.field });
      } else if (s.do === 'enter') {
        if (!await confirm('Press Enter? On some pages that submits or sends.')) return { done, stopped: 'I didn’t press Enter.' };
        await hands('enter', { id: tab });
      } else if (s.do === 'scroll') await hands('scroll', { id: tab, dir: s.dir });
      else if (s.do === 'back') await hands('back', { id: tab });
      else if (s.do === 'wait') await new Promise(r => setTimeout(r, s.s * 1000));
      else if (s.do === 'read') {
        const page = await hands('read', { id: tab });
        return { done: [...done, 'read the page'], page };
      }
      done.push(label(s));
    } catch (e) {
      pending = steps.slice(i);
      return { done, failed: `I got stuck at “${label(s)}”: ${e.message} Fix it in the window and say “continue”, or tell me another step.` };
    }
  }
  return { done };
}
export const resume = io => run(pending, io);
export const forget = () => { pending = []; tab = null; };
