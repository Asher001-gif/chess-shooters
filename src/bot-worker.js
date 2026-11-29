// Runs the bot search off the main thread so a move never causes a dropped frame.
import { Chess } from './chess.js';
import { chooseMove } from './bot.js';

self.onmessage = (e) => {
  const { id, snap, opts } = e.data;
  const g = Chess.fromSnapshot(snap);
  const m = chooseMove(g, opts);
  self.postMessage({ id, uci: m ? g.uci(m) : null });
};
