// The guided business builder: one question at a time, with a suggestion for every step.
import { state, save, uid } from './store.js';
import { parse, parseWhen } from './nlu.js';
import * as ventures from './ventures.js';
import * as kit from './bizkit.js';
import * as ai from './ai.js';
import * as brain from './brain.js';
import { reply } from './core.js';

const current = () => state.builds.find(b => b.active && !b.done);
export const building = () => !!current();
const cmd = name => ({ name, cmd: name });
const money = s => { const m = String(s).replace(/,/g, '').match(/\$?\s?(\d+(?:\.\d+)?)\s?(k)?/i); return m ? Math.round(+m[1] * (m[2] ? 1000 : 1)) : 0; };

const typed = a => kit.TYPES[kit.typeOf(a.idea || '')];
const base = a => ventures.draft(a.audience ? `${a.idea} for ${a.audience}` : a.idea);

export const STEPS = [
  { key: 'idea', title: 'The idea', ask: () => 'What do you want to sell or do? Say it your way, or tap one.', options: () => kit.IDEAS.slice(0, 6),
    help: 'Pick something you can deliver this month, that people already pay for, where you can reach the buyers directly.' },
  { key: 'audience', title: 'The customer', ask: a => `Who exactly is ${a.idea.toLowerCase()} for? The narrower the better.`, fallback: a => base(a).audience,
    options: a => ({ home: ['homeowners in my city', 'property managers', 'small car dealerships'], agency: ['local service businesses', 'restaurants', 'real estate agents'], coaching: ['complete beginners', 'busy professionals', 'people who tried and got stuck'], product: ['gift buyers', 'hobbyists', 'small businesses'], other: ['small businesses', 'families', 'busy professionals'] })[kit.typeOf(a.idea)],
    help: 'A narrow customer makes your website, ads and outreach far easier to write. You can widen later.' },
  { key: 'outcome', title: 'The result', ask: () => 'What result do they get? Finish the sentence: “After working with me, they…”', fallback: a => `get ${a.idea.toLowerCase()} handled properly without chasing anyone`,
    help: 'Sell the outcome, not the task. “A car that looks new for the weekend” beats “car washing”.' },
  { key: 'price', title: 'Offer and price', ask: a => `What will you charge? A sensible starting test is $${typed(a).price} ${typed(a).unit}. Say a number, or “you pick”.`, fallback: a => String(typed(a).price),
    options: a => [0.6, 1, 2].map(k => `$${Math.round(typed(a).price * k)}`), help: 'Start where you can deliver well and still profit after your time and costs. Raise it once most people say yes.' },
  { key: 'structure', title: 'Business structure', ask: () => 'Is it just you or are there partners, and could the work cause damage, injury or costly mistakes?', fallback: () => 'just me, some risk',
    options: () => ['Just me, low risk', 'Just me, some risk', 'I have a partner'], help: 'A sole proprietorship is simplest. An LLC keeps business debts separate from yours. Partnerships need a written agreement.' },
  { key: 'deliverables', title: 'Deliverables', ask: a => `Here is what each customer gets: ${typed(a).deliverables.join('; ')}. Say “yes”, or “add …” with anything extra.`, fallback: () => 'yes',
    help: 'Deliverables are the exact things a customer receives. Writing them down prevents arguments and becomes your checklist.' },
  { key: 'sops', title: 'Procedures', ask: () => 'I’ll write procedures for new leads, sales, onboarding, delivery, follow-up and weekly admin. Anything your work needs that those don’t cover? Say it, or “no”.', fallback: () => 'no',
    help: 'A procedure (SOP) is the steps you follow every time, so quality doesn’t depend on memory and someone else can take over.' },
  { key: 'website', title: 'Website', ask: a => `For the website headline I suggest “${base(a).tagline}”. Keep it, or say your own.`, fallback: a => base(a).tagline,
    help: 'Your site needs a headline that says what you do and for whom, how it works, the price or a quote button, and one clear call to action.' },
  { key: 'funnel', title: 'Funnel', ask: a => `What free thing gets people to leave their details? I suggest “${base(a).leadMagnet}”.`, fallback: a => base(a).leadMagnet,
    help: 'A funnel is the path from stranger to customer: traffic, a free offer, follow-up messages, then the sale.' },
  { key: 'ads', title: 'Ads', ask: a => `How much a day can you test on ads? Say 0 to start with outreach only. Free channels I’d use first: ${typed(a).channels.join(', ')}.`, fallback: () => '0',
    options: () => ['0', '$10 a day', '$20 a day'], help: 'Only spend what you can afford to lose while learning. One platform, one audience, two or three ads, for at least five days.' },
  { key: 'start', title: 'Launch date', ask: () => 'When do you start? Say “today”, “Monday”, or a date, and I’ll put the 30-day plan on your calendar.', fallback: () => 'tomorrow',
    options: () => ['today', 'tomorrow', 'next Monday'], help: 'Dates turn a plan into a schedule. Each launch step goes on your calendar with a reminder.' },
];

function prompt(b, lead = '') {
  const s = STEPS[b.step], a = b.answers;
  return reply(`${lead}${lead ? ' ' : ''}Step ${b.step + 1} of ${STEPS.length}, ${s.title.toLowerCase()}. ${s.ask(a)}`, {
    links: [...(s.options?.(a) || []).map(cmd), ...(s.fallback ? [cmd('you pick')] : []), ...(b.step ? [cmd('go back')] : []), cmd('pause the business builder')] });
}

export function start(idea = '') {
  for (const b of state.builds) b.active = false;
  const b = { id: uid(), created: Date.now(), active: true, done: false, step: 0, answers: {} };
  state.builds.unshift(b); state.builds = state.builds.slice(0, 10);
  if (idea) { b.answers.idea = idea; b.step = 1; }
  save();
  return prompt(b, idea ? `Good. Let’s build ${idea.toLowerCase()} together.` : `Let’s build it together. I’ll ask ${STEPS.length} short questions and write everything as we go. Ask me anything along the way.`);
}
export function resumeBuild() {
  const b = state.builds.find(x => !x.done);
  if (!b) return start();
  state.builds.forEach(x => { x.active = x === b; }); save();
  return prompt(b, 'Picking up where we left off.');
}

const NEXT = /^(?:you (?:pick|choose|decide)|pick (?:one )?for me|i (?:don'?t|do not) know|not sure|next|skip(?: it)?|yes|yeah|yep|sure|ok(?:ay)?|sounds? good|looks good|that works|keep (?:it|that)|use that|perfect|great|no|nope|nothing(?: else)?|none|default)[.!]*$/i;
const COMMANDISH = /^(?:open|play|pause|what(?:'s| is) the (?:weather|time|date|news)|what time|remind me|set a timer|check my|show my|go to|stop the music|turn|mute)\b/i;
const QUESTION = /^(?:what|why|how|should|can|could|is|are|do|does|which|explain|help|tell me about|difference)\b.*/i;

/** While a build is running, replies are answers to its question. Returns null for anything else. */
export async function intercept(text) {
  const b = current();
  if (!b) return null;
  const s = STEPS[b.step], a = b.answers, t = text.trim();
  if (/^(?:stop|quit|exit|cancel|pause)(?: (?:the )?(?:business )?(?:builder|build|walkthrough|setup))?[.!]*$/i.test(t)) { b.active = false; save(); return reply('Paused. Your answers are saved. Say “continue my business” whenever you like.'); }
  if (/^(?:go )?back$|^previous(?: step)?$/i.test(t)) { b.step = Math.max(0, b.step - 1); save(); return prompt(b); }
  if (COMMANDISH.test(t)) return null;
  if (/^(?:help|why|what do you mean|explain(?: that)?|i (?:don'?t|do not) understand)\??$/i.test(t)) return prompt(b, s.help);
  if (QUESTION.test(t) && (t.endsWith('?') || t.split(/\s+/).length > 3) && !(b.step === 0 && !t.endsWith('?'))) {
    const found = await brain.answer(t).catch(() => null);
    return prompt(b, `${found ? found.say : s.help} Back to it.`);
  }
  if (!NEXT.test(t) && parse(t)?.intent === 'stop') return null;
  if (b.step === 0 && NEXT.test(t)) a.idea = kit.IDEAS[0];
  else if (b.step === 0) a.idea = t.replace(/^(?:i (?:want|would like) to (?:sell|do|start|offer)|i'?ll (?:sell|do|offer)|sell|let'?s do)\s+/i, '').replace(/[.!?]+$/, '');
  else if (s.key === 'deliverables') {
    const extra = t.match(/^(?:add|also|plus|include)\s+(.+)$/i)?.[1] || (NEXT.test(t) ? '' : t);
    a.extra = extra ? [...(a.extra || []), extra.replace(/[.!]+$/, '')] : a.extra || [];
    a.deliverables = 'yes';
    if (extra && /^(?:add|also|plus|include)\b/i.test(t)) { save(); return reply(`Added “${extra}”. Say “add …” for more, or “yes” to move on.`, { links: [cmd('yes')] }); }
  } else a[s.key] = NEXT.test(t) ? s.fallback(a) : t.replace(/[.!]+$/, '');
  b.step++;
  if (b.step < STEPS.length) { save(); return prompt(b, s.key === 'structure' ? `I’d go with: ${kit.structureAdvice(a.structure).pick}.` : 'Got it.'); }
  return finish(b);
}

async function finish(b) {
  const a = b.answers, t = typed(a), price = money(a.price) || t.price;
  const v = await ventures.create(a.audience ? `${a.idea} for ${a.audience}` : a.idea, ai);
  Object.assign(v, { audience: a.audience, price, tagline: a.website, leadMagnet: a.funnel, solution: `${a.idea} where your customers ${a.outcome.replace(/^(?:they )?/i, '')}.` });
  // The guided plan replaces the generic tasks and documents.
  state.tasks = state.tasks.filter(x => x.venture !== v.id);
  state.docs = state.docs.filter(d => !d.title.startsWith(`${v.name} — `));
  const items = [...t.deliverables, ...(a.extra || [])];
  const procedures = kit.sops(v, items, t);
  if (a.sops && !/^(?:no|nope|none|nothing)/i.test(a.sops) && a.sops !== 'no') procedures.push({ title: 'Specific to this business', steps: a.sops.split(/[,;]| and /).map(x => x.trim()).filter(Boolean) });
  const structure = kit.structureAdvice(a.structure);
  const startDay = parseWhen(a.start).date || new Date(Date.now() + 864e5);
  const daily = money(a.ads);
  const plan = kit.launchPlan(v, t, startDay, daily);
  const docs = [['Business plan', ventures.plan(v)], ['Business structure', kit.structureDoc(v, structure)], ['Deliverables', kit.deliverablesDoc(v, items, t)], ['SOPs', kit.sopDoc(v, procedures)],
    ['Funnel', kit.funnelDoc(v, t)], ['Ads', ventures.ads(v)], ['Launch plan', `# ${v.name}: 30-day launch\n\n${plan.map(x => `- ${new Date(x.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}: ${x.title.split(': ').slice(1).join(': ')}`).join('\n')}\n`]];
  for (const [title, body] of docs) state.docs.unshift({ id: uid(), title: `${v.name} — ${title}`, body, updated: Date.now(), venture: v.id });
  for (const x of plan) {
    state.events.push({ id: uid(), title: x.title, at: x.at, duration: 60, kind: 'event', notified: false, venture: v.id });
    state.tasks.push({ id: uid(), title: x.title, done: false, due: x.at, venture: v.id, created: Date.now() });
  }
  Object.assign(v, { structure: structure.pick, deliverables: items, sops: procedures, stages: t.stages, daily });
  b.done = true; b.active = false; b.venture = v.id; save();
  return reply(`${v.name} is built. I wrote the plan, structure, deliverables, SOPs, funnel, ads and website, and put ${plan.length} launch steps on your calendar.`, {
    list: [`Offer: ${v.offer} at $${price} ${t.unit}`, `Structure: ${structure.pick}`, `First step: ${plan[0].title.split(': ').slice(1).join(': ')}`],
    links: [{ name: 'Read the documents', view: 'outputs' }, { name: 'Website and downloads', view: 'ventures' }, { name: 'See the calendar', view: 'calendar' }, cmd(`send ${v.name} to PILOT`)] });
}
