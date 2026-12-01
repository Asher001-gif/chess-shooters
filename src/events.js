// Random mission events. Pure logic, no DOM / three.js (main.js draws them), so tests/events.test.mjs can run it in node.
//
// SNIPER    search (a red dot roams the board, sometimes heading for you) -> LOCK -> shot.
//           The dot CHASES you (slower than you run). While it stays close the lock charges, when you pull away it drains and the
//           sniper loses you (back to searching). It can also slip off you by itself. If the lock fills and a piece blocks the line you
//           survive (\"evaded\"), otherwise mission failed.
// INSPECTOR telegraph (a dim circle of light fades in) -> sweep (the circle roams, bright). Standing in it fills an exposure bar
//           (it does not catch you at once); leave the light and the bar drains. The light can also lose track of you for a moment.
//           Exposure full = mission failed.
// `tension` (0..1) is how close danger is right now (the heartbeat sound / red pulse follow it).
//
// Events never overlap; there is a quiet gap between them. They only run while `ctx.active` (you are on the board, game running).

export const EV = {
  firstDelay: [9, 14],        // seconds on the board before the first event
  gap: [12, 22],              // quiet time between events
  sniper: { searchMax: 12, reticleSpeed: 8, findRadius: 2.6, aimAtPlayer: 0.55, lock: [2.4, 3.4], lostPause: 1.2,
    chaseSpeed: 4.6,      // the dot follows you at this speed (you run at 6): run and it falls behind
    holdRadius: 3.2,      // the lock only charges while the dot is this close to you
    startLock: 0.5,       // seconds of grace already charged when it finds you
    decay: 1.5,           // lock drains this many times faster than it charges when you are out of the dot
    slipPerSec: 0.16, slipDist: 6,    // chance per second of the dot slipping off you (and a bit of charge lost)
    cool: 1.0 },          // after losing you it cannot re-find you for this long
  inspector: { telegraph: 1.8, sweep: [10, 13], radius: 4.6, speed: 4.8, aimAtPlayer: 0.5, fade: 1.0,
    trackSpeed: 4.4,      // speed at which the light follows you once it has you (you run at 6)
    catch: 2.6,           // seconds inside the light to be caught
    recover: 1.6,         // seconds for a full bar to drain once you are out
    distractPerSec: 0.3, distract: 1.8 },   // chance per second (while you are in the light) that it loses track, and for how long it wanders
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
    this.lockTime = 0; this.lockT = 0; this.found = 0; this.dur = 0; this.searchT = 0; this.cool = 0;
    this.exposure = 0; this.blind = 0; this.tension = 0;
  }

  /** Full reset for RETRY: quiet board, first event after the usual delay, nothing failed. */
  reset() {
    this.state = 'idle'; this.t = 0; this.wait = between(this.rng, EV.firstDelay);
    this.failed = null; this.next = null; this.lockT = 0; this.searchT = 0; this.cool = 0; this.exposure = 0; this.blind = 0; this.tension = 0;
    this.light.on = 0; this.hooks.change?.('idle');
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
  stop() { this.state = 'idle'; this.wait = Infinity; this.light.on = 0; this.tension = 0; this.exposure = 0; }

  /**
   * @param {number} dt
   * @param {{active:boolean, x:number, z:number, y?:number, hidden:()=>boolean}} ctx  hidden(): is a piece blocking the sniper's line to the player right now?
   */
  update(dt, ctx) {
    if (this.failed || !ctx.active) { this.tension = 0; return; }
    const S = EV.sniper, I = EV.inspector;
    this.t += dt;
    this.tension = 0;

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
        this.found = 0; this.searchT = 0; this.cool = 0; this._go('sniper-search', { sniper: this.sniper });
      } else {
        const side = this.rng() < 0.5 ? -1 : 1, edge = this.rng() < 0.5;
        Object.assign(this.light, { x: edge ? side * EV.half : (this.rng() * 2 - 1) * EV.half, z: edge ? (this.rng() * 2 - 1) * EV.half : side * EV.half, on: 0 });
        this._waypoint(this.light, ctx.x, ctx.z, I.aimAtPlayer);
        this.dur = between(this.rng, I.sweep); this.exposure = 0; this.blind = 0;
        this._go('inspector-telegraph');
      }
      return;
    }

    if (this.state === 'sniper-search') {
      this.searchT += dt; this.cool = Math.max(0, this.cool - dt);
      if (this._move(this.reticle, S.reticleSpeed, dt)) this._waypoint(this.reticle, ctx.x, ctx.z, S.aimAtPlayer);
      const d = Math.hypot(this.reticle.x - ctx.x, this.reticle.z - ctx.z);
      this.tension = Math.max(0, 1 - d / 9) * 0.25;                       // the dot is getting close: a faint heartbeat
      if (d < S.findRadius && this.cool <= 0) {                           // it found you
        this.lockTime = between(this.rng, S.lock); this.lockT = S.startLock;
        this._go('sniper-lock', { time: this.lockTime });
      } else if (this.searchT > S.searchMax) { this._go('sniper-lost'); }
      return;
    }
    if (this.state === 'sniper-lock') {
      const o = this.reticle; o.tx = ctx.x; o.tz = ctx.z;
      this._move(o, S.chaseSpeed, dt);                                    // the dot chases you, it does not stick to you
      const d = Math.hypot(o.x - ctx.x, o.z - ctx.z);
      if (d < S.holdRadius) {
        this.lockT += dt;
        if (this.rng() < S.slipPerSec * dt) {                             // it slips: the sniper loses you for a moment
          this.lockT *= 0.4; const a = this.rng() * Math.PI * 2;
          o.x = Math.max(-EV.half, Math.min(EV.half, o.x + Math.cos(a) * S.slipDist)); o.z = Math.max(-EV.half, Math.min(EV.half, o.z + Math.sin(a) * S.slipDist));
        }
      } else this.lockT -= dt * S.decay;
      if (this.lockT <= 0) {                                              // you got away: the sniper does not know where you are
        this.cool = S.cool; this._waypoint(o, ctx.x, ctx.z, 0.3); this._go('sniper-search'); return;
      }
      this.tension = 0.2 + 0.8 * Math.min(1, this.lockT / this.lockTime);
      if (this.lockT >= this.lockTime) {
        if (ctx.hidden()) this._go('sniper-evaded');
        else { this.failed = 'sniper'; this.tension = 1; this.hooks.fail?.('sniper'); }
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
      const aim = this.blind > 0 ? 0 : I.aimAtPlayer;
      const wasInside = this.inLight(ctx.x, ctx.z);
      if (wasInside && this.blind <= 0) { this.light.tx = ctx.x; this.light.tz = ctx.z; }          // it has you: it follows you (a bit slower than you run)
      if (this._move(this.light, wasInside && this.blind <= 0 ? I.trackSpeed : I.speed, dt)) this._waypoint(this.light, ctx.x, ctx.z, aim);
      const inside = this.inLight(ctx.x, ctx.z);
      if (inside) {
        this.exposure = Math.min(1, this.exposure + dt / I.catch);
        if (this.blind <= 0 && this.exposure > 0.12 && this.rng() < I.distractPerSec * dt) {    // it loses track of you for a moment
          this.blind = I.distract; this.light.tx = (this.rng() * 2 - 1) * EV.half; this.light.tz = (this.rng() * 2 - 1) * EV.half;
        }
      } else this.exposure = Math.max(0, this.exposure - dt / I.recover);
      this.blind = Math.max(0, this.blind - dt);
      const d = Math.hypot(this.light.x - ctx.x, this.light.z - ctx.z);
      this.tension = Math.max(this.exposure, Math.max(0, 1 - (d - this.light.r) / 12) * 0.3);   // near the light: faint; in it: grows
      if (this.exposure >= 1) { this.failed = 'inspector'; this.tension = 1; this.hooks.fail?.('inspector'); return; }
      if (this.t >= this.dur) this._go('inspector-end');
      return;
    }
    if (this.state === 'inspector-end') {
      this.light.on = Math.max(0, 1 - this.t / I.fade);
      this.exposure = Math.max(0, this.exposure - dt / I.recover);
      if (this.t >= I.fade) { this.light.on = 0; this.exposure = 0; this._rest(); }
    }
  }

  /** Is a floor point inside the live (bright) circle of light? */
  inLight(x, z) { return this.state === 'inspector-sweep' && Math.hypot(x - this.light.x, z - this.light.z) < this.light.r; }
}
