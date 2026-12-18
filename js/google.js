// Google Calendar, Drive, Docs, Sheets and Gmail, straight from the browser with your own OAuth client.
import { state, save, getSecret, setSecret } from './store.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const SCOPES = {
  calendar: ['https://www.googleapis.com/auth/calendar.events'],
  drive: ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file'],
  sheets: ['https://www.googleapis.com/auth/spreadsheets'],
  gmail: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose'],
};
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

const token = () => { try { const t = JSON.parse(getSecret('google') || 'null'); return t && t.exp > Date.now() + 30000 ? t : null; } catch { return null; } };
// The bridge is a small Apps Script in your own Google account (google/JarvisBridge.gs). It never expires.
export const bridged = () => !!(state.settings.bridgeUrl && getSecret('bridge'));
export async function bridge(action, args = {}) {
  if (!bridged()) throw new Error('Set up the Google bridge in Connect first.');
  let j;
  try { // text/plain keeps this a "simple" request, which Apps Script can answer
    j = await (await fetch(state.settings.bridgeUrl, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: getSecret('bridge'), action, args }), signal: AbortSignal.timeout(45000) })).json();
  } catch { throw new Error("I couldn't reach your Google bridge. Check its address and that access is set to Anyone."); }
  if (!j.ok) throw new Error(`Google bridge: ${j.error}`);
  return j.data;
}
export const connected = service => { if (bridged()) return true; const t = token(); return !!t && (!service || (SCOPES[service] || []).every(s => t.scope.includes(s))); };
export const configured = () => !!state.settings.googleClientId;

export function connect({ quiet = false, back = '' } = {}) {
  const id = state.settings.googleClientId;
  if (!id) throw new Error('Add your Google OAuth client ID in Connect first.');
  const nonce = crypto.randomUUID();
  sessionStorage.setItem('jarvis.oauth', nonce);
  sessionStorage.setItem('jarvis.oauth.quiet', quiet ? back || '#home' : '');
  const scope = Object.entries(state.settings.googleServices).filter(([, on]) => on).flatMap(([k]) => SCOPES[k] || []).join(' ');
  location.assign(`${AUTH}?${new URLSearchParams({ ...(quiet ? { prompt: 'none' } : {}), client_id: id, redirect_uri: redirectUri(), response_type: 'token', scope, state: nonce, include_granted_scopes: 'true' })}`);
}
/** Call on startup. Returns true / an error string when this page load was a Google redirect. */
export function finishRedirect() {
  if (!/[#&](access_token|error)=/.test(location.hash)) return null;
  const p = new URLSearchParams(location.hash.slice(1));
  const expected = sessionStorage.getItem('jarvis.oauth');
  const quiet = sessionStorage.getItem('jarvis.oauth.quiet') || '';
  sessionStorage.removeItem('jarvis.oauth.quiet');
  history.replaceState(null, '', `${location.pathname}${quiet || '#connect'}`);
  if (!expected || p.get('state') !== expected) return 'Google sign-in was ignored because it did not start here.';
  sessionStorage.removeItem('jarvis.oauth');
  if (p.get('error')) return quiet ? null : `Google said: ${p.get('error')}`;
  setSecret('google', JSON.stringify({ access: p.get('access_token'), scope: p.get('scope') || '', exp: Date.now() + Number(p.get('expires_in') || 3600) * 1000 }));
  state.settings.googleLinked = true; save(true);
  return quiet ? null : true;
}
export function disconnect() {
  const t = token();
  if (t) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t.access)}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } }).catch(() => {});
  setSecret('google', ''); state.settings.googleLinked = false; save();
}

async function api(url, { method = 'GET', body, headers = {}, raw } = {}) {
  const t = token();
  if (!t) throw new Error('Google is not connected (sessions last an hour). Open Connect and tap Connect Google.');
  const res = await fetch(url, { method, signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${t.access}`, ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body == null ? undefined : raw ? body : JSON.stringify(body) });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).error?.message || msg; } catch { /* not JSON */ }
    if (res.status === 401) setSecret('google', '');
    throw new Error(`Google ${res.status}: ${msg}`);
  }
  if (res.status === 204) return {};
  return /json/.test(res.headers.get('content-type') || '') ? res.json() : res.text();
}
const q = encodeURIComponent;

/* Calendar */
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
export async function events(days = 7, back = 0) {
  if (bridged()) return bridge('calendar.list', { days, back });
  const from = new Date(Date.now() - back * 864e5), to = new Date(Date.now() + days * 864e5);
  const j = await api(`${CAL}?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=${q(from.toISOString())}&timeMax=${q(to.toISOString())}`);
  return (j.items || []).map(e => ({ id: e.id, title: e.summary || '(no title)', at: new Date(e.start.dateTime || `${e.start.date}T00:00`).getTime(), allDay: !e.start.dateTime, url: e.htmlLink,
    description: String(e.description || '').replace(/<[^>]+>/g, ' ').slice(0, 1200), location: e.location || '', link: e.hangoutLink || '',
    attendees: (e.attendees || []).filter(a => !a.resource).slice(0, 30).map(a => ({ name: a.displayName || '', email: a.email, me: !!a.self, response: a.responseStatus })) }));
}
export function addEvent({ title, at, duration = 36e5, repeat }) {
  if (bridged()) return bridge('calendar.create', { title, at, duration, repeat });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const rule = { day: 'DAILY', week: 'WEEKLY', weekday: 'WEEKLY;BYDAY=MO,TU,WE,TH,FR', month: 'MONTHLY' }[repeat];
  return api(CAL, { method: 'POST', body: { summary: title, start: { dateTime: new Date(at).toISOString(), timeZone: tz },
    end: { dateTime: new Date(at + duration).toISOString(), timeZone: tz }, ...(rule ? { recurrence: [`RRULE:FREQ=${rule}`] } : {}) } });
}

/* Drive and Docs */
const esc = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
export async function driveSearch(text = '') {
  if (bridged()) return bridge('drive.search', { text });
  const query = text ? `(name contains '${esc(text)}' or fullText contains '${esc(text)}') and trashed=false` : 'trashed=false';
  const order = text ? '' : '&orderBy=modifiedTime desc'; // Drive rejects sorting on full-text searches
  const j = await api(`https://www.googleapis.com/drive/v3/files?pageSize=10&q=${q(query)}${order}&fields=${q('files(id,name,mimeType,modifiedTime,webViewLink)')}`);
  return j.files || [];
}
export async function driveRead(id) {
  if (bridged()) return bridge('drive.read', { id });
  const meta = await api(`https://www.googleapis.com/drive/v3/files/${q(id)}?fields=id,name,mimeType,webViewLink`);
  const native = { 'application/vnd.google-apps.document': 'text/plain', 'application/vnd.google-apps.spreadsheet': 'text/csv', 'application/vnd.google-apps.presentation': 'text/plain' }[meta.mimeType];
  let text;
  if (native) text = await api(`https://www.googleapis.com/drive/v3/files/${q(id)}/export?mimeType=${q(native)}`);
  else if (/^text\/|json|csv|markdown|xml/.test(meta.mimeType)) text = await api(`https://www.googleapis.com/drive/v3/files/${q(id)}?alt=media`);
  else throw new Error(`I can't read ${meta.name} (${meta.mimeType}) as text.`);
  return { ...meta, text: typeof text === 'string' ? text : JSON.stringify(text) };
}
export function createDoc(title, text, type = 'document') {
  if (bridged()) return bridge('drive.create', { title, text, type });
  const boundary = `jarvis${Date.now()}`;
  const mime = type === 'spreadsheet' ? 'application/vnd.google-apps.spreadsheet' : 'application/vnd.google-apps.document';
  const body = [`--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify({ name: title, mimeType: mime }),
    `--${boundary}`, `Content-Type: ${type === 'spreadsheet' ? 'text/csv' : 'text/plain'}; charset=UTF-8`, '', text, `--${boundary}--`].join('\r\n');
  return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', { method: 'POST', raw: true, body, headers: { 'content-type': `multipart/related; boundary=${boundary}` } });
}

/** Upload a binary file. A .pptx can be converted to Google Slides on the way in. */
export async function uploadFile(name, mime, bytes, { convertTo } = {}) {
  if (bridged()) return bridge('drive.upload', { name, mime, b64: btoa(Array.from(bytes, c => String.fromCharCode(c)).join('')) });
  const boundary = `jarvis${Date.now()}`;
  const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, ...(convertTo ? { mimeType: convertTo } : {}) })}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`, bytes, `\r\n--${boundary}--`]);
  return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', { method: 'POST', raw: true, body, headers: { 'content-type': `multipart/related; boundary=${boundary}` } });
}

/* Sheets */
export const sheetId = s => String(s).match(/\/d\/([\w-]{20,})/)?.[1] || (/^[\w-]{30,}$/.test(s) ? s : null);
export async function findSheet(nameOrUrl) {
  const id = sheetId(nameOrUrl);
  if (id) return { id, name: nameOrUrl };
  const hit = (await driveSearch(nameOrUrl)).find(f => f.mimeType === 'application/vnd.google-apps.spreadsheet');
  if (!hit) throw new Error(`I couldn't find a Google Sheet called ${nameOrUrl}.`);
  return { id: hit.id, name: hit.name, url: hit.webViewLink };
}
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
export const readSheet = async (id, range = 'A1:Z200') => bridged() ? bridge('sheet.read', { id, range }) : (await api(`${SHEETS}/${q(id)}/values/${q(range)}`)).values || [];
// RAW keeps "=..." from a voice command or web page from becoming a live formula.
export const appendRows = (id, rows, range = 'A1') => bridged() ? bridge('sheet.append', { id, rows }) : api(`${SHEETS}/${q(id)}/values/${q(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: { values: rows } });

/* Gmail */
/** A draft inside the original thread when the bridge is in use, a fresh draft otherwise. */
export const draftReply = (m, body) => bridged() ? bridge('mail.draftReply', { id: m.id, body }) : draftMail(m.from, /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, body);
const GM = 'https://gmail.googleapis.com/gmail/v1/users/me';
const header = (m, n) => m.payload?.headers?.find(h => h.name.toLowerCase() === n)?.value || '';
export async function mail(query = 'is:unread in:inbox', max = 6) {
  if (bridged()) return bridge('mail.search', { query, max });
  const j = await api(`${GM}/messages?maxResults=${max}&q=${q(query)}`);
  return Promise.all((j.messages || []).map(async ({ id }) => {
    const m = await api(`${GM}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`);
    return { id, from: header(m, 'from').replace(/<.*>/, '').replace(/"/g, '').trim(), subject: header(m, 'subject') || '(no subject)', snippet: m.snippet };
  }));
}
const b64url = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
export async function readMail(id) {
  if (bridged()) return bridge('mail.read', { id });
  const m = await api(`${GM}/messages/${q(id)}?format=full`);
  const walk = p => p.mimeType === 'text/plain' && p.body?.data ? unb64(p.body.data) : (p.parts || []).map(walk).find(Boolean);
  return { from: header(m, 'from'), subject: header(m, 'subject'), text: (walk(m.payload) || m.snippet || '').slice(0, 6000) };
}
const wrap76 = b => b.replace(/(.{76})/g, '$1\r\n');
/** attachments: [{name, mime, b64}]. With none this is the plain text message it always was. */
export function mimeMessage(to, subject, body, attachments = [], { cc = '' } = {}) {
  const clean = s => String(s).replace(/[\r\n]+/g, ' '); // no header injection
  const subj = /^[\x20-\x7e]*$/.test(subject) ? clean(subject) : `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(clean(subject))))}?=`;
  const head = `To: ${clean(to)}\r\n${cc ? `Cc: ${clean(cc)}\r\n` : ''}Subject: ${subj}\r\nMIME-Version: 1.0\r\n`;
  if (!attachments.length) return b64url(`${head}Content-Type: text/plain; charset=UTF-8\r\n\r\n${body}`);
  const edge = `jarvis_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const text = btoa(String.fromCharCode(...new TextEncoder().encode(body)));
  const parts = [`--${edge}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(text)}`,
    ...attachments.map(a => { const name = String(a.name).replace(/[^\w .()-]/g, '_'); return `--${edge}\r\nContent-Type: ${a.mime || 'application/octet-stream'}; name="${name}"\r\nContent-Disposition: attachment; filename="${name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(a.b64)}`; })];
  return b64url(`${head}Content-Type: multipart/mixed; boundary="${edge}"\r\n\r\n${parts.join('\r\n')}\r\n--${edge}--`);
}
export const sendMail = (to, subject, body, attachments = [], opts = {}) => bridged() ? bridge('mail.send', { to, subject, body, attachments, cc: opts.cc }) : api(`${GM}/messages/send`, { method: 'POST', body: { raw: mimeMessage(to, subject, body, attachments, opts) } });
export const draftMail = (to, subject, body, attachments = [], opts = {}) => bridged() ? bridge('mail.draft', { to, subject, body, attachments, cc: opts.cc }) : api(`${GM}/drafts`, { method: 'POST', body: { message: { raw: mimeMessage(to, subject, body, attachments, opts) } } });
