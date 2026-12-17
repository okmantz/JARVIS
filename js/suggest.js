// What to do next. Ranks ideas from your answers, your data and your habits, and learns from taps and dismissals.
import { state, save } from './store.js';
import { me } from './auth.js';
import { dayKey } from './core.js';
import { nextAfter } from './learn.js';

export const USES = {
  business: { label: 'Building a business or side income', ideas: [['Create a business plan', 'create a business for '], ['Draft ad copy', 'create ads for ']] },
  work: { label: 'Work, email and productivity', ideas: [['Plan my day', 'plan my day'], ['Draft replies to unread email', 'draft replies']] },
  trading: { label: 'Trading and finance', ideas: [['Log today’s trade and why', 'log trade: '], ['Market headlines', 'news about markets']] },
  health: { label: 'Meals, health and habits', ideas: [['Plan this week’s meals', 'make a meal plan'], ['Track a habit', 'track habit ']] },
  learning: { label: 'Research and learning', ideas: [['Research something', 'research '], ['Review what I decided lately', 'show my decisions']] },
  content: { label: 'Video and content', ideas: [['Edit a video', 'edit a video'], ['Write a post', 'tweet: ']] },
  home: { label: 'Home, movies and music', ideas: [['Pick a movie for tonight', 'what should we watch'], ['Put on some music', 'play ']] },
};
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

/** Commands repeated around this time of day become suggestions. */
export function habitsFrom(history, now = new Date()) {
  const hour = now.getHours(), seen = new Map();
  for (const e of history) {
    if (e.kind !== 'command' || e.text.length > 80 || /^(?:yes|no|stop|help|undo|clear)/i.test(e.text)) continue;
    const d = new Date(e.t);
    if (Math.abs(d.getHours() - hour) > 1 || dayKey(e.t) === dayKey(now.getTime())) continue;
    const k = e.text.toLowerCase().trim(), v = seen.get(k) || { text: e.text, days: new Set() };
    v.days.add(dayKey(e.t)); seen.set(k, v);
  }
  return [...seen.values()].filter(v => v.days.size >= 3).sort((a, b) => b.days.size - a.days.size).slice(0, 2);
}

export function suggestions(history = [], now = new Date(), limit = 4) {
  const out = [], add = (id, title, command, why, score) => out.push({ id, title, command, why, score });
  const uses = me()?.uses || [];
  for (const h of habitsFrom(history, now)) add(`habit:${h.text.toLowerCase()}`, h.text, h.text, `You often do this around now (${h.days.size} days)`, 80 + h.days.size);
  const follow = nextAfter(history);
  if (follow) add(`next:${follow.toLowerCase()}`, follow, follow, 'You usually do this next', 78);
  // Something useful from the very first visit, before there is any history.
  const hr = now.getHours();
  if (hr >= 15 && hr < 20) add('starter:dinner', 'What should I make for dinner?', 'what should I make for dinner', 'Real recipes from FOODIE', 52);
  if (hr >= 19 || hr < 2) add('starter:movie', 'Find something to watch', 'what should we watch', 'Picks from Movie Night', 51);
  if (hr >= 9 && hr < 17) add('starter:day', 'Plan my day', 'plan my day', 'Tasks and calendar in order', 40);
  add('starter:screen', 'Ask about what’s on your screen', 'what’s on my screen', 'Try it', 14);
  add('starter:music', 'Put some music on', 'play chill', 'Plays in RHYTHM', 13);
  add('starter:business', 'Draft a few business ideas', 'create 3 businesses', 'Plans, sites and ads', 12);
  if (state.approvals.length) add('approvals', `Review ${state.approvals.length} waiting approval${state.approvals.length > 1 ? 's' : ''}`, 'show approvals', 'Nothing goes out until you say so', 99);
  const overdue = state.tasks.filter(t => !t.done && t.due && t.due < now.getTime());
  if (overdue.length) add('overdue', `Finish “${overdue[0].title.slice(0, 40)}”`, 'show my tasks', `${overdue.length} overdue`, 90);
  const unread = state.learn.unread || 0;
  if (unread) add('mail', `Draft replies to ${unread} unread`, 'draft replies', 'Saved as drafts for you to send', 75);
  if (uses.includes('health')) {
    const f = read('foodie:v1'), today = dayKey(now.getTime());
    if (!f?.plans?.some(p => p.days?.some(d => d.date >= today))) add('meals', 'Plan this week’s meals', 'make a meal plan', 'No meal plan covers today', 70);
  }
  const venture = state.ventures[0], next = venture && state.tasks.find(t => !t.done && t.venture === venture.id);
  if (next) add(`venture:${next.id}`, next.title.slice(0, 60), `work on ${venture.name}`, `Next step for ${venture.name}`, 72);
  if (now.getHours() < 11) add('brief', 'Morning briefing', 'good morning', 'Weather, calendar, tasks, email', 55);
  if (now.getHours() >= 18 && uses.includes('home')) add('watch', 'Pick something to watch', 'what should we watch', 'Evening', 50);
  if (!state.jobs.length && state.settings.hands !== 'quiet') add('job', 'Set up a daily autopilot', 'every weekday at 8am run good morning', 'Jarvis runs it for you', 35);
  uses.forEach((u, i) => (USES[u]?.ideas || []).forEach(([title, command], j) => add(`use:${u}:${j}`, title, command, USES[u].label, 45 - i * 2 - j * 3)));
  if (!uses.length) add('help', 'See what I can do', 'help', 'Start here', 20);

  const used = state.learn.used || {}, gone = state.learn.dismissed || {};
  for (const s of out) s.score += Math.min(12, (used[s.id] || 0) * 3);
  return out.filter(s => !gone[s.id] || now.getTime() - gone[s.id] > 7 * 864e5)
    .sort((a, b) => b.score - a.score).filter((s, i, a) => a.findIndex(x => x.command === s.command) === i).slice(0, limit);
}
export function took(id) { state.learn.used[id] = (state.learn.used[id] || 0) + 1; save(true); }
export function dismiss(id) { state.learn.dismissed[id] = Date.now(); save(true); }
