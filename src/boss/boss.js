// The boss (handler on the radio). Pure logic, no DOM / three.js, so tests/boss.test.mjs can run it in node.
// He watches the chess game, gives the player ORDERS ("Kill the enemy queen"), pays AMMO when an order is done, comments on everything
// and, when he cannot work something out, gets CONFUSED and falls back to something else (filler lines, a guess, "just shoot something").
//
// Speech: every utterance is a list of clip ids (see lines.js). The boss runs the timeline himself, so captions keep working
// even if a sound file is missing; hooks.clip() tells the outside world which clip starts now.
import { LINES, ID, END, sayTime, joinText } from './lines.js';
import { BOSS } from './config.js';
import { advise } from './advisor.js';

const VAL = { Pawn: 100, Knight: 320, Bishop: 330, Rook: 500, Queen: 900, King: 0 };
const between = (rng, [a, b]) => a + (b - a) * rng();

export class Boss {
  /**
   * @param {object} o
   * @param {object} o.hooks  clip({id,text,full,from,dur,first,last,prio}) cancel() end() order(order|null) giveAmmo(n,order) status({order,left,confused})
   */
  constructor({ hooks = {}, rng = Math.random, config = BOSS } = {}) {
    this.hooks = hooks; this.rng = rng; this.cfg = config;
    this._init();
  }

  /** Back to a fresh briefing (RETRY): same hooks, all state cleared. */
  reset() {
    this._init();
    this.hooks.order?.(null);
  }

  _init() {
    this.now = 0; this.cur = null; this.q = []; this.cool = {}; this.silenceUntil = 0; this.gapUntil = 0;
    this.timers = [];
    this.on = false; this.onBoard = false; this.landings = 0;
    this.order = null; this.orderSeq = 0; this.nextAt = Infinity; this.pending = false; this.recent = [];
    this.done = 0; this.confusions = 0; this.watch = 0;
    this.misses = 0; this.lastShotAt = 0; this.flags = {}; this.friendlyAt = -1e9; this.aimed = false; this.aimT = 0;
    this.yapAt = Infinity; this.recentIds = []; this.statusAcc = 0; this.farAt = 0; this.ctx = { alive: () => true };
  }

  // ---------- speech ----------
  /**
   * Say a list of clips. prio 0 = idle chatter (dropped if he is busy), 1 = normal (queued), 2 = urgent (cuts in).
   * tag + cd (seconds) stop the same kind of line from repeating. Returns true if it was accepted.
   */
  say(ids, { prio = 1, tag = null, cd = 0, maxAge = 6, onClip = null } = {}) {
    if (tag && this.now < (this.cool[tag] ?? 0)) return false;
    const idle = !this.cur && !this.q.length;
    if (prio === 0 && !(idle && this.now >= this.silenceUntil)) return false;
    if (tag) this.cool[tag] = this.now + cd;
    const u = { ids, prio, onClip, born: this.now, maxAge, text: '', i: 0, t: 0, dur: 0 };
    if (prio >= 2) {
      if (this.cur && this.cur.prio < 2) this._cut();
      this.q = this.q.filter((x) => x.prio >= 2); this.q.push(u);
    } else { this.q.push(u); if (this.q.length > 3) this.q.shift(); }
    if (!this.cur) this._next();
    return true;
  }
  _cut() { this.cur = null; this.hooks.cancel?.(); }
  _next() {
    while (this.q.length) {
      const u = this.q.shift();
      if (u.prio < 2 && this.now - u.born > u.maxAge) continue;           // stale: the moment has passed
      this.cur = u; this._clip(); return;
    }
  }
  _clip() {
    const u = this.cur, id = u.ids[u.i], line = LINES[id];
    const from = u.text.length ? u.text.length + 1 : 0;
    u.text = joinText(u.text, line.text);
    u.t = 0; u.dur = line.len + this.cfg.gap;
    try { u.onClip?.(u.i, id); } catch (e) { this.error = e; }
    this.hooks.clip?.({ id, text: line.text, full: u.text, from, dur: line.len, first: u.i === 0, last: u.i === u.ids.length - 1, prio: u.prio });
  }
  _speech(dt) {
    const u = this.cur;
    if (!u) { if (this.q.length && this.now >= this.gapUntil) this._next(); return; }
    u.t += dt;
    if (u.t < u.dur) return;
    if (++u.i < u.ids.length) return this._clip();
    this.cur = null; this.silenceUntil = this.now + this.cfg.minSilence; this.gapUntil = this.now + 0.3;
    this.hooks.end?.();
  }
  get speaking() { return !!this.cur || this.q.length > 0; }
  _later(sec, fn) { this.timers.push({ at: this.now + sec, fn }); }
  _pick(a) { return a[Math.floor(this.rng() * a.length)]; }

  // ---------- game flow ----------
  /** The game has started (you are on the flying platform). */
  start() { if (this.on) return; this.on = true; this.say([ID.DROP_IN], { prio: 1 }); }
  /** You touched down on the board (the first time: orders start; after falling off and respawning: a warning). */
  landed() {
    if (!this.on) return;
    this.onBoard = true;
    if (this.landings++ === 0) {
      this.say([ID.YOURE_DOWN], { prio: 1 });
      this.nextAt = this.now + sayTime([ID.YOURE_DOWN]) + this.cfg.firstOrderDelay;
      this.yapAt = this.now + between(this.rng, this.cfg.yap);
    } else this.say([ID.BACK_IN], { prio: 1, tag: 'back', cd: 5 });
  }

  update(dt, ctx) {
    this.ctx = ctx; this.now += dt;
    this._speech(dt);
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.now >= this.timers[i].at) { const t = this.timers.splice(i, 1)[0]; t.fn(); }
    this.statusAcc += dt;
    if (this.statusAcc > 0.2) { this.statusAcc = 0; this.hooks.status?.({ order: this.order, left: this.order ? Math.max(0, this.cfg.orderTime - this.order.t) : 0 }); }
    if (!this.on || !ctx.active) return;
    this._watchStats(dt, ctx);
    if (this.order) this._orderTick(dt, ctx);
    else if (this.onBoard && !this.pending && this.now >= this.nextAt) this._issue(0);
    if (this.now >= this.yapAt && this.onBoard) this._yap(ctx);
  }

  // ---------- orders ----------
  _issue(retry) {
    this.pending = false; this.nextAt = Infinity;
    const ctx = this.ctx; let r = null;
    if (!(retry === 0 && this.rng() < this.cfg.confusion)) {              // sometimes he just fumbles it
      try { r = advise(ctx.brain, { ammo: ctx.ammo ?? 36, rng: this.rng, skip: this.recent }); } catch (e) { this.error = e; r = null; }
    }
    if (!r) return this._confused(retry);
    this._startOrder({ kind: 'piece', target: r.target, type: r.type, color: r.color, square: r.square, ids: r.ids, why: r.why, advice: r.kind });
  }
  _startOrder(o) {
    this.order = { id: ++this.orderSeq, t: 0, half: false, closing: false, shotsSince: 0, ...o };
    if (o.target) { this.recent.push(o.target); if (this.recent.length > 2) this.recent.shift(); }
    this.hooks.order?.(this.order);
    this.say(o.ids, { prio: 1, tag: 'order', maxAge: 10 });
  }
  /** He cannot work it out (no brain, nothing to order, or he just fumbles): do something else. */
  _confused(retry) {
    this.confusions++; this.hooks.status?.({ order: null, left: 0, confused: true });
    const foes = this.ctx.brain ? Object.values(this.ctx.brain.pieces).filter((p) => !p.removed && p.color === 'Black' && p.type !== 'King') : [];
    const types = [...new Set(foes.map((p) => p.type))];
    const roll = retry >= 1 ? 0.7 + this.rng() * 0.3 : this.rng();         // after a second failure he stops retrying
    const retryIn = (ids, tag) => { this.say(ids, { prio: 1, tag }); this.pending = true; this._later(sayTime(ids) + 0.4, () => this._issue(retry + 1)); };
    if (roll < 0.28) retryIn([ID.GIVE_ME_A_SECOND], 'confused');
    else if (roll < 0.5) retryIn([ID.WHICH_ONE], 'confused');
    else if (roll < 0.62) retryIn([ID.FORGET_IT], 'confused');
    else if (roll < 0.85 && types.length) {                                 // a wild guess: any piece of that kind counts
      const type = this._pick(types);
      this._startOrder({ kind: 'type', type, color: 'Black', ids: [ID.UHH_SHOOT_THE, END[type]], why: 'guess' });
    } else this._startOrder({ kind: 'any', type: 'any', color: 'Black', ids: [ID.GIVE_ME_A_SECOND, ID.JUST_SHOOT_SOMETHING], why: 'shrug' });
  }
  _end(sayIds, gapScale = 1) {
    this.order = null; this.hooks.order?.(null);
    if (sayIds) this.say(sayIds, { prio: 1 });
    this.nextAt = this.now + (sayIds ? sayTime(sayIds) : 0) + between(this.rng, this.cfg.nextOrderGap) * gapScale;
  }
  _orderTick(dt, ctx) {
    const o = this.order; o.t += dt;
    const left = this.cfg.orderTime - o.t;
    if (o.kind === 'piece' && !ctx.alive(o.target)) return this._end([ID.TOO_LATE], 0.5);           // the bots took it first
    if (left <= 0) return this._end([ID.FORGET_IT], 0.4);
    if (!o.half && left < this.cfg.orderTime * 0.5) { o.half = true; this.say([ID.CLOCK_TICKING], { prio: 0, tag: 'clock', cd: 20 }); }
    if (!o.closing && left < 10) { o.closing = true; this.say([ID.WINDOW_CLOSING], { prio: 1, tag: 'clock', cd: 0 }); }
    if (o.shotsSince === 0 && o.t > 24 && this.now - this.lastShotAt > 20) this.say([ID.ARE_YOU_LISTENING], { prio: 0, tag: 'listen', cd: 30 });
    if (o.kind === 'piece' && this.now - this.farAt > 4) {
      this.farAt = this.now; const d = ctx.dist?.(o.target);
      if (d != null && d > this.cfg.tooFar && o.t > 8) this.say([ID.GET_CLOSER], { prio: 0, tag: 'far', cd: 22 });
    }
  }
  _complete() {
    const o = this.order, n = this.cfg.ammoReward[o.type] ?? this.cfg.ammoReward.any;
    this.done++;
    const praise = this._pick([[ID.TARGET_DOWN], [ID.GOOD_SHOT], [ID.GOOD_SHOT2], [ID.NICE], [ID.NICE2]]);
    const ids = [...praise, ID.TAKE_AMMO];
    this.say(ids, { prio: 2, onClip: (i) => { if (i === ids.length - 1) this.hooks.giveAmmo?.(n, o); } });
    this.order = null; this.hooks.order?.(null);
    this.nextAt = this.now + sayTime(ids) + between(this.rng, this.cfg.nextOrderGap);
  }

  // ---------- things that happen (called by the game) ----------
  /** The player shot an ENEMY piece off the board. */
  pieceKilled(p) {
    if (!this.on) return;
    const o = this.order;
    if (o) {
      const hit = o.kind === 'any' || (o.kind === 'type' && o.type === p.type) || (o.kind === 'piece' && o.target === p.name);
      if (hit) return this._complete();
      if (this.say([ID.NOT_WHAT_I_ASKED], { prio: 1, tag: 'wrong', cd: 14 }) && this.rng() < 0.35) this.say([ID.WRITING_THAT_DOWN], { prio: 1 });
    } else this.say([this._pick([ID.NICE, ID.NICE2, ID.GOOD_SHOT])], { prio: 0, tag: 'nice', cd: 8 });
  }
  /** A bullet hit (or killed) one of OUR pieces. */
  friendlyFire(type, removed) {
    if (!this.on) return;
    const again = this.now - this.friendlyAt < 10; this.friendlyAt = this.now;
    if (removed) return void this.say([ID.THAT_WAS_OURS], { prio: 2, tag: 'ours', cd: 3 });
    if (again) this.say([this._pick([ID.SERIOUSLY, ID.WHAT_ARE_YOU_DOING])], { prio: 1, tag: 'again', cd: 6 });
    else this.say([type === 'Queen' ? ID.DONT_SHOOT_QUEEN : ID.HOLD_FIRE], { prio: 1, tag: 'friendly', cd: 7 });
  }
  shotKing() { if (this.on) this.say([ID.THATS_THE_KING], { prio: 1, tag: 'king', cd: 9 }); }
  /** Every shot fired: did the bullet hit a piece? */
  shot(hit) {
    if (!this.on) return;
    this.lastShotAt = this.now; if (this.order) this.order.shotsSince++;
    this.misses = hit ? 0 : this.misses + 1;
    if (this.misses >= 3 && (this.ctx.ammo ?? 36) <= 20) { this.misses = 0; this.say([ID.STOP_WASTING], { prio: 1, tag: 'waste', cd: 14 }); }
    else if (!hit && this.rng() < 0.2) this.say([this._pick([ID.YOU_MISSED, ID.YOU_MISSED2])], { prio: 0, tag: 'missed', cd: 10 });
  }
  /** What the crosshair is on: null, or { friendly:true } for one of our pieces. */
  aim(info) { this.aimed = !!info?.friendly; }
  /** A bot move is about to happen (the warning). inZone = you are standing where it will hurt. */
  warn(mv, inZone) {
    if (!this.on) return;
    const o = this.order;
    if (inZone) {
      const ids = (this.ctx.ammo ?? 1) <= 0 && this.rng() < 0.5 ? [ID.GUN_LOCKED_RUN] : [this._pick([ID.MOVE, ID.MOVE2, ID.GET_OUT, ID.WATCH_OUT])];
      this.say(ids, { prio: 2, tag: 'danger', cd: 2.5 });
    } else if (o?.kind === 'piece' && mv.piece.name === o.target) {
      if (this.say([ID.WAIT_FOR_IT], { prio: 1, tag: 'wait', cd: 10 })) this.watch = o.id;
    } else if (this.rng() < 0.2) this.say([ID.THEYRE_MOVING], { prio: 0, tag: 'moving', cd: 18 });
  }
  moveEnd(mv) {
    const o = this.order;
    if (this.on && o && this.watch === o.id && o.kind === 'piece' && mv.piece.name === o.target && this.ctx.alive(o.target)) this.say([ID.NOW_SHOOT], { prio: 2, tag: 'now', cd: 6 });
    this.watch = 0;
  }
  /** Random mission events (src/events.js state names). */
  event(name) {
    if (!this.on) return;
    if (name === 'sniper-search') this.say([ID.LOOKING_FOR_YOU], { prio: 1, tag: 'ev', cd: 4 });
    else if (name === 'sniper-lock') this.say([this._pick([ID.TAKE_COVER, ID.HIDE_BEHIND])], { prio: 2, tag: 'ev', cd: 0 });
    else if (name === 'sniper-evaded') this.say([ID.THEY_DIDNT_SEE_YOU], { prio: 1, tag: 'ev', cd: 0 });
    else if (name === 'inspector-telegraph') this.say([ID.CHOPPER], { prio: 2, tag: 'ev', cd: 0 });
    else if (name === 'inspector-end') this.say([ID.CLOSE_ONE], { prio: 0, tag: 'ev', cd: 0 });
  }
  /** The player took damage. */
  hurt(hp, max) {
    if (!this.on || hp <= 0) return;
    if (hp <= max * 0.25 && !this.flags.stay) { this.flags.stay = true; this.say([ID.STAY_WITH_ME], { prio: 2, tag: 'hurt', cd: 0 }); }
    else if (hp <= max * 0.5 && !this.flags.hurt) { this.flags.hurt = true; this.say([ID.YOURE_HURT], { prio: 2, tag: 'hurt', cd: 0 }); }
    else this.say([ID.CLOSE_ONE], { prio: 1, tag: 'close', cd: 6 });
  }
  /** Mission failed (sniper, inspector, crushed). */
  failed() { if (this.on) { this.order = null; this.hooks.order?.(null); this.say([ID.WE_LOST], { prio: 2 }); } }
  /** The bots finished their game. */
  gameOver(st) {
    if (!this.on) return;
    this.order = null; this.hooks.order?.(null);
    const id = st.result === 'timeout' ? ID.TIMES_UP : st.winner === 'White' ? ID.MISSION_COMPLETE : st.winner === 'Black' ? ID.WE_LOST : ID.CANT_TELL_WINNING;
    this.say([id], { prio: 2 });
  }

  // ---------- background chatter ----------
  _watchStats(dt, ctx) {
    const f = this.flags, ammo = ctx.ammo ?? 36;
    if (ammo <= 0 && !f.out) { f.out = true; this.say([ID.OUT_OF_AMMO], { prio: 2, tag: 'ammo', cd: 6 }); }
    else if (ammo <= 6 && ammo > 0 && !f.last) { f.last = true; this.say([ID.LAST_BULLETS], { prio: 1, tag: 'ammo', cd: 6 }); }
    if (ammo > 6) { f.out = false; f.last = false; }
    if (ctx.hp != null && ctx.hp >= (ctx.maxHp ?? 100) * 0.85) { f.hurt = false; f.stay = false; }
    this.aimT = this.aimed ? this.aimT + dt : 0;
    if (this.aimT > 0.6) { this.aimT = 0; this.say([ID.HOLD_FIRE], { prio: 1, tag: 'friendly', cd: 9 }); }
  }
  _material() {
    const b = this.ctx.brain; if (!b) return 0;
    let s = 0; for (const p of Object.values(b.pieces)) if (!p.removed) s += p.color === 'White' ? VAL[p.type] : -VAL[p.type];
    return s;
  }
  _yap(ctx) {
    if (this.speaking || this.now < this.silenceUntil) { this.yapAt = this.now + 1; return; }
    this.yapAt = this.now + between(this.rng, this.cfg.yap);
    const opts = [[[ID.WEIRDEST_JOB], 1], [[ID.WHY_HUNTING], 1], [[ID.DONT_TELL], 1], [[ID.WRITING_THAT_DOWN], 0.5]];
    const diff = this._material();
    if (Math.abs(diff) < 150) opts.push([[ID.CANT_TELL_WINNING], 2]);
    if (!ctx.moving) opts.push([[this._pick([ID.KEEP_MOVING, ID.KEEP_MOVING2])], 2], [[this._pick([ID.STAY_LOW, ID.STAY_LOW2])], 1]);
    if (ctx.edge) opts.push([[ID.GO_MIDDLE], 2]);
    const fresh = opts.filter(([ids]) => !this.recentIds.includes(ids[0]));
    const pool = fresh.length ? fresh : opts;
    let r = this.rng() * pool.reduce((s, [, w]) => s + w, 0), ids = pool[0][0];
    for (const [i, w] of pool) { r -= w; if (r <= 0) { ids = i; break; } }
    if (this.say(ids, { prio: 0, tag: 'yap', cd: 0 })) { this.recentIds.push(ids[0]); if (this.recentIds.length > 4) this.recentIds.shift(); }
  }
}
