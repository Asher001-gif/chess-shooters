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
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
