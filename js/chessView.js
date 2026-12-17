// The chess board. It is built once and then only changes what moved, so pieces slide instead of flashing.
import { h } from './util.js';
import { state, save } from './store.js';
import * as chess from './chessgame.js';
import { speak } from './voice.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FILES = 'abcdefgh';
let ui = null, api = null;

export function chessView(env) {
  api = env;
  ui ||= build();
  ui.sync();
  return h('div', { class: 'page wide-page' }, h('h1', {}, 'Chess'), ui.el);
}

function build() {
  let game = null, selected = '', targets = [], busy = false, run = 0, drag = null, shownSide = '', restartArmed = 0;
  const pieces = new Map(); // square -> {el, code}
  const squares = new Map();
  const grid = h('div', { class: 'cb-grid' }), layer = h('div', { class: 'cb-pieces', 'aria-hidden': 'true' });
  const overlay = h('div', { class: 'cb-over', hidden: true });
  const board = h('div', { class: 'chessboard' }, grid, layer, overlay);
  const status = h('p', { class: 'chess-status', role: 'status' }, 'Setting up the board…');
  const moves = h('ol', { class: 'movelist' });
  const side = () => chess.saved()?.side || 'w';
  const xy = sq => { const f = FILES.indexOf(sq[0]), r = +sq[1] - 1; return side() === 'b' ? [7 - f, r] : [f, 7 - r]; };
  const place = (el, sq) => { const [x, y] = xy(sq); el.style.transform = `translate(${x * 100}%,${y * 100}%)`; };
  const squareAt = e => {
    const b = board.getBoundingClientRect(), x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8);
    if (x < 0 || y < 0 || x > 7 || y > 7) return '';
    return side() === 'b' ? `${FILES[7 - x]}${y + 1}` : `${FILES[x]}${8 - y}`;
  };

  function orient() {
    if (shownSide === side()) return;
    shownSide = side(); squares.clear();
    const list = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const sq = side() === 'b' ? `${FILES[7 - x]}${y + 1}` : `${FILES[x]}${8 - y}`;
      const el = h('button', { class: `sq ${(x + y) % 2 ? 'dark' : 'light'}`, 'data-sq': sq, onclick: e => { if (e.detail === 0) choose(sq); } },
        y === 7 ? h('i', { class: 'file' }, sq[0]) : null, x === 0 ? h('i', { class: 'rank' }, sq[1]) : null);
      squares.set(sq, el); list.push(el);
    }
    grid.replaceChildren(...list);
    for (const [sq, p] of pieces) place(p.el, sq);
  }

  /** Moves existing piece images to their new squares; only captured and promoted pieces come and go. */
  function arrange() {
    const want = new Map();
    for (const row of game.board()) for (const p of row) if (p) want.set(p.square, p.color + p.type);
    const spare = [];
    for (const [sq, p] of [...pieces]) if (want.get(sq) !== p.code) { spare.push({ ...p, sq }); pieces.delete(sq); }
    for (const [sq, code] of want) {
      if (pieces.has(sq)) continue;
      const i = spare.findIndex(s => s.code === code);
      const el = i >= 0 ? spare.splice(i, 1)[0].el : h('img', { class: 'cb-piece', alt: '', draggable: 'false', src: chess.pieceSrc({ color: code[0], type: code[1] }) });
      place(el, sq); if (!el.isConnected || el.parentNode !== layer) layer.append(el);
      pieces.set(sq, { el, code });
    }
    for (const s of spare) { s.el.classList.add('gone'); setTimeout(() => s.el.remove(), 220); }
  }

  function paint() {
    const last = game.history({ verbose: true }).at(-1), check = game.inCheck() ? game.turn() : '';
    for (const [sq, el] of squares) {
      const p = game.get(sq);
      el.classList.toggle('picked', sq === selected);
      el.classList.toggle('target', targets.includes(sq));
      el.classList.toggle('takes', targets.includes(sq) && !!p);
      el.classList.toggle('last', !!last && (sq === last.from || sq === last.to));
      el.classList.toggle('check', !!check && p?.type === 'k' && p.color === check);
      el.setAttribute('aria-label', `${sq}${p ? ` ${p.color === 'w' ? 'white' : 'black'} ${{ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[p.type]}` : ''}`);
    }
    const history = game.history();
    const rows = [];
    for (let i = 0; i < history.length; i += 2) rows.push(h('li', {}, h('span', {}, history[i]), h('span', {}, history[i + 1] || '')));
    moves.replaceChildren(...rows); moves.scrollTop = moves.scrollHeight;
    const L = chess.levelOf(chess.saved()?.level);
    for (const b of levels.children) b.setAttribute('aria-pressed', String(+b.textContent === L.n));
    levelName.textContent = `Level ${L.n}: ${L.name}. ${L.blurb}.`;
    colour.textContent = side() === 'w' ? 'Play as Black' : 'Play as White';
    const over = game.isGameOver();
    overlay.hidden = !over || !!chess.saved()?.puzzle;
    if (!overlay.hidden) {
      const won = game.isCheckmate() && game.turn() !== side();
      overlay.replaceChildren(h('strong', {}, game.isCheckmate() ? (won ? 'You win!' : 'Checkmate') : 'Draw'), h('span', {}, chess.result(game)),
        h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: () => restart() }, 'Play again'), won && L.n < 8 ? h('button', { onclick: () => restart(side(), L.n + 1) }, `Try level ${L.n + 1}`) : null));
    }
  }

  const turnLine = () => {
    if (game.isGameOver()) return chess.result(game);
    if (chess.saved()?.puzzle) return `Puzzle: ${game.turn() === 'w' ? 'White' : 'Black'} to move. Find the best one.`;
    return game.turn() === side() ? `Your move${game.inCheck() ? ', you are in check' : ''}.` : 'Thinking…';
  };
  const tell = text => { status.textContent = text; };

  async function sync(message) {
    let g;
    try { g = await chess.current(); } catch (e) { return tell(e.message); }
    if (g !== game) { game = g; selected = ''; targets = []; }
    orient(); arrange(); paint();
    if (message) tell(message); else if (!busy) tell(turnLine());
    // Reload, or a position where it is the computer's turn: get on with it.
    if (!busy && !chess.saved()?.puzzle && !game.isGameOver() && game.turn() !== side()) reply();
  }

  async function reply() {
    const mine = ++run;
    busy = true; tell('Thinking…');
    const started = Date.now();
    let made = null, problem = '';
    try {
      await new Promise(r => setTimeout(r, 260)); // let your piece land first
      if (mine !== run) return;
      made = await chess.engineMove();
    } catch (e) { problem = e.message; }
    await new Promise(r => setTimeout(r, Math.max(0, 450 - (Date.now() - started))));
    if (mine !== run) return;
    busy = false;
    const note = problem || chess.takeNote();
    await sync(note || (made ? `${turnLine()} I played ${chess.say(made)}.` : turnLine()));
  }

  async function promotion(color) {
    return new Promise(done => {
      overlay.hidden = false;
      overlay.replaceChildren(h('strong', {}, 'Promote to'), h('div', { class: 'bar' }, ['q', 'r', 'b', 'n'].map(t =>
        h('button', { class: 'promo', 'aria-label': { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[t], onclick: () => { overlay.hidden = true; done(t); } }, h('img', { alt: '', src: chess.pieceSrc({ color, type: t }) })))));
    });
  }

  async function move(from, to) {
    const legal = game.moves({ square: from, verbose: true }).filter(m => m.to === to);
    selected = ''; targets = [];
    if (!legal.length) return paint();
    const chosen = { from, to, promotion: legal[0].promotion ? await promotion(game.turn()) : undefined };
    if (chess.saved()?.puzzle) {
      const r = await chess.puzzleMove(chosen);
      return sync(!r?.right ? 'Not that one. Try again.' : r.done ? 'Solved! Tap Puzzle for another.' : 'Right. Keep going.');
    }
    await chess.play(chosen);
    await sync();
  }

  function choose(sq) {
    if (busy || !game || game.isGameOver() || (!chess.saved()?.puzzle && game.turn() !== side())) return;
    if (selected && targets.includes(sq)) return void move(selected, sq);
    const p = game.get(sq);
    selected = p && p.color === game.turn() && sq !== selected ? sq : '';
    targets = selected ? game.moves({ square: sq, verbose: true }).map(m => m.to) : [];
    paint();
  }

  board.addEventListener('pointerdown', e => {
    if (!overlay.hidden || e.button > 0) return;
    const sq = squareAt(e); if (!sq) return;
    e.preventDefault();
    const was = selected;
    if (was && targets.includes(sq)) return choose(sq);
    selected = ''; choose(sq);
    if (selected !== sq) return;
    drag = { sq, el: pieces.get(sq)?.el, x: e.clientX, y: e.clientY, moved: false, again: was === sq };
    board.setPointerCapture(e.pointerId);
  });
  board.addEventListener('pointermove', e => {
    if (!drag?.el) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.moved = true;
    const b = board.getBoundingClientRect(), size = b.width / 8;
    drag.el.classList.add('held');
    drag.el.style.transform = `translate(${e.clientX - b.left - size / 2}px,${e.clientY - b.top - size * .75}px)`;
  });
  const drop = e => {
    const d = drag; drag = null;
    if (!d?.el) return;
    d.el.classList.remove('held');
    const to = e.type === 'pointerup' ? squareAt(e) : '';
    if (d.moved && to && targets.includes(to)) { d.el.style.transition = 'none'; place(d.el, d.sq); requestAnimationFrame(() => { d.el.style.transition = ''; }); return void move(d.sq, to); }
    place(d.el, d.sq);
    if (!d.moved && d.again) { selected = ''; targets = []; paint(); }
  };
  board.addEventListener('pointerup', drop); board.addEventListener('pointercancel', drop);

  async function restart(as = side(), level = chess.saved()?.level) {
    run++; busy = false; selected = ''; targets = []; overlay.hidden = true;
    try { await chess.newGame(as === 'b' ? 'b' : 'w', level).catch(e => { throw e; }); } catch (e) { return tell(e.message); }
    await sync();
  }

  const action = (label, working, fn) => h('button', { class: 'small', onclick: async () => {
    if (busy) return tell('One moment, I’m still thinking.');
    const mine = ++run; busy = true; selected = ''; targets = []; tell(working);
    let said = '';
    try { said = await fn(); } catch (e) { said = e.message; }
    if (mine !== run) return;
    busy = false; await sync(said);
  } }, label);

  const restartButton = h('button', { class: 'primary', onclick: () => {
    // One accidental tap shouldn't throw away a long game.
    if (game && !game.isGameOver() && game.history().length > 10 && Date.now() - restartArmed > 3000) {
      restartArmed = Date.now(); restartButton.textContent = 'Tap again to restart'; setTimeout(() => { restartButton.textContent = 'Restart game'; }, 3000); return;
    }
    restartArmed = 0; restartButton.textContent = 'Restart game'; restart();
  } }, 'Restart game');
  const colour = h('button', { onclick: () => restart(side() === 'w' ? 'b' : 'w') }, 'Play as Black');
  const levels = h('div', { class: 'levels', role: 'group', 'aria-label': 'Computer strength' }, chess.LEVELS.map(L =>
    h('button', { class: 'small', title: `${L.name}: ${L.blurb}`, onclick: () => { state.settings.chess = { side: 'w', fen: START, pgn: '', ...chess.saved(), level: L.n }; save(true); if (game) paint(); } }, String(L.n))));
  const levelName = h('p', { class: 'muted' });

  const paste = () => {
    const box = h('textarea', { rows: 6, placeholder: 'Paste a FEN position or a PGN game', 'aria-label': 'FEN or PGN' });
    const d = api.sheet('Analyze a position or game', box, h('button', { class: 'primary', onclick: () => { d.close(); api.command(`analyze this pgn: ${box.value}`); } }, 'Analyze'));
  };

  const el = h('div', { class: 'chess-wrap' }, board,
    h('div', { class: 'chess-side' }, status,
      h('div', { class: 'bar' }, restartButton,
        action('Undo', 'Taking it back…', async () => await chess.undo() ? '' : 'Nothing to take back.'),
        action('Hint', 'Looking…', async () => {
          const p = chess.saved()?.puzzle;
          const from = p ? p.solution[p.step] : null;
          if (from) { selected = from.slice(0, 2); targets = [from.slice(2, 4)]; return 'Try the highlighted piece.'; }
          const a = await chess.analyze(13);
          if (!a.lines[0]) return a.verdict;
          const best = game.moves({ verbose: true }).find(m => m.san === a.lines[0].moves[0]);
          if (best) { selected = best.from; targets = [best.to]; }
          return `Try ${a.lines[0].moves[0]}. ${a.verdict}.`;
        }), colour),
      h('h3', {}, 'Opponent'), levels, levelName,
      moves,
      h('div', { class: 'bar' },
        action('Analyze', 'Analyzing…', async () => { const a = await chess.analyze(); return `${a.verdict}. ${a.lines.map(l => `${l.moves.join(' ')} (${l.eval})`).join(' | ')}`; }),
        action('Review game', 'Reviewing…', async () => { const r = await chess.review(p => tell(`Reviewing ${p}%`)); return r.found.length ? r.found.map(f => `${f.n}: ${f.kind}, better was ${f.better}`).join(' · ') : 'No big mistakes. Well played.'; }),
        action('Puzzle', 'Finding a puzzle…', async () => { const p = await chess.puzzle(); speak(`${p.turn} to move.`); return ''; }),
        h('button', { class: 'small', onclick: paste }, 'Paste a game'),
        h('button', { class: 'small', onclick: () => api.command('chess openings') }, 'Openings'),
        h('a', { class: 'btn small', href: chess.coachLink(), target: '_blank', rel: 'noopener noreferrer' }, 'CHESS-COACH')),
      h('p', { class: 'muted' }, 'Drag a piece or tap it, then tap where it goes. You can also say “knight to f3”.')));

  return { el, sync: () => { if (!drag) sync(); } };
}
