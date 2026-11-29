// Run: node tests/zones.test.mjs
import { pathSquares, zoneActive, squareAt, containPlayer } from '../src/zones.js';

let fails = 0;
const eq = (label, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want), ok = g === w; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${g}${ok ? '' : ` (want ${w})`}`); };
const sq = (n) => (n.charCodeAt(0) - 97) + 8 * (Number(n[1]) - 1);
const mv = (type, a, b, extra = {}) => ({ piece: { type }, from: sq(a), to: sq(b), ...extra });

eq('rook a1-a4 sweeps a2 a3 a4 (not a1)', pathSquares(mv('Rook', 'a1', 'a4')), [sq('a2'), sq('a3'), sq('a4')]);
eq('bishop c1-f4 sweeps d2 e3 f4', pathSquares(mv('Bishop', 'c1', 'f4')), [sq('d2'), sq('e3'), sq('f4')]);
eq('pawn double push e2-e4', pathSquares(mv('Pawn', 'e2', 'e4')), [sq('e3'), sq('e4')]);
eq('pawn capture is just the target', pathSquares(mv('Pawn', 'e4', 'd5')), [sq('d5')]);
eq('knight: landing square ONLY', pathSquares(mv('Knight', 'g1', 'f3')), [sq('f3')]);
eq('castling: king path (f1 g1) + rook path (g1 f1)', pathSquares(mv('King', 'e1', 'g1', { castle: { rf: sq('h1'), rt: sq('f1') } })), [sq('f1'), sq('g1'), sq('g1'), sq('f1')]);
eq('queen a1-h8 sweeps 7 squares', pathSquares(mv('Queen', 'a1', 'h8')).length, 7);

eq('slider is live from the first frame', zoneActive(mv('Rook', 'a1', 'a4'), 0), true);
eq('knight is harmless while vanished (k=0.39)', zoneActive(mv('Knight', 'g1', 'f3'), 0.39), false);
eq('knight hurts once it lands (k=0.4)', zoneActive(mv('Knight', 'g1', 'f3'), 0.4), true);

eq('board centre-ish maps to e4/d4 area', squareAt(-2, -2), sq('d4'));
eq('a1 centre', squareAt(-14, -14), sq('a1'));
eq('h8 centre', squareAt(14, 14), sq('h8'));
eq('off the board = -1', squareAt(20, 0), -1);

const O = { limit: 16.4, wallTopY: 9.4, catchY: -1.5 };
let p = { x: 30, y: 0, z: -30 };
eq('wall: on the board you can not leave (x)', [containPlayer(p, { ...O, hard: true }), p.x, p.z], ['ok', 16.4, -16.4]);
p = { x: 16.4, y: 0, z: 16.4 };
eq('wall: corner stays inside', [p.x, p.z], [16.4, 16.4]);
p = { x: 25, y: 5, z: 0 };
for (let i = 0; i < 60; i++) containPlayer(p, { ...O, hard: false, dt: 1 / 60 });
eq('dropping off the platform: pushed in over the board', p.x <= 16.4 + 1e-9 && p.x > 16, true);
p = { x: 0, y: -2, z: 0 };
eq('catch zone below the board', containPlayer(p, { ...O, hard: false }), 'caught');
p = { x: 0, y: 10, z: 19 };
eq('standing on the platform is not walled', [containPlayer(p, { ...O, hard: false }), p.z], ['ok', 19]);
process.exit(fails ? 1 : 0);
