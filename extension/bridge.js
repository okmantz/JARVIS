// Runs only on the JARVIS page. Passes requests to the background worker and answers back.
const post = msg => window.postMessage({ from: 'jarvis-hands', ...msg }, location.origin);
window.addEventListener('message', e => {
  if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'jarvis-page') return;
  if (e.data.ping) return post({ hello: true });
  if (e.data.event) return chrome.runtime.sendMessage({ event: e.data.event }, () => void chrome.runtime.lastError);
  const { id, op, args } = e.data;
  chrome.runtime.sendMessage({ op, args }, res => post({ id, ...(res || { error: chrome.runtime.lastError?.message || 'No answer' }) }));
});
post({ hello: true });
// Things typed or tapped in the floating panel.
chrome.runtime.onMessage.addListener((msg, sender) => { if (sender.id === chrome.runtime.id && msg?.event) post(msg); });
