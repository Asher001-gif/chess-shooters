// Turn director (step 4b): runs the bots' turn loop. Pure logic, no DOM / three.js (hooks do the drawing).
// THINKING (gun usable) -> WARNING (target squares glow) -> MOVING (animation) -> RESOLVE (game-over check)

export class Director {
  /**
   * @param {object} o
   * @param {import('./chess.js').Chess} o.brain
   * @param {(brain)=>object|null} o.choose   picks a move for brain.turn
   * @param {object} o.hooks  warn(move) unwarn() moveStart(move) animate(move,k) moveEnd(move) gameOver(status) [phase(name,turn)]
   */
  constructor({ brain, choose, hooks = {}, think = () => 2.5 + Math.random() * 2, warnTime = 1.0, resolveTime = 0.35 }) {
    Object.assign(this, { brain, choose, hooks, think, warnTime, resolveTime });
    this.phase = 'idle'; this.t = 0; this.limit = 0; this.plan = null; this.status = null; this.dur = 1;
  }
  _go(phase, limit = 0) { this.phase = phase; this.t = 0; this.limit = limit; this.hooks.phase?.(phase, this.brain.turn); }
  start() { if (this.phase === 'idle') this._thinking(); }
  _thinking() { this._go('thinking', this.think()); }

  /** Seconds a move takes to animate: sliders glide at a steady speed, knights vanish and reappear. */
  duration(m) {
    if (m.piece.type === 'Knight') return 0.9;
    if (m.castle) return 0.9;
    const d = Math.max(Math.abs((m.to & 7) - (m.from & 7)), Math.abs((m.to >> 3) - (m.from >> 3)));
    return Math.max(0.6, 0.5 * d);
  }

  _plan() {
    this.plan = this.choose(this.brain);
    if (!this.plan) { this._resolve(); return false; }
    this._go('warning', this.warnTime); this.hooks.warn?.(this.plan);
    return true;
  }
  _resolve() { this._go('resolve', this.resolveTime); }

  update(dt) {
    this.t += dt;
    switch (this.phase) {
      case 'thinking':
        if (this.t >= this.limit) this._plan();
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
    if (this.phase === 'warning') { this.hooks.unwarn?.(); this._plan(); }   // the planned move may be stale: bots re-think
  }
}
