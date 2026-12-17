// Sign-up, sign-in, the short questionnaire, and the avatar.
import * as auth from './auth.js';
import { USES } from './suggest.js';
import { state, save } from './store.js';
import { h } from './util.js';
import { applyTheme, ACCENTS } from './theme.js';
import { VOICES } from './voices.js';
import * as voice from './voice.js';

export const PIECES = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const piece = n => `assets/avatars/${n}.webp`;
export function avatar(account = auth.me(), extra = '') {
  const a = account?.avatar || '';
  const src = a.startsWith('piece:') && PIECES.includes(a.slice(6)) ? piece(a.slice(6)) : a.startsWith('data:image/') ? a : '';
  return h('span', { class: `avatar ${extra}` }, src ? h('img', { src, alt: '' }) : (account?.username || '?').trim().charAt(0).toUpperCase());
}
/** Centre-crops and shrinks an uploaded picture so it fits in browser storage. */
export async function shrink(file, size = 256) {
  if (!/^image\//.test(file.type)) throw new Error('Choose an image file.');
  const img = await createImageBitmap(file), side = Math.min(img.width, img.height);
  const c = document.createElement('canvas'); c.width = c.height = size;
  c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  return c.toDataURL('image/jpeg', .87);
}
export function avatarPicker(onChange) {
  const now = () => auth.me().avatar || '';
  const choose = v => { try { auth.update({ avatar: v }); } catch { /* storage full */ } onChange(); };
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => { const f = e.target.files[0]; if (f) choose(await shrink(f)); } });
  const option = (value, label, child) => h('button', { type: 'button', 'aria-label': label, title: label, 'aria-pressed': String(now() === value), onclick: () => choose(value) }, child);
  return h('div', {},
    h('div', { class: 'picker' }, option('', 'First letter', avatar({ ...auth.me(), avatar: '' })),
      PIECES.map(p => option(`piece:${p}`, p[0].toUpperCase() + p.slice(1), h('img', { src: piece(p), alt: '' }))),
      now().startsWith('data:') && option(now(), 'Your picture', h('img', { src: now(), alt: '' }))),
    h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { type: 'button', onclick: () => file.click() }, 'Upload your own'), file));
}

const HANDS = [['suggest', 'Suggest things, I’ll decide'], ['prepare', 'Prepare drafts and plans for me'], ['quiet', 'Only do what I ask']];
const APPS = ['Gmail', 'Google Calendar', 'Google Drive', 'Notion', 'Canva', 'Slack'];
/** One question per screen, with Back and Next. */
export function questionnaire(done) {
  const account = auth.me(), uses = new Set(account.uses), tools = new Set(account.tools || []), set = state.settings;
  const boxes = (name, chosen, entries, type = 'checkbox', changed) => entries.map(([value, label]) => h('label', { class: 'choice' },
    h('input', { type, name, value, checked: chosen.has(value), onchange: e => { if (type === 'radio') chosen.clear(); e.target.checked ? chosen.add(value) : chosen.delete(value); changed?.(value); } }), h('span', {}, label)));
  const one = v => new Set([v]);
  const hands = one(set.hands), voiceChoice = one(set.voicePreset), accent = one(set.theme.accent), listen = one(account.onboarded && !set.wake ? 'tap' : 'always');
  const steps = [
    ['What will you use Jarvis for?', 'Pick as many as you like.', () => boxes('uses', uses, Object.entries(USES).map(([k, v]) => [k, v.label]))],
    ['How hands-on should it be?', 'It always asks before sending, buying or deleting.', () => boxes('hands', hands, HANDS, 'radio')],
    ['Which of these do you use?', 'Jarvis will offer to connect them.', () => boxes('tools', tools, APPS.map(a => [a, a]))],
    ['Choose my voice', 'Tap one to hear it.', () => boxes('voice', voiceChoice, Object.entries(VOICES).map(([k, v]) => [k, `${v.label} · ${v.blurb}`]), 'radio', k => { Object.assign(set, { voicePreset: k, voice: '', pitch: VOICES[k].pitch, rate: VOICES[k].rate }); voice.speak('At your service.', { force: true }); })],
    ['Pick a colour', 'It changes as you tap.', () => boxes('accent', accent, Object.entries(ACCENTS).map(([k, v]) => [k, v.label]), 'radio', k => { set.theme.accent = k; applyTheme(); })],
    ['Should I always listen?', 'Say “Jarvis” any time it’s open. Your browser will ask for the microphone. Speech is processed by your browser’s speech service.', () => boxes('listen', listen, [['always', 'Yes, always listen for “Jarvis”'], ['tap', 'No, only when I tap']], 'radio')],
  ];
  let at = 0;
  const root = h('div', { class: 'card quiz' });
  function finish() {
    auth.update({ uses: [...uses], tools: [...tools], onboarded: true });
    set.hands = [...hands][0] || 'suggest'; set.wake = listen.has('always') && voice.canListen; save(); done();
  }
  function show() {
    const [title, sub, body] = steps[at], last = at === steps.length - 1;
    root.replaceChildren(
      h('div', { class: 'quiz-progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': steps.length, 'aria-valuenow': at + 1 }, steps.map((_, i) => h('i', { class: i <= at ? 'on' : '' }))),
      h('p', { class: 'muted' }, `Question ${at + 1} of ${steps.length}`), h('h1', {}, title), h('p', {}, sub), h('div', { class: 'quiz-body' }, body()),
      h('div', { class: 'quiz-nav' },
        h('button', { type: 'button', disabled: at === 0, onclick: () => { at--; show(); } }, 'Back'),
        h('button', { type: 'button', class: 'primary', onclick: () => { if (last) finish(); else { at++; show(); } } }, last ? 'Start using Jarvis' : 'Next')));
  }
  show();
  return root;
}

/** Blocks the app until someone is signed in and has answered. Resolves only for them. */
export function gate() {
  applyTheme();
  const account = auth.me();
  if (account?.onboarded) return Promise.resolve(account);
  // A brand-new visitor goes straight in. An account and password can be added later from Profile.
  if (!account && !auth.accounts().length) return Promise.resolve(auth.guest());
  return new Promise(resolve => {
    const root = h('div', { class: 'gate' });
    document.body.append(root);
    const finish = () => { root.remove(); resolve(auth.me()); };
    const ask = () => root.replaceChildren(questionnaire(() => location.reload()));
    let mode = auth.accounts().length ? 'login' : 'signup';

    function form(title, sub, fields, button, submit, links) {
      const error = h('p', { class: 'error', role: 'alert' });
      const inputs = fields.map(([name, label, type, complete]) => h('label', { class: 'field' }, label, h('input', { name, type, autocomplete: complete, required: true, autocapitalize: 'none' })));
      const btn = h('button', { class: 'primary' }, button);
      root.replaceChildren(h('form', { class: 'card', onsubmit: async e => {
        e.preventDefault(); error.textContent = ''; btn.disabled = true;
        try { await submit(Object.fromEntries(new FormData(e.target))); } catch (x) { error.textContent = x.message; }
        btn.disabled = false;
      } }, h('h1', {}, title), h('p', {}, sub), inputs, error, btn,
        links.map(([text, to]) => h('button', { type: 'button', class: 'link', onclick: () => { mode = to; show(); } }, text)),
        auth.accounts().some(a => a.guest) ? h('button', { type: 'button', class: 'link', onclick: () => { auth.guest(); location.reload(); } }, 'Continue without a password') : null));
    }
    function show() {
      if (mode === 'signup') form('Welcome to JARVIS', 'Your account lives on this device. Nothing is sent to us, because there is no us.',
        [['username', 'Username', 'text', 'username'], ['email', 'Email', 'email', 'email'], ['password', 'Password (6+ characters)', 'password', 'new-password']], 'Create account',
        async v => {
          const { recovery } = await auth.signup(v);
          root.replaceChildren(h('div', { class: 'card' }, h('h1', {}, 'Save this code'), h('p', {}, 'It is the only way back in if you forget your password.'),
            h('h2', { style: 'text-align:center;letter-spacing:.1em;margin:18px 0;user-select:all' }, recovery),
            h('button', { class: 'primary', onclick: () => location.reload() }, 'I saved it')));
        }, auth.accounts().length ? [['I already have an account', 'login']] : []);
      else if (mode === 'login') form('Welcome back', 'Sign in to your Jarvis.', [['who', 'Username or email', 'text', 'username'], ['password', 'Password', 'password', 'current-password']], 'Sign in',
        async v => { await auth.login(v.who, v.password); location.reload(); }, [['Forgot password', 'recover'], ['Create another account', 'signup']]);
      else form('Reset password', 'Use the recovery code you saved.', [['who', 'Username or email', 'text', 'username'], ['code', 'Recovery code', 'text', 'off'], ['password', 'New password', 'password', 'new-password']], 'Reset and sign in',
        async v => { await auth.recover(v.who, v.code, v.password); location.reload(); }, [['Back to sign in', 'login']]);
    }
    account ? ask() : show();
  });
}
