// Run: node tests/balance.test.mjs   — balance is checked in WINDOWS (1 window = the 1.0 s bot-move warning), not raw numbers.
import { HP, WINDOW_S, windowsToKill, shotsToKill, CRIT_MULT, REFILL, AMMO_MAX } from '../src/balance.js';
import { Director } from '../src/director.js';
import { Chess } from '../src/chess.js';

let fails = 0;
const ok = (label, cond, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? ': ' + extra : ''}`); };

ok('one window == Director warnTime', new Director({ brain: Chess.standard(), choose: () => null }).warnTime === WINDOW_S, `${WINDOW_S}s`);
const w = (t, c) => windowsToKill(t, c);
ok('pawn ~1.5 windows (1.3-1.8)', w('Pawn') >= 1.3 && w('Pawn') <= 1.8, w('Pawn').toFixed(2));
ok('queen ~8-10 windows', w('Queen') >= 8 && w('Queen') <= 10, w('Queen').toFixed(2));
ok('order: pawn < minor < rook < queen', w('Pawn') < w('Knight') && w('Knight') <= w('Bishop') && w('Bishop') < w('Rook') && w('Rook') < w('Queen'));
ok('weak-point multiplier is 2-3x', CRIT_MULT >= 2 && CRIT_MULT <= 3, `${CRIT_MULT}x`);
ok('a weak-point pawn dies inside one window', w('Pawn', true) <= 1, w('Pawn', true).toFixed(2));
ok('king can not be shot', HP.King === Infinity);
ok('refill never exceeds what the kill cost (no ammo printing)', Object.keys(REFILL).every((t) => REFILL[t] <= shotsToKill(t)));
ok('a full magazine (36) kills one queen on body shots, or ~2 on weak points', shotsToKill('Queen') <= AMMO_MAX && 2 * shotsToKill('Queen', true) <= AMMO_MAX);
console.log('\nwindows to kill (body / weak point):');
for (const t of ['Pawn', 'Knight', 'Bishop', 'Rook', 'Queen']) console.log(`  ${t.padEnd(7)} HP ${String(HP[t]).padStart(2)}  ${shotsToKill(t)} shots  ${w(t).toFixed(2)} / ${w(t, true).toFixed(2)}   refill +${REFILL[t]}`);
process.exit(fails ? 1 : 0);
