// JARVIS's own browser. It runs in the desktop companion (companion/jarvis_browser.py); this is the app's side:
// the actions a connected AI may take, and the form that saves a login. Passwords go from that form straight to your
// computer's password store. The AI only ever sees the login's name.
import { h } from './util.js';
import * as remote from './remote.js';
import { ui } from './core.js';

export const call = (name, body, opts = {}) => remote.api(`/api/browser/${name}`, body, { timeout: 90000, ...opts });
export const logins = async () => (await call('logins')).logins;
const hostOf = url => { try { return new URL(/:\/\//.test(url) ? url : `https://${url}`).hostname.toLowerCase(); } catch { return ''; } };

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

/** Run an action; if the computer says it needs a yes (buy, send, delete, submit…), ask here and only then repeat it. */
async function act(body) {
  let out = await call('act', body);
  if (out.needs_approval) {
    if (!(await ui.confirm(`JARVIS wants to press “${out.needs_approval}” on ${out.host}. Allow it?`))) return 'The user declined. Do not retry.';
    out = await call('act', { ...body, approved: true });
  }
  return out;
}

const str = description => ({ type: 'string', description });
const num = description => ({ type: 'number', description });
const tool = (description, props = {}, required = Object.keys(props)) => ({ description, parameters: { type: 'object', properties: props, required }, when: remote.paired, untrusted: true });
const PAGE = ' Returns the page text and numbered elements.';

export const BROWSER_TOOLS = {
  browser_open: { ...tool(`Open a web address in JARVIS's own browser on the user's computer, for tasks that need browsing, forms or signing in.${PAGE}`, { url: str('Address') }),
    ask: (a, seen = {}) => (seen.private || (seen.signedIn && hostOf(a.url) !== seen.signedIn) || (seen.untrusted && (/\?./.test(a.url) || a.url.length > 120))) ? `Open this address? The AI has already read outside or private content.\n${a.url}` : '',
    run: ({ url }) => act({ op: 'open', url }) },
  browser_look: { ...tool(`Look at the current page again.${PAGE}`), run: () => act({ op: 'look' }) },
  browser_click: { ...tool('Click a numbered element from the last look. The user is asked first for anything that buys, sends, deletes or submits.', { ref: num('Element number') }), run: ({ ref }) => act({ op: 'click', ref }) },
  browser_type: { ...tool('Type into a numbered text box. Never for passwords or card numbers.', { ref: num('Element number'), text: str() }), egress: true, run: ({ ref, text }) => act({ op: 'type', ref, text }) },
  browser_select: { ...tool('Choose an option in a numbered drop-down.', { ref: num('Element number'), value: str('Option text') }), egress: true, run: ({ ref, value }) => act({ op: 'select', ref, value }) },
  browser_press: { ...tool('Press a key.', { key: { type: 'string', enum: ['Enter', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'] } }), run: ({ key }) => act({ op: 'press', key }) },
  browser_scroll: { ...tool('Scroll the page.', { dir: { type: 'string', enum: ['up', 'down'] } }), run: ({ dir }) => act({ op: 'scroll', dir }) },
  browser_back: { ...tool('Go back one page.'), run: () => act({ op: 'back' }) },
  browser_logins: { ...tool('Names of the sites with a saved login.'), untrusted: false, run: async () => (await logins()).map(l => `${l.name} (${l.origin})`).join('\n') || 'No saved logins yet.' },
  browser_login: { ...tool('Sign in with a saved login. Use browser_ask_login first if there is none.', { name: str('Login name') }), ask: null,
    run: async ({ name }, seen) => { const page = await call('login', { name }); if (seen) seen.signedIn = hostOf(page.url); return page; } },
  browser_ask_login: { ...tool('Ask the user to save a login for a site. You never see what they type.', { name: str('Short name'), url: str('https address of the sign-in page') }), untrusted: false,
    run: async ({ name, url }) => { const saved = await loginForm({ name, url }); return saved ? `Saved as “${saved}”. Now use browser_login.` : 'The user did not save a login. Do not ask again.'; } },
};
