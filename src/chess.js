// Chess brain (step 4a): pure rules engine, no graphics, no DOM.
// Pieces are tracked by NAME (e.g. "Knight_White_01"), never by square.
// Squares are 0..63 internally (a1=0, b1=1 ... h8=63) and "a1".."h8" in the public API.

export const FILES = 'abcdefgh';
export const sqName = (i) => FILES[i & 7] + ((i >> 3) + 1);
export const sqIndex = (s) => FILES.indexOf(s[0]) + 8 * (parseInt(s[1], 10) - 1);

const KN = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KG = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
const ORTH = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const opp = (c) => (c === 'White' ? 'Black' : 'White');

export class Chess {
  /** @param {{name:string,type:string,color:string,square:string,moved?:boolean}[]} list */
  constructor(list = [], turn = 'White') {
    this.board = new Array(64).fill(null);
    this.pieces = {};            // name -> piece (also holds removed pieces, flagged .removed)
    this.king = {};              // color -> king piece
    this.turn = turn;
    this.ep = null;              // { sq, pawn } after a double pawn push
    this.halfmove = 0;           // for the 50-move rule
    this.moveLog = [];           // e.g. ['e2e4', ...]
    this.promos = ['Queen'];     // auto-queen (tests switch on all four)
    for (const d of list) {
      if (!d.square) continue;
      const p = { name: d.name, type: d.type, color: d.color, sq: sqIndex(d.square), moved: !!d.moved, removed: false };
      this.board[p.sq] = p; this.pieces[p.name] = p;
      if (p.type === 'King') this.king[p.color] = p;
    }
    this.history = [this.key()];
  }

  /** Standard starting position with the same piece names as the FBX files. */
  static standard() {
    const list = [];
    const back = ['Rook', 'Knight', 'Bishop', 'Queen', 'King', 'Bishop', 'Knight', 'Rook'];
    for (const color of ['White', 'Black']) {
      const r1 = color === 'White' ? 1 : 8, r2 = color === 'White' ? 2 : 7, cnt = {};
      back.forEach((type, f) => {
        const n = (cnt[type] = (cnt[type] || 0) + 1);
        const name = type === 'King' || type === 'Queen' ? `${type}_${color}` : `${type}_${color}_0${n}`;
        list.push({ name, type, color, square: FILES[f] + r1 });
      });
      for (let f = 0; f < 8; f++) list.push({ name: `Pawn_${color}_0${f + 1}`, type: 'Pawn', color, square: FILES[f] + r2 });
    }
    return new Chess(list);
  }

  /** Build from a FEN string (used by the perft tests). */
  static fromFEN(fen) {
    const [rows, side, cast, epS] = fen.split(' ');
    const list = [], cnt = {}, T = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
    rows.split('/').forEach((row, i) => {
      let f = 0; const rank = 8 - i;
      for (const ch of row) {
        if (/\d/.test(ch)) { f += +ch; continue; }
        const color = ch === ch.toUpperCase() ? 'White' : 'Black', type = T[ch.toLowerCase()];
        const k = type + color, n = (cnt[k] = (cnt[k] || 0) + 1);
        list.push({ name: `${type}_${color}_${String(n).padStart(2, '0')}`, type, color, square: FILES[f] + rank, moved: true });
        f++;
      }
    });
    const g = new Chess(list, side === 'w' ? 'White' : 'Black');
    const give = (flag, k, r) => { if (cast.includes(flag)) { g.king[k].moved = false; const rk = g.board[r]; if (rk) rk.moved = false; } };
    give('K', 'White', 7); give('Q', 'White', 0); give('k', 'Black', 63); give('q', 'Black', 56);
    if (epS && epS !== '-') { const sq = sqIndex(epS), pawn = g.board[sq + (g.turn === 'White' ? -8 : 8)]; if (pawn) g.ep = { sq, pawn }; }
    g.history = [g.key()];
    return g;
  }

  /** Plain-data copy of the position (for the bot worker). */
  snapshot() {
    return {
      turn: this.turn, halfmove: this.halfmove, ep: this.ep ? { sq: this.ep.sq, pawn: this.ep.pawn.name } : null,
      pieces: this.board.filter(Boolean).map((p) => ({ name: p.name, type: p.type, color: p.color, square: sqName(p.sq), moved: p.moved })),
    };
  }
  static fromSnapshot(s) {
    const g = new Chess(s.pieces, s.turn);
    g.halfmove = s.halfmove;
    g.ep = s.ep ? { sq: s.ep.sq, pawn: g.pieces[s.ep.pawn] } : null;
    return g;
  }

  // ---------- attacks / check ----------
  attacked(sq, by) {
    const b = this.board, f = sq & 7, r = sq >> 3;
    const pr = by === 'White' ? r - 1 : r + 1;
    if (pr >= 0 && pr < 8) for (const df of [-1, 1]) {
      const nf = f + df; if (nf < 0 || nf > 7) continue;
      const t = b[pr * 8 + nf]; if (t && t.color === by && t.type === 'Pawn') return true;
    }
    for (const [df, dr] of KN) {
      const nf = f + df, nr = r + dr; if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      const t = b[nr * 8 + nf]; if (t && t.color === by && t.type === 'Knight') return true;
    }
    for (const [df, dr] of KG) {
      const nf = f + df, nr = r + dr; if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      const t = b[nr * 8 + nf]; if (t && t.color === by && t.type === 'King') return true;
    }
    for (const [dirs, a, c] of [[DIAG, 'Bishop', 'Queen'], [ORTH, 'Rook', 'Queen']]) for (const [df, dr] of dirs) {
      let nf = f + df, nr = r + dr;
      while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
        const t = b[nr * 8 + nf];
        if (t) { if (t.color === by && (t.type === a || t.type === c)) return true; break; }
        nf += df; nr += dr;
      }
    }
    return false;
  }
  inCheck(color = this.turn) { return this.attacked(this.king[color].sq, opp(color)); }

  // ---------- move generation ----------
  _mv(p, to, capture, extra) {
    return { piece: p, from: p.sq, to, capture, promotion: null, double: false, epCapture: false, castle: null, ...extra };
  }
  pseudo(color) {
    const out = [], b = this.board;
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq]; if (!p || p.color !== color) continue;
      const f = sq & 7, r = sq >> 3;
      switch (p.type) {
        case 'Pawn': this._pawn(p, f, r, out); break;
        case 'Knight': this._step(p, f, r, KN, out); break;
        case 'King': this._step(p, f, r, KG, out); this._castle(p, out); break;
        case 'Bishop': this._slide(p, f, r, DIAG, out); break;
        case 'Rook': this._slide(p, f, r, ORTH, out); break;
        case 'Queen': this._slide(p, f, r, DIAG, out); this._slide(p, f, r, ORTH, out); break;
      }
    }
    return out;
  }
  _step(p, f, r, offs, out) {
    for (const [df, dr] of offs) {
      const nf = f + df, nr = r + dr; if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      const t = this.board[nr * 8 + nf];
      if (!t) out.push(this._mv(p, nr * 8 + nf, null));
      else if (t.color !== p.color && t.type !== 'King') out.push(this._mv(p, nr * 8 + nf, t));
    }
  }
  _slide(p, f, r, dirs, out) {
    for (const [df, dr] of dirs) {
      let nf = f + df, nr = r + dr;
      while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
        const t = this.board[nr * 8 + nf];
        if (!t) out.push(this._mv(p, nr * 8 + nf, null));
        else { if (t.color !== p.color && t.type !== 'King') out.push(this._mv(p, nr * 8 + nf, t)); break; }
        nf += df; nr += dr;
      }
    }
  }
  _pawn(p, f, r, out) {
    const white = p.color === 'White', dir = white ? 1 : -1, start = white ? 1 : 6, last = white ? 7 : 0, nr = r + dir;
    if (nr < 0 || nr > 7) return;
    const add = (to, cap, extra) => {
      if (nr === last) for (const pr of this.promos) out.push(this._mv(p, to, cap, { ...extra, promotion: pr }));
      else out.push(this._mv(p, to, cap, extra));
    };
    if (!this.board[nr * 8 + f]) {
      add(nr * 8 + f, null);
      if (r === start && !this.board[(r + 2 * dir) * 8 + f]) out.push(this._mv(p, (r + 2 * dir) * 8 + f, null, { double: true }));
    }
    for (const df of [-1, 1]) {
      const nf = f + df; if (nf < 0 || nf > 7) continue;
      const to = nr * 8 + nf, t = this.board[to];
      if (t && t.color !== p.color && t.type !== 'King') add(to, t);
      else if (!t && this.ep && this.ep.sq === to && this.ep.pawn.color !== p.color) add(to, this.ep.pawn, { epCapture: true });
    }
  }
  _castle(k, out) {
    const white = k.color === 'White', base = white ? 0 : 56;
    if (k.moved || k.sq !== base + 4) return;
    const by = opp(k.color), b = this.board;
    if (this.attacked(k.sq, by)) return;
    const sides = [
      { rook: base + 7, empty: [base + 5, base + 6], pass: [base + 5, base + 6], kt: base + 6, rt: base + 5 },
      { rook: base, empty: [base + 1, base + 2, base + 3], pass: [base + 3, base + 2], kt: base + 2, rt: base + 3 },
    ];
    for (const s of sides) {
      const rk = b[s.rook];
      if (!rk || rk.type !== 'Rook' || rk.color !== k.color || rk.moved) continue;
      if (s.empty.some((q) => b[q])) continue;
      if (s.pass.some((q) => this.attacked(q, by))) continue;
      out.push(this._mv(k, s.kt, null, { castle: { rook: rk, rf: s.rook, rt: s.rt } }));
    }
  }

  // ---------- make / unmake (search uses these directly) ----------
  make(m) {
    const p = m.piece;
    const u = { m, from: m.from, moved: p.moved, type: p.type, ep: this.ep, half: this.halfmove, rookMoved: false };
    if (m.capture) this.board[m.capture.sq] = null;
    this.board[m.from] = null; this.board[m.to] = p; p.sq = m.to; p.moved = true;
    if (m.promotion) p.type = m.promotion;
    if (m.castle) { const r = m.castle.rook; u.rookMoved = r.moved; this.board[m.castle.rf] = null; this.board[m.castle.rt] = r; r.sq = m.castle.rt; r.moved = true; }
    this.ep = m.double ? { sq: (m.from + m.to) >> 1, pawn: p } : null;
    this.halfmove = (u.type === 'Pawn' || m.capture) ? 0 : this.halfmove + 1;
    this.turn = opp(this.turn);
    return u;
  }
  unmake(u) {
    const m = u.m, p = m.piece;
    this.turn = opp(this.turn);
    this.board[m.to] = null; this.board[u.from] = p; p.sq = u.from; p.moved = u.moved; p.type = u.type;
    if (m.capture) this.board[m.capture.sq] = m.capture;
    if (m.castle) { const r = m.castle.rook; this.board[m.castle.rt] = null; this.board[m.castle.rf] = r; r.sq = m.castle.rf; r.moved = u.rookMoved; }
    this.ep = u.ep; this.halfmove = u.half;
  }

  legalMoves(color = this.turn) {
    const out = [];
    for (const m of this.pseudo(color)) {
      const u = this.make(m);
      if (!this.attacked(this.king[color].sq, opp(color))) out.push(m);
      this.unmake(u);
    }
    return out;
  }

  // ---------- public game flow ----------
  moveFor(from, to, promo = 'Queen') {
    const a = sqIndex(from), b = sqIndex(to);
    return this.legalMoves().find((m) => m.from === a && m.to === b && (!m.promotion || m.promotion === promo)) || null;
  }
  uci(m) { return sqName(m.from) + sqName(m.to) + (m.promotion ? m.promotion[0].toLowerCase() : ''); }

  /** Play a legal move object from legalMoves(). Returns the new status(). */
  play(m) {
    this.make(m);
    if (m.capture) m.capture.removed = true;
    this.moveLog.push(this.uci(m));
    this.history.push(this.key());
    return this.status();
  }

  /**
   * The player shot a piece off the board. The brain forgets it and re-thinks from the new position.
   * Kings can't be removed. Returns false if nothing was removed.
   */
  removePiece(name) {
    const p = this.pieces[name];
    if (!p || p.removed || p.type === 'King' || this.board[p.sq] !== p) return false;
    this.board[p.sq] = null; p.removed = true;
    this.ep = null;
    this.history = [this.key()];      // a new position: repetition counting restarts
    return true;
  }
  squareOf(name) { const p = this.pieces[name]; return p && !p.removed ? sqName(p.sq) : null; }

  key() {
    let s = '';
    for (let i = 0; i < 64; i++) {
      const p = this.board[i];
      if (!p) { s += '.'; continue; }
      const ch = p.type === 'Knight' ? 'N' : p.type[0];
      s += p.color === 'White' ? ch : ch.toLowerCase();
    }
    const rights = ['White', 'Black'].map((c) => {
      const k = this.king[c], base = c === 'White' ? 0 : 56;
      if (!k || k.moved || k.sq !== base + 4) return '--';
      const ok = (q) => { const r = this.board[q]; return r && r.type === 'Rook' && r.color === c && !r.moved ? '1' : '0'; };
      return ok(base + 7) + ok(base);
    }).join('');
    return s + this.turn[0] + rights + (this.ep ? this.ep.sq : '-');
  }

  insufficientMaterial() {
    const rest = this.board.filter((p) => p && p.type !== 'King');
    if (!rest.length) return true;
    if (rest.length === 1) return rest[0].type === 'Knight' || rest[0].type === 'Bishop';
    if (rest.every((p) => p.type === 'Bishop')) {
      const shade = (p) => ((p.sq & 7) + (p.sq >> 3)) & 1;
      return rest.every((p) => shade(p) === shade(rest[0]));
    }
    return false;
  }

  /** { over, result: 'playing'|'checkmate'|'stalemate'|'draw', reason, winner, check, turn } */
  status() {
    const turn = this.turn, check = this.inCheck(turn), legal = this.legalMoves(turn).length;
    if (!legal) return check
      ? { over: true, result: 'checkmate', reason: 'checkmate', winner: opp(turn), check, turn }
      : { over: true, result: 'stalemate', reason: 'stalemate', winner: null, check, turn };
    if (this.insufficientMaterial()) return { over: true, result: 'draw', reason: 'insufficient material', winner: null, check, turn };
    if (this.halfmove >= 100) return { over: true, result: 'draw', reason: '50-move rule', winner: null, check, turn };
    const k = this.history[this.history.length - 1];
    if (this.history.filter((x) => x === k).length >= 3) return { over: true, result: 'draw', reason: 'threefold repetition', winner: null, check, turn };
    return { over: false, result: 'playing', reason: '', winner: null, check, turn };
  }

  perft(depth) {
    const moves = this.legalMoves();
    if (depth === 1) return moves.length;
    let n = 0;
    for (const m of moves) { const u = this.make(m); n += this.perft(depth - 1); this.unmake(u); }
    return n;
  }
}
