// Run: node tests/director.test.mjs
import { Chess } from '../src/chess.js';
import { chooseMove, LEVELS } from '../src/bot.js';
import { Director } from '../src/director.js';

let fails = 0;
const eq = (label, got, want) => { const ok = got === want; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${got}${ok ? '' : ` (want ${want})`}`); };

function make(rng) {
  const brain = Chess.standard(), log = { warn: 0, unwarn: 0, start: 0, end: 0, over: null, anim: 0 };
  const d = new Director({ brain, choose: (b) => chooseMove(b, { ...LEVELS.easy, rng }), think: () => 0.5, warnTime: 0.3, hooks: {
    warn: () => log.warn++, unwarn: () => log.unwarn++, moveStart: () => log.start++, moveEnd: () => log.end++,
    animate: () => log.anim++, gameOver: (s) => { log.over = s; } } });
  return { brain, d, log };
}
const tick = (d, n, dt = 0.05) => { for (let i = 0; i < n; i++) d.update(dt); };

// a full bot game runs to the end with hooks balanced
{
  let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const { d, log } = make(rng); d.start();
  let n = 0; while (d.phase !== 'over' && n++ < 200000) d.update(0.05);
  eq('game reaches game over', d.phase, 'over');
  eq('warn/unwarn balanced', log.warn, log.unwarn);
  eq('every move started and ended', log.start, log.end);
  console.log(`      ${log.start} moves, ${log.over.reason}`);
}
// shooting during THINKING: brain forgets the piece, next move still legal
{
  const { brain, d } = make(Math.random); d.start();
  tick(d, 5); eq('thinking', d.phase, 'thinking');
  brain.removePiece('Pawn_White_05'); d.notifyRemoval();
  tick(d, 40);
  eq('still running', d.phase === 'over', false);
  eq('removed pawn stays gone', brain.squareOf('Pawn_White_05'), null);
}
// shooting during WARNING: plan is thrown away and re-made
{
  const { brain, d, log } = make(Math.random); d.start();
  tick(d, 11); eq('warning', d.phase, 'warning');
  const first = d.plan;
  brain.removePiece('Pawn_Black_01'); d.notifyRemoval();
  eq('re-warned after removal', log.warn, 2); eq('still warning', d.phase, 'warning');
  tick(d, 20);
  eq('a move was played from the new plan', brain.moveLog.length >= 1, true);
}
// shooting the piece that is mid-move (already committed) must not break the brain or erase the mover
{
  const { brain, d } = make(Math.random); d.start();
  let n = 0; while (d.phase !== 'moving' && n++ < 500) d.update(0.05);
  const mover = d.plan.piece.name, to = brain.squareOf(mover);
  eq('mover on target square', brain.removePiece(mover), true);
  eq('mover gone', brain.squareOf(mover), null);
  tick(d, 100); eq('game continues', d.phase !== 'idle', true);
}
// a piece captured by a bot can't later be "shot" off a square the capturer now stands on
{
  const g = Chess.standard();
  for (const [a, b] of [['e2', 'e4'], ['d7', 'd5'], ['e4', 'd5']]) g.play(g.moveFor(a, b));
  eq('captured pawn is flagged', g.pieces['Pawn_Black_04'].removed, true);
  eq('shooting captured pawn is refused', g.removePiece('Pawn_Black_04'), false);
  eq('capturer still on d5', g.squareOf('Pawn_White_05'), 'd5');
}
// clocks: only the side on move ticks, and they stop between moves
{
  const { brain, d } = make(Math.random); d.start();
  tick(d, 10);   // 0.5s of thinking, White to move
  eq('White clock ticked', Math.abs(d.clocks.White - 599.5) < 0.01, true);
  eq('Black clock untouched', d.clocks.Black, 600);
  let n = 0; while (d.phase !== 'resolve' && n++ < 1000) d.update(0.05);
  const w = d.clocks.White; tick(d, 3, 0.05);
  eq('clock stopped at resolve', d.clocks.White, w);
}
// a flag fall ends the game: loser's clock is 0, opponent wins
{
  const brain = Chess.standard(); let over = null, ended = 0, started = 0;
  const d = new Director({ brain, choose: (b) => chooseMove(b, LEVELS.easy), think: () => 0.5, warnTime: 0.3, clock: 8,
    hooks: { moveStart: () => started++, moveEnd: () => ended++, gameOver: (s) => { over = s; } } });
  d.start(); let n = 0; while (d.phase !== 'over' && n++ < 100000) d.update(0.05);
  eq('timeout result', over.result, 'timeout');
  eq('winner is the other side', over.winner === (over.reason.startsWith('White') ? 'Black' : 'White'), true);
  eq('loser clock at zero', d.clocks[over.reason.split(' ')[0]], 0);
  eq('no half-finished animation', started, ended);
  const before = brain.moveLog.length; d.update(5);
  eq('nothing happens after game over', brain.moveLog.length, before);
}
// flag fall with only kings left is a draw, not a win
{
  const brain = Chess.fromFEN('4k3/8/8/8/8/8/8/4K3 w - - 0 1'); let over = null;
  const d = new Director({ brain, choose: () => null, think: () => 100, clock: 1, hooks: { gameOver: (s) => { over = s; } } });
  d.start(); tick(d, 30);
  eq('K vs K flag = draw', over.result, 'draw');
}
// async search (bot worker): the director waits for it, and drops answers about stale positions
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
{
  const brain = Chess.standard(); let calls = 0, started = 0;
  const choose = (b) => { calls++; return new Promise((res) => { const m = chooseMove(b, { ...LEVELS.easy }); setTimeout(() => res(m), 40); }); };
  const d = new Director({ brain, choose, think: () => 0.05, warnTime: 0.1, hooks: { moveStart: () => started++ } });
  d.start();
  d.update(0.1); d.update(0.1);      // think time is over, but the search has not answered yet
  eq('waits for the async search', d.phase, 'thinking');
  await sleep(80); d.update(0.01);
  eq('moves on once the answer arrives', d.phase, 'warning');
  // shoot while the next search is pending: its answer is stale and must be ignored
  for (let i = 0; i < 40 && d.phase !== 'thinking'; i++) { d.update(0.05); await sleep(1); }
  const before = calls; brain.removePiece('Pawn_Black_02'); d.notifyRemoval();
  eq('removal starts a fresh search', calls, before + 1);
  for (let i = 0; i < 200; i++) { d.update(0.05); await sleep(5); }
  eq('game kept going with async searches', brain.moveLog.length >= 3, true);
  eq('removed pawn never reappeared', brain.squareOf('Pawn_Black_02'), null);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
