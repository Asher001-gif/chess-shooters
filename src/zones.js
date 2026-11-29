// Damage zones + invisible walls. Pure logic (no DOM / three.js) so tests/zones.test.mjs can check it.
// Squares are brain indices: file + 8 * (rank - 1), a1 = 0.

const line = (from, to) => {
  const df = Math.sign((to & 7) - (from & 7)), dr = Math.sign((to >> 3) - (from >> 3)), out = [];
  let f = from & 7, r = from >> 3;
  while (f !== (to & 7) || r !== (to >> 3)) { f += df; r += dr; out.push(f + r * 8); }
  return out;
};

/** Squares a move is dangerous on: everything it passes over and lands on (not the square it leaves).
 *  A knight has no path: only its landing square. Castling adds the rook's path. */
export function pathSquares(mv) {
  if (mv.piece.type === 'Knight') return [mv.to];
  const out = line(mv.from, mv.to);
  if (mv.castle) out.push(...line(mv.castle.rf, mv.castle.rt));
  return out;
}

/** Is the zone live at animation progress k (0..1)? Sliders hurt during the whole move; a knight only once it has landed. */
export const zoneActive = (mv, k) => (mv.piece.type === 'Knight' ? k >= 0.4 : true);

/** Square index under a world position (-1 = off the board). One square = sq metres, board centred on the origin. */
export function squareAt(x, z, sq = 4) {
  const f = Math.round(z / sq + 3.5), r = Math.round(x / sq + 3.5);
  return (f < 0 || f > 7 || r < 0 || r > 7) ? -1 : f + r * 8;
}

/**
 * Invisible walls round the whole board edge + a catch zone below. Mutates pos.
 * - hard (you are on the board): a solid wall at +-limit, any height, so nobody walks off or sticks in a gap.
 * - not hard (still dropping off the flying platform): once clear of the platform you are pushed in over the board,
 *   so you land on the board instead of falling past it.
 * - below catchY: returns 'caught' (the caller puts you back on the platform).
 */
export function containPlayer(pos, { limit, wallTopY, catchY, hard, dt = 0.016, pushSpeed = 24 }) {
  if (pos.y < catchY) return 'caught';
  if (hard) {
    pos.x = Math.max(-limit, Math.min(limit, pos.x)); pos.z = Math.max(-limit, Math.min(limit, pos.z));
  } else if (pos.y < wallTopY) {
    const step = pushSpeed * dt;
    for (const a of ['x', 'z']) {
      const over = Math.abs(pos[a]) - limit;
      if (over > 0) pos[a] -= Math.sign(pos[a]) * Math.min(over, step);
    }
  }
  return 'ok';
}
