// Run: node tests/boss.test.mjs
import fs from 'node:fs';
import { Boss } from '../src/boss/boss.js';
import { advise, describe, threats, alive, REL } from '../src/boss/advisor.js';
import { LINES, ID, END, MID, joinText, lineUrl } from '../src/boss/lines.js';
import { BOSS } from '../src/boss/config.js';
import { Chess } from '../src/chess.js';

let fails = 0;
const ok = (label, cond) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); };
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const text = (ids) => ids.reduce((t, id) => joinText(t, LINES[id].text), '');

// a boss wired to a recording stub: log = every clip id that started, ammo = rounds handed out
function rig(seed = 1, { brain = Chess.standard(), config = BOSS, confusion } = {}) {
  const log = [], gave = [], orders = [];
  const dead = new Set();
  const boss = new Boss({ rng: seeded(seed), config: { ...config, ...(confusion != null ? { confusion } : {}) }, hooks: {
    clip: (c) => log.push(c.id), giveAmmo: (n) => gave.push(n), order: (o) => orders.push(o),
  } });
  const ctx = { brain, active: true, ammo: 36, hp: 100, maxHp: 100, moving: true, edge: false, alive: (n) => !dead.has(n), dist: () => 10 };
  const run = (secs, dt = 0.05) => { for (let t = 0; t < secs; t += dt) boss.update(dt, ctx); };
  return { boss, ctx, log, gave, orders, dead, run };
}
const start = (r) => { r.boss.start(); r.run(3); r.boss.landed(); r.run(12); };

{ // every clip has a text, a length, and an mp3 on disk
  const ids = Object.keys(LINES).map(Number);
  ok('86 clips with text + length', ids.length === 86 && ids.every((i) => LINES[i].text && LINES[i].len > 0));
  ok('every clip has its mp3', ids.every((i) => fs.existsSync(new URL('../' + lineUrl(i), import.meta.url))));
}
{ // clips glue into one sentence
  ok('template: "Shoot the enemy rook, next to our king."', text([ID.SHOOT_THE, ID.ENEMY, MID.Rook, ID.NEXT_TO_OUR, END.King]) === 'Shoot the enemy rook, next to our king.');
  ok('template: protect line', text([ID.PROTECT_OUR, MID.Queen, ID.SHOOT_THE_ONE_ATTACKING]) === 'Protect our queen, shoot the one attacking it!');
}
{ // speech: clips play in order, one after the other
  const r = rig(); const seen = []; r.boss.hooks.clip = (c) => seen.push([c.id, c.full]);
  r.boss.start(); r.run(5);
  ok('start(): "Okay, drop in. Stay sharp."', seen[0]?.[0] === ID.DROP_IN && seen[0][1] === 'Okay, drop in. Stay sharp.');
  let last = null; r.boss.hooks.clip = (c) => { last = c; };
  r.boss.say([ID.SHOOT_THE, ID.ENEMY, MID.Pawn]); r.run(3);
  ok('multi-clip sentence builds the caption', last.full === 'Shoot the enemy pawn,' && last.last);
}
{ // priorities: urgent cuts in, idle chatter is dropped while he talks
  const r = rig(); let cut = 0; r.boss.hooks.cancel = () => cut++;
  r.boss.say([ID.WEIRDEST_JOB]); r.run(0.2);
  ok('prio 0 dropped while busy', r.boss.say([ID.DONT_TELL], { prio: 0 }) === false);
  r.boss.say([ID.MOVE], { prio: 2 }); r.run(0.1);
  ok('urgent line cuts the current one', cut === 1 && r.log[r.log.length - 1] === ID.MOVE);
}
{ // after landing he gives an order, with the marker target; finishing it pays ammo
  const r = rig(5, { confusion: 0 }); start(r);
  const o = r.boss.order;
  ok('order issued after landing', o && o.kind === 'piece' && o.color === 'Black' && o.ids.length >= 2);
  ok('order is spoken with real clips', o.ids.every((i) => LINES[i]) && r.log.includes(o.ids[0]));
  r.boss.pieceKilled({ name: o.target, type: o.type, color: 'Black' }); r.run(6);
  ok('completing it pays ammo', r.gave.length === 1 && r.gave[0] === BOSS.ammoReward[o.type]);
  ok('says "Here, take some ammo."', r.log.includes(ID.TAKE_AMMO));
  r.run(30);
  ok('next order follows', r.boss.order && r.boss.order.id !== o.id);
}
{ // wrong piece / friendly fire / king
  const r = rig(5, { confusion: 0 }); start(r); const o = r.boss.order;
  const other = Object.values(r.ctx.brain.pieces).find((p) => p.color === 'Black' && p.name !== o.target && p.type !== 'King');
  r.boss.pieceKilled({ name: other.name, type: other.type, color: 'Black' }); r.run(4);
  ok('other piece: "That\'s not what I asked."', r.log.includes(ID.NOT_WHAT_I_ASKED) && !!r.boss.order && r.gave.length === 0);
  r.boss.friendlyFire('Queen', false); r.run(4);
  ok('shooting our queen: "Don\'t shoot our queen!"', r.log.includes(ID.DONT_SHOOT_QUEEN));
  r.boss.friendlyFire('Pawn', true); r.run(3);
  ok('losing a piece to you: "Hey! That was ours!"', r.log.includes(ID.THAT_WAS_OURS));
  r.boss.shotKing(); r.run(3);
  ok('shooting the king: "That\'s the king..."', r.log.includes(ID.THATS_THE_KING));
}
{ // the bots take the target first / the time runs out
  const r = rig(8, { confusion: 0 }); start(r); const o = r.boss.order;
  r.dead.add(o.target); r.run(2);
  ok('bots got it first: "Too late. They got it first."', r.log.includes(ID.TOO_LATE) && !r.boss.order);
  const r2 = rig(9, { confusion: 0 }); start(r2); const o2 = r2.boss.order; r2.run(BOSS.orderTime + 2);
  ok('time runs out: "Forget it. New plan."', r2.log.includes(ID.FORGET_IT) && r2.boss.order?.id !== o2.id);
}
{ // danger: standing where a piece will move
  const r = rig(2, { confusion: 0 }); start(r);
  r.boss.warn({ piece: { name: 'x' } }, true); r.run(2);
  ok('player in the path: urgent "Move!" style line', [ID.MOVE, ID.MOVE2, ID.GET_OUT, ID.WATCH_OUT, ID.GUN_LOCKED_RUN].includes(r.log[r.log.length - 1]));
  const t = r.boss.order.target, mv = { piece: { name: t } };
  r.run(3); r.boss.warn(mv, false); r.run(3);
  ok('target about to move: "Wait for it..."', r.log.includes(ID.WAIT_FOR_IT));
  r.boss.moveEnd(mv); r.run(2);
  ok('...then "Now! Shoot!"', r.log.includes(ID.NOW_SHOOT));
}
{ // events, health, ammo
  const r = rig(3, { confusion: 0 }); start(r);
  r.boss.event('inspector-telegraph'); r.run(4); ok('inspector: "Chopper coming..."', r.log.includes(ID.CHOPPER));
  r.boss.event('sniper-lock'); r.run(3); ok('sniper lock: take cover / hide', r.log.includes(ID.TAKE_COVER) || r.log.includes(ID.HIDE_BEHIND));
  r.boss.hurt(50, 100); r.run(3); ok('half HP: "You\'re hurt."', r.log.includes(ID.YOURE_HURT));
  r.ctx.ammo = 0; r.run(2); ok('no ammo: "You\'re out of ammo."', r.log.includes(ID.OUT_OF_AMMO));
  r.boss.gameOver({ result: 'checkmate', winner: 'White' }); r.run(3); ok('we won: "Mission complete."', r.log.includes(ID.MISSION_COMPLETE));
}
{ // CONFUSED: with no chess brain, or when he fumbles on purpose, he never freezes: he says something and ends up with a usable order
  let stuck = 0, spoke = 0, kinds = new Set();
  for (let s = 1; s <= 120; s++) {
    const r = rig(s, { brain: s % 2 ? null : Chess.standard(), confusion: s % 2 ? 0 : 1 }); start(r); r.run(15);
    if (!r.boss.order) stuck++; else kinds.add(r.boss.order.kind);
    if (r.log.some((i) => [ID.GIVE_ME_A_SECOND, ID.WHICH_ONE, ID.FORGET_IT, ID.UHH_SHOOT_THE, ID.JUST_SHOOT_SOMETHING].includes(i))) spoke++;
  }
  ok('confused boss always ends up with an order (120 runs, 0 stuck)', stuck === 0);
  ok('confused boss says his fallback lines', spoke === 120);
  ok('fallback orders: guess / shoot-something (and real ones after a retry)', kinds.has('any') || kinds.has('type'));
  const r = rig(4, { brain: null }); start(r);
  const any = r.boss.order; r.boss.pieceKilled({ name: 'Pawn_Black_01', type: 'Pawn', color: 'Black' }); r.run(5);
  ok('"just shoot something": any enemy piece completes it', any.kind === 'any' && r.gave.length === 1 && r.gave[0] === BOSS.ammoReward.any);
}
{ // the advisor
  const g = Chess.standard(); const q = advise(g, { rng: seeded(1), ammo: 36 });
  ok('advisor picks a Black piece, never a king', q && q.color === 'Black' && q.type !== 'King');
  let queens = 0; for (let s = 1; s <= 30; s++) if (advise(g, { rng: seeded(s), ammo: 10 }).type === 'Queen') queens++;
  ok('low ammo: no order he cannot afford (queen)', queens === 0);
  ok('no brain / no enemies: null', advise(null) === null && advise(Chess.fromFEN('4k3/8/8/8/8/8/8/4K3 w - -')) === null);
  // hanging piece: Black queen attacks an unprotected White rook -> he points at the attacker
  const t = threats(Chess.fromFEN('4k3/8/8/8/q7/8/8/R3K3 w - -'));
  ok('threats(): queen a4 attacks the loose rook a1 / gives no check', Object.values(t).some((x) => x.threat?.victim.type === 'Rook'));
  const chk = threats(Chess.fromFEN('4k3/8/8/8/8/8/4r3/4K3 w - -'));
  ok('threats(): the rook that gives check is flagged', Object.values(chk).some((x) => x.checker));
  const a = advise(Chess.fromFEN('4k3/8/8/8/8/8/4r3/4K3 w - -'), { rng: seeded(2), ammo: 36 });
  ok('in check: he orders the checking rook', a.type === 'Rook' && a.kind === 'checker');
}
{ // descriptions are TRUE: a relation / "only one left" description only fits the ordered piece
  let checked = 0, bad = 0; const rng = seeded(77);
  for (let game = 0; game < 40; game++) {
    const g = Chess.standard();
    for (let ply = 0; ply < 6 + game; ply++) { const mv = g.legalMoves(); if (!mv.length) break; g.play(mv[Math.floor(rng() * mv.length)]); }
    if (g.status().over) continue;
    const foes = alive(g).filter((p) => p.color === 'Black' && p.type !== 'King');
    if (!foes.length) continue;
    const th = threats(g);
    for (const e of foes) for (let k = 0; k < 4; k++) {
      const d = describe(g, e, th[e.name], rng); checked++;
      const same = foes.filter((x) => x.type === e.type);
      if (d.how === 'unique' && same.length !== 1) bad++;
      const m = /^(nextTo|inFront|behind|near):(White|Black):(\w+)$/.exec(d.how);
      if (m) {
        const anchors = alive(g).filter((a) => a.color === m[2] && a.type === m[3] && a !== e);
        if (!anchors.some((a) => REL[m[1]](e, a))) bad++;                                          // true for the target...
        if (same.some((x) => x !== e && anchors.some((a) => a !== x && REL[m[1]](x, a)))) bad++;   // ...and for nobody else of its kind
      }
      if (!d.ids.every((i) => LINES[i])) bad++;
    }
  }
  ok(`descriptions are accurate (${checked} checked)`, checked > 200 && bad === 0);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
