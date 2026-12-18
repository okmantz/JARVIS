// What a connected AI may do on the web, on any site. Two browsers sit behind these tools (webdriver.js):
// JARVIS's own on your computer (saved logins, live view on the Browser screen) and your own Chrome (already signed in).
// Passwords go from the login form straight to your computer's password store; the AI only ever sees a login's name.
import { h } from './util.js';
import * as remote from './remote.js';
import * as wd from './webdriver.js';
import * as sitebook from './sitebook.js';
import * as ai from './ai.js';
import { ui } from './core.js';

export const call = (name, body, opts = {}) => remote.api(`/api/browser/${name}`, body, { timeout: 90000, ...opts });
export const logins = async () => (await call('logins')).logins;
const hostOf = wd.hostOf;

/** Ask the user for a site's login. Resolves to the saved name, or null if they cancel. */
export function loginForm({ name = '', url = '' } = {}) {
  return new Promise(resolve => {
    let saved = null;
    const field = (label, props) => { const input = h('input', { required: true, ...props }); return [h('label', { class: 'field' }, h('span', { class: 'muted' }, label), input), input]; };
    const [nameRow, nameIn] = field('Short name', { value: name, maxlength: 40, autocomplete: 'off', placeholder: 'e.g. supplier portal' });
    const [urlRow, urlIn] = field('Sign-in page', { value: url, inputmode: 'url', autocomplete: 'off', placeholder: 'https://…' });
    const [userRow, userIn] = field('User name or email', { autocomplete: 'off' });
    const [passRow, passIn] = field('Password', { type: 'password', autocomplete: 'off' });
    const error = h('p', { class: 'muted', role: 'alert' });
    const d = h('dialog', { class: 'sheet' });
    const form = h('form', { onsubmit: async e => {
      e.preventDefault(); error.textContent = '';
      try {
        await call('logins/save', { name: nameIn.value, url: urlIn.value, username: userIn.value, password: passIn.value });
        saved = nameIn.value.trim().toLowerCase(); d.close();
      } catch (x) { error.textContent = x.message; }
    } }, h('h3', {}, 'Save a login'), nameRow, urlRow, userRow, passRow, error,
    h('p', { class: 'muted' }, 'Kept in your computer’s password store, used only on that exact site, and never shown to the AI.'),
    h('div', { class: 'bar end' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { type: 'submit', class: 'primary' }, 'Save')));
    d.append(form);
    d.addEventListener('close', () => { passIn.value = ''; d.remove(); resolve(saved); });
    document.body.append(d); d.showModal();
  });
}

const str = description => ({ type: 'string', description });
const num = description => ({ type: 'number', description });
const bool = description => ({ type: 'boolean', description });
const obj = description => ({ type: 'object', description, additionalProperties: { type: 'string' } });
const tool = (description, props = {}, required = Object.keys(props)) => ({ description, parameters: { type: 'object', properties: props, required }, when: wd.available, untrusted: true });
const TARGET = { ref: num('Element number from the last browser_look'), target: str('Or the control’s visible label, when you have not looked yet'), role: str('Optional: button, link, textbox, checkbox, combobox…'), within: str('Optional: words from the row or section it is in, to tell repeated buttons apart') };
const FIELD = { ref: num('Element number'), field: str('Or the box’s label, e.g. “Email”') };
const go = (op, withSeen = true) => (a, seen) => wd.step(op, a, withSeen ? seen : undefined);

export const BROWSER_TOOLS = {
  browser_open: { ...tool('Open a web address and read it. Works on any website. Use where "mine" for the user’s own Chrome (already signed in to their accounts), otherwise JARVIS’s own browser. Returns the page, numbered controls, and anything JARVIS learned there before.', { url: str('Address'), where: str('"jarvis" or "mine". Empty uses the user’s setting.') }, ['url']),
    ask: (a, seen = {}) => (seen.private || (seen.signedIn && hostOf(a.url) !== seen.signedIn) || (seen.untrusted && (/\?./.test(a.url) || a.url.length > 120))) ? `Open this address? The AI has already read outside or private content.\n${a.url}` : '',
    run: ({ url, where }, seen) => wd.step('open', { url }, seen, { where }) },
  browser_look: { ...tool('Look at the current page again. Pass query to list only controls matching those words (pages can have hundreds), or offset to see further down the list.', { query: str('Optional words to look for'), offset: num('Optional: skip this many controls') }, []), run: go('look') },
  browser_find: { ...tool('Find controls by what they say, the way a person scans for them. Returns numbers you can click. Use within to find the right “Edit” in a table.', { text: str('Label or words'), role: str('Optional role'), within: str('Optional words from the row or section') }, ['text']), run: (a, seen) => wd.step('find', a, seen) },
  browser_click: { ...tool('Click something, by number or by label. The user is asked first for anything that buys, sends, deletes, shares or submits.', TARGET, []), run: go('click') },
  browser_type: { ...tool('Type into a text box (by number or label). Replaces what is there. Never for passwords or card numbers. submit presses Enter afterwards.', { ...FIELD, text: str(), submit: bool('Press Enter afterwards'), slow: bool('Type key by key, for search-as-you-type boxes') }, ['text']), egress: true, run: go('type') },
  browser_fill_form: { ...tool('Fill several boxes at once by their labels, e.g. {"Full name":"Ana Ruiz","State":"Texas","Has insurance":true}. Works with drop-downs, custom pickers and tick boxes. Skips password and card boxes. Does not submit.', { fields: { type: 'object', description: 'Label → value', additionalProperties: {} } }), egress: true, run: go('fill_form') },
  browser_select: { ...tool('Choose an option in a drop-down or custom picker.', { ...FIELD, value: str('Option text') }, ['value']), egress: true, run: go('select') },
  browser_check: { ...tool('Tick or untick a box, radio or switch.', { ...FIELD, checked: bool('true to turn on') }, []), run: go('check') },
  browser_press: { ...tool('Press a key.', { key: { type: 'string', enum: ['Enter', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Space', 'Backspace'] } }), run: go('press') },
  browser_scroll: { ...tool('Scroll the page or, with ref, the list or panel that holds that control.', { dir: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] }, ref: num('Optional: a control inside the panel to scroll') }, ['dir']), run: go('scroll') },
  browser_hover: { ...tool('Move the pointer over something, to open a hover menu.', TARGET, []), run: go('hover') },
  browser_wait: { ...tool('Wait for text to appear (or disappear) after something loads. Up to 20 seconds.', { text: str('Wait until this appears'), gone: str('Or until this disappears'), ms: num('Longest wait, in milliseconds') }, []), run: go('wait') },
  browser_dismiss: { ...tool('Close a cookie banner or pop-up that is in the way, choosing “reject” or “close”. Never accepts.'), run: go('dismiss') },
  browser_extract: { ...tool('Read structured data from the page: tables (header and rows), links, form fields, or all text.', { what: { type: 'string', enum: ['tables', 'links', 'form', 'text'] } }), run: go('extract') },
  browser_back: { ...tool('Go back one page.'), run: go('back') },
  browser_tabs: { ...tool('List the open tabs.'), run: go('tabs') },
  browser_switch_tab: { ...tool('Switch to a tab by its number from browser_tabs.', { index: num() }), run: go('switch_tab') },
  browser_see: { ...tool('Look at a picture of the page and answer a question about it. For canvas editors, charts and images, where the controls list does not say enough.', { question: str() }),
    run: async ({ question }) => { const shot = await wd.screenshot(); const page = wd.lastPage(); return ai.see(question, shot, (page?.text || '').slice(0, 3000)); } },
  browser_ask_user: { ...tool('Hand over to the user for something only they can do: a CAPTCHA, a texted code, a payment. Waits until they say they are done.', { reason: str() }), untrusted: false, run: ({ reason }) => wd.askUser(reason) },
  browser_logins: { ...tool('Names of the sites with a saved login (JARVIS’s own browser).', {}, []), untrusted: false, when: remote.paired, run: async () => (await logins()).map(l => `${l.name} (${l.origin})`).join('\n') || 'No saved logins yet.' },
  browser_login: { ...tool('Sign in with a saved login. Use browser_ask_login first if there is none. Not needed in the user’s own Chrome, which is already signed in.', { name: str('Login name') }), when: remote.paired, ask: null,
    run: async ({ name }, seen) => { const page = await call('login', { name }); if (seen) seen.signedIn = hostOf(page.url); return wd.adopt(page); } },
  browser_ask_login: { ...tool('Ask the user to save a login for a site. You never see what they type.', { name: str('Short name'), url: str('https address of the sign-in page') }), untrusted: false, when: remote.paired,
    run: async ({ name, url }) => { const saved = await loginForm({ name, url }); return saved ? `Saved as “${saved}”. Now use browser_login.` : 'The user did not save a login. Do not ask again.'; } },
  browser_upload: { ...tool('Put a file JARVIS made (a deck from create_presentation) into a file box on the page, in JARVIS’s own browser.', { ref: num('The file box'), file: str('File name') }), when: remote.paired,
    run: async ({ ref, file }, seen) => { const { fileData } = await import('./deck.js'); const f = fileData(file); if (!f) return 'I have no such file. Make it first.'; await call('files', { name: f.name, b64: f.b64 }); return wd.step('upload', { ref, name: f.name }, seen); } },

  // What each site teaches JARVIS, so the next visit is faster than the first.
  site_memory: { ...tool('What JARVIS has learned about a website: notes, saved routines, pages. Empty site means the current page.', { site: str('Website, e.g. example.com') }, []), untrusted: false, run: ({ site }) => sitebook.describe(site || wd.lastPage()?.url || '') || 'Nothing yet.' },
  site_note: { ...tool('Save one short, useful fact about a website for next time: where something lives, a quirk of the login, which button really submits. Never passwords or personal data.', { note: str(), site: str('Optional, defaults to the current site') }, ['note']), untrusted: false,
    run: ({ note, site }) => { sitebook.addNote(site || wd.lastPage()?.url || '', note); return 'Noted.'; } },
  browser_save_recipe: { ...tool('Save what you just did on this site as a routine that replays with no thinking. Do this after any multi-step job worth repeating. List the changing values in params, e.g. {"city":"Reno"}, and they become inputs.', { name: str('Short name like "post-load"'), description: str(), params: obj('Placeholder → the literal value used this time'), from_step: num('Optional: first step to keep (see the steps in browser_recipes)') }, ['name']), untrusted: false,
    run: a => wd.saveRecipe({ name: a.name, description: a.description, params: a.params || {}, from: a.from_step || 0 }) },
  browser_recipes: { ...tool('List a site’s saved routines, or with no site the steps you have taken so far on this job.', { site: str('Optional website') }, []), untrusted: false,
    run: ({ site }) => site ? sitebook.describe(site) || 'No routines for that site.' : JSON.stringify(wd.trace().map((s, i) => ({ step: i, ...s }))).slice(0, 5000) },
  browser_run_recipe: { ...tool('Run a saved routine on its site. It asks the user before anything risky, and stops with the page in view if a step fails.', { name: str(), site: str('Website, defaults to the current one'), params: obj('Values for the routine’s inputs') }, ['name']),
    run: ({ name, site, params }, seen) => wd.runRecipe(site || wd.lastPage()?.url || '', name, params || {}, seen) },
  browser_teach_start: { ...tool('Start watching the user do a job once in their own Chrome tab, so JARVIS can learn it. Never records passwords or card boxes.', {}, []), untrusted: false, run: () => wd.teachStart() },
  browser_teach_stop: { ...tool('Stop watching and save what was seen as a routine.', { name: str('Short routine name'), description: str(), params: obj('Placeholder → the literal value the user typed that should become an input') }, ['name']), untrusted: false,
    run: async a => JSON.stringify(await wd.teachStop({ name: a.name, description: a.description, params: a.params || {} })) },
};
