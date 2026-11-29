// Game balance in one place. Pure data + tiny helpers (no DOM / three.js) so tests/balance.test.mjs can check it.
//
// We tune in WINDOWS, not numbers. One window = the telegraphed warning before a bot move (Director warnTime, 1.0 s):
// how long you can keep a piece under fire before it moves. "A pawn dies in ~1.5 windows, a queen in ~8-10."
//
// The one lever is HP (about 3x the old values; a pawn is 2x so it still lands near 1.5 windows).
// Gun fire rate, damage and magazine are NOT touched, so the numbers below follow directly from HP.

export const MAG = 17;                 // magazine size (+1 in the chamber after a normal reload)
export const FIRE_MS = 260;            // gun: ms between shots
export const WINDOW_S = 1.0;           // one window, seconds (= Director warnTime)

export const HP = { Pawn: 6, Knight: 18, Bishop: 18, Rook: 24, Queen: 36, King: Infinity };   // King can't be shot
export const DAMAGE = 1;               // body shot
export const CRIT_MULT = 2.5;          // weak point (upper 28% of a piece): 2-3x

// Ammo is finite: a magazine + a reserve. Objectives (shooting an enemy piece off the board) refill the reserve.
export const START_RESERVE = 36;       // 2 spare magazines
export const RESERVE_MAX = 90;
export const REFILL = { Pawn: 6, Knight: 12, Bishop: 12, Rook: 18, Queen: 36 };

// The player: dies from damage zones (a moving piece's path / a knight's landing square), never from touching a piece.
export const PLAYER = { hp: 100, zoneDamage: 50, zoneHeight: 3, regenAfter: 5, regenPerSec: 10, iframes: 0.5 };

export const shotsToKill = (type, crit = false) => Math.ceil(HP[type] / (DAMAGE * (crit ? CRIT_MULT : 1)));
export const windowsToKill = (type, crit = false) => shotsToKill(type, crit) * FIRE_MS / 1000 / WINDOW_S;
