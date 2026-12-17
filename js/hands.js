// Hands: act inside other tabs through the JARVIS Hands extension (desktop Chrome/Edge),
// and open pre-filled composers in your logged-in apps everywhere else, phones included.
const waiting = new Map();
let present = false, seq = 0;
if (globalThis.window) {
  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'jarvis-hands') return;
    if (e.data.hello) { present = true; return; }
    if (e.data.event) { onEvent?.(e.data); return; }
    const w = waiting.get(e.data.id); if (!w) return;
    waiting.delete(e.data.id); e.data.error ? w.reject(new Error(e.data.error)) : w.resolve(e.data.result);
  });
  window.postMessage({ from: 'jarvis-page', ping: true }, location.origin);
}
export const available = () => present;
let onEvent = null;
export const listen = fn => { onEvent = fn; };
/** Tell the overlay on other sites what Jarvis is doing. */
export function emit(event) { if (present) window.postMessage({ from: 'jarvis-page', event }, location.origin); }
export function hands(op, args = {}) {
  if (!present) return Promise.reject(new Error('Install the JARVIS Hands extension on a computer to let me work inside other tabs.'));
  return new Promise((resolve, reject) => {
    const id = ++seq; waiting.set(id, { resolve, reject });
    setTimeout(() => { if (waiting.delete(id)) reject(new Error('The extension did not answer.')); }, 20000);
    window.postMessage({ from: 'jarvis-page', id, op, args }, location.origin);
  });
}

const q = encodeURIComponent;
/** Composers that accept pre-filled text. You press send there. */
export const COMPOSERS = {
  gmail: ({ to = '', subject = '', body = '' }) => `https://mail.google.com/mail/?view=cm&fs=1&to=${q(to)}&su=${q(subject)}&body=${q(body)}`,
  outlook: ({ to = '', subject = '', body = '' }) => `https://outlook.office.com/mail/deeplink/compose?to=${q(to)}&subject=${q(subject)}&body=${q(body)}`,
  email: ({ to = '', subject = '', body = '' }) => `mailto:${to}?subject=${q(subject)}&body=${q(body)}`,
  whatsapp: ({ body = '' }) => `https://wa.me/?text=${q(body)}`,
  sms: ({ to = '', body = '' }) => `sms:${to}?&body=${q(body)}`,
  telegram: ({ body = '' }) => `https://t.me/share/url?url=%20&text=${q(body)}`,
  x: ({ body = '' }) => `https://x.com/intent/post?text=${q(body)}`,
  linkedin: ({ body = '' }) => `https://www.linkedin.com/feed/?shareActive=true&text=${q(body)}`,
  reddit: ({ subject = '', body = '' }) => `https://www.reddit.com/submit?title=${q(subject || body.slice(0, 80))}&text=${q(body)}`,
  chatgpt: ({ body = '' }) => `https://chatgpt.com/?q=${q(body)}`,
  claude: ({ body = '' }) => `https://claude.ai/new?q=${q(body)}`,
  calendar: ({ subject = '', body = '' }) => `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${q(subject || body)}`,
};
