/** No emojis anywhere in Jarvis, including text that comes from other apps or an AI. */
export const plain = s => String(s ?? '').replace(/(?![\u00a9\u00ae\u2122])[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu, '').replace(/[ \t]{2,}/g, ' ').trim();
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
export const fmtWhen = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export function download(name, content, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([content], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Tiny Markdown renderer. Everything is escaped first, so it is safe for untrusted text. */
export function markdown(src) {
  const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  let out = '', inList = false;
  for (const line of esc(src).split('\n')) {
    const li = line.match(/^\s*(?:[-*]|\d+\.) (.*)/), head = line.match(/^(#{1,4}) (.*)/);
    if (li) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${inline(li[1])}</li>`; continue; }
    if (inList) { out += '</ul>'; inList = false; }
    if (head) out += `<h${head[1].length}>${inline(head[2])}</h${head[1].length}>`;
    else if (line.trim()) out += `<p>${inline(line)}</p>`;
  }
  return out + (inList ? '</ul>' : '');
}
export function toCSV(table) {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+@\t\r]/.test(s) || /^-(?!\d)/.test(s)) s = `'${s}`; // block spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [table.columns, ...table.rows].map(r => r.map(cell).join(',')).join('\r\n');
}
export function ics(events) {
  const d = t => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const rule = { day: 'FREQ=DAILY', week: 'FREQ=WEEKLY', weekday: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', month: 'FREQ=MONTHLY' };
  const t = s => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, '\\$&');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JARVIS//EN', ...events.flatMap(e => ['BEGIN:VEVENT', `UID:${e.id}@jarvis`, `DTSTAMP:${d(Date.now())}`,
    `DTSTART:${d(e.at)}`, `DTEND:${d(e.at + (e.duration || 36e5))}`, `SUMMARY:${t(e.title)}`, ...(rule[e.repeat] ? [`RRULE:${rule[e.repeat]}`] : []), 'BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', `DESCRIPTION:${t(e.title)}`, 'END:VALARM', 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
}
export function gcalLink(e) {
  const d = t => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${d(e.at)}/${d(e.at + (e.duration || 36e5))}${e.repeat ? `&recur=${encodeURIComponent(`RRULE:${{ day: 'FREQ=DAILY', week: 'FREQ=WEEKLY', weekday: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', month: 'FREQ=MONTHLY' }[e.repeat]}`)}` : ''}`;
}
