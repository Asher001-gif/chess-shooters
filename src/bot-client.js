// Main-thread side of the bot worker. choose(brain) returns a Promise of a legal move (or null),
// or `false` if the position changed while the worker was thinking. Falls back to a synchronous search
// if module workers aren't available.
import { chooseMove } from './bot.js';

export class BotClient {
  constructor(opts) {
    this.opts = opts; this.id = 0; this.pending = new Map(); this.broken = false;
    try {
      this.w = new Worker(new URL('./bot-worker.js', import.meta.url), { type: 'module' });
      this.w.onmessage = (e) => {
        const p = this.pending.get(e.data.id); if (!p) return;
        this.pending.delete(e.data.id);
        if (e.data.uci === null) return p.res(null);
        p.res(p.brain.legalMoves().find((m) => p.brain.uci(m) === e.data.uci) || false);
      };
      this.w.onerror = () => this._fail();
    } catch { this._fail(); }
  }
  /** Stop the worker (RETRY builds a fresh BotClient). */
  terminate() { try { this.w?.terminate(); } catch { /* already gone */ } this.pending.clear(); }
  _fail() {
    this.broken = true;
    for (const [, p] of this.pending) p.res(chooseMove(p.brain, this.opts));
    this.pending.clear();
  }
  choose(brain) {
    if (this.broken) return chooseMove(brain, this.opts);
    const id = ++this.id;
    return new Promise((res) => { this.pending.set(id, { res, brain }); this.w.postMessage({ id, snap: brain.snapshot(), opts: this.opts }); });
  }
}
