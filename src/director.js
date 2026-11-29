// Turn director (step 4b): runs the bots' turn loop. Pure logic, no DOM / three.js (hooks do the drawing).
// THINKING (gun usable) -> WARNING (target squares glow) -> MOVING (animation) -> RESOLVE (game-over check)

export class Director {
  /**
   * @param {object} o
   * @param {import('./chess.js').Chess} o.brain
   * @param {(brain)=>object|null} o.choose   picks a move for brain.turn
   * @param {object} o.hooks  warn(move) unwarn() moveStart(move) animate(move,k) moveEnd(move) gameOver(status) [phase(name,turn)]
   */
  constructor({ brain, choose, hooks = {}, think = () => 2.5 + Math.random() * 2, warnTime = 1.0, resolveTime = 0.35, clock = 600 }) {
    Object.assign(this, { brain, choose, hooks, think, warnTime, resolveTime });
    this.clocks = { White: clock, Black: clock };   // seconds left
    this.onClock = null;                            // side whose clock is running (null = stopped)
    this.phase = 'idle'; this.t = 0; this.limit = 0; this.plan = null; this.status = null; this.dur = 1;
    this.token = 0; this.found = undefined;      // async search: found === undefined means still searching
  }
  _go(phase, limit = 0) { this.phase = phase; this.t = 0; this.limit = limit; this.hooks.phase?.(phase, this.brain.turn); }
  start() { if (this.phase === 'idle') this._thinking(); }
  _thinking() { this.onClock = this.brain.turn; this._go('thinking', this.think()); this._search(); }

  /** Start a search for brain.turn. choose() may return a move or a Promise (bot worker); stale answers are dropped. */
  _search() {
    const token = ++this.token; this.found = undefined;
    const r = this.choose(this.brain);
    if (r && typeof r.then === 'function') {
      r.then((m) => { if (token !== this.token) return; if (m === false) this._search(); else this.found = m ?? null; });
    } else this.found = r ?? null;
  }

  /** Seconds a move takes to animate: sliders glide at a steady speed, knights vanish and reappear. */
  duration(m) {
    if (m.piece.type === 'Knight') return 0.9;
    if (m.castle) return 0.9;
    const d = Math.max(Math.abs((m.to & 7) - (m.from & 7)), Math.abs((m.to >> 3) - (m.from >> 3)));
    return Math.max(0.6, 0.5 * d);
  }

  _commit() {
    this.plan = this.found; this.found = undefined;
    if (!this.plan) { this._resolve(); return false; }
    this._go('warning', this.warnTime); this.hooks.warn?.(this.plan);
    return true;
  }
  _resolve() { this.onClock = null; this._go('resolve', this.resolveTime); }   // clock stops when the move is complete

  /** A side's flag fell: the game ends at once (draw if the other side could never mate). */
  _flag(side) {
    const winner = side === 'White' ? 'Black' : 'White';
    if (this.phase === 'warning') this.hooks.unwarn?.();
    if (this.phase === 'moving') { this.hooks.moveEnd?.(this.plan); this.plan = null; }
    this.onClock = null; this.clocks[side] = 0;
    const draw = this.brain.insufficientMaterial();
    this.status = draw
      ? { over: true, result: 'draw', reason: 'time ran out but no mating material', winner: null, check: false, turn: this.brain.turn }
      : { over: true, result: 'timeout', reason: `${side} ran out of time`, winner, check: false, turn: this.brain.turn };
    this._go('over'); this.hooks.gameOver?.(this.status);
  }

  update(dt) {
    if (this.phase === 'idle' || this.phase === 'over') return;
    if (this.onClock) {
      this.clocks[this.onClock] -= dt;
      if (this.clocks[this.onClock] <= 0) return this._flag(this.onClock);
    }
    this.t += dt;
    switch (this.phase) {
      case 'thinking':
        if (this.t >= this.limit && this.found !== undefined) this._commit();   // waits for the search if it is still running
        break;
      case 'warning':
        if (this.t >= this.limit) {
          this.hooks.unwarn?.();
          const m = this.plan;
          this.brain.play(m);                      // the brain commits now; graphics catch up in MOVING
          this.hooks.moveStart?.(m);
          this.dur = this.duration(m);
          this._go('moving', this.dur);
        }
        break;
      case 'moving': {
        const k = Math.min(1, this.t / this.dur);
        this.hooks.animate?.(this.plan, k);
        if (k >= 1) { this.hooks.moveEnd?.(this.plan); this.plan = null; this._resolve(); }
        break;
      }
      case 'resolve':
        if (this.t >= this.limit) {
          this.status = this.brain.status();
          if (this.status.over) { this._go('over'); this.hooks.gameOver?.(this.status); }
          else this._thinking();
        }
        break;
    }
  }

  /** Call after brain.removePiece() succeeded (the player shot a piece). */
  notifyRemoval() {
    this.token++;                                   // any search in flight is about a position that no longer exists
    if (this.phase === 'warning') {                 // the planned move may be stale: bots re-think at once
      this.hooks.unwarn?.(); this.plan = null;
      this._go('thinking', 0); this._search();
      if (this.found !== undefined) this._commit();
    } else if (this.phase === 'thinking') this._search();
  }
}
