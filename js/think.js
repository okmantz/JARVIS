// How Jarvis plans everyday jobs: step-by-step playbooks, with the steps that need your go-ahead marked.
// data/agent/playbooks.txt holds them in a small format:
//   # Goal | trigger words
//   need: what to gather first
//   1. a step         (a "!" after the number means: ask before doing it)
//   done: what finished looks like
//   url: an official page for it (optional)
import { tokens } from './brain.js';

let books = [], loading = null;

export function parsePlaybooks(text) {
  return String(text).split(/^# /m).slice(1).map(block => {
    const [head, ...lines] = block.trim().split('\n');
    const [goal, triggers = ''] = head.split('|').map(s => s.trim());
    const pb = { goal, triggers, need: '', steps: [], done: '', url: '' };
    for (const raw of lines) {
      const l = raw.trim(), step = l.match(/^\d+\.\s*(!\s*)?(.+)$/);
      if (step) pb.steps.push({ text: step[2].trim(), approve: !!step[1] });
      else for (const k of ['need', 'done', 'url']) if (l.startsWith(`${k}:`)) pb[k] = l.slice(k.length + 1).trim();
    }
    return pb;
  }).filter(pb => pb.goal && pb.steps.length);
}
export const usePlaybooks = list => { books = list; loading = Promise.resolve(list); };
export const playbooks = () => books;
export function load() {
  return (loading ||= fetch(new URL('../data/agent/playbooks.txt', import.meta.url)).then(r => r.ok ? r.text() : '')
    .then(t => (books = parsePlaybooks(t))).catch(() => { loading = null; return []; }));
}

// Words that turn a question into a job to be planned rather than a fact to be told.
const ASKS_FOR_PLAN = /\b(?:help me|how (?:do|can|should) i|how to|walk me through|steps? (?:to|for)|guide me|i (?:need|want|have|got) to|plan (?:a|an|my|the|for)|what should i do|where do i start|checklist for|what do i do)\b/i;
const NOISE = new Set(['help', 'how', 'step', 'guide', 'walk', 'through', 'plan', 'start', 'checklist', 'should', 'need', 'want', 'have', 'got', 'do']);

/** The playbook that fits a request, or null. It must clearly be a job, and clearly this job. */
export function match(question, list = books) {
  if (!list.length || !ASKS_FOR_PLAN.test(question)) return null;
  const q = [...new Set(tokens(question))].filter(w => !NOISE.has(w));
  if (!q.length) return null;
  let best = null;
  for (const pb of list) {
    const goal = new Set(tokens(pb.goal)), all = new Set([...goal, ...tokens(pb.triggers)]);
    const hit = q.filter(w => all.has(w)).length, inGoal = q.filter(w => goal.has(w)).length;
    const score = hit / q.length + inGoal / (goal.size || 1) * .5;
    if (hit >= Math.min(2, q.length) && hit / q.length >= .5 && (!best || score > best.score)) best = { pb, score };
  }
  return best?.pb || null;
}
export async function plan(question) { await load(); return match(question); }

/** Spoken and shown answer: the plan, with the steps that wait for a yes called out. */
export function describe(pb) {
  const steps = pb.steps.map((s, i) => `${i + 1}. ${s.text}${s.approve ? ' (I’ll check with you first)' : ''}`);
  return [`Here’s how I’d handle it: ${pb.goal.toLowerCase()}.`, pb.need ? `First I’d need: ${pb.need}.` : '', ...steps, pb.done ? `Done when: ${pb.done}` : ''].filter(Boolean).join('\n');
}
/** Task titles for the task list. */
export const asTasks = pb => pb.steps.map(s => `${pb.goal}: ${s.text.replace(/\.$/, '')}${s.approve ? ' (needs your OK)' : ''}`);
/** A compact version for a language model to follow. */
export const brief = pb => `A tested playbook for "${pb.goal}". Need: ${pb.need || 'nothing special'}. Steps: ${pb.steps.map((s, i) => `${i + 1}) ${s.approve ? '[ask the user first] ' : ''}${s.text}`).join(' ')} Done when: ${pb.done || 'the goal is met'}. Adapt it to the user's situation rather than reciting it.`;
export const byGoal = goal => books.find(pb => pb.goal.toLowerCase() === String(goal).trim().toLowerCase());
