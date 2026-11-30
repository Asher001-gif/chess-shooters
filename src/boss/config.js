// Boss tuning in one place. Pure data (no DOM / three.js).
export const BOSS = {
  orderTime: 55,                 // seconds you get to finish an order
  firstOrderDelay: 1.6,          // after the "you're down" line
  nextOrderGap: [4, 8],          // pause after an order ends before the next one
  // Rounds the boss hands over when you finish an order (on top of the normal refill for shooting a piece off the board; the magazine still caps at 36)
  ammoReward: { Pawn: 3, Knight: 6, Bishop: 6, Rook: 9, Queen: 18, any: 3 },
  confusion: 0.1,                // chance the boss fumbles an order on purpose ("Uhh... give me a second") and does something else
  gap: 0.03,                     // seconds between the clips of one sentence
  minSilence: 2.5,               // low-priority chatter waits this long after he stopped talking
  yap: [16, 28],                 // seconds of quiet before he rambles on his own
  holdCaption: 1.6,              // caption stays this long after the last word
  typeCps: 38,                   // typing speed cap (characters / second); captions finish with the clip
  tooFar: 24,                    // metres from the target before "Get closer"
  volume: 0.9,
};
