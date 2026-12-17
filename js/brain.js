// What Jarvis knows without AI: built-in knowledge packs plus everything you teach it, searched on the device.
import { state, save, uid } from './store.js';

// file name -> [label, topic]. Every file is data/knowledge/<name>.txt.
const TOPIC_PACKS = {
  life: ['Everyday life', ['life', 'life2', 'everyday2', 'everyday3']],
  cooking: ['Food and cooking', ['cooking', 'cooking2', 'food3']],
  home: ['Home', ['home', 'home2']],
  health: ['Health', ['health', 'health2', 'health3']],
  car: ['Car', ['car', 'car2']],
  money: ['Money', ['money', 'money2', 'money3']],
  work: ['Work and study', ['work', 'work2', 'work3']],
  tech: ['Technology', ['tech', 'tech2', 'tech3']],
  business: ['Business', ['business', 'business2', 'business3']],
  trading: ['Trading', ['trading', 'trading2', 'trading3']],
  freight: ['Freight', ['freight', 'freight2', 'freightsignal']],
  reasoning: ['Reasoning', ['reasoning', 'reasoning2', 'judgment']],
  world: ['World', ['world', 'world2', 'world3', 'civics']],
  science: ['Science', ['science', 'science2']],
  culture: ['Culture', ['culture', 'culture2']],
  spain: ['Spain', ['spain']],
  jarvis: ['Using Jarvis', ['jarvis']],
};
export const TOPICS = Object.fromEntries(Object.entries(TOPIC_PACKS).map(([k, v]) => [k, v[0]]));
export const PACKS = Object.fromEntries(Object.values(TOPIC_PACKS).flatMap(([label, files]) => files.map(f => [f, label])));
export const topicOf = pack => Object.keys(TOPIC_PACKS).find(t => TOPIC_PACKS[t][1].includes(pack)) || pack;

export function parsePack(text, pack) {
  return text.split(/^## /m).slice(1).map((block, i) => {
    const [head, ...body] = block.split('\n');
    const [title, keys = '', url = ''] = head.split('|').map(s => s.trim());
    return { id: `${pack}-${i}`, pack, title, keys, text: body.join(' ').replace(/\s+/g, ' ').trim(), ...(url && { url }) };
  });
}
let builtin = [], loading, index = null;
export function load() {
  return (loading ||= Promise.all(Object.keys(PACKS).map(p => fetch(new URL(`../data/knowledge/${p}.txt`, import.meta.url)).then(r => r.ok ? r.text() : '').then(t => parsePack(t, p)).catch(() => [])))
    .then(all => { builtin = all.flat(); index = null; if (!builtin.length) loading = null; return builtin; }));
}
export const useEntries = list => { builtin = list; index = null; loading = Promise.resolve(list); };
export const entries = () => builtin;

const STOP = new Set(('a an and are as at be been but by can could do does did for from has have had how i if in into is it its me my of on or our should so that the their them then there these they this to was we were what when where which who why will with would you your about tell give know need want much many some any get got make '
  + 'am being than too very just also please best good better way ways help tips tip something anything someone explain mean means work works thing things really like not no yes im ive dont cant put putting treat').split(' '));
const stem = w => w.length > 4 ? w.replace(/(?:ing|ies|es|ed|s|e)$/, m => m === 'ies' ? 'y' : '').replace(/([b-df-hj-np-rtv-z])\1$/, '$1') : w.length > 3 ? w.replace(/s$/, '') : w;
export const tokens = s => (String(s).toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) || []).filter(w => w.length > 1 && !STOP.has(w))
  .map(stem);

// Words that mean the same thing to someone asking. A match through one of these counts a little less.
const SYNONYMS = [
  'car vehicle auto', 'fix repair', 'unclog clogged clog blocked', 'job career employment', 'salary pay wage income', 'doctor physician', 'house home', 'kid child children', 'phone smartphone mobile',
  'computer pc laptop', 'wifi internet network router', 'tired fatigue exhausted', 'sleep insomnia', 'headache migraine', 'save saving savings', 'loan debt borrow', 'mortgage homeloan', 'resume cv', 'email mail',
  'cook cooking recipe', 'clean cleaning wash', 'stain spot', 'start starting launch begin', 'company business startup', 'customer client', 'price pricing cost', 'boss manager supervisor',
  'exercise workout training', 'diet nutrition', 'stress anxiety overwhelm', 'fight argument conflict', 'quit resign', 'rent lease', 'leak leaking drip', 'smell odor odour', 'tire tyre', 'truck carrier trucking', 'move moving relocate', 'study studying learn',
].map(g => g.split(' ').map(stem));
const SAME = new Map();
for (const g of SYNONYMS) for (const w of g) SAME.set(w, [...(SAME.get(w) || []), ...g.filter(x => x !== w)]);

function buildIndex(list) {
  const post = new Map(), heads = [], lens = [], titles = [];
  let total = 0;
  list.forEach((e, i) => {
    const head = tokens(`${e.title} ${e.keys}`), all = [...head, ...head, ...head, ...tokens(e.text)];
    const freq = new Map(); for (const w of all) freq.set(w, (freq.get(w) || 0) + 1);
    for (const [w, f] of freq) { let l = post.get(w); if (!l) post.set(w, l = []); l.push(i, f); }
    heads[i] = new Set(head); titles[i] = new Set(tokens(e.title)); lens[i] = all.length; total += all.length;
  });
  return { list, post, heads, titles, lens, avg: total / (list.length || 1) };
}
const builtinIndex = () => (index ||= buildIndex(builtin));

/** Long documents are cut into passages so the right paragraph can be found. */
export function passages(text, size = 600) {
  const out = []; let cur = '';
  for (const part of String(text).split(/\n{2,}|(?<=[.!?])\s+(?=[A-Z0-9])/)) {
    if (cur && cur.length + part.length > size) { out.push(cur.trim()); cur = ''; }
    cur += `${part} `;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const own = () => [
  ...state.sources.flatMap(s => passages(s.text).map((text, i) => ({ id: `${s.id}-${i}`, source: s.id, pack: 'mine', title: s.title, keys: s.tags || '', text, url: s.url }))),
  ...state.docs.flatMap(d => passages(d.body || '').slice(0, 30).map((text, i) => ({ id: `${d.id}-${i}`, pack: 'docs', title: d.title, keys: '', text }))),
  ...state.notes.map(n => ({ id: n.id, pack: 'notes', title: 'Your note', keys: '', text: n.text || '' })),
];

/** One wrong, missing, extra or swapped letter is forgiven. */
function correct(word, post) {
  if (word.length < 4 || /\d/.test(word) || post.has(word)) return word;
  const abc = 'abcdefghijklmnopqrstuvwxyz';
  let best = word, seen = 0;
  const tryWord = w => { const n = (post.get(w)?.length || 0); if (n > seen) { seen = n; best = w; } };
  for (let i = 0; i <= word.length; i++) {
    const a = word.slice(0, i), b = word.slice(i);
    if (b) tryWord(a + b.slice(1));
    if (b.length > 1) tryWord(a + b[1] + b[0] + b.slice(2));
    for (const c of abc) { tryWord(a + c + b); if (b) tryWord(a + c + b.slice(1)); }
  }
  return seen >= 4 ? best : word; // only snap to a word the library really uses
}

function rank(terms, ix, boost = 1) {
  const n = ix.list.length, found = new Map();
  const idfs = terms.map(t => {
    const variants = [[t, 1], ...(SAME.get(t) || []).map(s => [s, .7])];
    let df = 0; for (const [v] of variants) df = Math.max(df, (ix.post.get(v)?.length || 0) / 2);
    const idf = Math.log(1 + (n - df + .5) / (df + .5));
    const best = new Map(); // doc -> strongest way this word matched it
    for (const [v, w] of variants) {
      const l = ix.post.get(v); if (!l) continue;
      for (let i = 0; i < l.length; i += 2) {
        const d = l[i], f = l[i + 1];
        const s = w * idf * (f * 2.2) / (f + 1.2 * (.25 + .75 * ix.lens[d] / ix.avg));
        const prev = best.get(d);
        if (!prev || s > prev.s) best.set(d, { s, w, head: ix.heads[d].has(v), title: ix.titles[d].has(v) });
      }
    }
    for (const [d, m] of best) {
      let r = found.get(d);
      if (!r) found.set(d, r = { d, score: 0, hit: 0, got: 0, inHead: 0, inTitle: 0 });
      r.score += m.s; r.hit++; r.got += idf * m.w; if (m.head) r.inHead++; if (m.title) r.inTitle++;
    }
    return idf;
  });
  const want = idfs.reduce((a, b) => a + b, 0) || 1;
  return [...found.values()].map(r => {
    const e = ix.list[r.d], titleShare = r.inTitle / Math.max(1, ix.titles[r.d].size);
    return { ...e, score: r.score * boost * (1 + titleShare * .6) * (e.pack === 'mine' ? 1.25 : 1), coverage: r.hit / terms.length, weight: r.got / want, inHead: r.inHead, inTitle: r.inTitle, titleShare, terms: terms.length };
  });
}

/** BM25 ranking over an index. Returns the best passages with how much of the question each one covers. */
export function search(query, limit = 5, pool = null) {
  const ix = pool ? buildIndex(pool) : builtinIndex();
  const raw = [...new Set(tokens(query))];
  const terms = pool ? raw : [...new Set(raw.map(w => correct(w, ix.post)))];
  if (!terms.length) return [];
  let hits = rank(terms, ix);
  if (!pool) { const mine = own(); if (mine.length) hits = hits.concat(rank(terms, buildIndex(mine))); }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
// Big look-up tables (cities, airports, holidays...) live in data/reference/ and are only fetched
// when a question needs them, so the app stays quick on a phone. name -> [label, when to look, when it beats the notes].
// Words that point a question at the terminal commands table: shells, systems and the commands themselves.
const CLI = new RegExp(`\\b(?:${'command commands terminal shell bash zsh linux unix macos powershell cmd cli ansible apt awk aws base64 brew cargo chmod chown clang cmake composer cp crontab curl deno diskutil dmesg dnf docker dpkg emacs exiftool fdisk ffmpeg ffprobe firebase flatpak fmt fsck ftp gcc gcloud gdb git gpg gradle grep gzip heroku hostname htop ifconfig iptables java javac journalctl kubectl ls lsof minikube mkdir mkfs mongosh mpv mv mvn mysql nano ncat netlify netstat nmap nohup npm npx nslookup openssl pacman pandoc parted pbcopy pdftotext perl php pip pip3 pipx pnpm podman poweroff printenv psql python3 rm rmdir rpm rsync ruby rustc rustup scp sed sftp shuf snap sqlite3 ssh sudo systemctl tar tcpdump telnet terraform tmux traceroute ufw umask umount unalias uname uniq unzip valgrind vercel vim vlc wget whereis whoami whois xargs yarn yum zip zypper'.split(' ').join('|')})\\b`);
export const REFERENCE = {
  cities: ['World cities', /\b(?:population|how many people|where is|city|cities|time ?zone|coordinates|latitude|longitude)\b/, /\b(?:population|how many people|coordinates|latitude|longitude)\b/],
  regions: ['States and provinces', /\b(?:province|region|state of|county|prefecture|where is|which country|iso 3166)\b/],
  territories: ['US territories', /\b(?:puerto rico|guam|american samoa|virgin islands|mariana|district of columbia|washington dc|territor(?:y|ies))\b/],
  countries: ['Country codes', /\b(?:country|countries|calling code|dialing code|dial code|borders?|iso code|alpha.?[23]|domain)\b/],
  codes: ['Phone and web codes', /(?:\+\d{1,4}\b|\b(?:calling|dialing|dial|phone|country) code|\b(?:domain|tld)\b|\.[a-z]{2}\b)/],
  airports: ['Airports', /\b(?:airports?|iata|icao|fly into|flights? (?:to|into))\b/, /\b(?:airport code|iata|icao|which airport)\b/],
  currencies: ['Currencies', /\b(?:currenc(?:y|ies)|money (?:in|of|used)|iso 4217)\b/],
  timezones: ['Time zones', /\b(?:time ?zones?|utc|gmt|offset|what time is it in|daylight saving)\b/],
  holidays: ['Public holidays', /\b(?:holidays?|day off|days off|bank holiday|when is)\b/, /^(?:when (?:is|does|was)|what (?:date|day) is)\b|\bholidays in\b/],
  elements: ['Chemical elements', /\b(?:elements?|atomic|periodic|melting point|boiling point|electron configuration|density of)\b/],
  constants: ['Physical constants', /\b(?:constant|planck|avogadro|boltzmann|gravitational|rydberg|permittivity|permeability|mass of (?:an? |the )?(?:electron|proton|neutron))\b/],
  http: ['HTTP status codes', /\b(?:http|status code|[1-5]\d\d (?:error|status|code))\b/],
  python: ['Python reference', /\bpython\b/],
  music: ['Music theory', /\b(?:scales?|chords?|key of|key signature|relative (?:major|minor)|sharps?|flats?|arpeggio)\b/],
  stocks: ['S&P 500 companies', /\b(?:stocks?|ticker|shares?|s&p|sp500|cik|sector|publicly traded)\b/],
  languages: ['Languages', /\b(?:languages?|iso 639|language code)\b/],
  emoji: ['Emoji', /\b(?:emoji|emojis|emoticon|smiley)\b/],
  commands: ['Terminal commands', CLI, /\b(?:command|terminal|in (?:bash|zsh|the shell|powershell|cmd))\b/],
  apis: ['Free APIs', /\b(?:apis?|endpoints?|sdk)\b/, /\bapis? (?:for|to|that|with)\b|\bfree apis?\b/],
  pypackages: ['Python packages', /\b(?:python|pip|pypi|library|module)\b/, /\bpip install\b|\bpypi\b|\bpython (?:package|library)\b/],
  cocktails: ['Cocktails', /\b(?:cocktails?|drinks?|mixed drink|bartend\w*|recipe|how (?:do (?:i|you) |to )make)\b/, /\bcocktails?\b/],
  explainers: ['Explainers', /^(?:how|what|why|who|when|where|which|explain|describe|tell me about|history of)\b|\?$/],
};
const refs = new Map(); // name -> Promise<{list, ix}>
const refLoad = name => refs.get(name) || (refs.set(name, fetch(new URL(`../data/reference/${name}.txt`, import.meta.url)).then(r => r.ok ? r.text() : '')
  .then(t => { const list = parsePack(t, name); return { list, ix: buildIndex(list) }; }).catch(() => { refs.delete(name); return { list: [], ix: buildIndex([]) }; })), refs.get(name));
/** For tests and the downloads screen: put a reference table in place without fetching it. */
export const useReference = (name, list) => refs.set(name, Promise.resolve({ list, ix: buildIndex(list) }));
export const referenceFor = question => Object.keys(REFERENCE).filter(n => REFERENCE[n][1].test(String(question).toLowerCase()));
/** Searches only the reference tables a question points at. */
export async function lookupReference(question, limit = 4) {
  const names = referenceFor(question);
  if (!names.length) return [];
  const terms = [...new Set(tokens(question))];
  if (!terms.length) return [];
  const all = await Promise.all(names.map(refLoad));
  return all.flatMap(({ ix }) => rank(terms, ix)).sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Only answers when the match is convincing; a confident wrong answer is worse than none. */
export function confident(hit) {
  if (!hit) return false;
  const mine = hit.pack === 'mine' || hit.pack === 'notes' || hit.pack === 'docs';
  if (hit.terms === 1) return hit.inHead === 1 && hit.coverage === 1 && (mine || hit.titleShare >= .3);
  if (mine) return hit.coverage >= .5 && (hit.inHead >= 2 || hit.coverage >= .75);
  if (hit.terms === 2) return hit.coverage === 1 && hit.inHead >= 2;
  return hit.weight >= .66 && hit.inHead >= 2 && hit.coverage >= .6;
}
/** The best passages for a question, for a language model to work from. */
export async function context(question, limit = 4) {
  await load();
  const good = h => h.weight >= .4 || h.coverage >= .6;
  const notes = search(question, limit).filter(good), extra = (await lookupReference(question, 2).catch(() => [])).filter(good);
  return [...notes, ...extra].sort((a, b) => b.score - a.score).slice(0, limit);
}
export async function answer(question) {
  await load();
  let hits = search(question, 6), hit = hits[0];
  const q = String(question).toLowerCase(), first = referenceFor(q).some(n => REFERENCE[n][2]?.test(q));
  if (first || !confident(hit)) {
    const ref = await lookupReference(question, 6).catch(() => []);
    // A table row stands alone; its neighbours in the table are rarely related, so none are offered.
    if (confident(ref[0])) { hits = [ref[0]]; hit = ref[0]; } else if (!confident(hit)) return null;
  }
  const related = hits.slice(1).filter(h => h.title !== hit.title && h.score > hit.score * .45 && h.coverage >= .5).slice(0, 2).map(h => h.title);
  return { say: hit.text.length > 900 ? `${hit.text.slice(0, 900).replace(/\s\S*$/, '')}…` : hit.text, title: hit.title, pack: hit.pack, url: hit.url, id: hit.id, related };
}

export function addSource({ title, text, url = '', tags = '' }) {
  const clean = String(text || '').trim();
  if (!clean) throw new Error('There was nothing to learn in that.');
  const s = { id: uid(), created: Date.now(), title: String(title || clean.split(/[.\n]/)[0]).slice(0, 90), text: clean.slice(0, 60000), url, tags };
  state.sources = [s, ...state.sources.filter(x => !url || x.url !== url)].slice(0, 200);
  save();
  return s;
}
export const removeSource = id => { state.sources = state.sources.filter(s => s.id !== id); save(); };

/** Changes whenever something is learned or forgotten, so the map knows to redraw itself. */
export const stamp = () => [builtin.length, ...['sources', 'docs', 'memory', 'notes', 'contacts', 'ventures', 'research'].map(k => `${state[k].length}:${state[k][0]?.id || ''}:${state[k].at(-1)?.id || ''}`)].join('|');

let graphCache = null;
/** Each fact's closest relatives, found through the rare words they share. */
function neighbours() {
  const ix = builtinIndex();
  if (graphCache?.ix === ix) return graphCache.links;
  const links = [], seen = new Set(), n = ix.list.length;
  for (let d = 0; d < n; d++) {
    const near = new Map();
    for (const w of ix.heads[d]) {
      const l = ix.post.get(w), df = l.length / 2;
      if (df > 160 || df < 2) continue;
      const idf = Math.log(n / df);
      for (let i = 0; i < l.length; i += 2) if (l[i] !== d && ix.heads[l[i]].has(w)) near.set(l[i], (near.get(l[i]) || 0) + idf);
    }
    [...near].filter(x => x[1] > 6).sort((a, b) => b[1] - a[1]).slice(0, 3).forEach(([o]) => {
      const key = d < o ? d * n + o : o * n + d;
      if (!seen.has(key)) { seen.add(key); links.push([ix.list[d].id, ix.list[o].id]); }
    });
  }
  graphCache = { ix, links };
  return links;
}

/** Everything Jarvis knows, as a web: topics in the middle of their own facts. */
export function graph() {
  const nodes = [{ id: 'core', label: 'Jarvis', group: 'core', size: 26 }], links = [], hubs = new Set();
  const hub = (id, label, group) => { if (!hubs.has(id)) { hubs.add(id); nodes.push({ id, label, group, size: 14, hub: true }); links.push(['core', id]); } return id; };
  const leaf = (h, id, label, group, text, mine) => { nodes.push({ id, label, group, text, size: mine ? 6.5 : 4, mine }); links.push([h, id]); };
  for (const e of builtin) { const t = topicOf(e.pack); leaf(hub(`p-${t}`, TOPICS[t] || t, t), e.id, e.title, t, e.text); }
  for (const s of state.sources) leaf(hub('h-mine', 'Your sources', 'mine'), s.id, s.title, 'mine', s.text.slice(0, 900), true);
  for (const d of state.docs.slice(0, 80)) leaf(hub('h-docs', 'Documents', 'docs'), d.id, d.title, 'docs', (d.body || '').slice(0, 900), true);
  for (const m of state.memory.slice(-300)) leaf(hub('h-memory', 'Memory', 'memory'), m.id, String(m.text).slice(0, 50), 'memory', m.text, true);
  for (const m of state.notes.slice(0, 100)) leaf(hub('h-notes', 'Notes', 'memory'), m.id, String(m.text).slice(0, 50), 'memory', m.text, true);
  for (const c of state.contacts.slice(0, 100)) leaf(hub('h-people', 'People', 'people'), c.id, c.name, 'people', [c.name, c.phone, c.email].filter(Boolean).join(' · '), true);
  for (const v of state.ventures.slice(0, 30)) leaf(hub('h-biz', 'Businesses', 'biz'), v.id, v.name, 'biz', v.tagline, true);
  for (const r of state.research.slice(0, 80)) leaf(hub('h-research', 'Research', 'research'), r.id, r.topic, 'research', (r.summary || '').slice(0, 900), true);
  links.push(...neighbours());
  // What you added is tied to the closest built-in facts, so new learning joins the web.
  if (builtin.length) {
    for (const n of nodes.filter(x => x.mine && x.group !== 'people').slice(0, 150)) {
      for (const h of rank([...new Set(tokens(`${n.label} ${String(n.text).slice(0, 200)}`))].slice(0, 14), builtinIndex()).sort((a, b) => b.score - a.score).slice(0, 3)) if (h.coverage > .15) links.push([n.id, h.id]);
    }
  }
  return { nodes, links };
}
