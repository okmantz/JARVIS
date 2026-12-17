// Chess inside JARVIS, running on the engine and board library from your CHESS-COACH app.
import { state, save } from './store.js';
import { appUrl } from './apps.js';

export const root = () => appUrl('chess');
const at = path => new URL(path, new URL(root(), location.href)).href;
export const pieceSrc = p => at(`assets/pieces/${p.color}${p.type}.svg`);
/** Eight steps from someone who has barely learned the moves to full strength. */
export const LEVELS = [
  { n: 1, name: 'Newcomer', blurb: 'Moves almost at random' },
  { n: 2, name: 'Beginner', blurb: 'Grabs free pieces, misses plans' },
  { n: 3, name: 'Casual', blurb: 'Plays sensibly, slips often', depth: 4, pick: [.4, .25, .2, .15] },
  { n: 4, name: 'Club', blurb: 'Solid, with mistakes', skill: 3, depth: 5 },
  { n: 5, name: 'Intermediate', blurb: 'Punishes loose pieces', skill: 6, depth: 8 },
  { n: 6, name: 'Advanced', blurb: 'Strong amateur', skill: 10, depth: 10 },
  { n: 7, name: 'Expert', blurb: 'Very hard to beat', skill: 15, depth: 12 },
  { n: 8, name: 'Master', blurb: 'Full strength', skill: 20, depth: 16 },
];
const WORDS = { beginner: 2, easy: 3, medium: 5, hard: 7, max: 8, hardest: 8 };
export const levelOf = v => LEVELS[Math.min(8, Math.max(1, Number(v) || WORDS[String(v || '').toLowerCase()] || 3)) - 1];
const WORTH = { p: 1, n: 3, b: 3.2, r: 5, q: 9, k: 0 };
/** A very simple player for the first levels (and if the engine can't load): takes what's free, else wanders. */
export function simpleMove(g, care = 1, random = Math.random) {
  const moves = g.moves({ verbose: true });
  if (!moves.length) return null;
  const any = moves[random() * moves.length | 0];
  if (random() > care) return any;
  const score = m => {
    g.move(m);
    let v = g.isCheckmate() ? 1000 : (m.captured ? WORTH[m.captured] : 0) + (m.promotion ? 8 : 0);
    if (v < 1000 && g.moves({ verbose: true }).some(r => r.to === m.to)) v -= WORTH[m.promotion || m.piece];
    g.undo();
    return v + (/[de][45]/.test(m.to) ? .15 : 0) + random() * .3;
  };
  return moves.map(m => [score(m), m]).sort((a, b) => b[0] - a[0])[0][1];
}
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

let lib = null, engine = null, game = null;
export async function library() {
  return lib ||= import(at('vendor/chess.js')).catch(() => { lib = null; throw new Error('I couldn’t load the chess library from your CHESS-COACH app. Check that it is published on GitHub Pages next to JARVIS.'); });
}
async function brain() {
  if (engine && !engine.failed) return engine;
  try {
    const { Engine } = await import(at('js/engine.js'));
    engine = Engine.browser(at('engine/stockfish-19-lite-single.js'));
    await engine.init();
    return engine;
  } catch (e) { engine = null; throw new Error(`The chess engine didn’t start (${e.message}).`); }
}

export const saved = () => state.settings.chess || null;
export async function current() {
  const { Chess } = await library();
  if (game) return game;
  game = new Chess();
  const s = saved();
  if (s?.pgn) { try { game.loadPgn(s.pgn); } catch { if (s.fen) game.load(s.fen); } }
  else if (s?.fen) game.load(s.fen);
  return game;
}
function persist(extra) {
  state.settings.chess = { side: 'w', level: 3, ...saved(), ...extra, pgn: game.pgn(), fen: game.fen() };
  save();
}
export async function newGame(side = 'w', level = '') {
  const { Chess } = await library();
  game = new Chess();
  persist({ side, level: levelOf(level || saved()?.level).n, puzzle: null });
  const reply = side === 'b' ? await engineMove() : null;
  return { reply };
}
export async function load(input) {
  const { Chess } = await library();
  const next = new Chess();
  const text = input.trim();
  if (/^([pnbrqk1-8]+\/){7}/i.test(text)) next.load(text); else next.loadPgn(text);
  game = next; persist({ side: next.turn() });
}

/** Turns typed or spoken moves ("Nf3", "knight to f3", "e2 e4", "castle") into a legal move. */
export async function findMove(words) {
  const g = await current(), legal = g.moves({ verbose: true });
  const raw = words.trim().replace(/[.!?]+$/, '');
  const exact = legal.find(m => m.san.replace(/[+#]/g, '') === raw.replace(/[+#]/g, '')) || legal.find(m => m.san.replace(/[+#=]/g, '').toLowerCase() === raw.replace(/[+#=]/g, '').toLowerCase());
  if (exact) return exact;
  const s = raw.toLowerCase().replace(/\bnight\b/g, 'knight').replace(/([a-h]) ([1-8])\b/g, '$1$2').replace(/\b(captures|takes)\b/g, 'to');
  if (/^castle|^o-o/.test(s)) {
    const long = /queen|long|o-o-o/.test(s);
    return legal.find(m => m.san.startsWith(long ? 'O-O-O' : 'O-O') && (long || !m.san.startsWith('O-O-O')));
  }
  const squares = s.match(/[a-h][1-8]/g) || [];
  const [first, second] = s.split(/\bto\b/);
  const kind = w => Object.keys(NAMES).find(k => (w || '').includes(NAMES[k]));
  const piece = kind(first), target = kind(second);
  const fits = legal.filter(m => (squares.length === 2 ? m.from === squares[0] && m.to === squares[1]
    : (!squares.length || m.to === squares[0]) && (!piece || m.piece === piece) && (!target || m.captured === target) && (piece || squares.length)) && (!m.promotion || m.promotion === 'q'));
  if (fits.length === 1) return fits[0];
  if (fits.length > 1) throw new Error(`Two pieces can do that. Say the start square too, like “${fits[0].from} to ${fits[0].to}”.`);
  return null;
}
export const say = m => m.san.startsWith('O-O') ? (m.san.startsWith('O-O-O') ? 'castles queenside' : 'castles kingside') : `${NAMES[m.piece]} ${m.captured ? 'takes on' : 'to'} ${m.to}`;
export function result(g) {
  if (g.isCheckmate()) return `Checkmate. ${g.turn() === 'w' ? 'Black' : 'White'} wins.`;
  if (g.isStalemate()) return 'Stalemate, a draw.';
  if (g.isDraw()) return 'The game is a draw.';
  return '';
}
export async function play(move) {
  const g = await current();
  const made = g.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
  persist();
  return made;
}
export async function engineMove() {
  const g = await current();
  // Never move for the player: two requests can arrive at once when a new game starts.
  if (g.isGameOver() || g.turn() === (saved()?.side || 'w')) return null;
  const L = levelOf(saved()?.level), fen = g.fen();
  let choice = null;
  if (L.depth) {
    try {
      const res = await (await brain()).go({ fen, depth: L.depth, multipv: L.pick ? L.pick.length : 1, options: { 'Skill Level': L.skill ?? 20 } });
      let uci = res.bestmove;
      if (L.pick && res.lines.length > 1) {
        let r = Math.random();
        const line = res.lines.find((l, i) => (r -= L.pick[i] || 0) <= 0);
        if (line?.pv?.[0]) uci = line.pv[0];
      }
      if (uci) choice = { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' };
    } catch (e) { note = `${e.message} Playing a simpler game until it loads.`; }
  }
  // The game may have been restarted or changed while we were thinking.
  if (g !== game || g.fen() !== fen || g.turn() === (saved()?.side || 'w')) return null;
  choice ||= simpleMove(g, L.n === 1 ? .25 : L.n === 2 ? .75 : 1);
  if (!choice) return null;
  const made = g.move({ from: choice.from, to: choice.to, promotion: choice.promotion || 'q' });
  persist();
  return made;
}
let note = '';
export const takeNote = () => { const n = note; note = ''; return n; };
export async function undo() {
  const g = await current();
  if (!g.undo()) return false;
  if (g.turn() !== (saved()?.side || 'w')) g.undo();
  persist(); return true;
}
const sanLine = async (fen, pv, n = 6) => {
  const { Chess } = await library(), g = new Chess(fen), out = [];
  for (const u of (pv || []).slice(0, n)) { try { out.push(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } }
  return out;
};
export const evalText = w => w.mate != null ? (w.mate === 0 ? 'checkmate' : `mate in ${Math.abs(w.mate)} for ${w.mate > 0 ? 'White' : 'Black'}`)
  : Math.abs(w.cp) < 40 ? 'about equal' : `${w.cp > 0 ? 'White' : 'Black'} is ${Math.abs(w.cp) > 300 ? 'winning' : Math.abs(w.cp) > 130 ? 'clearly better' : 'slightly better'} (${w.cp > 0 ? '+' : '−'}${(Math.abs(w.cp) / 100).toFixed(1)})`;
export async function analyze(depth = 14) {
  const g = await current(), fen = g.fen();
  if (g.isGameOver()) return { verdict: result(g), lines: [] };
  const res = await (await brain()).go({ fen, depth, multipv: 3, options: { 'Skill Level': 20 } });
  const lines = await Promise.all(res.lines.map(async l => ({ eval: evalText(l.white), moves: await sanLine(fen, l.pv) })));
  return { verdict: lines[0]?.eval || '', lines, turn: g.turn() === 'w' ? 'White' : 'Black' };
}
/** Goes back through the game and points at the costly moves. */
export async function review(progress) {
  const { Chess } = await library(), g = await current();
  const moves = g.history({ verbose: true });
  if (moves.length < 2) throw new Error('Play or paste a game first, then I can review it.');
  const eng = await brain(), score = w => w.mate != null ? (w.mate > 0 ? 10000 : -10000) : w.cp;
  const look = async fen => {
    const c = new Chess(fen);
    if (c.isCheckmate()) return { s: c.turn() === 'w' ? -10000 : 10000, best: '' };
    if (c.isGameOver()) return { s: 0, best: '' };
    const r = await eng.go({ fen, depth: 10, options: { 'Skill Level': 20 } });
    return { s: score(r.lines[0].white), best: (await sanLine(fen, [r.bestmove], 1))[0] || '' };
  };
  let before = await look(moves[0].before);
  const found = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i], after = await look(m.after);
    progress?.(Math.round((i + 1) / moves.length * 100));
    const clip = v => Math.max(-1000, Math.min(1000, v));
    const loss = (clip(before.s) - clip(after.s)) * (m.color === 'w' ? 1 : -1);
    if (loss >= 100 && m.san !== before.best) found.push({ n: `${Math.floor(i / 2) + 1}${m.color === 'w' ? '.' : '...'} ${m.san}`, kind: loss >= 250 ? 'Blunder' : 'Mistake', better: before.best, loss });
    before = after;
  }
  return { total: moves.length, found: found.sort((a, b) => b.loss - a.loss).slice(0, 8) };
}
export async function puzzle() {
  const [{ PUZZLES }, { Chess }] = await Promise.all([import(at('js/data/puzzles.js')), library()]);
  const solved = state.settings.puzzles || 0;
  const pool = PUZZLES.filter(p => p.r <= 800 + solved * 25);
  const p = pool[Math.floor(Math.random() * pool.length)];
  game = new Chess(p.f);
  persist({ side: game.turn(), puzzle: { solution: p.m, step: 0, themes: p.t, rating: p.r } });
  return { turn: game.turn() === 'w' ? 'White' : 'Black', rating: p.r };
}
/** When a puzzle is on, checks the move against its solution. Returns null otherwise. */
export async function puzzleMove(move) {
  const p = saved()?.puzzle;
  if (!p) return null;
  const want = p.solution[p.step];
  const g = await current();
  const probe = () => { try { const x = g.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' }); const mate = g.isCheckmate(); g.undo(); return x && mate; } catch { return false; } };
  if (`${move.from}${move.to}` !== want.slice(0, 4) && !probe()) return { right: false };
  await play(move);
  let step = p.step + 1, answer = null;
  if (step < p.solution.length && !g.isCheckmate()) { const r = p.solution[step]; answer = g.move({ from: r.slice(0, 2), to: r.slice(2, 4), promotion: r[4] || 'q' }); step++; }
  const done = step >= p.solution.length || g.isCheckmate();
  if (done) state.settings.puzzles = (state.settings.puzzles || 0) + 1;
  persist({ puzzle: done ? null : { ...p, step } });
  return { right: true, done, answer };
}
export async function opening(name) {
  const { OPENINGS } = await import(at('js/data/openings.js'));
  if (!name) return { list: OPENINGS.map(o => o.name) };
  const n = name.toLowerCase().replace(/['’]/g, '');
  const hit = OPENINGS.find(o => o.name.toLowerCase().replace(/['’]/g, '').includes(n)) || OPENINGS.find(o => n.split(/\s+/).some(w => w.length > 4 && o.name.toLowerCase().includes(w)));
  if (!hit) return { list: OPENINGS.map(o => o.name) };
  const main = String(hit.lines?.[0]?.moves || hit.lines?.[0] || '').replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
  return { hit, main };
}
export const coachLink = hash => `${root()}${hash || ''}`;
