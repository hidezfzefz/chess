'use strict';

// Chess rules engine. No DOM access, so it also runs in Node for tests.

const FILES = 'abcdefgh';

function sqName(i) {
  return FILES[i % 8] + (8 - (i >> 3));
}

function inB(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function sqIndex(name) {
  const f = FILES.indexOf(name[0]);
  const r = 8 - Number(name[1]);
  return r * 8 + f;
}

function initState() {
  const board = new Array(64).fill(null);
  const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let c = 0; c < 8; c++) {
    board[c] = 'b' + back[c];
    board[8 + c] = 'bP';
    board[48 + c] = 'wP';
    board[56 + c] = 'w' + back[c];
  }
  return {
    board,
    turn: 'w',
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    ep: null,
    half: 0,
    full: 1,
  };
}

function fromFEN(fen) {
  const parts = fen.trim().split(/\s+/);
  const board = new Array(64).fill(null);
  let r = 0;
  let c = 0;
  for (const ch of parts[0]) {
    if (ch === '/') {
      r++;
      c = 0;
    } else if (ch >= '1' && ch <= '8') {
      c += Number(ch);
    } else {
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      board[r * 8 + c] = color + ch.toUpperCase();
      c++;
    }
  }
  const castling = { wK: false, wQ: false, bK: false, bQ: false };
  if (parts[2] && parts[2] !== '-') {
    if (parts[2].includes('K')) castling.wK = true;
    if (parts[2].includes('Q')) castling.wQ = true;
    if (parts[2].includes('k')) castling.bK = true;
    if (parts[2].includes('q')) castling.bQ = true;
  }
  return {
    board,
    turn: parts[1] || 'w',
    castling,
    ep: parts[3] && parts[3] !== '-' ? sqIndex(parts[3]) : null,
    half: parts[4] ? Number(parts[4]) : 0,
    full: parts[5] ? Number(parts[5]) : 1,
  };
}

// FEN string for state s (used to talk to Stockfish).
function toFEN(s) {
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let row = '';
    let empty = 0;
    for (let c = 0; c < 8; c++) {
      const p = s.board[r * 8 + c];
      if (!p) {
        empty++;
      } else {
        if (empty) {
          row += empty;
          empty = 0;
        }
        row += p[0] === 'w' ? p[1] : p[1].toLowerCase();
      }
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const cast = (s.castling.wK ? 'K' : '') + (s.castling.wQ ? 'Q' : '') +
    (s.castling.bK ? 'k' : '') + (s.castling.bQ ? 'q' : '');
  return (
    rows.join('/') + ' ' + s.turn + ' ' + (cast || '-') + ' ' +
    (s.ep != null ? sqName(s.ep) : '-') + ' ' + s.half + ' ' + s.full
  );
}

function cloneState(s) {
  return {
    board: s.board.slice(),
    turn: s.turn,
    castling: { wK: s.castling.wK, wQ: s.castling.wQ, bK: s.castling.bK, bQ: s.castling.bQ },
    ep: s.ep,
    half: s.half,
    full: s.full,
  };
}

function kingIdx(board, color) {
  const k = color + 'K';
  for (let i = 0; i < 64; i++) if (board[i] === k) return i;
  return -1;
}

const KNIGHT_DELTAS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING_DELTAS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const DIAG_DELTAS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTHO_DELTAS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// True if square idx is attacked by any piece of color `by`.
function isAttacked(board, idx, by) {
  const r = idx >> 3;
  const c = idx & 7;

  // Pawns: an attacker pawn stands one rank "behind" the target in its move direction.
  const pdir = by === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const rr = r + pdir;
    const cc = c + dc;
    if (inB(rr, cc) && board[rr * 8 + cc] === by + 'P') return true;
  }

  for (const [dr, dc] of KNIGHT_DELTAS) {
    const rr = r + dr;
    const cc = c + dc;
    if (inB(rr, cc) && board[rr * 8 + cc] === by + 'N') return true;
  }

  for (const [dr, dc] of KING_DELTAS) {
    const rr = r + dr;
    const cc = c + dc;
    if (inB(rr, cc) && board[rr * 8 + cc] === by + 'K') return true;
  }

  for (const [dr, dc] of DIAG_DELTAS) {
    let rr = r + dr;
    let cc = c + dc;
    while (inB(rr, cc)) {
      const p = board[rr * 8 + cc];
      if (p) {
        if (p[0] === by && (p[1] === 'B' || p[1] === 'Q')) return true;
        break;
      }
      rr += dr;
      cc += dc;
    }
  }

  for (const [dr, dc] of ORTHO_DELTAS) {
    let rr = r + dr;
    let cc = c + dc;
    while (inB(rr, cc)) {
      const p = board[rr * 8 + cc];
      if (p) {
        if (p[0] === by && (p[1] === 'R' || p[1] === 'Q')) return true;
        break;
      }
      rr += dr;
      cc += dc;
    }
  }

  return false;
}

const PROMO_TYPES = ['Q', 'R', 'B', 'N'];

// All moves that follow piece movement rules, ignoring whether they leave the own king in check.
function pseudoMoves(s, color) {
  const b = s.board;
  const moves = [];
  const add = (from, to, extra) => moves.push(Object.assign({ from, to }, extra || {}));

  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p || p[0] !== color) continue;
    const t = p[1];
    const r = i >> 3;
    const c = i & 7;

    if (t === 'P') {
      const dir = color === 'w' ? -1 : 1;
      const start = color === 'w' ? 6 : 1;
      const promoRow = color === 'w' ? 0 : 7;
      const one = r + dir;
      if (inB(one, c) && !b[one * 8 + c]) {
        if (one === promoRow) {
          for (const pr of PROMO_TYPES) add(i, one * 8 + c, { promo: pr });
        } else {
          add(i, one * 8 + c);
          const two = r + 2 * dir;
          if (r === start && !b[two * 8 + c]) add(i, two * 8 + c, { double: true });
        }
      }
      for (const dc of [-1, 1]) {
        const cc = c + dc;
        if (!inB(one, cc)) continue;
        const to = one * 8 + cc;
        const q = b[to];
        if (q && q[0] !== color) {
          if (one === promoRow) {
            for (const pr of PROMO_TYPES) add(i, to, { promo: pr, capture: true });
          } else {
            add(i, to, { capture: true });
          }
        } else if (!q && s.ep === to) {
          add(i, to, { ep: true, capture: true });
        }
      }
    } else if (t === 'N') {
      for (const [dr, dc] of KNIGHT_DELTAS) {
        const rr = r + dr;
        const cc = c + dc;
        if (!inB(rr, cc)) continue;
        const q = b[rr * 8 + cc];
        if (q && q[0] === color) continue;
        add(i, rr * 8 + cc, { capture: !!q });
      }
    } else if (t === 'K') {
      for (const [dr, dc] of KING_DELTAS) {
        const rr = r + dr;
        const cc = c + dc;
        if (!inB(rr, cc)) continue;
        const q = b[rr * 8 + cc];
        if (q && q[0] === color) continue;
        add(i, rr * 8 + cc, { capture: !!q });
      }
      const opp = color === 'w' ? 'b' : 'w';
      const home = color === 'w' ? 60 : 4;
      if (i === home && !isAttacked(b, home, opp)) {
        if (
          s.castling[color + 'K'] &&
          !b[home + 1] && !b[home + 2] &&
          !isAttacked(b, home + 1, opp) && !isAttacked(b, home + 2, opp)
        ) {
          add(i, home + 2, { castle: 'K' });
        }
        if (
          s.castling[color + 'Q'] &&
          !b[home - 1] && !b[home - 2] && !b[home - 3] &&
          !isAttacked(b, home - 1, opp) && !isAttacked(b, home - 2, opp)
        ) {
          add(i, home - 2, { castle: 'Q' });
        }
      }
    } else {
      const dirs =
        t === 'B' ? DIAG_DELTAS :
        t === 'R' ? ORTHO_DELTAS :
        DIAG_DELTAS.concat(ORTHO_DELTAS);
      for (const [dr, dc] of dirs) {
        let rr = r + dr;
        let cc = c + dc;
        while (inB(rr, cc)) {
          const to = rr * 8 + cc;
          const q = b[to];
          if (q) {
            if (q[0] !== color) add(i, to, { capture: true });
            break;
          }
          add(i, to);
          rr += dr;
          cc += dc;
        }
      }
    }
  }
  return moves;
}

// Apply a move to state s in place. Returns the captured piece (or null).
function applyMove(s, m) {
  const b = s.board;
  const p = b[m.from];
  const color = p[0];
  const type = p[1];
  const rFrom = m.from >> 3;
  const cTo = m.to & 7;

  let captured = b[m.to];
  if (m.ep) {
    const capIdx = rFrom * 8 + cTo;
    captured = b[capIdx];
    b[capIdx] = null;
  }

  b[m.from] = null;
  b[m.to] = m.promo ? color + m.promo : p;

  if (m.castle) {
    const home = color === 'w' ? 7 : 0;
    if (m.castle === 'K') {
      b[home * 8 + 7] = null;
      b[home * 8 + 5] = color + 'R';
    } else {
      b[home * 8 + 0] = null;
      b[home * 8 + 3] = color + 'R';
    }
  }

  if (type === 'K') {
    s.castling[color + 'K'] = false;
    s.castling[color + 'Q'] = false;
  }
  if (m.from === 63 || m.to === 63) s.castling.wK = false;
  if (m.from === 56 || m.to === 56) s.castling.wQ = false;
  if (m.from === 7 || m.to === 7) s.castling.bK = false;
  if (m.from === 0 || m.to === 0) s.castling.bQ = false;

  if (type === 'P' && Math.abs(m.to - m.from) === 16) s.ep = (m.from + m.to) >> 1;
  else s.ep = null;

  if (type === 'P' || captured) s.half = 0;
  else s.half++;
  if (color === 'b') s.full++;

  s.turn = color === 'w' ? 'b' : 'w';
  return captured;
}

function legalMoves(s, color) {
  const side = color || s.turn;
  const opp = side === 'w' ? 'b' : 'w';
  const res = [];
  for (const m of pseudoMoves(s, side)) {
    const ns = cloneState(s);
    applyMove(ns, m);
    const k = kingIdx(ns.board, side);
    if (k >= 0 && !isAttacked(ns.board, k, opp)) res.push(m);
  }
  return res;
}

// Standard algebraic notation for move m in state s.
function toSAN(s, m, legal) {
  const moves = legal || legalMoves(s);
  const p = s.board[m.from];
  const t = p[1];
  let san;

  if (m.castle) {
    san = m.castle === 'K' ? 'O-O' : 'O-O-O';
  } else {
    const to = sqName(m.to);
    if (t === 'P') {
      san = (m.capture ? FILES[m.from & 7] + 'x' : '') + to + (m.promo ? '=' + m.promo : '');
    } else {
      let dis = '';
      const others = moves.filter(
        (o) =>
          !(o.from === m.from && o.to === m.to && o.promo === m.promo) &&
          o.to === m.to &&
          s.board[o.from] === p
      );
      if (others.length) {
        const sameFile = others.some((o) => (o.from & 7) === (m.from & 7));
        const sameRank = others.some((o) => (o.from >> 3) === (m.from >> 3));
        if (!sameFile) dis = FILES[m.from & 7];
        else if (!sameRank) dis = String(8 - (m.from >> 3));
        else dis = sqName(m.from);
      }
      san = t + dis + (m.capture ? 'x' : '') + to;
    }
  }

  const ns = cloneState(s);
  applyMove(ns, m);
  const opp = ns.turn;
  const inChk = isAttacked(ns.board, kingIdx(ns.board, opp), p[0]);
  const oppMoves = legalMoves(ns, opp);
  if (inChk && oppMoves.length === 0) san += '#';
  else if (inChk) san += '+';
  return san;
}

function insufficientMaterial(board) {
  const rest = [];
  for (const p of board) if (p && p[1] !== 'K') rest.push(p);
  if (rest.length === 0) return true;
  if (rest.length === 1 && (rest[0][1] === 'B' || rest[0][1] === 'N')) return true;
  return false;
}

// Full game status for the side to move.
function getStatus(s) {
  const moves = legalMoves(s);
  const color = s.turn;
  const opp = color === 'w' ? 'b' : 'w';
  const inChk = isAttacked(s.board, kingIdx(s.board, color), opp);

  if (moves.length === 0) {
    if (inChk) {
      return {
        over: true,
        result: opp,
        text: (color === 'w' ? 'Black' : 'White') + ' wins by checkmate',
        moves,
        inChk,
      };
    }
    return { over: true, result: 'draw', text: 'Draw by stalemate', moves, inChk };
  }
  if (s.half >= 100) {
    return { over: true, result: 'draw', text: 'Draw by the 50-move rule', moves, inChk };
  }
  if (insufficientMaterial(s.board)) {
    return { over: true, result: 'draw', text: 'Draw: not enough pieces to mate', moves, inChk };
  }
  return {
    over: false,
    result: null,
    text: (color === 'w' ? 'White' : 'Black') + ' to move' + (inChk ? ' - check!' : ''),
    moves,
    inChk,
  };
}

function perft(s, depth) {
  const moves = legalMoves(s);
  if (depth <= 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    const ns = cloneState(s);
    applyMove(ns, m);
    n += perft(ns, depth - 1);
  }
  return n;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    initState, fromFEN, toFEN, cloneState, kingIdx, isAttacked, pseudoMoves, applyMove,
    legalMoves, toSAN, insufficientMaterial, getStatus, perft, sqName, sqIndex,
  };
}
