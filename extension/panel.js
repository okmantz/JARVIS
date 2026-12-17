const $ = s => document.querySelector(s);
const add = (node, cls) => { if (cls) node.className = cls; $('#log').append(node); node.scrollIntoView({ block: 'end' }); };
const el = (tag, text) => { const n = document.createElement(tag); if (text) n.textContent = text; return n; };
const send = msg => chrome.runtime.sendMessage(msg).then(r => { if (r?.error) add(el('p', `I couldn’t reach Jarvis: ${r.error}`)); }, e => add(el('p', e.message)));
function ask(text) { add(el('p', text), 'me'); $('#status').textContent = 'Working'; send({ panel: 'ask', text }); }

$('form').addEventListener('submit', e => { e.preventDefault(); const i = $('#q'); if (i.value.trim()) ask(i.value.trim()); i.value = ''; });
for (const b of document.querySelectorAll('[data-ask]')) b.addEventListener('click', () => ask(b.dataset.ask));
$('#talk').addEventListener('click', () => send({ panel: 'talk' }));
$('#open').addEventListener('click', () => send({ panel: 'open' }));
chrome.runtime.onMessage.addListener((msg, sender) => {
  const e = sender.id === chrome.runtime.id && msg?.toPanel; if (!e) return;
  if (e.type === 'status') { $('#status').textContent = e.text; return; }
  if (e.text) add(el('p', e.text));
  for (const c of e.cards || []) {
    const row = el('div'), words = el('div', c.title);
    if (/^https:\/\//.test(c.image || '')) { const img = el('img'); img.src = c.image; img.alt = ''; row.append(img); }
    words.append(el('small', c.sub || '')); row.append(words); add(row, 'item');
  }
});
