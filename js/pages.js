import { icon } from './icons.js';
// Profile, apps, businesses, memory and autopilot screens.
import * as auth from './auth.js';
import { avatar, avatarPicker, questionnaire } from './account.js';
import { state, save, getSecret } from './store.js';
import { h, download, fmtWhen } from './util.js';
import { USES } from './suggest.js';
import { APPS, show, publicUrl, editVideo, embeddable } from './apps.js';
import * as ventures from './ventures.js';
import * as ledger from './ledger.js';
import * as jobs from './jobs.js';

const card = (title, ...kids) => h('section', { class: 'card' }, title && h('h3', {}, title), ...kids);
const field = (label, input) => h('label', { class: 'field' }, label, input);
const head = (title, sub) => h('div', { class: 'view-head' }, h('h1', {}, title), sub && h('p', { class: 'muted' }, sub));

function guestProfile({ me, username, email, render, toast, go, sheet, confirmBox }) {
  const password = h('input', { type: 'password', autocomplete: 'new-password' });
  const make = async () => {
    try {
      const { recovery } = await auth.claim({ username: username.value, email: email.value, password: password.value });
      if (!state.settings.name) { state.settings.name = username.value.trim(); save(); }
      const d = sheet('Save this code', h('p', {}, 'It is the only way back in if you forget your password.'), h('h2', { style: 'text-align:center;letter-spacing:.1em;user-select:all' }, recovery), h('button', { class: 'primary', onclick: () => { d.close(); render(); } }, 'I saved it'));
    } catch (e) { toast(e.message); }
  };
  return h('div', { class: 'page' }, head('Profile', 'You are using JARVIS without an account. Everything is saved on this device.'),
    card('Your name', h('input', { value: state.settings.name, placeholder: 'What should I call you?', 'aria-label': 'Your name', onchange: e => { state.settings.name = e.target.value.trim(); save(true); toast('Saved'); } })),
    card('Profile picture', avatarPicker(render)),
    card('Tailor it', h('p', { class: 'muted' }, 'Six quick taps: what you use it for, its voice and colour.'), h('button', { onclick: () => { const d = sheet('About you', questionnaire(() => { d.close(); render(); })); } }, 'Answer the questions')),
    card('Add a password (optional)', field('Username', username), field('Email', email), field('Password (6+ characters)', password), h('button', { class: 'primary', onclick: make }, 'Protect my JARVIS')),
    card('This device', h('div', { class: 'row' }, h('button', { onclick: () => go('settings') }, 'Appearance and settings'),
      h('button', { class: 'danger', onclick: async () => { if (await confirmBox('Delete everything JARVIS has saved on this device? This cannot be undone.')) { auth.remove(); location.reload(); } } }, 'Erase everything'))));
}

export function profile({ render, toast, go, sheet, confirmBox }) {
  const me = auth.me();
  const username = h('input', { value: me.guest ? '' : me.username }), email = h('input', { type: 'email', value: me.email });
  if (me.guest) return guestProfile({ me, username, email, render, toast, go, sheet, confirmBox });
  const current = h('input', { type: 'password', autocomplete: 'current-password' }), next = h('input', { type: 'password', autocomplete: 'new-password' });
  const tryIt = async (fn, ok) => { try { await fn(); toast(ok); render(); } catch (e) { toast(e.message); } };
  return h('div', { class: 'page' }, head('Profile'),
    card('', h('div', { class: 'profile-head' }, avatar(me, 'xl'), h('div', {}, h('h2', {}, me.username), h('p', { class: 'muted' }, me.email), h('p', { class: 'muted' }, `Member since ${new Date(me.created).toLocaleDateString()}`)))),
    card('Profile picture', avatarPicker(render)),
    card('Account', field('Username', username), field('Email', email),
      h('button', { class: 'primary', onclick: () => tryIt(() => { auth.rename({ username: username.value, email: email.value }); if (!state.settings.name) { state.settings.name = username.value; save(); } }, 'Saved') }, 'Save')),
    card('Tailoring', h('p', { class: 'muted' }, me.uses.length ? me.uses.map(u => USES[u]?.label).filter(Boolean).join(' · ') : 'Not set yet.'),
      h('button', { onclick: () => { const d = sheet('Your answers', questionnaire(() => { d.close(); render(); })); } }, 'Change my answers')),
    card('Password', field('Current password', current), field('New password', next),
      h('button', { onclick: () => tryIt(() => auth.changePassword(current.value, next.value), 'Password changed') }, 'Change password')),
    card('Session', h('p', { class: 'muted' }, 'Your account and data stay in this browser on this device. The password locks the app; it does not encrypt the stored data. Back up from Settings.'),
      h('div', { class: 'row' }, h('button', { onclick: () => go('settings') }, 'Appearance and settings'),
        h('button', { onclick: () => { auth.logout(); location.reload(); } }, 'Sign out'),
        h('button', { class: 'danger', onclick: async () => { if (await confirmBox('Delete this account and everything in it from this device? This cannot be undone.')) { auth.remove(); location.reload(); } } }, 'Delete account'))));
}

export function appsView({ command, toast, go }) {
  const file = h('input', { type: 'file', accept: 'video/*', hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { toast('Opening EDEN…'); await editVideo(f); } catch (x) { toast(x.message); }
    e.target.value = '';
  } });
  const open = id => { if (!show(id)) window.open(publicUrl(id), '_blank', 'noopener'); };
  const tile = (glyph, name, blurb, onclick) => h('button', { class: 'apptile', onclick }, h('span', { class: 'glyph' }, icon(glyph)), h('b', {}, name), h('small', {}, blurb));
  return h('div', { class: 'page' }, head('Apps', 'Your other apps, inside Jarvis.'),
    h('div', { class: 'appgrid' }, Object.entries(APPS).map(([id, a]) => tile(a.glyph, a.name, a.blurb, () => open(id)))),
    card('Do it from here',
      h('div', { class: 'row' }, ['make a meal plan', 'show my shopping list', 'what should we watch', 'play focus music'].map(c => h('button', { class: 'chip', onclick: () => { command(c); go('home'); } }, c)),
        h('button', { class: 'chip', onclick: () => file.click() }, 'Quick-edit a video'), h('button', { class: 'chip', onclick: () => go('ventures') }, 'Start a business')), file,
      !embeddable('foodie') && h('p', { class: 'muted' }, 'Driving these apps works when Jarvis is served from the same site as them (your GitHub Pages).')));
}

export function venturesView({ render, toast, command, go, sheet, confirmBox }) {
  const idea = h('input', { placeholder: 'e.g. mobile car detailing for busy parents', 'aria-label': 'Business idea' });
  const build = () => { if (idea.value.trim()) command(`create a business for ${idea.value.trim()}`); };
  const preview = v => {
    const pages = ventures.site(v), frame = h('iframe', { sandbox: '', title: 'Website preview', style: 'width:100%;height:60vh;border:0;border-radius:14px', srcdoc: pages['index.html'] });
    sheet(`${v.name} website`, h('div', { class: 'row' }, ['index', 'free', 'start', 'thank-you'].map(p => h('button', { class: 'small', onclick: () => { frame.srcdoc = pages[`${p}.html`]; } }, p))), frame);
  };
  const putOnline = async v => {
    const token = getSecret('github');
    if (!token) { toast('Add a GitHub token in Connect first.'); return go('connect'); }
    if (!state.settings.githubRepo) { toast('Set the publish repo in Connect first.'); return go('connect'); }
    if (!await confirmBox(`Publish the ${v.name} website publicly to github.com/${state.settings.githubRepo}?`)) return;
    try { v.url = await ventures.publish(v, state.settings.githubRepo, token); save(); toast('Published. GitHub takes a minute or two.'); render(); } catch (e) { toast(e.message); }
  };
  return h('div', { class: 'page' }, head('Businesses', 'Plan, website, funnel, ads and next steps.'),
    card('New business', field('What is the idea?', idea), h('button', { class: 'primary', onclick: build }, 'Build it')),
    state.ventures.map(v => card(v.name, h('p', {}, v.tagline), h('p', { class: 'muted' }, `${v.offer} · $${v.price}`), v.url && h('a', { href: v.url, target: '_blank', rel: 'noopener noreferrer' }, v.url),
      h('ul', {}, state.tasks.filter(t => t.venture === v.id && !t.done).slice(0, 3).map(t => h('li', {}, t.title.split(': ').pop()))),
      h('div', { class: 'row' },
        h('button', { onclick: () => preview(v) }, 'Preview site'),
        h('button', { onclick: () => ventures.download(`${v.name.replace(/[^\w ]/g, '')}.zip`, ventures.bundle(v)) }, 'Download all'),
        h('button', { onclick: () => ventures.adImage(v).toBlob(b => ventures.download(`${v.name.replace(/[^\w ]/g, '')} ad.png`, b)) }, 'Ad image'),
        h('button', { onclick: () => putOnline(v) }, 'Publish'),
        h('button', { onclick: () => { command(`send ${v.name} to pilot`); go('home'); } }, 'Send to PILOT'),
        h('button', { onclick: () => { command(`give sovereign a mission: grow ${v.name}, ${v.tagline}`); go('home'); } }, 'Hand to SOVEREIGN'),
        h('button', { class: 'danger', onclick: async () => { if (await confirmBox(`Delete ${v.name} and its open tasks?`)) { state.ventures = state.ventures.filter(x => x !== v); state.tasks = state.tasks.filter(t => t.venture !== v.id || t.done); save(); render(); } } }, 'Delete')))));
}

export function memoryView({ toast, confirmBox }) {
  const list = h('div'), query = h('input', { type: 'search', placeholder: 'Search every goal, decision, trade, lead…', 'aria-label': 'Search memory' });
  const status = h('p', { class: 'muted' });
  let kind = '';
  const refresh = async () => {
    const hits = await ledger.search(query.value, { kind: kind || undefined, limit: 80 });
    list.replaceChildren(...(hits.length ? hits.map(e => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', {}, e.text), e.why && h('div', { class: 'muted' }, `Why: ${e.why}`), h('small', { class: 'muted' }, `${e.kind} · ${fmtWhen(e.t)}`)))) : [h('p', { class: 'muted' }, 'Nothing here yet. Say “log decision: … because …”.')]));
    const f = ledger.canMirror() && await ledger.folderStatus();
    status.textContent = !ledger.canMirror() ? 'This browser can’t write to a folder. Use Export to keep your own copy.' : f ? `${f.ok ? 'Saving a copy to' : 'Access needed again for'} the folder “${f.name}”.` : 'Choose a folder and Jarvis keeps a plain-text copy there.';
  };
  query.addEventListener('input', refresh);
  const kindPick = h('select', { 'aria-label': 'Type', onchange: e => { kind = e.target.value; refresh(); } }, h('option', { value: '' }, 'Everything'), ledger.KINDS.map(k => h('option', { value: k }, k)));
  const file = h('input', { type: 'file', accept: '.jsonl,.json,.txt', hidden: true, onchange: async e => { const f = e.target.files[0]; if (f) { toast(`Imported ${await ledger.importJSONL(await f.text())} memories`); refresh(); } } });
  refresh();
  return h('div', { class: 'page' }, head('Memory', 'Permanent, plain text, and yours.'),
    card('', h('div', { class: 'row' }, query, kindPick), list),
    card('On your disk', status, h('div', { class: 'row' },
      ledger.canMirror() && h('button', { class: 'primary', onclick: async () => { try { toast(`Saving to ${await ledger.chooseFolder()}`); refresh(); } catch { /* cancelled */ } } }, 'Choose folder'),
      ledger.canMirror() && h('button', { onclick: async () => { await ledger.allowFolder(); refresh(); } }, 'Re-allow'),
      h('button', { onclick: async () => download('jarvis-memory.jsonl', ledger.toJSONL(await ledger.all()), 'application/x-ndjson') }, 'Export'),
      h('button', { onclick: () => file.click() }, 'Import'), file,
      h('button', { class: 'danger', onclick: async () => { if (await confirmBox('Erase the whole permanent memory on this device? Files already exported stay.')) { await ledger.clear(); refresh(); } } }, 'Erase'))));
}

export function autopilotView({ render, command, approve }) {
  const what = h('input', { placeholder: 'e.g. good morning', 'aria-label': 'Command' }), at = h('input', { type: 'time', value: '08:00', 'aria-label': 'Time' });
  const days = h('select', { 'aria-label': 'Days' }, Object.keys(jobs.DAYS).map(d => h('option', { value: d }, d === 'day' ? 'Every day' : `${d}s`)));
  return h('div', { class: 'page' }, head('Autopilot', 'Jarvis runs these while it is open. Anything that leaves your device waits for your yes.'),
    state.approvals.length > 0 && card('Waiting for you', state.approvals.map(a => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { style: 'white-space:pre-wrap' }, a.title), h('small', { class: 'muted' }, a.command)),
      h('button', { class: 'small primary', onclick: () => approve(a) }, 'Run'), h('button', { class: 'small', onclick: () => { state.approvals = state.approvals.filter(x => x !== a); save(); render(); } }, 'Skip')))),
    card('Scheduled', state.jobs.map(j => h('div', { class: 'item' }, h('label', { class: 'grow' }, h('input', { type: 'checkbox', checked: j.on, onchange: e => { j.on = e.target.checked; save(); } }), ` ${jobs.describe(j)}`),
      h('button', { class: 'small', onclick: () => command(j.command) }, 'Run now'), h('button', { class: 'small', onclick: () => { state.jobs = state.jobs.filter(x => x !== j); save(); render(); } }, 'Remove'))),
      !state.jobs.length && h('p', { class: 'muted' }, 'Nothing yet.')),
    card('Add', field('Command', what), h('div', { class: 'row' }, at, days, h('button', { class: 'primary', onclick: () => {
      if (!what.value.trim() || !at.value) return; const [hour, min] = at.value.split(':').map(Number);
      jobs.add({ command: what.value.trim(), hour, min, days: jobs.DAYS[days.value] }); render();
    } }, 'Schedule'))));
}
