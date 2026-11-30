// The boss's brain: looks at the chess position and picks the enemy piece whose removal helps OUR side (White) the most,
// then describes it with recorded clips so the player can tell which one it means. Pure logic (uses the chess brain + bot eval), no DOM.
import { Chess } from '../chess.js';
import { evaluate } from '../bot.js';
import { shotsToKill } from '../balance.js';
import { END, MID, ID } from './lines.js';

const OURS = 'White', THEIRS = 'Black';
const VAL = { Pawn: 100, Knight: 320, Bishop: 330, Rook: 500, Queen: 900, King: 0 };
const file = (p) => p.sq & 7, rank = (p) => p.sq >> 3, front = (p) => (p.color === OURS ? 1 : -1);
const cheb = (a, b) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));
const pick = (rng, a) => a[Math.floor(rng() * a.length)];

export const REL = {
  nextTo: (t, a) => cheb(t, a) === 1,
  inFront: (t, a) => file(t) === file(a) && rank(t) === rank(a) + front(a),
  behind: (t, a) => file(t) === file(a) && rank(t) === rank(a) - front(a),
  near: (t, a) => { const d = cheb(t, a); return d >= 1 && d <= 2; },
};

export const alive = (brain) => Object.values(brain.pieces).filter((p) => !p.removed && brain.board[p.sq] === p);

/** What does each enemy piece threaten right now? { threat:{value,victim}|null, checker:boolean } per piece name. */
export function threats(brain) {
  const out = {};
  const enemies = alive(brain).filter((p) => p.color === THEIRS);
  for (const e of enemies) out[e.name] = { threat: null, checker: false };
  for (const m of brain.pseudo(THEIRS)) {
    if (!m.capture || m.capture.color !== OURS) continue;
    const defended = brain.attacked(m.capture.sq, OURS);              // we cover that square
    const value = VAL[m.capture.type] - (defended ? VAL[m.piece.type] : 0);
    const t = out[m.piece.name];
    if (t && value > 0 && (!t.threat || value > t.threat.value)) t.threat = { value, victim: m.capture };
  }
  const wk = brain.king[OURS];
  if (wk && brain.attacked(wk.sq, THEIRS)) {                           // we are in check: which piece gives it?
    for (const e of enemies) {
      const sq = e.sq; brain.board[sq] = null;
      const still = brain.attacked(wk.sq, THEIRS);
      brain.board[sq] = e;
      if (!still) out[e.name].checker = true;
    }
  }
  return out;
}

const evalWhite = (g) => { g.turn = OURS; return evaluate(g); };

/**
 * Pick the order. Returns null when the boss has nothing sensible (no brain, no enemy piece he can order) -> he gets confused.
 * @returns {{target:string,type:string,color:string,square:string,ids:number[],kind:string,why:string,uncertain:boolean}|null}
 */
export function advise(brain, { ammo = 36, rng = Math.random, skip = [] } = {}) {
  if (!brain || !brain.king?.[OURS] || !brain.king?.[THEIRS]) return null;
  const all = alive(brain), enemies = all.filter((p) => p.color === THEIRS && p.type !== 'King' && !skip.includes(p.name));
  if (!enemies.length) return null;
  const th = threats(brain), base = evalWhite(Chess.fromSnapshot(brain.snapshot()));
  const scored = enemies.map((e) => {
    const g = Chess.fromSnapshot(brain.snapshot()); g.removePiece(e.name);
    const gain = evalWhite(g) - base;                                  // how much better it is for us with that piece gone
    const t = th[e.name], shots = shotsToKill(e.type);
    const affordable = shots * 0.55 <= ammo;                           // a queen needs most of a magazine
    const score = gain + 1.3 * (t.threat?.value ?? 0) + (t.checker ? 500 : 0) - shots * 6 + (affordable ? 0 : -5000) + rng() * 30;
    return { e, score, t };
  }).sort((a, b) => b.score - a.score);
  // a boss that can say clearly WHICH piece he means sounds more sure: give those a bonus over the "Uhh... shoot the rook" kind
  for (const c of scored.slice(0, 5)) { c.d = describe(brain, c.e, c.t, rng); if (c.d.uncertain) c.score -= 150; }
  const top = scored.slice(0, 5).sort((a, b) => b.score - a.score).slice(0, 3), r = rng();
  const chosen = top[r < 0.6 || top.length < 2 ? 0 : r < 0.9 || top.length < 3 ? 1 : 2];
  const d = chosen.d;
  return {
    target: chosen.e.name, type: chosen.e.type, color: chosen.e.color, square: sqLabel(chosen.e),
    ids: d.ids, kind: chosen.t.checker ? 'checker' : chosen.t.threat ? 'attack' : 'value', why: d.how, uncertain: d.uncertain,
  };
}
const sqLabel = (p) => 'abcdefgh'[file(p)] + (rank(p) + 1);

/** Words for one target. Prefers a description that matches ONLY that piece; falls back to "Uhh... shoot the pawn." (the marker still shows which). */
export function describe(brain, target, th, rng = Math.random) {
  const all = alive(brain), foes = all.filter((p) => p.color === THEIRS && p.type === target.type);
  const options = [];                                                    // { w: weight, ids, how }
  const prefix = () => (rng() < 0.5 ? [ID.KILL_THE_ENEMY, MID[target.type]] : [ID.SHOOT_THE, ID.ENEMY, MID[target.type]]);

  if (foes.length === 1) {                                              // only one of this kind left on their side
    options.push({ w: 3, how: 'unique', ids: rng() < 0.5 ? [ID.KILL_THE_ENEMY, END[target.type]] : [ID.SHOOT_THE, ID.ENEMY, END[target.type]] });
  }
  if (th?.threat) {                                                     // it is about to take one of our pieces
    const v = th.threat.victim;
    const attackedSame = all.filter((p) => p.color === OURS && p.type === v.type && p !== v && attackedByThem(brain, p));
    if (!attackedSame.length) options.push({ w: 4, how: 'protect', ids: [ID.PROTECT_OUR, MID[v.type], ID.SHOOT_THE_ONE_ATTACKING] });
  }
  if (th?.threat || th?.checker) options.push({ w: 2, how: 'attacking', ids: [ID.THAT, MID[target.type], ID.IS_ATTACKING_US] });

  // relations to another piece, kept only if no OTHER enemy piece of the same kind fits the same description
  const rels = [];
  for (const rel of ['nextTo', 'inFront', 'behind', 'near']) {
    for (const side of [OURS, THEIRS]) {
      if (rel === 'nextTo' && side !== OURS) continue;                  // recorded: "next to our ..."
      if (rel === 'inFront' && side !== THEIRS) continue;               // recorded: "in front of the enemy ..."
      for (const at of Object.keys(END)) {
        const anchors = all.filter((a) => a.color === side && a.type === at && a !== target);
        if (!anchors.length || !anchors.some((a) => REL[rel](target, a))) continue;
        const clash = foes.some((x) => x !== target && anchors.some((a) => a !== x && REL[rel](x, a)));
        if (clash) continue;
        const who = side === OURS ? ID.OUR : ID.ENEMY;
        const tail = rel === 'nextTo' ? [ID.NEXT_TO_OUR, END[at]]
          : rel === 'inFront' ? [ID.IN_FRONT_OF_THE, ID.ENEMY, END[at]]
          : rel === 'behind' ? [ID.BEHIND, who, END[at]] : [ID.NEAR, who, END[at]];
        rels.push({ w: 2, how: `${rel}:${side}:${at}`, ids: [...prefix(), ...tail] });
      }
    }
  }
  while (rels.length > 4) rels.splice(Math.floor(rng() * rels.length), 1);
  const sure = options.some((o) => o.how === 'unique');                // "the enemy queen" says it all: extra descriptions only for variety
  for (const r of rels) { if (sure) r.w = 0.4; options.push(r); }

  if (!options.length) return { ids: [ID.UHH_SHOOT_THE, END[target.type]], how: 'guess', uncertain: true };
  let total = options.reduce((s, o) => s + o.w, 0), r = rng() * total;
  for (const o of options) { r -= o.w; if (r <= 0) return { ids: o.ids, how: o.how, uncertain: false }; }
  return { ids: options[0].ids, how: options[0].how, uncertain: false };
}

function attackedByThem(brain, p) { return brain.attacked(p.sq, THEIRS); }
