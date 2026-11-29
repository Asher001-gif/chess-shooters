// Run: node tests/worker.test.mjs   (exercises the bot worker's message handler without a browser)
import { Chess } from '../src/chess.js';
let reply = null;
globalThis.self = { postMessage: (m) => { reply = m; } };
await import('../src/bot-worker.js');
let ok = true;
const g = Chess.standard();
for (let i = 0; i < 40 && !g.status().over; i++) {
  self.onmessage({ data: { id: i, snap: JSON.parse(JSON.stringify(g.snapshot())), opts: { depth: 2, randomness: 40 } } });
  const m = reply && g.legalMoves().find((x) => g.uci(x) === reply.uci);
  if (!m || reply.id !== i) { ok = false; break; }
  g.play(m);
}
console.log(`${ok ? 'PASS' : 'FAIL'}  worker answered 40 plies with legal moves (${g.moveLog.length} played)`);
// mate in one is found through the worker too
const p = Chess.fromFEN('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
self.onmessage({ data: { id: 99, snap: p.snapshot(), opts: { depth: 3, randomness: 0 } } });
console.log(`${reply.uci === 'a1a8' ? 'PASS' : 'FAIL'}  worker finds back-rank mate: ${reply.uci}`);
process.exit(ok && reply.uci === 'a1a8' ? 0 : 1);
