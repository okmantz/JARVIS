// Device-local accounts. There is no server, so this separates people and locks the app; it does not encrypt data.
const ACCTS = 'jarvis.accounts', SESSION = 'jarvis.session';
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } };

export const accounts = () => { try { return JSON.parse(get(ACCTS)) || []; } catch { return []; } };
const write = list => set(ACCTS, JSON.stringify(list));
export const sessionId = () => { const id = get(SESSION); return accounts().some(a => a.id === id) ? id : ''; };
export const me = () => accounts().find(a => a.id === sessionId()) || null;
export const dataKey = (id = sessionId()) => id ? `jarvis.v1.u.${id}` : 'jarvis.v1';

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
async function hash(text, salt) {
  if (!crypto.subtle) throw new Error('Sign-in needs a secure (https or localhost) address.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(text), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256));
}
const clean = s => String(s || '').trim();
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
function checkNames(username, email, selfId) {
  if (username.length < 2) throw new Error('Pick a username with at least 2 characters.');
  if (!validEmail(email)) throw new Error('That email address does not look right.');
  for (const a of accounts()) {
    if (a.id === selfId) continue;
    if (a.username.toLowerCase() === username.toLowerCase()) throw new Error('That username is taken on this device.');
    if (a.email === email) throw new Error('That email already has an account on this device.');
  }
}

export async function signup({ username, email, password }) {
  username = clean(username); email = clean(email).toLowerCase();
  checkNames(username, email);
  if (password.length < 6) throw new Error('Use a password with at least 6 characters.');
  const first = !accounts().length, salt = random(16), recovery = random(8).toUpperCase().match(/.{4}/g).join('-');
  const a = { id: 'u' + random(6), username, email, salt, hash: await hash(password, salt), recovery: await hash(recovery, salt), created: Date.now(), avatar: '', uses: [], onboarded: false };
  write([...accounts(), a]);
  adopt(a.id, first);
  set(SESSION, a.id);
  return { account: a, recovery };
}
/** Start using JARVIS straight away. No name, email or password until you want one. */
export function guest() {
  const existing = accounts().find(a => a.guest);
  if (existing) { set(SESSION, existing.id); return existing; }
  const a = { id: 'u' + random(6), username: 'You', email: '', guest: true, created: Date.now(), avatar: '', uses: [], onboarded: true };
  adopt(a.id, !accounts().length);
  write([...accounts(), a]); set(SESSION, a.id);
  return a;
}
/** Turns the no-password profile into a real account, keeping everything in it. */
export async function claim({ username, email, password }) {
  const a = me();
  if (!a?.guest) throw new Error('This account already has a password.');
  username = clean(username); email = clean(email).toLowerCase();
  checkNames(username, email, a.id);
  if (password.length < 6) throw new Error('Use a password with at least 6 characters.');
  const salt = random(16), recovery = random(8).toUpperCase().match(/.{4}/g).join('-');
  update({ guest: false, username, email, salt, hash: await hash(password, salt), recovery: await hash(recovery, salt) }, a.id);
  return { recovery };
}
/** Whatever was already in this browser belongs to the first account. */
function adopt(id, first) {
  if (!first) return;
  for (const [from, to] of [['jarvis.v1', dataKey(id)], ['jarvis.v1.secrets', `${dataKey(id)}.secrets`]]) {
    const v = get(from); if (v != null) { set(to, v); set(from, null); }
  }
}
const findBy = who => { const w = clean(who).toLowerCase(); return accounts().find(a => a.email === w || a.username.toLowerCase() === w); };
export async function login(who, password) {
  const a = findBy(who);
  if (!a || a.hash !== await hash(password, a.salt)) throw new Error('That username/email and password don’t match.');
  set(SESSION, a.id); return a;
}
export async function recover(who, code, password) {
  const a = findBy(who);
  if (!a || a.recovery !== await hash(clean(code).toUpperCase(), a.salt)) throw new Error('That recovery code doesn’t match.');
  if (password.length < 6) throw new Error('Use a password with at least 6 characters.');
  update({ hash: await hash(password, a.salt) }, a.id); set(SESSION, a.id);
}
export const logout = () => set(SESSION, null);
export function update(patch, id = sessionId()) { write(accounts().map(a => a.id === id ? { ...a, ...patch } : a)); }
export function rename({ username, email }) {
  username = clean(username); email = clean(email).toLowerCase();
  checkNames(username, email, sessionId()); update({ username, email });
}
export async function changePassword(current, next) {
  const a = me();
  if (!a || a.hash !== await hash(current, a.salt)) throw new Error('Your current password is wrong.');
  if (next.length < 6) throw new Error('Use a password with at least 6 characters.');
  update({ hash: await hash(next, a.salt) });
}
export function remove() {
  const id = sessionId();
  set(dataKey(id), null); set(`${dataKey(id)}.secrets`, null);
  try { indexedDB.deleteDatabase(`jarvis-ledger-${id}`); } catch { /* none */ }
  write(accounts().filter(a => a.id !== id)); logout();
}
