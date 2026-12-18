import * as ledger from './ledger.js';
import * as mind from './mind.js';
import * as appsList from './apps.js';
import * as ventures from './ventures.js';
import * as hands from './hands.js';
import { BROWSER_TOOLS } from './agentBrowser.js';
import * as mcp from './mcp.js';
import * as missions from './missions.js';
import * as deck from './deck.js';
import * as wd from './webdriver.js';
import * as appbridge from './appbridge.js';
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
const attachments = names => (names || []).map(n => { const f = deck.fileData(n); if (!f) throw new Error(`I have no file called “${n}”. Make it first.`); return { name: f.name, mime: f.mime, b64: f.b64 }; });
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

  search_memory: { ...S('Search the user’s permanent memory (goals, decisions, trades, leads, meals, past commands, things they asked you to remember). Ranks by relevance, recency and importance, and finds related wording, not only exact words.', { query: str(), kind: str('Optional: goal, decision, trade, lead, meal, win, idea, memory') }, ['query']), private: true,
    run: async ({ query, kind }) => { const hits = await mind.recall(query, { k: 12, kinds: kind ? [kind] : undefined }).catch(() => []); return hits.length ? hits.map(h => ledger.line(h.e)).join('\n') : (await ledger.search(query, { kind, limit: 25 })).map(ledger.line).join('\n') || 'Nothing found.'; } },
  about_entity: { ...S('What is known about a person, project or company the user has mentioned: current facts, what used to be true, who and what it is connected to. Use "me" for the user.', { name: str() }), private: true,
    run: ({ name }) => { const a = mind.about(name); if (!a) return `Nothing recorded about ${name}.`; const f = x => `${x.attr.replace(/_/g, ' ')}: ${x.value} (${new Date(x.t).toLocaleDateString()})`;
      return { name: a.name, type: a.type, role: a.role || undefined, now: a.now.map(f), used_to_be: a.before.map(x => `${f(x)} [${x.status}]`), connected_to: a.linked, first_mentioned: a.known && new Date(a.known.first).toLocaleDateString(), mentions: a.known?.mentions }; } },
  memory_conflicts: { ...S('Facts that changed recently without the user saying so, e.g. a deadline that now has a different date. Ask the user which is right, then call settle_conflict.'), private: true, run: () => mind.conflicts().map(c => ({ id: c.id, about: c.subject === 'user' ? 'you' : c.subject, what: c.attr.replace(/_/g, ' '), now: c.now, was: c.was })) },
  settle_conflict: { ...S('Record the user’s answer about a conflicting fact. keep "new" confirms the newer value; "old" restores the earlier one.', { id: str(), keep: { type: 'string', enum: ['new', 'old'] } }), guard: true, run: ({ id, keep }) => (mind.confirm(id, keep !== 'old') ? 'Settled.' : 'No such fact.') },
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
  remember: { ...S('Store a lasting fact about the user.', { fact: str() }), guard: true, run: ({ fact }) => { state.memory.push({ id: uid(), text: fact, created: Date.now() }); save(); return 'Remembered.'; } }, // app.js writes new memories to the permanent log after the turn
  create_document: { ...S('Create a document in the app. Write the whole content.', { title: str(), markdown: str() }), run: ({ title, markdown }) => { const d = addDoc(title, markdown); return { created: d.title }; } },
  update_document: { ...S('Replace the content of an existing document.', { title: str(), markdown: str() }), guard: true, run: ({ title, markdown }) => { const d = find(state.docs, title, 'title'); if (!d) return 'No such document.'; d.body = markdown; d.updated = Date.now(); save(); return 'Updated.'; } },
  create_table: { ...S('Create a table, optionally with rows.', { name: str(), columns: { type: 'array', items: { type: 'string' } }, rows }, ['name', 'columns']),
    run: a => { state.tables.unshift({ id: uid(), name: a.name, columns: a.columns.map(String), rows: (a.rows || []).map(r => a.columns.map((_, i) => String(r[i] ?? ''))) }); save(); return 'Table created.'; } },
  add_table_rows: { ...S('Append rows to a table.', { name: str(), rows }), guard: true, run: a => { const t = find(state.tables, a.name, 'name'); if (!t) return 'No such table.'; a.rows.forEach(r => t.rows.push(t.columns.map((_, i) => String(r[i] ?? '')))); save(); return `Added ${a.rows.length}.`; } },
  log_expense: { ...S('Record money spent.', { amount: num(), what: str() }), run: ({ amount, what }) => { state.expenses.unshift({ id: uid(), amount: +amount, what, at: Date.now() }); save(); return 'Logged.'; } },
  open_url: { ...S('Open a web page in a new tab for the user.', { url: str() }), egress: true, guard: true,
    run: ({ url }) => { if (!/^https?:\/\//i.test(url)) return 'Only web addresses.'; return ui.openUrl(url) ? 'Opened.' : { blocked: 'Pop-up blocked. Give the user this link.', url }; } },

  calendar_events: { ...S('Upcoming Google Calendar events, with attendees (names and emails), description, location and meeting link. Use days_back to look at past events.', { days: num(), days_back: num() }, []), untrusted: true, private: true, when: () => google.connected('calendar'),
    run: async ({ days, days_back }) => (await google.events(days || 7, days_back || 0)).map(e => ({ title: e.title, at: when(e.at), where: e.location || undefined, link: e.link || undefined, about: e.description || undefined, people: (e.attendees || []).map(a => `${a.name ? `${a.name} ` : ''}<${a.email}>${a.me ? ' (you)' : ''}`) })) },
  find_contacts: { ...S('Find people the user deals with: their saved contacts, and the people on recent calendar events. Use this to get a team’s email addresses.', { query: str('Name, team or project to look for. Empty for the people on this week’s events.') }, []), private: true,
    run: async ({ query }) => {
      const q = String(query || '').toLowerCase(), seen = new Map();
      for (const c of state.contacts || []) if (!q || JSON.stringify(c).toLowerCase().includes(q)) seen.set((c.email || c.name || '').toLowerCase(), { name: c.name, email: c.email, from: 'contacts' });
      if (google.connected('calendar')) for (const e of await google.events(14, 14).catch(() => [])) {
        if (q && !`${e.title} ${e.description}`.toLowerCase().includes(q) && !(e.attendees || []).some(a => `${a.name} ${a.email}`.toLowerCase().includes(q))) continue;
        for (const a of e.attendees || []) if (!a.me && !seen.has(a.email.toLowerCase())) seen.set(a.email.toLowerCase(), { name: a.name, email: a.email, from: `event “${e.title}”` });
      }
      return [...seen.values()].filter(c => c.email).slice(0, 40);
    } },
  drive_search: { ...S('Search the user’s Google Drive. Empty query lists recent files.', { query: str() }), untrusted: true, private: true, when: () => google.connected('drive'), run: ({ query }) => google.driveSearch(query) },
  drive_read: { ...S('Read a Google Doc, Sheet, Slides or text file.', { fileId: str() }), untrusted: true, private: true, when: () => google.connected('drive'), run: async ({ fileId }) => { const f = await google.driveRead(fileId); return { name: f.name, text: f.text.slice(0, 9000) }; } },
  google_doc_create: { soft: true, ...S('Create a Google Doc or Sheet (CSV content) in Drive.', { title: str(), content: str(), type: { type: 'string', enum: ['document', 'spreadsheet'] } }, ['title', 'content']), ask: a => `Create the Google ${a.type || 'document'} “${a.title}” in your Drive?`, when: () => google.connected('drive'), run: async a => { const f = await google.createDoc(a.title, a.content, a.type); return { url: f.webViewLink }; } },
  sheet_read: { ...S('Read cells from a Google Sheet.', { sheet: str('Name or link'), range: str('A1 range') }, ['sheet']), untrusted: true, private: true, when: () => google.connected('sheets'), run: async a => google.readSheet((await google.findSheet(a.sheet)).id, a.range) },
  sheet_append: { soft: true, ...S('Append rows to a Google Sheet.', { sheet: str(), rows }), ask: a => `Append ${a.rows.length} row(s) to “${a.sheet}”?\n${a.rows.slice(0, 5).map(r => r.join(' | ')).join('\n')}`, when: () => google.connected('sheets'), run: async a => { await google.appendRows((await google.findSheet(a.sheet)).id, a.rows); return 'Appended.'; } },
  gmail_search: { ...S('Search email. Gmail search syntax.', { query: str() }), untrusted: true, private: true, when: () => google.connected('gmail'), run: ({ query }) => google.mail(query, 8) },
  gmail_read: { ...S('Read one email.', { id: str() }), untrusted: true, private: true, when: () => google.connected('gmail'), run: ({ id }) => google.readMail(id) },
  gmail_send: { ...S('Send an email. to may list several addresses separated by commas. attach names files JARVIS made this session (from create_presentation).', { to: str('Address or comma-separated addresses'), subject: str(), body: str(), cc: str('Optional'), attach: { type: 'array', items: { type: 'string' }, description: 'File names to attach' } }, ['to', 'subject', 'body']),
    ask: a => `Send this email?\n\nTo: ${a.to}${a.cc ? `\nCc: ${a.cc}` : ''}\nSubject: ${a.subject}${a.attach?.length ? `\nAttached: ${a.attach.join(', ')}` : ''}\n\n${a.body}`, when: () => google.connected('gmail'),
    run: async a => { await google.sendMail(a.to, a.subject, a.body, attachments(a.attach), { cc: a.cc }); return 'Sent.'; } },
  gmail_draft: { soft: true, ...S('Save an email draft without sending. Same options as gmail_send.', { to: str(), subject: str(), body: str(), cc: str('Optional'), attach: { type: 'array', items: { type: 'string' }, description: 'File names to attach' } }, ['to', 'subject', 'body']), ask: a => `Save a draft to ${a.to}: “${a.subject}”${a.attach?.length ? ` with ${a.attach.join(', ')}` : ''}?`, when: () => google.connected('gmail'),
    run: async a => { await google.draftMail(a.to, a.subject, a.body, attachments(a.attach), { cc: a.cc }); return 'Draft saved.'; } },
  create_presentation: { soft: true, ...S('Make a real PowerPoint presentation and put it where the user can use it: imported into Canva as an editable design when Canva is connected, otherwise uploaded to Google Drive (opens in Slides). The file can then be attached to an email with gmail_send/gmail_draft attach. First slide is the title slide. Keep bullets short (under 14 words); 5–10 slides.', {
      title: str(), slides: { type: 'array', description: 'Each: {title, bullets?: string[], subtitle? (first slide), notes? (speaker notes)}', items: { type: 'object', properties: { title: str(), subtitle: str(), bullets: { type: 'array', items: { type: 'string' } }, notes: str() }, required: ['title'] } },
      to: { type: 'string', enum: ['canva', 'drive', 'file'], description: 'Where to put it. Empty picks Canva, then Drive.' }, theme: { type: 'string', enum: ['clean', 'dark', 'warm'] } }, ['title', 'slides']),
    ask: a => `Create the presentation “${a.title}” (${a.slides?.length || 0} slides)${a.to ? ` in ${a.to}` : ''}?`,
    run: async a => {
      const bytes = deck.buildPptx({ title: a.title, slides: a.slides, theme: a.theme }), file = deck.register(deck.fileName(a.title), bytes);
      const out = { file, slides: a.slides.length, notes: [] };
      const want = a.to || '';
      if ((!want || want === 'canva') && remote.paired()) {
        try { out.canva = (await remote.api('/api/canva/import', { title: a.title, b64: deck.toB64(bytes) }, { timeout: 90000 })).design.urls; out.where = 'Canva'; }
        catch (e) { out.notes.push(`Canva import failed: ${e.message}`); }
      }
      if (!out.where && (!want || want === 'drive' || want === 'canva') && google.connected('drive')) {
        try { const f = await google.uploadFile(file, deck.PPTX, bytes, { convertTo: 'application/vnd.google-apps.presentation' }); out.drive = f.webViewLink; out.where = 'Google Drive'; }
        catch (e) { out.notes.push(`Drive upload failed: ${e.message}`); }
      }
      if (!out.where) out.notes.push('Kept as a file. You can attach it to an email with attach.');
      return out;
    } },

  notion_search: { ...S('Search Notion pages shared with JARVIS.', { query: str() }), untrusted: true, private: true, when: apps.notionReady, run: ({ query }) => apps.notionSearch(query) },
  notion_read: { ...S('Read a Notion page.', { pageId: str() }), untrusted: true, private: true, when: apps.notionReady, run: async ({ pageId }) => (await apps.notionRead(pageId)).slice(0, 9000) },
  notion_create_page: { soft: true, ...S('Create a Notion page.', { title: str(), markdown: str() }), ask: a => `Create the Notion page “${a.title}”?\n\n${a.markdown.slice(0, 300)}`, when: apps.notionReady, run: a => apps.notionCreate(a.title, a.markdown) },
  notion_append: { soft: true, ...S('Append text to a Notion page.', { page: str('Name or id'), markdown: str() }), ask: a => `Add to the Notion page “${a.page}”?\n\n${a.markdown.slice(0, 300)}`, when: apps.notionReady, run: a => apps.notionAppend(a.page, a.markdown) },
  canva_designs: { ...S('Search the user’s Canva designs.', { query: str() }, []), untrusted: true, private: true, when: () => remote.paired(), run: async ({ query }) => (await apps.canvaList(query || '')).map(d => ({ title: d.title, edit: d.urls.edit_url })) },
  canva_create: { soft: true, ...S('Create a blank Canva design.', { title: str(), preset: { type: 'string', enum: ['doc', 'presentation', 'whiteboard', 'email'] } }), ask: a => `Create a Canva ${a.preset} called “${a.title}”?`, when: () => remote.paired(), run: async a => (await apps.canvaCreate(a.title, a.preset)).urls.edit_url },
  todoist_tasks: { ...S('List Todoist tasks.'), untrusted: true, private: true, when: () => !!getKey('todoist'), run: () => apps.todoistList() },
  todoist_add: { soft: true, ...S('Add a Todoist task in natural language.', { text: str() }), ask: a => `Add to Todoist: ${a.text}?`, when: () => !!getKey('todoist'), run: async a => { await apps.todoistAdd(a.text); return 'Added.'; } },
  github_get: { ...S('Read-only GitHub REST request, e.g. /user/repos or /repos/{owner}/{repo}/issues.', { path: str() }), untrusted: true, private: true, when: () => !!getKey('github'), run: async ({ path }) => path.startsWith('/') && !path.includes('..') ? JSON.stringify(await apps.github(path)).slice(0, 9000) : 'Bad path.' },
  send_message: { ...S('Post to Slack, Discord or Telegram.', { app: { type: 'string', enum: ['slack', 'discord', 'telegram'] }, text: str() }), ask: a => `Send this to ${a.app}?\n\n${a.text}`, when: () => ['slack', 'discord', 'telegram'].some(getKey), run: async a => { await apps[a.app](a.text); return 'Sent.'; } },
  run_automation: { ...S('Run one of the user’s webhooks (Zapier, Make, n8n). Use this for any other app.', { name: str(), data: str() }, ['name']), ask: a => `Run “${a.name}”?${a.data ? `\n\nSending: ${a.data.slice(0, 500)}` : ''}`, when: () => state.settings.webhooks.length > 0,
    run: async a => { const h = apps.findWebhook(a.name); return h ? (await apps.runWebhook(h, a.data || '')) || 'Triggered.' : 'No such automation.'; } },
  computer: { ...S('Control the user’s paired computer, e.g. "open spotify", "lock", "type hello", "press ctrl s", "volume up".', { command: str() }), ask: a => `On your computer: ${a.command}?`, when: () => remote.paired(),
    run: async ({ command }) => { const r = remote.fromPhrase(command); if (!r) return 'Not a supported computer command.'; await r.run(); return r.label; } },
};
const mid = seen => { if (!seen.mission) throw new Error('No mission is active. Call mission_plan first.'); return seen.mission; };
Object.assign(T, {
  mission_plan: { ...S('For a job with several steps across apps (e.g. check the calendar, find a project in Notion, make a presentation, email the team): write the plan first. The user approves it once, then you can create drafts, documents and designs without asking again; sending, posting, deleting and paying still ask each time.', {
      goal: str(), steps: { type: 'array', items: { type: 'string' }, description: '3–10 short steps in order' }, hard_actions: { type: 'array', items: { type: 'string' }, description: 'The things that will still ask first, e.g. "email the team"' } }, ['goal', 'steps']),
    ask: (a, seen) => seen.mission ? '' : `Here is my plan:\n\n${(a.steps || []).map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\nI’ll create drafts, documents and designs along the way without asking.${a.hard_actions?.length ? `\nI’ll still ask before: ${a.hard_actions.join('; ')}.` : '\nI’ll still ask before sending, posting, deleting or paying.'}\n\nGo ahead?`,
    run: (a, seen) => { if (seen.mission) return 'A mission is already running. Carry on with it.'; const m = missions.create({ goal: a.goal, steps: a.steps, hard: a.hard_actions || [] }); missions.approve(m.id); seen.mission = m.id; return `Approved. Start with step 1.\n${missions.brief(m.id)}`; } },
  mission_step: { ...S('Tick off a plan step as done (1-based number).', { n: num() }), run: ({ n }, seen) => { missions.markStep(mid(seen), n - 1); return 'Noted.'; } },
  mission_done: { ...S('Finish the mission with a short summary, or mark it blocked and say what is needed.', { summary: str(), status: { type: 'string', enum: ['done', 'blocked'] } }, ['summary']), run: ({ summary, status }, seen) => { missions.finish(mid(seen), summary, status === 'blocked' ? 'paused' : 'done'); return 'Recorded.'; } },
  scratch_put: { ...S('Save a result for later steps (a project name, a link, a list of emails). Use {{scratch:key}} in later tool arguments to insert it.', { key: str('Short name'), value: str() }), run: ({ key, value }, seen) => { missions.put(mid(seen), key, value); return `Saved as {{scratch:${key}}}.`; } },
  scratch_get: { ...S('Read a saved value.', { key: str() }), run: ({ key }, seen) => missions.read(mid(seen), key) ?? 'Nothing saved under that key.' },
});
Object.assign(T, {
  app_list: { ...S('List the user’s own web apps that are open right now (anything built with the JARVIS bridge kit) and what each can do. Check this before using a browser on one of the user’s own apps.'), when: appbridge.supported, untrusted: true, private: true,
    run: async () => { await appbridge.discover(); return appbridge.describe(); } },
  app_do: { ...S('Use one action of one of the user’s own open apps, from app_list. Actions marked [asks first] need the user’s OK.', { app: str(), action: str(), args: { type: 'object', description: 'Arguments, as the action lists them', additionalProperties: {} } }, ['app', 'action']), when: appbridge.supported, untrusted: true, private: true,
    ask: async a => { if (!appbridge.find(a.app)) await appbridge.discover(); return appbridge.action(a.app, a.action)?.risky ? `Let ${a.app} do “${a.action}”?\n\n${JSON.stringify(a.args || {}).slice(0, 400)}` : ''; },
    run: async a => { if (!appbridge.action(a.app, a.action)) return `${a.app} has no action “${a.action}”. Call app_list.`; return appbridge.call(a.app, a.action, a.args || {}); } },
});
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
export function executor({ mission = '' } = {}) {
  wd.newJob(); // a new request starts a fresh page trace; what each site taught is kept
  const seen = { untrusted: false, private: false, mission };
  return {
    seen,
    async run(name, args = {}) {
      const t = T[name] || mcpTools()[name];
      if (!t || (t.when && !t.when())) return 'That tool is not available.';
      const missing = (t.parameters.required || []).filter(k => args[k] === undefined || args[k] === null);
      if (missing.length) return `Missing: ${missing.join(', ')}`;
      if (seen.mission) { try { args = missions.expand(args, seen.mission); missions.tick(seen.mission); } catch (e) { return `Failed: ${e.message}`; } }
      let question = await t.ask?.(args, seen);
      if (question && t.soft && seen.mission && missions.get(seen.mission)?.approved) question = ''; // the plan was approved; only the hard actions still ask
      if (!question && !(t.soft && seen.mission) && ((t.guard && seen.untrusted) || (t.egress && seen.private))) question = `This request has read outside content or your private data. Allow ${name.replace(/_/g, ' ')}?\n\n${JSON.stringify(args).slice(0, 500)}`;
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
