// Sounds-like matching for speech. Speech recognition writes what it thinks it heard, so "Aiken" can arrive as "Aikin" or "Acting".
// These pure functions answer one question: do two words sound alike? No browser APIs.

/** Lower case letters only. */
export const letters = w => String(w ?? '').toLowerCase().replace(/[^a-z]/g, '');

/** A rough "how it sounds" key (Metaphone style): vowels after the first sound are dropped, look-alike consonants are merged. */
export function soundKey(word) {
  let s = letters(word);
  if (!s) return '';
  s = s.replace(/^(?:kn|gn|pn|wr|ps)/, m => m[1]).replace(/^wh/, 'w').replace(/^x/, 's')
    .replace(/mb$/, 'm').replace(/tch/g, 'X').replace(/ch|sh/g, 'X').replace(/dg(?=[eiy])/g, 'j')
    .replace(/ph/g, 'f').replace(/th/g, 't').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
    .replace(/gh(?![aeiou])/g, '').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/g(?=[eiy])/g, 'j').replace(/v/g, 'f').replace(/w/g, 'f');
  const first = s[0];
  // keep a leading vowel as "a" (all vowels sound close enough), drop the rest
  let rest = s.slice(1).replace(/[aeiouy]+/g, '').replace(/(?<=[^aeiouy])h/g, '');
  rest = rest.replace(/(.)\1+/g, '$1');
  const head = /[aeiou]/.test(first) ? 'a' : first;
  return (head + rest).replace(/(.)\1+/g, '$1');
}

/** Edit distance between two strings. */
export function distance(a, b) {
  a = String(a); b = String(b);
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return row[b.length];
}

/** How alike two words (or short phrases) sound, 0 to 1. 1 is the same spelling or the same sound. */
export function similarity(a, b) {
  const x = letters(a), y = letters(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const kx = soundKey(x), ky = soundKey(y);
  const raw = 1 - distance(x, y) / Math.max(x.length, y.length);
  const snd = kx === ky ? 1 : 1 - distance(kx, ky) / Math.max(kx.length, ky.length);
  // the first letter matters: people rarely mishear the opening sound
  const open = x[0] === y[0] || kx[0] === ky[0] ? 0 : .12;
  const base = kx === ky ? Math.max(.86, .5 * snd + .5 * raw) : .55 * snd + .45 * raw;
  return Math.max(0, Math.min(1, base - open));
}

/** The best of `candidates` for a heard word: { value, score } or null under `min`. */
export function closest(word, candidates, min = .8) {
  let best = null;
  for (const c of candidates) {
    const s = similarity(word, c);
    if (s >= min && (!best || s > best.score)) best = { value: c, score: s };
  }
  return best;
}
