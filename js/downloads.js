// Gives people the extension and the desktop companion straight from the app: no GitHub account needed.
import { zip, download } from './ventures.js';

async function bytes(path) {
  const res = await fetch(new URL(`../${path}`, import.meta.url), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`I couldn't fetch ${path} (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}
export async function manifest() { return (await fetch(new URL('../files.json', import.meta.url), { cache: 'no-cache' })).json(); }
async function pack(name, paths, rename = p => p) {
  const files = {};
  for (const p of paths) files[rename(p)] = await bytes(p);
  download(name, zip(files));
  return Object.keys(files).length;
}
export async function hands() {
  const all = await manifest();
  return pack('jarvis-hands.zip', all.filter(p => p.startsWith('extension/')), p => p.replace('extension/', 'jarvis-hands/'));
}
/** The whole app plus the companion, so it can run entirely from the person's own computer. */
export async function desktop() {
  return pack('jarvis-desktop.zip', await manifest(), p => `jarvis/${p}`);
}
