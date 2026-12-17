// The first-run walkthrough, and help you can open from anywhere.
import { h } from './util.js';
import { state, save } from './store.js';
import * as voice from './voice.js';
import { hasNaturalVoice } from './voices.js';
import * as brain from './brain.js';
import * as downloads from './downloads.js';
import * as hands from './hands.js';

const set = () => state.settings;

/** A question box that answers from the built-in help, used in the walkthrough and the help button. */
export function askBox(command) {
  const out = h('div', { class: 'ask-out', 'aria-live': 'polite' });
  const form = h('form', { class: 'bar', onsubmit: async e => {
    e.preventDefault(); const q = e.target.elements.q.value.trim(); if (!q) return;
    await brain.load();
    const help = brain.entries().filter(x => x.pack === 'jarvis');
    const hit = brain.search(q, 1, help)[0];
    const other = hit && hit.coverage >= .34 ? hit : await brain.answer(q);
    out.replaceChildren(h('p', {}, other ? (other.text || other.say) : 'I don’t have that in my help pages.'),
      command && !other ? h('button', { type: 'button', class: 'small', onclick: () => { document.querySelector('dialog[open]')?.close(); command(q); } }, 'Ask Jarvis in the chat') : null);
  } }, h('input', { name: 'q', class: 'grow', placeholder: 'Ask anything about setting up or using Jarvis…', 'aria-label': 'Ask a question' }), h('button', {}, 'Ask'));
  return h('div', { class: 'askbox' }, form, out);
}

const status = () => { const p = h('p', { class: 'muted', role: 'status' }); return [p, t => { p.textContent = t; }]; };
const run = (say, fn, done) => async () => { say('Working…'); try { await fn(); say(done); } catch (e) { say(e.message); } };

function steps(env) {
  return [
    { title: 'Welcome', body: () => {
      const s = set();
      const field = (label, key, placeholder) => h('label', { class: 'field' }, h('span', {}, label), h('input', { value: s[key] || '', placeholder, onchange: e => { s[key] = e.target.value.trim(); save(true); } }));
      return [h('p', {}, 'A two minute setup. Skip anything; it all stays available under Setup.'), field('What should I call you?', 'name', 'Your name'), field('Your city, for weather', 'city', 'Austin, Texas')];
    } },
    { title: 'Microphone', body: () => {
      const [p, say] = status();
      return [h('p', {}, 'Allow the microphone, then tap test and say a sentence.'), hasNaturalVoice(voice.voices()) ? null : h('p', { class: 'muted' }, 'This device only has basic speaking voices. Edge or Safari sound better, or add natural voices in your system settings.'), h('button', { class: 'primary', onclick: () => {
        if (!voice.canListen) return say('This browser can’t listen. Chrome, Edge or Safari can.');
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition, r = new SR();
        r.lang = set().listenLang; r.interimResults = true;
        let heard = '';
        r.onresult = e => { heard = [...e.results].map(x => x[0].transcript).join(' '); say(`I heard: ${heard}`); };
        r.onerror = e => say(e.error === 'not-allowed' ? 'Blocked. Click the lock icon beside the address, allow the microphone, and try again.' : `Couldn’t listen: ${e.error}`);
        r.onend = () => { if (heard) say(`I heard: ${heard}. That works.`); };
        say('Listening…'); r.start();
      } }, 'Test microphone'), p];
    } },
    { title: 'Hands-free', body: () => {
      const choice = (v, label, hint) => h('button', { class: 'swatch', 'aria-pressed': String((set().wake ? set().listenStyle : 'tap') === v), onclick: e => {
        if (v === 'tap') voice.setWake(false); else { set().listenStyle = v; voice.setWake(true); }
        save(true); for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      } }, h('b', {}, label), h('small', {}, hint));
      return [h('div', { class: 'swatches' }, choice('smart', 'Hands-free', '“Jarvis…” or a clear request'), choice('name', 'Name only', 'Only after “Jarvis”'), choice('tap', 'Tap to talk', 'Microphone off until tapped')),
        h('label', { class: 'field' }, h('span', {}, 'How long I wait after you pause'), h('select', { onchange: e => { set().pause = +e.target.value; save(true); } },
          [[1.2, 'Quick'], [1.8, 'Normal'], [2.8, 'Patient'], [4, 'Very patient']].map(([v, l]) => h('option', { value: v, selected: set().pause === v }, `${l} (${v}s)`))))];
    } },
    { title: 'Control your browser', body: () => {
      const [p, say] = status();
      return [h('p', {}, 'Optional. JARVIS Hands lets me open a window, click, type and read pages for you on a computer with Chrome, Edge or Brave.'),
        h('ol', {}, h('li', {}, 'Download and unzip it.'), h('li', {}, 'Open chrome://extensions (or edge://extensions) and turn on Developer mode.'), h('li', {}, 'Choose Load unpacked and pick the jarvis-hands folder.'), h('li', {}, 'Reload this page.')),
        h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: run(say, downloads.hands, 'Downloaded. Unzip it, then follow the steps.') }, 'Download Hands'),
          h('button', { onclick: () => say(hands.available() ? 'Hands is connected.' : 'Not detected yet. Reload this page after adding it.') }, 'Check')), p];
    } },
    { title: 'Control your computer', body: () => {
      const [p, say] = status();
      return [h('p', {}, 'Optional. The desktop companion controls your computer and lets your phone see it. It needs Python 3.'),
        h('ol', {}, h('li', {}, 'Download and unzip.'), h('li', {}, 'Open jarvis, then companion.'), h('li', {}, 'Double-click start_companion.bat (Windows), or run sh start_companion.sh (Mac and Linux).'), h('li', {}, 'Open the address it prints.')),
        h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: run(say, downloads.desktop, 'Downloaded.') }, 'Download JARVIS desktop'),
          h('a', { class: 'btn', href: 'https://www.python.org/downloads/', target: '_blank', rel: 'noopener noreferrer' }, 'Get Python')), p];
    } },
    { title: 'Connections', body: () => [h('p', {}, 'Optional. Everything works without AI. Add any of these whenever you like.'),
      h('div', { class: 'grid' }, ['AI model', 'Google (mail and calendar)', 'Notion, Slack and more', 'Notifications'].map(l => h('button', { onclick: () => { document.querySelector('dialog[open]')?.close(); env.go('connect'); } }, l)))] },
    { title: 'Ready', body: () => [h('p', {}, 'Try saying:'), h('ul', {}, ['“What should I eat for dinner?”', '“Create a business”', '“Schedule a call with Sam Friday at 2”', '“Research freight market trends”', '“Play some music”'].map(x => h('li', {}, x))),
      h('p', { class: 'muted' }, 'The ? button at the top answers questions any time.')] },
  ];
}

export function walkthrough(env, at = 0) {
  const all = steps(env);
  const d = h('dialog', { class: 'sheet guide' });
  const draw = () => {
    const s = all[at];
    d.replaceChildren(h('div', { class: 'guide-dots', 'aria-hidden': 'true' }, all.map((_, i) => h('i', { class: i <= at ? 'on' : '' }))),
      h('h3', {}, s.title), h('div', { class: 'guide-body' }, ...s.body()), askBox(env.command),
      h('div', { class: 'bar end' },
        h('button', { class: 'quiet', onclick: () => d.close() }, 'Skip setup'),
        at ? h('button', { onclick: () => { at--; draw(); } }, 'Back') : null,
        h('button', { class: 'primary', onclick: () => { if (at === all.length - 1) return d.close(); at++; draw(); } }, at === all.length - 1 ? 'Start using Jarvis' : 'Next')));
  };
  draw();
  d.addEventListener('close', () => { set().guided = true; save(true); d.remove(); env.render(); });
  document.body.append(d); d.showModal();
  return d;
}

export function help(env) {
  const d = h('dialog', { class: 'sheet' });
  d.append(h('h3', {}, 'Ask anything'), askBox(env.command),
    h('div', { class: 'bar' }, h('button', { onclick: () => { d.close(); walkthrough(env); } }, 'Run the setup walkthrough'), h('button', { onclick: () => { d.close(); env.go('setup'); } }, 'Open Setup'), h('button', { class: 'primary', onclick: () => d.close() }, 'Close')));
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
}
