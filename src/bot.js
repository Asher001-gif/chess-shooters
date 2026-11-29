// Bot brain (step 4a): picks a move for the side to move. Pure logic, no DOM.
// negamax + alpha-beta + capture quiescence, with a "mistake" knob so bots feel human.

const VAL = { Pawn: 100, Knight: 320, Bishop: 330, Rook: 500, Queen: 900, King: 0 };
const MATE = 100000, INF = 1e9;
const centre = (sq) => 3.5 - Math.max(Math.abs((sq & 7) - 3.5), Math.abs((sq >> 3) - 3.5));   // 0 (edge) .. 3 (centre)

/** Static score from the point of view of the side to move (centipawns). */
export function evaluate(game) {
  let s = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = game.board[sq]; if (!p) continue;
    const white = p.color === 'White', rank = sq >> 3, c = centre(sq);
    let v = VAL[p.type];
    if (p.type === 'Pawn') v += (white ? rank - 1 : 6 - rank) * 7 + c * 4;
    else if (p.type === 'Knight' || p.type === 'Bishop') v += c * 12 - (p.moved ? 0 : 8);
    else if (p.type === 'Queen') v += c * 3;
    else if (p.type === 'King') v += (p.moved && !(p.sq === 6 || p.sq === 2 || p.sq === 62 || p.sq === 58) ? -c * 4 : 0);
    s += white ? v : -v;
  }
  return game.turn === 'White' ? s : -s;
}

function order(moves) {
  for (const m of moves) m._o = (m.capture ? 10 * VAL[m.capture.type] - VAL[m.piece.type] / 10 : 0) + (m.promotion ? 800 : 0);
  return moves.sort((a, b) => b._o - a._o);
}

function quiesce(game, alpha, beta, qd) {
  const stand = evaluate(game);
  if (stand >= beta) return stand;
  if (stand > alpha) alpha = stand;
  if (qd >= 4) return alpha;
  const moves = order(game.legalMoves().filter((m) => m.capture || m.promotion));
  for (const m of moves) {
    const u = game.make(m);
    const sc = -quiesce(game, -beta, -alpha, qd + 1);
    game.unmake(u);
    if (sc >= beta) return sc;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

function negamax(game, depth, alpha, beta, ply) {
  if (depth <= 0) return quiesce(game, alpha, beta, 0);
  const color = game.turn, moves = game.legalMoves(color);
  if (!moves.length) return game.inCheck(color) ? -(MATE - ply) : 0;
  order(moves);
  let best = -INF;
  for (const m of moves) {
    const u = game.make(m);
    const sc = -negamax(game, depth - 1, -beta, -alpha, ply + 1);
    game.unmake(u);
    if (sc > best) best = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  return best;
}

export const LEVELS = {
  easy:   { depth: 1, randomness: 120 },
  normal: { depth: 2, randomness: 40 },
  hard:   { depth: 3, randomness: 12 },
};

/**
 * Choose a move for game.turn. Returns a move object from game.legalMoves(), or null if there is none.
 * randomness = how many centipawns worse than the best a move may be and still be picked (never throws away a forced mate).
 */
export function chooseMove(game, { depth = 2, randomness = 40, rng = Math.random } = {}) {
  const moves = game.legalMoves();
  if (!moves.length) return null;
  if (moves.length === 1) return moves[0];
  order(moves);
  const scored = moves.map((m) => {
    const u = game.make(m);
    const s = -negamax(game, depth - 1, -INF, INF, 1);
    game.unmake(u);
    return { m, s };
  }).sort((a, b) => b.s - a.s);
  const best = scored[0].s;
  const pool = best > MATE - 100 ? [scored[0]] : scored.filter((x) => x.s >= best - randomness);
  return pool[Math.floor(rng() * pool.length)].m;
}
