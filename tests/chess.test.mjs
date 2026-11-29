// Run: node tests/chess.test.mjs
import { Chess } from '../src/chess.js';
import { chooseMove, LEVELS } from '../src/bot.js';

let fails = 0;
const eq = (label, got, want) => { const ok = got === want; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${got}${ok ? '' : ` (want ${want})`}`); };

const perfts = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['pos3 (en passant, pins)', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['pos4 (promotions, castling)', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['pos5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];
for (const [name, fen, counts] of perfts) {
  const g = Chess.fromFEN(fen); g.promos = ['Queen', 'Rook', 'Bishop', 'Knight'];
  counts.forEach((want, i) => eq(`perft ${name} d${i + 1}`, g.perft(i + 1), want));
}

// scholar's mate through the public API
{
  const g = Chess.standard();
  for (const [a, b] of [['e2', 'e4'], ['e7', 'e5'], ['d1', 'h5'], ['b8', 'c6'], ['f1', 'c4'], ['g8', 'f6'], ['h5', 'f7']]) g.play(g.moveFor(a, b));
  const st = g.status();
  eq('scholar mate result', st.result, 'checkmate'); eq('scholar mate winner', st.winner, 'White');
}
// stalemate
{
  const g = Chess.fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  eq('stalemate', g.status().result, 'stalemate');
}
// removing a shot piece: brain forgets it and moves on; kings are immune
{
  const g = Chess.standard();
  eq('remove pawn', g.removePiece('Pawn_Black_05'), true);
  eq('pawn gone', g.squareOf('Pawn_Black_05'), null);
  eq('king immune', g.removePiece('King_Black'), false);
  eq('white still has moves after removal', g.legalMoves().length > 0, true);
  g.play(g.moveFor('d2', 'd4'));
  eq('d4 played', g.squareOf('Pawn_White_04'), 'd4');
}
// removed rook kills castling on that side
{
  const g = Chess.fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  eq('castle moves available', g.legalMoves().filter((m) => m.castle).length, 2);
  g.removePiece('Rook_White_02');
  eq('castle after rook removed', g.legalMoves().filter((m) => m.castle).length, 1);
}
// bots: finds mate in one, and two bots finish games without illegal moves
{
  const g = Chess.fromFEN('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
  eq('bot finds back-rank mate', g.uci(chooseMove(g, LEVELS.hard)), 'a1a8');
}
for (const level of ['easy', 'normal']) {
  const g = Chess.standard(); let n = 0, st = g.status(), ok = true;
  const t0 = Date.now();
  while (!st.over && n < 300) { const m = chooseMove(g, LEVELS[level]); if (!m || !g.legalMoves().some((x) => g.uci(x) === g.uci(m))) { ok = false; break; } st = g.play(m); n++; }
  eq(`bots (${level}) played legally`, ok, true);
  console.log(`      ${level}: ${n} plies, ${st.over ? st.reason : 'ply cap'}, ${Date.now() - t0}ms`);
}
// snapshot round trip (what the bot worker receives): same position, same legal moves, en passant + castling kept
{
  const g = Chess.fromFEN('r3k2r/pppp1ppp/8/3Pp3/8/8/PPP1PPPP/R3K2R w KQkq e6 0 1');
  const h = Chess.fromSnapshot(JSON.parse(JSON.stringify(g.snapshot())));
  const ucis = (x) => x.legalMoves().map((m) => x.uci(m)).sort().join(' ');
  eq('snapshot: same key', h.key(), g.key()); eq('snapshot: same legal moves', ucis(h), ucis(g));
  eq('snapshot: en passant available', h.legalMoves().some((m) => m.epCapture), true);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
