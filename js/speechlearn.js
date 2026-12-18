// Learning from corrections. When a spoken command fails and you then type (or say "I said ...") what you meant, the difference is
// kept as a word fix, so the same mishearing is repaired next time. Pure text, no browser.
import { similarity } from './phonetic.js';

const STOP = new Set('a an the to of for on in at and or is it its this that these those my me i you we they he she be do does did go up down out off so as by with from if'.split(' '));
const words = s => String(s || '').toLowerCase().replace(/[’]/g, "'").match(/[a-z0-9$'-]+/g) || [];

/** Longest common subsequence of two word lists -> pairs of matching indexes. */
function align(a, b) {
  const n = a.length, m = b.length, t = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { out.push([i, j]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++; }
  return out;
}

/** What was heard vs what you meant -> [{ wrong, right }] for the stretches that sound alike. */
export function learnFrom(heard, meant) {
  const a = words(heard), b = words(meant);
  if (!a.length || !b.length || a.join(' ') === b.join(' ')) return [];
  const anchors = [[-1, -1], ...align(a, b), [a.length, b.length]], out = [];
  // Nearly the same sentence with one stretch different: that is a correction, so trust it even when the two words sound nothing alike.
  const gaps = anchors.slice(1).filter((x, k) => x[0] - anchors[k][0] > 1 || x[1] - anchors[k][1] > 1).length;
  const sure = gaps === 1 && (anchors.length - 2) / Math.max(a.length, b.length) >= .6;
  for (let k = 1; k < anchors.length; k++) {
    const H = a.slice(anchors[k - 1][0] + 1, anchors[k][0]), M = b.slice(anchors[k - 1][1] + 1, anchors[k][1]);
    if (!H.length || !M.length || H.length > 3 || M.length > 3) continue;
    const wrong = H.join(' '), right = M.join(' ');
    if (H.length === M.length && H.length > 1) {
      H.forEach((w, i) => { if (!STOP.has(w) && w.length > 2 && similarity(w, M[i]) >= .5) out.push({ wrong: w, right: M[i] }); });
      continue;
    }
    if (!sure && similarity(wrong.replace(/ /g, ''), right.replace(/ /g, '')) < .5) continue;
    if (H.length === 1 && (STOP.has(wrong) || wrong.length < 3)) continue;
    out.push({ wrong, right });
  }
  return out.filter(p => p.wrong !== p.right);
}

/** "no, I said post a c" / "I meant ..." -> what you said, or null. */
export const correctionOf = text => String(text || '').trim().replace(/[.!?]+$/, '').match(/^(?:no[, ]+|nope[, ]+|that'?s not what i said[, ]+|wrong[, ]+)?(?:i said|i meant|i was saying|what i said was|what i meant was|i asked for|it should (?:be|say)|it'?s)\s+(.+)$/i)?.[1] || null;

/** Adds the pairs to a fixes table, capped, newest last. Returns the pairs that were new. */
export function remember(fixes, pairs, cap = 300) {
  const fresh = [];
  for (const { wrong, right } of pairs) {
    if (fixes[wrong] === right) continue;
    delete fixes[wrong]; fixes[wrong] = right; fresh.push({ wrong, right });
  }
  const keys = Object.keys(fixes);
  for (const k of keys.slice(0, Math.max(0, keys.length - cap))) delete fixes[k];
  return fresh;
}
