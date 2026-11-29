// Random mission events. Pure logic, no DOM / three.js (main.js draws them), so tests/events.test.mjs can run it in node.
//
// SNIPER    search (a red dot roams the board, sometimes heading for you) -> LOCK (warning, 2-3 s) -> shot.
//           If a piece blocks the line from the sniper to you when the lock ends you survive ("evaded"), otherwise mission failed.
// INSPECTOR telegraph (a dim circle of light fades in) -> sweep (the circle roams, bright). Inside it = mission failed.
//
// Events never overlap; there is a quiet gap between them. They only run while `ctx.active` (you are on the board, game running).

export const EV = {
  firstDelay: [9, 14],        // seconds on the board before the first event
  gap: [12, 22],              // quiet time between events
  sniper: { searchMax: 10, reticleSpeed: 8, findRadius: 2.6, aimAtPlayer: 0.55, lock: [2.0, 3.0], lostPause: 1.2 },
  inspector: { telegraph: 1.8, sweep: [9, 12], radius: 4.6, speed: 5.5, aimAtPlayer: 0.5, fade: 1.0 },
  half: 17,                   // reticle / light waypoints stay inside +-half metres (the board is +-16)
};

const between = (rng, [a, b]) => a + (b - a) * rng();

export class RandomEvents {
  /**
   * @param {object} o
   * @param {()=>number} [o.rng]
   * @param {object} [o.hooks]  change(name, data) fail(kind) -- name: 'sniper-search'|'sniper-lock'|'sniper-evaded'|'sniper-lost'|'inspector-telegraph'|'inspector-sweep'|'inspector-end'|'idle'
   */
  constructor({ rng = Math.random, hooks = {} } = {}) {
    this.rng = rng; this.hooks = hooks;
    this.state = 'idle'; this.t = 0; this.wait = between(rng, EV.firstDelay);
    this.failed = null; this.next = null;
    this.sniper = { x: 0, y: 38, z: 0 };               // sniper position (far away and high up, off to one side)
    this.reticle = { x: 0, z: 0, tx: 0, tz: 0 };
    this.light = { x: 0, z: 0, tx: 0, tz: 0, r: EV.inspector.radius, on: 0 };   // on: 0..1 brightness
    this.lockTime = 0; this.found = 0; this.dur = 0;
  }

  _go(state, extra) { this.state = state; this.t = 0; this.hooks.change?.(state, extra); }
  _rest() { this.wait = between(this.rng, EV.gap); this._go('idle'); }
  _waypoint(o, px, pz, aim) {
    if (this.rng() < aim) { o.tx = px; o.tz = pz; }
    else { o.tx = (this.rng() * 2 - 1) * EV.half; o.tz = (this.rng() * 2 - 1) * EV.half; }
  }
  _move(o, speed, dt) {
    const dx = o.tx - o.x, dz = o.tz - o.z, d = Math.hypot(dx, dz), s = speed * dt;
    if (d <= s) { o.x = o.tx; o.z = o.tz; return true; }
    o.x += dx / d * s; o.z += dz / d * s; return false;
  }

  /** Back to a quiet board (used on retry / game over). */
  stop() { this.state = 'idle'; this.wait = Infinity; this.light.on = 0; }

  /**
   * @param {number} dt
   * @param {{active:boolean, x:number, z:number, y?:number, hidden:()=>boolean}} ctx  hidden(): is a piece blocking the sniper's line to the player right now?
   */
  update(dt, ctx) {
    if (this.failed || !ctx.active) return;
    const S = EV.sniper, I = EV.inspector;
    this.t += dt;

    if (this.state === 'idle') {
      this.wait -= dt;
      if (this.wait > 0) return;
      const kind = this.next ?? (this.rng() < 0.5 ? 'sniper' : 'inspector');
      this.next = kind === 'sniper' ? 'inspector' : 'sniper';       // alternate, so you see both
      if (kind === 'sniper') {
        const a = this.rng() * Math.PI * 2;
        this.sniper = { x: Math.cos(a) * 50, y: 38, z: Math.sin(a) * 50 };      // far and high: ~63 m away, a small shape in the fog
        const ang = this.rng() * Math.PI * 2, r = this.rng() * 12;
        Object.assign(this.reticle, { x: Math.cos(ang) * r, z: Math.sin(ang) * r });
        this._waypoint(this.reticle, ctx.x, ctx.z, S.aimAtPlayer);
        this.found = 0; this._go('sniper-search', { sniper: this.sniper });
      } else {
        const side = this.rng() < 0.5 ? -1 : 1, edge = this.rng() < 0.5;
        Object.assign(this.light, { x: edge ? side * EV.half : (this.rng() * 2 - 1) * EV.half, z: edge ? (this.rng() * 2 - 1) * EV.half : side * EV.half, on: 0 });
        this._waypoint(this.light, ctx.x, ctx.z, I.aimAtPlayer);
        this.dur = between(this.rng, I.sweep);
        this._go('inspector-telegraph');
      }
      return;
    }

    if (this.state === 'sniper-search') {
      if (this._move(this.reticle, S.reticleSpeed, dt)) this._waypoint(this.reticle, ctx.x, ctx.z, S.aimAtPlayer);
      if (Math.hypot(this.reticle.x - ctx.x, this.reticle.z - ctx.z) < S.findRadius) {   // it found you
        this.lockTime = between(this.rng, S.lock);
        this._go('sniper-lock', { time: this.lockTime });
      } else if (this.t > S.searchMax) { this._go('sniper-lost'); }
      return;
    }
    if (this.state === 'sniper-lock') {
      this.reticle.x = ctx.x; this.reticle.z = ctx.z;                      // the dot sticks to you
      if (this.t >= this.lockTime) {
        if (ctx.hidden()) this._go('sniper-evaded');
        else { this.failed = 'sniper'; this.hooks.fail?.('sniper'); }
      }
      return;
    }
    if (this.state === 'sniper-evaded' || this.state === 'sniper-lost') { if (this.t >= S.lostPause) this._rest(); return; }

    if (this.state === 'inspector-telegraph') {
      this.light.on = Math.min(0.35, this.t / I.telegraph * 0.35);
      if (this._move(this.light, I.speed * 0.5, dt)) this._waypoint(this.light, ctx.x, ctx.z, I.aimAtPlayer);
      if (this.t >= I.telegraph) this._go('inspector-sweep');
      return;
    }
    if (this.state === 'inspector-sweep') {
      this.light.on = 1;
      if (this._move(this.light, I.speed, dt)) this._waypoint(this.light, ctx.x, ctx.z, I.aimAtPlayer);
      if (this.inLight(ctx.x, ctx.z)) { this.failed = 'inspector'; this.hooks.fail?.('inspector'); return; }
      if (this.t >= this.dur) this._go('inspector-end');
      return;
    }
    if (this.state === 'inspector-end') {
      this.light.on = Math.max(0, 1 - this.t / I.fade);
      if (this.t >= I.fade) { this.light.on = 0; this._rest(); }
    }
  }

  /** Is a floor point inside the live (bright) circle of light? */
  inLight(x, z) { return this.state === 'inspector-sweep' && Math.hypot(x - this.light.x, z - this.light.z) < this.light.r; }
}
