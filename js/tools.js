import * as ledger from './ledger.js';
import * as appsList from './apps.js';
import * as ventures from './ventures.js';
import * as hands from './hands.js';
import { BROWSER_TOOLS } from './agentBrowser.js';
import * as mcp from './mcp.js';
// Everything a connected AI is allowed to do. Reads are free; anything that leaves this device asks first.
import { state, save, uid, getSecret as getKey } from './store.js';
import { parseWhen } from './nlu.js';
import * as web from './research.js';
import * as google from './google.js';
import * as apps from './connectors.js';
import * as remote from './remote.js';
import { ui, find, addDoc, schedule, upcoming, spending, dayKey } from './core.js';

const S = (description, props = {}, required = Object.keys(props)) => ({ description, parameters: { type: 'object', properties: props, required } });
const str = description => ({ type: 'string', description });
const num = description => ({ type: 'number', description });
const rows = { type: 'array', items: { type: 'array', items: { type: 'string' } } };
const when = t => new Date(t).toLocaleString();
const parseTime = s => { const t = Date.parse(s); if (!Number.isNaN(t)) return t; return parseWhen(String(s)).date?.getTime() ?? null; };

/**
 * flags: ask = always confirm (leaves the device or changes a connected app)
 *        untrusted = returns text written by other people
 *        private = returns the user's own private data
 *        guard = confirm once untrusted text has been read (it could be steering the model)
 */
const T = {
  research_web: { ...S('Search public sources (Wikipedia, papers, forums, books) and get snippets with links.', { query: str('What to research') }), untrusted: true,
    run: async ({ query }) => (await web.research(query)).results.slice(0, 14).map(r => ({ title: r.title, url: r.url, source: r.source, snippet: r.snippet.slice(0, 400) })) },
  read_webpage: { ...S('Read the text of a web page.', { url: str('Full address') }), untrusted: true, egress: true, when: () => state.settings.webReader,
    run: async ({ url }) => { const p = await web.readPage(url); return { title: p.title, text: p.text.slice(0, 9000) }; } },
  get_weather: { ...S('Current weather and today’s forecast.', { city: str('City, empty for the user’s own') }, []), run: ({ city }) => web.weather(city || state.settings.city, state.settings.units) },
  exchange_rate: { ...S('Convert between currencies.', { amount: num(), from: str('ISO code'), to: str('ISO code') }), run: a => web.exchange(a.amount, a.from.toUpperCase(), a.to.toUpperCase()) },

  search_memory: { ...S('Search the user’s permanent memory (goals, decisions, trades, leads, meals, past commands).', { query: str() }), private: true,
    run: async ({ query }) => (await ledger.search(query, { limit: 25 })).map(ledger.line).join('\n') || 'Nothing found.' },
  log_memory: { ...S('Record a goal, decision, trade, lead, meal, win or idea in permanent memory.', { kind: str('goal, decision, trade, lead, meal, win or idea'), text: str(), why: str('Reason, if given') }, ['kind', 'text']), guard: true,
    run: async ({ kind, text, why }) => { await ledger.record(ledger.KINDS.includes(kind) ? kind : 'idea', text, why ? { why } : {}); return 'Logged.'; } },
  plan_meals: { ...S('Create a meal plan and shopping list in the FOODIE app.', { days: num(), budget: num('USD'), people: num() }, []), guard: true,
    run: async a => (await (await appsList.bridge('foodie')).mealPlan(a)) },
  recommend_titles: { ...S('Recommend movies or TV shows from the Movie Night library.', { query: str('Mood or kind'), shows: { type: 'boolean' } }, ['query']), run: a => appsList.recommend(a) },
  play_music: { ...S('Play music in the RHYTHM app.', { query: str() }), guard: true, run: async ({ query }) => { const t = await appsList.playMusic(query); return t ? `Playing ${t.title}` : 'Nothing found.'; } },
  create_business: { ...S('Create a business plan, website, funnel, ads and roadmap.', { idea: str('What the business does and for whom') }), guard: true,
    run: async ({ idea }) => { const v = await ventures.create(idea); return { name: v.name, tagline: v.tagline, offer: v.offer, price: v.price, where: 'Businesses screen' }; } },
  list_tabs: { ...S('List open browser tabs (needs the JARVIS Hands extension).'), untrusted: true, private: true, when: hands.available, run: () => hands.hands('tabs') },
  read_tab: { ...S('Read the text and controls of a tab.', { id: num('Tab id') }), untrusted: true, private: true, when: hands.available, run: ({ id }) => hands.hands('read', { id }) },
  open_tab: { ...S('Open a web address in a new tab.', { url: str() }), when: hands.available, ask: ({ url }) => `Open this address?\n${url}`, run: ({ url }) => hands.hands('open', { url }) },
  go_to_in_tab: { ...S('Load a web address in an existing tab.', { id: num(), url: str() }), when: hands.available, ask: a => `Let the AI load this address?\n${a.url}`, run: a => hands.hands('goto', a) },
  scroll_tab: { ...S('Scroll a tab up or down.', { id: num(), dir: str('up or down') }), when: hands.available, run: a => hands.hands('scroll', a) },
  click_in_tab: { ...S('Click a button or link by its visible text.', { id: num(), text: str() }), when: hands.available, ask: a => `Let the AI click “${a.text}” in a tab?`, run: a => hands.hands('click', a) },
  type_in_tab: { ...S('Type into a field in a tab. Does not send.', { id: num(), text: str(), field: str('Field label, optional') }, ['id', 'text']), when: hands.available, ask: a => `Let the AI type this into a tab?\n\n${a.text.slice(0, 500)}`, run: a => hands.hands('type', a) },
  list_my_data: { ...S('List the user’s tasks, schedule, documents, tables, habits, contacts, notes, memory and this month’s spending.'), private: true,
    run: () => ({ tasks: state.tasks.filter(t => !t.done).slice(0, 40).map(t => ({ title: t.title, due: t.due && when(t.due) })), schedule: upcoming().slice(0, 20).map(e => ({ title: e.title, at: when(e.at), repeat: e.repeat })),
      documents: state.docs.slice(0, 30).map(d => d.title), tables: state.tables.map(t => ({ name: t.name, columns: t.columns, rows: t.rows.length })), habits: state.habits.map(h => ({ name: h.name, doneToday: h.log.includes(dayKey()) })),
      contacts: state.contacts.slice(0, 40), notes: state.notes.slice(0, 20).map(n => n.text), memory: state.memory.slice(-30).map(m => m.text), spentThisMonth: spending().total }) },
  read_document: { ...S('Read one of the user’s documents.', { title: str() }), private: true, run: ({ title }) => find(state.docs, title, 'title')?.body?.slice(0, 9000) ?? 'No such document.' },
  read_table: { ...S('Read one of the user’s tables.', { name: str() }), private: true, run: ({ name }) => { const t = find(state.tables, name, 'name'); return t ? { columns: t.columns, rows: t.rows.slice(0, 100) } : 'No such table.'; } },

  add_task: { ...S('Add a to-do.', { title: str(), due: str('Optional ISO date-time') }, ['title']),
    run: ({ title, due }) => { const at = due && parseTime(due); state.tasks.unshift({ id: uid(), title, done: false, created: Date.now(), ...(at ? { due: at } : {}) }); save(); return 'Added.'; } },
  complete_task: { ...S('Mark a to-do done.', { title: str() }), run: ({ title }) => { const t = find(state.tasks.filter(x => !x.done), title, 'title'); if (!t) return 'No matching task.'; t.done = true; save(); return `Done: ${t.title}`; } },
  add_reminder_or_event: { ...S('Set a reminder, or schedule an event (events also go to Google Calendar when connected).', { title: str(), at: str('ISO date-time in the user’s local time'), kind: { type: 'string', enum: ['reminder', 'event'] }, minutes: num('Length'), repeat: { type: 'string', enum: ['day', 'week', 'weekday', 'month'] } }, ['title', 'at', 'kind']),
    guard: true, run: async a => (await schedule({ title: a.title, at: parseTime(a.at), kind: a.kind, duration: (a.minutes || 60) * 6e4, repeat: a.repeat })).say },
  set_timer: { ...S('Start a countdown timer.', { minutes: num(), label: str() }, ['minutes']), run: ({ minutes, label }) => { ui.addTimer(minutes * 6e4, label || 'Timer'); return 'Timer running.'; } },
  save_note: { ...S('Save a note.', { text: str() }), run: ({ text }) => { state.notes.unshift({ id: uid(), text, created: Date.now() }); save(); return 'Saved.'; } },
  remember: { ...S('Store a lasting fact about the user.', { fact: str() }), guard: true, run: ({ fact }) => { state.memory.push({ id: uid(), text: fact, created: Date.now() }); save(); return 'Remembered.'; } },
  create_document: { ...S('Create a document in the app. Write the whole content.', { title: str(), markdown: str() }), run: ({ title, markdown }) => { const d = addDoc(title, markdown); return { created: d.title }; } },
  update_document: { ...S('Replace the content of an existing document.', { title: str(), markdown: str() }), guard: true, run: ({ title, markdown }) => { const d = find(state.docs, title, 'title'); if (!d) return 'No such document.'; d.body = markdown; d.updated = Date.now(); save(); return 'Updated.'; } },
  create_table: { ...S('Create a table, optionally with rows.', { name: str(), columns: { type: 'array', items: { type: 'string' } }, rows }, ['name', 'columns']),
    run: a => { state.tables.unshift({ id: uid(), name: a.name, columns: a.columns.map(String), rows: (a.rows || []).map(r => a.columns.map((_, i) => String(r[i] ?? ''))) }); save(); return 'Table created.'; } },
  add_table_rows: { ...S('Append rows to a table.', { name: str(), rows }), guard: true, run: a => { const t = find(state.tables, a.name, 'name'); if (!t) return 'No such table.'; a.rows.forEach(r => t.rows.push(t.columns.map((_, i) => String(r[i] ?? '')))); save(); return `Added ${a.rows.length}.`; } },
  log_expense: { ...S('Record money spent.', { amount: num(), what: str() }), run: ({ amount, what }) => { state.expenses.unshift({ id: uid(), amount: +amount, what, at: Date.now() }); save(); return 'Logged.'; } },
  open_url: { ...S('Open a web page in a new tab for the user.', { url: str() }), egress: true, guard: true,
    run: ({ url }) => { if (!/^https?:\/\//i.test(url)) return 'Only web addresses.'; return ui.openUrl(url) ? 'Opened.' : { blocked: 'Pop-up blocked. Give the user this link.', url }; } },

  calendar_events: { ...S('Upcoming Google Calendar events.', { days: num() }, []), untrusted: true, private: true, when: () => google.connected('calendar'), run: async ({ days }) => (await google.events(days || 7)).map(e => ({ title: e.title, at: when(e.at) })) },
  drive_search: { ...S('Search the user’s Google Drive. Empty query lists recent files.', { query: str() }), untrusted: true, private: true, when: () => google.connected('drive'), run: ({ query }) => google.driveSearch(query) },
  drive_read: { ...S('Read a Google Doc, Sheet, Slides or text file.', { fileId: str() }), untrusted: true, private: true, when: () => google.connected('drive'), run: async ({ fileId }) => { const f = await google.driveRead(fileId); return { name: f.name, text: f.text.slice(0, 9000) }; } },
  google_doc_create: { ...S('Create a Google Doc or Sheet (CSV content) in Drive.', { title: str(), content: str(), type: { type: 'string', enum: ['document', 'spreadsheet'] } }, ['title', 'content']), ask: a => `Create the Google ${a.type || 'document'} “${a.title}” in your Drive?`, when: () => google.connected('drive'), run: async a => { const f = await google.createDoc(a.title, a.content, a.type); return { url: f.webViewLink }; } },
  sheet_read: { ...S('Read cells from a Google Sheet.', { sheet: str('Name or link'), range: str('A1 range') }, ['sheet']), untrusted: true, private: true, when: () => google.connected('sheets'), run: async a => google.readSheet((await google.findSheet(a.sheet)).id, a.range) },
  sheet_append: { ...S('Append rows to a Google Sheet.', { sheet: str(), rows }), ask: a => `Append ${a.rows.length} row(s) to “${a.sheet}”?\n${a.rows.slice(0, 5).map(r => r.join(' | ')).join('\n')}`, when: () => google.connected('sheets'), run: async a => { await google.appendRows((await google.findSheet(a.sheet)).id, a.rows); return 'Appended.'; } },
  gmail_search: { ...S('Search email. Gmail search syntax.', { query: str() }), untrusted: true, private: true, when: () => google.connected('gmail'), run: ({ query }) => google.mail(query, 8) },
  gmail_read: { ...S('Read one email.', { id: str() }), untrusted: true, private: true, when: () => google.connected('gmail'), run: ({ id }) => google.readMail(id) },
  gmail_send: { ...S('Send an email.', { to: str(), subject: str(), body: str() }), ask: a => `Send this email?\n\nTo: ${a.to}\nSubject: ${a.subject}\n\n${a.body}`, when: () => google.connected('gmail'), run: async a => { await google.sendMail(a.to, a.subject, a.body); return 'Sent.'; } },
  gmail_draft: { ...S('Save an email draft without sending.', { to: str(), subject: str(), body: str() }), ask: a => `Save a draft to ${a.to}: “${a.subject}”?`, when: () => google.connected('gmail'), run: async a => { await google.draftMail(a.to, a.subject, a.body); return 'Draft saved.'; } },

  notion_search: { ...S('Search Notion pages shared with JARVIS.', { query: str() }), untrusted: true, private: true, when: apps.notionReady, run: ({ query }) => apps.notionSearch(query) },
  notion_read: { ...S('Read a Notion page.', { pageId: str() }), untrusted: true, private: true, when: apps.notionReady, run: async ({ pageId }) => (await apps.notionRead(pageId)).slice(0, 9000) },
  notion_create_page: { ...S('Create a Notion page.', { title: str(), markdown: str() }), ask: a => `Create the Notion page “${a.title}”?\n\n${a.markdown.slice(0, 300)}`, when: apps.notionReady, run: a => apps.notionCreate(a.title, a.markdown) },
  notion_append: { ...S('Append text to a Notion page.', { page: str('Name or id'), markdown: str() }), ask: a => `Add to the Notion page “${a.page}”?\n\n${a.markdown.slice(0, 300)}`, when: apps.notionReady, run: a => apps.notionAppend(a.page, a.markdown) },
  canva_designs: { ...S('Search the user’s Canva designs.', { query: str() }, []), untrusted: true, private: true, when: () => remote.paired(), run: async ({ query }) => (await apps.canvaList(query || '')).map(d => ({ title: d.title, edit: d.urls.edit_url })) },
  canva_create: { ...S('Create a blank Canva design.', { title: str(), preset: { type: 'string', enum: ['doc', 'presentation', 'whiteboard', 'email'] } }), ask: a => `Create a Canva ${a.preset} called “${a.title}”?`, when: () => remote.paired(), run: async a => (await apps.canvaCreate(a.title, a.preset)).urls.edit_url },
  todoist_tasks: { ...S('List Todoist tasks.'), untrusted: true, private: true, when: () => !!getKey('todoist'), run: () => apps.todoistList() },
  todoist_add: { ...S('Add a Todoist task in natural language.', { text: str() }), ask: a => `Add to Todoist: ${a.text}?`, when: () => !!getKey('todoist'), run: async a => { await apps.todoistAdd(a.text); return 'Added.'; } },
  github_get: { ...S('Read-only GitHub REST request, e.g. /user/repos or /repos/{owner}/{repo}/issues.', { path: str() }), untrusted: true, private: true, when: () => !!getKey('github'), run: async ({ path }) => path.startsWith('/') && !path.includes('..') ? JSON.stringify(await apps.github(path)).slice(0, 9000) : 'Bad path.' },
  send_message: { ...S('Post to Slack, Discord or Telegram.', { app: { type: 'string', enum: ['slack', 'discord', 'telegram'] }, text: str() }), ask: a => `Send this to ${a.app}?\n\n${a.text}`, when: () => ['slack', 'discord', 'telegram'].some(getKey), run: async a => { await apps[a.app](a.text); return 'Sent.'; } },
  run_automation: { ...S('Run one of the user’s webhooks (Zapier, Make, n8n). Use this for any other app.', { name: str(), data: str() }, ['name']), ask: a => `Run “${a.name}”?${a.data ? `\n\nSending: ${a.data.slice(0, 500)}` : ''}`, when: () => state.settings.webhooks.length > 0,
    run: async a => { const h = apps.findWebhook(a.name); return h ? (await apps.runWebhook(h, a.data || '')) || 'Triggered.' : 'No such automation.'; } },
  computer: { ...S('Control the user’s paired computer, e.g. "open spotify", "lock", "type hello", "press ctrl s", "volume up".', { command: str() }), ask: a => `On your computer: ${a.command}?`, when: () => remote.paired(),
    run: async ({ command }) => { const r = remote.fromPhrase(command); if (!r) return 'Not a supported computer command.'; await r.run(); return r.label; } },
};
Object.assign(T, BROWSER_TOOLS);
// Tools from connected MCP servers. Their output is untrusted and every call is confirmed.
const mcpTools = () => Object.fromEntries((state.settings.mcp || []).flatMap(server => server.tools.map(t => [
  `mcp_${server.name}_${t.name}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
  { description: `[${server.name}] ${t.description}`, parameters: t.schema || { type: 'object', properties: {} }, untrusted: true,
    ask: a => `Use ${t.name} on ${server.name}?\n\n${JSON.stringify(a).slice(0, 600)}`,
    run: a => mcp.call({ ...server, token: getKey(`mcp:${server.url}`) }, t.name, a) }])));

export function available() {
  return Object.entries({ ...T, ...mcpTools() }).filter(([, t]) => !t.when || t.when()).map(([name, t]) => ({ name, description: t.description + (name === 'run_automation' ? ` Available: ${state.settings.webhooks.map(w => w.name).join(', ')}.` : ''), parameters: t.parameters }));
}

/** One executor per request, so it can track whether outside text has entered the conversation. */
export function executor() {
  const seen = { untrusted: false, private: false };
  return {
    seen,
    async run(name, args = {}) {
      const t = T[name] || mcpTools()[name];
      if (!t || (t.when && !t.when())) return 'That tool is not available.';
      const missing = (t.parameters.required || []).filter(k => args[k] === undefined || args[k] === null);
      if (missing.length) return `Missing: ${missing.join(', ')}`;
      let question = t.ask?.(args, seen);
      if (!question && ((t.guard && seen.untrusted) || (t.egress && seen.private))) question = `This request has read outside content or your private data. Allow ${name.replace(/_/g, ' ')}?\n\n${JSON.stringify(args).slice(0, 500)}`;
      if (question && !(await ui.confirm(question))) return 'The user declined. Do not retry.';
      try {
        const out = await t.run(args, seen);
        if (t.untrusted) seen.untrusted = true;
        if (t.private) seen.private = true;
        return (typeof out === 'string' ? out : JSON.stringify(out)).slice(0, 12000) || 'Done.';
      } catch (e) { return `Failed: ${e.message}`; }
    },
  };
}
