// How Jarvis gets better: it learns your own phrasings, offers the closest things it can do when it
// misses, and remembers which ideas you take. All of it stays on this device.
import { state, save } from './store.js';

const norm = s => String(s).toLowerCase().replace(/^(?:hey |ok )?jarvis[,:]? */, '').replace(/[^a-z0-9 $]/g, '').replace(/\s+/g, ' ').trim();

/** Things Jarvis can do, with the words people tend to use for them. */
const CATALOG = [
  ['what should we watch', 'movie film show tv watch bored tonight flick entertainment'],
  ['what should I make for dinner', 'food hungry eat cook dinner supper recipe kitchen meal'],
  ['make a meal plan', 'meals week diet food prep nutrition plan'],
  ['show my shopping list', 'grocery groceries store buy shopping'],
  ['play some chill music', 'music song songs tunes listen jam relax vibe'],
  ['good morning', 'morning brief briefing today start update'],
  ['plan my day', 'day schedule organise organize priorities busy overwhelmed productive'],
  ['show my tasks', 'todo tasks to-do list work'],
  ['check my email', 'mail email inbox messages unread'],
  ['draft replies', 'reply respond answer emails write back'],
  ['what’s on my screen', 'screen page looking see read this website'],
  ['create 3 businesses', 'money income business ideas side hustle earn startup'],
  ['news', 'news headlines happening world latest'],
  ['weather', 'weather rain hot cold forecast outside umbrella jacket'],
  ['edit a video', 'video clip edit reel footage trim'],
  ['suggest something', 'idea ideas what do help stuck'],
  ['every weekday at 8am run good morning', 'automate automatic autopilot routine daily recurring'],
];
export function closest(text, limit = 3) {
  const words = norm(text).split(' ').filter(w => w.length > 2);
  return CATALOG.map(([cmd, keys]) => { const k = `${cmd} ${keys}`.toLowerCase().split(/[^a-z-]+/); return [cmd, words.filter(w => k.some(x => x.length > 2 && (x === w || (w.length > 4 && x.startsWith(w.slice(0, 5)))))).length]; })
    .filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, limit).map(x => x[0]);
}
export function alias(phrase, command) {
  (state.learn.aliases ||= {})[norm(phrase)] = command;
  const keys = Object.keys(state.learn.aliases);
  if (keys.length > 200) delete state.learn.aliases[keys[0]];
  save(true);
}
export const meaning = text => state.learn.aliases?.[norm(text)] || null;
export const forgetAlias = phrase => { delete state.learn.aliases?.[norm(phrase)]; save(true); };

/** What usually comes next after the last thing you asked. */
export function nextAfter(history) {
  const cmds = history.filter(e => e.kind === 'command').sort((a, b) => a.t - b.t);
  const last = cmds.at(-1); if (!last) return null;
  const counts = new Map();
  for (let i = 0; i < cmds.length - 1; i++) {
    if (norm(cmds[i].text) !== norm(last.text) || cmds[i + 1].t - cmds[i].t > 10 * 6e4) continue;
    const k = norm(cmds[i + 1].text);
    if (k !== norm(last.text) && k.length < 70) counts.set(k, { text: cmds[i + 1].text, n: (counts.get(k)?.n || 0) + 1 });
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  return best?.n >= 3 ? best.text : null;
}
