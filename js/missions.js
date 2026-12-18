// A mission is a job with several steps across several apps, e.g. "check my calendar, find the project in Notion,
// make a presentation, email my team". JARVIS writes the plan, you approve it once, and then it works through it:
// creating drafts and documents without stopping to ask, but still asking before anything that sends, posts,
// deletes, pays or submits. A scratchpad carries results between steps, so long jobs don't depend on one long
// conversation, and an interrupted mission can be picked up again.
import { state, save, uid } from './store.js';

export const MISSION_STEPS = 80;   // how many tool calls one mission may use
const book = () => (state.missions ||= []);
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const all = () => book().slice();
export const get = id => book().find(m => m.id === id) || null;
export const current = () => book().find(m => m.status === 'running' || m.status === 'paused') || null;

export function create({ goal, steps = [], hard = [] }) {
  for (const m of book()) if (m.status === 'running') m.status = 'paused'; // one at a time
  const m = { id: uid(), goal: clip(goal, 300), plan: steps.slice(0, 12).map(s => ({ text: clip(s, 200), done: false })), hard: hard.slice(0, 8).map(h => clip(h, 100)), status: 'running', approved: false, scratch: {}, created: Date.now(), updated: Date.now(), used: 0, result: '' };
  book().unshift(m); if (book().length > 15) book().length = 15;
  save(true); return m;
}
export const approve = id => { const m = get(id); if (m) { m.approved = true; m.updated = Date.now(); save(true); } return m; };
export function tick(id, n = 1) { const m = get(id); if (m) { m.used += n; m.updated = Date.now(); save(true); } }
export function finish(id, result = '', status = 'done') { const m = get(id); if (!m) return null; m.status = status; m.result = clip(result, 1500); m.plan.forEach(s => { if (status === 'done') s.done = true; }); m.updated = Date.now(); save(true); return m; }
export function markStep(id, index) { const m = get(id); if (m?.plan[index]) { m.plan[index].done = true; m.updated = Date.now(); save(true); } }
export function pause(id) { const m = get(id); if (m && m.status === 'running') { m.status = 'paused'; save(true); } }
export function resume(id) { const m = get(id) || current(); if (!m || m.status === 'done') return null; for (const o of book()) if (o.status === 'running') o.status = 'paused'; m.status = 'running'; m.updated = Date.now(); save(true); return m; }
export function drop(id) { state.missions = book().filter(m => m.id !== id); save(true); }

/* ---- the scratchpad ---- */
const KEY = /^[\w .-]{1,40}$/;
export function put(id, key, value) {
  const m = get(id); if (!m) throw new Error('There is no active mission. Call mission_plan first.');
  if (!KEY.test(key)) throw new Error('Use a short key like "project" or "deck_url".');
  if (Object.keys(m.scratch).length >= 30 && !(key in m.scratch)) throw new Error('The scratchpad is full. Reuse a key.');
  m.scratch[key] = String(value ?? '').slice(0, 6000); m.updated = Date.now(); save(true);
}
export const read = (id, key) => get(id)?.scratch[key];
/** Swaps {{scratch:key}} in tool arguments for what was saved. A missing key is an error, never an empty string. */
export function expand(value, id) {
  const m = get(id);
  const sub = s => s.replace(/\{\{scratch:([^}]+)\}\}/g, (_, k) => { const v = m?.scratch[k.trim()]; if (v === undefined) throw new Error(`The scratchpad has no “${k.trim()}”. Save it with scratch_put first.`); return v; });
  const walk = v => typeof v === 'string' ? sub(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
  return walk(value);
}

/** What JARVIS is told when a mission is on, including after an interruption. */
export function brief(id) {
  const m = get(id); if (!m) return '';
  const steps = m.plan.map((s, i) => `${s.done ? '[x]' : '[ ]'} ${i + 1}. ${s.text}`).join('\n');
  const pad = Object.entries(m.scratch).map(([k, v]) => `- ${k}: ${clip(v, 160)}`).join('\n');
  return `MISSION: ${m.goal}\nPlan (approved by the user):\n${steps}\n${m.hard.length ? `These always ask the user first: ${m.hard.join('; ')}.\n` : ''}${pad ? `Scratchpad (use {{scratch:key}} in tool arguments):\n${pad}\n` : ''}Work through the plan. Save results others steps need with scratch_put. Mark progress with mission_step. Creating drafts, documents, pages and designs needs no more approval; sending, posting, deleting, paying and submitting still ask. When finished call mission_done with a short summary. If you cannot continue, call mission_done with status "blocked" and say what is needed.`;
}
/** The line that reminds the user an unfinished mission exists. */
export function pending() { const m = current(); return m && m.status === 'paused' ? m : null; }

// A page that was closed mid-mission left it "running" with nothing working on it. Show it as paused.
for (const m of state.missions || []) if (m.status === 'running') m.status = 'paused';
