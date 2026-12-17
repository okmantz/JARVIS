// Turns an open-ended request into real actions, using whatever model is connected.
import { state } from './store.js';
import * as ai from './ai.js';
import * as brain from './brain.js';
import * as think from './think.js';
import { available, executor } from './tools.js';
import * as remote from './remote.js';
import { ui, reply } from './core.js';

// Actions a tool-less model may trigger on its own. Anything else it proposes needs your OK.
const SAFE_FOR_AI = new Set(['research', 'search', 'remind', 'event', 'task_add', 'note', 'doc_create', 'table_create', 'row_add', 'timer', 'weather']);
const label = (name, a) => `${name.replace(/_/g, ' ')}${a?.query ? `: ${a.query}` : a?.url ? `: ${a.url}` : a?.title ? `: ${a.title}` : ''}`.slice(0, 80);
const noTools = new Set(); // models that told us they can't call functions

function history(text) {
  const h = state.chat.slice(-11).map(m => ({ role: m.who === 'me' ? 'user' : 'assistant', content: m.text })).filter(m => m.content);
  if (h.at(-1)?.role === 'user') h.pop(); // the request being handled
  while (h.length && h[0].role !== 'user') h.shift();
  return [...h, { role: 'user', content: text }];
}

export async function agent(text, runIntent) {
  ui.progress('Thinking…');
  const key = `${ai.active()}/${state.settings.models[ai.active()]}`;
  const notes = await brain.context(text, ai.isLocal() ? 3 : 4).catch(() => []);
  const pb = await think.plan(text).catch(() => null), playbook = pb ? think.brief(pb) : '';
  if (!ai.isLocal() && !noTools.has(key)) {
    const exec = executor(), steps = [];
    if (remote.paired()) await remote.api('/api/browser/resume', {}).catch(() => {}); // a new request lifts an earlier Stop
    try {
      const { text: said, sources } = await ai.converse({
        system: ai.systemPrompt({ tools: true, notes, playbook }), messages: history(text), tools: available(),
        serverSearch: state.settings.webSearch,
        onSearched: () => { exec.seen.untrusted = true; },
        onStep: (n, a) => ui.progress(`${label(n, a)}…`),
        execute: async (n, a) => {
          const result = await exec.run(n, a);
          if (!/declined/i.test(result.slice(0, 40))) steps.push(label(n, a)); // only tick what really ran
          return result;
        },
      });
      return [reply(said || 'Done.', { steps, links: sources })];
    } catch (e) { if (!(e instanceof ai.NoTools)) throw e; noTools.add(key); }
  }
  const answer = await ai.chat(history(text), { system: ai.systemPrompt({ notes, playbook }), onText: t => ui.progress(t.replace(/^DO:.*$/gm, '')) });
  const cmds = [...answer.matchAll(/^\s*DO:\s*(.+)$/gm)].map(m => m[1].trim()).slice(0, 5);
  const out = [];
  for (const c of cmds) { const r = await runIntent(c, SAFE_FOR_AI); if (r) out.push(r); }
  return out.length ? out : [reply(answer.replace(/^\s*DO:.*$/gm, '').trim() || answer)];
}
