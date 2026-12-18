// Turns an open-ended request into real actions, using whatever model is connected.
// Memory (mind.js) decides what the model remembers; missions.js lets a many-step job run on one approval.
import { state } from './store.js';
import * as ai from './ai.js';
import * as brain from './brain.js';
import * as think from './think.js';
import * as mind from './mind.js';
import * as missions from './missions.js';
import { available, executor } from './tools.js';
import * as remote from './remote.js';
import { ui, reply } from './core.js';

// Actions a tool-less model may trigger on its own. Anything else it proposes needs your OK.
const SAFE_FOR_AI = new Set(['research', 'search', 'remind', 'event', 'task_add', 'note', 'doc_create', 'table_create', 'row_add', 'timer', 'weather']);
const label = (name, a) => `${name.replace(/_/g, ' ')}${a?.query ? `: ${a.query}` : a?.url ? `: ${a.url}` : a?.title ? `: ${a.title}` : a?.goal ? `: ${a.goal}` : ''}`.slice(0, 80);
const noTools = new Set(); // models that told us they can't call functions
export const RESUME = /^(?:please )?(?:resume|continue|carry on|keep going|pick (?:it|that|this)? ?up|go on)\b(?: (?:with )?(?:the |that |my )?(?:mission|job|task|work|where you left off))?[.!]?$/i;

const history = text => mind.history(state.chat, text);

export async function agent(text, runIntent) {
  ui.progress('Thinking…');
  const key = `${ai.active()}/${state.settings.models[ai.active()]}`;
  const local = ai.isLocal();
  // An interrupted mission is picked up only when asked for; a new request never silently continues an old one.
  const resumed = RESUME.test(text.trim()) ? missions.resume() : null;
  const [notes, memory] = await Promise.all([brain.context(text, local ? 3 : 4).catch(() => []), mind.context(text, { budget: local ? 900 : 1800 }).catch(() => '')]);
  const pb = await think.plan(text).catch(() => null), playbook = pb ? think.brief(pb) : '';
  if (!local && !noTools.has(key)) {
    const exec = executor({ mission: resumed?.id || '' }), steps = [];
    if (remote.paired()) await remote.api('/api/browser/resume', {}).catch(() => {}); // a new request lifts an earlier Stop
    try {
      const { text: said, sources } = await ai.converse({
        system: ai.systemPrompt({ tools: true, notes, playbook, memory, mission: resumed ? missions.brief(resumed.id) : '' }), messages: history(text), tools: available(),
        serverSearch: state.settings.webSearch,
        maxSteps: () => exec.seen.mission ? missions.MISSION_STEPS : 0,
        onSearched: () => { exec.seen.untrusted = true; },
        onStep: (n, a) => ui.progress(`${label(n, a)}…`),
        execute: async (n, a) => {
          const result = await exec.run(n, a);
          if (!/declined/i.test(result.slice(0, 40))) steps.push(label(n, a)); // only tick what really ran
          return result;
        },
      });
      let out = said || 'Done.';
      const m = exec.seen.mission && missions.get(exec.seen.mission);
      if (m?.status === 'running') { missions.pause(m.id); out += `\n\nI ran out of steps before finishing “${m.goal.slice(0, 60)}”. Say “continue” and I’ll pick up from the plan.`; }
      else if (m?.status === 'paused' && !/continue/i.test(out)) out += '\n\nSay “continue” when you want me to carry on.';
      return [reply(out, { steps, links: sources })];
    } catch (e) { if (!(e instanceof ai.NoTools)) throw e; noTools.add(key); }
  }
  const answer = await ai.chat(history(text), { system: ai.systemPrompt({ notes, playbook, memory }), onText: t => ui.progress(t.replace(/^DO:.*$/gm, '')) });
  const cmds = [...answer.matchAll(/^\s*DO:\s*(.+)$/gm)].map(m => m[1].trim()).slice(0, 5);
  const out = [];
  for (const c of cmds) { const r = await runIntent(c, SAFE_FOR_AI); if (r) out.push(r); }
  return out.length ? out : [reply(answer.replace(/^\s*DO:.*$/gm, '').trim() || answer)];
}
