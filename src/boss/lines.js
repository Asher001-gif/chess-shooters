// Boss voice lines: the 86 recorded clips (assets/boss/NN.mp3, radio effect already applied).
// Each clip has its written text, so captions work without sound and a clip that fails to load still "speaks" (captions only).
// Some clips are TEMPLATE PIECES that the boss glues into one sentence, e.g. SHOOT_THE + ENEMY + MID.Rook + NEXT_TO_OUR + END.King
// -> "Shoot the enemy rook, next to our king."   (END = piece name that ends a sentence, MID = piece name followed by a comma)

// [id, written text, length in seconds]
const TABLE = [
  [1, "Pawn.", 0.46],
  [2, "Knight.", 0.52],
  [3, "Bishop.", 0.53],
  [4, "Rook.", 0.45],
  [5, "Queen.", 0.52],
  [6, "King.", 0.44],
  [7, "Pawn,", 0.46],
  [8, "Knight,", 0.51],
  [9, "Bishop,", 0.57],
  [10, "Rook,", 0.41],
  [11, "Queen,", 0.49],
  [12, "King,", 0.44],
  [13, "Enemy", 0.47],
  [14, "Our", 0.47],
  [15, "Behind", 0.5],
  [16, "Near", 0.51],
  [17, "Kill the enemy", 0.85],
  [18, "Shoot the", 0.68],
  [19, "next to our", 0.85],
  [20, "in front of the", 0.81],
  [21, "That", 0.48],
  [22, "is attacking us! Shoot it!", 1.76],
  [23, "Protect our", 0.95],
  [24, "Shoot the one attacking it!", 1.45],
  [25, "Uhh... shoot the", 1.51],
  [26, "Finish it!", 0.74],
  [27, "Good shot!", 0.66],
  [28, "Target down.", 0.91],
  [29, "Too late. They got it first.", 1.89],
  [30, "Hey! That was ours!", 1.5],
  [31, "Don't shoot our queen!", 1.31],
  [32, "That's the king. You can't shoot him.", 2.13],
  [33, "Seriously?", 0.81],
  [34, "Move! Move! Move!", 1.06],
  [35, "Watch out! It's coming!", 1.43],
  [36, "Get out of there!", 0.87],
  [37, "Chopper coming. Stay out of the light!", 2.18],
  [38, "They're looking for you. Stay low!", 1.98],
  [39, "Reload!", 0.58],
  [40, "Okay, drop in. Stay sharp.", 2.09],
  [41, "Good. You're down. Listen for my orders.", 2.45],
  [42, "Mission complete. Good work.", 1.83],
  [43, "We lost. Pull out!", 1.45],
  [44, "Time's up. Get out of there!", 1.67],
  [45, "Stay low.", 0.76],
  [46, "Keep moving!", 0.74],
  [47, "Get closer. You're too far away.", 2.29],
  [48, "Hold your fire.", 0.84],
  [49, "Wait for it...", 0.72],
  [50, "Now! Shoot!", 1.12],
  [51, "Take cover!", 0.69],
  [52, "Hide behind something big.", 1.38],
  [53, "Go to the middle.", 0.78],
  [54, "They're moving. Get ready.", 1.62],
  [55, "Window's closing!", 1.06],
  [56, "Clock's ticking.", 0.9],
  [57, "Gun's locked. Run!", 1.59],
  [58, "Last bullets. Make them count.", 2.08],
  [59, "You're out of ammo.", 0.91],
  [60, "Here, take some ammo.", 1.22],
  [61, "You're hurt. Be careful.", 1.73],
  [62, "Stay with me!", 0.96],
  [63, "You're back in. Don't die again.", 2.15],
  [64, "Nice!", 0.7],
  [65, "You missed.", 0.69],
  [66, "Stop wasting bullets!", 1.55],
  [67, "What are you doing?", 0.9],
  [68, "That's not what I asked.", 1.33],
  [69, "Okay, I'm just writing that down.", 1.87],
  [70, "Close one!", 0.76],
  [71, "Heh, they didn't see you.", 1.37],
  [72, "Uhh... give me a second.", 1.45],
  [73, "I don't know. Just shoot something.", 2.15],
  [74, "Wait, which one was that?", 1.23],
  [75, "Forget it. New plan.", 1.39],
  [76, "Are you even listening?", 1.06],
  [77, "This is the weirdest job I've ever had.", 2.15],
  [78, "Why are we hunting chess pieces?", 1.79],
  [79, "I can't tell who's winning.", 1.34],
  [80, "Don't tell anyone about this.", 1.63],
  [81, "Nice!", 0.7],
  [82, "Move! Move! Move!", 1.26],
  [83, "Stay low.", 0.8],
  [84, "You missed.", 0.67],
  [85, "Good shot!", 0.74],
  [86, "Keep moving!", 0.76],
];

export const LINES = {};
for (const [id, text, len] of TABLE) LINES[id] = { id, text, len };
export const lineUrl = (id) => `assets/boss/${String(id).padStart(2, '0')}.mp3`;

export const END = { Pawn: 1, Knight: 2, Bishop: 3, Rook: 4, Queen: 5, King: 6 };       // "Pawn."
export const MID = { Pawn: 7, Knight: 8, Bishop: 9, Rook: 10, Queen: 11, King: 12 };    // "Pawn,"

export const ID = {
  ENEMY: 13, OUR: 14, BEHIND: 15, NEAR: 16, KILL_THE_ENEMY: 17, SHOOT_THE: 18, NEXT_TO_OUR: 19, IN_FRONT_OF_THE: 20,
  THAT: 21, IS_ATTACKING_US: 22, PROTECT_OUR: 23, SHOOT_THE_ONE_ATTACKING: 24, UHH_SHOOT_THE: 25, FINISH_IT: 26,
  GOOD_SHOT: 27, TARGET_DOWN: 28, TOO_LATE: 29, THAT_WAS_OURS: 30, DONT_SHOOT_QUEEN: 31, THATS_THE_KING: 32, SERIOUSLY: 33,
  MOVE: 34, WATCH_OUT: 35, GET_OUT: 36, CHOPPER: 37, LOOKING_FOR_YOU: 38, RELOAD: 39, DROP_IN: 40, YOURE_DOWN: 41,
  MISSION_COMPLETE: 42, WE_LOST: 43, TIMES_UP: 44, STAY_LOW: 45, KEEP_MOVING: 46, GET_CLOSER: 47, HOLD_FIRE: 48,
  WAIT_FOR_IT: 49, NOW_SHOOT: 50, TAKE_COVER: 51, HIDE_BEHIND: 52, GO_MIDDLE: 53,
  THEYRE_MOVING: 54, WINDOW_CLOSING: 55, CLOCK_TICKING: 56, GUN_LOCKED_RUN: 57, LAST_BULLETS: 58, OUT_OF_AMMO: 59, TAKE_AMMO: 60,
  YOURE_HURT: 61, STAY_WITH_ME: 62, BACK_IN: 63, NICE: 64, YOU_MISSED: 65, STOP_WASTING: 66, WHAT_ARE_YOU_DOING: 67,
  NOT_WHAT_I_ASKED: 68, WRITING_THAT_DOWN: 69, CLOSE_ONE: 70, THEY_DIDNT_SEE_YOU: 71, GIVE_ME_A_SECOND: 72, JUST_SHOOT_SOMETHING: 73,
  WHICH_ONE: 74, FORGET_IT: 75, ARE_YOU_LISTENING: 76, WEIRDEST_JOB: 77, WHY_HUNTING: 78, CANT_TELL_WINNING: 79, DONT_TELL: 80,
  NICE2: 81, MOVE2: 82, STAY_LOW2: 83, YOU_MISSED2: 84, GOOD_SHOT2: 85, KEEP_MOVING2: 86,
};

/** Seconds a list of clips takes to say (with the small gap between clips). */
export const sayTime = (ids, gap = 0.05) => ids.reduce((s, id) => s + (LINES[id]?.len ?? 1) + gap, 0);

/** Glue clip texts into one caption. A clip that continues a sentence starts in lower case ("Pawn," -> "pawn,"). */
export function joinText(prev, text) {
  if (!prev) return text;
  const cont = !/[.!?]\s*$/.test(prev.trim());
  const t = cont ? text[0].toLowerCase() + text.slice(1) : text;
  return prev + ' ' + t;
}
