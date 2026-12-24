'use strict';

// PGN reading and game-review scoring. No DOM access, so it also runs in Node for tests.

const INACCURACY_DROP = 50;
const MISTAKE_DROP = 100;
const BLUNDER_DROP = 250;

// Clean up a SAN token: no annotations, standard castling zeros, "=Q" promotions.
function normalizeSan(san) {
  return String(san)
    .trim()
    .replace(/[!?]+/g, '')
    .replace(/e\.p\./gi, '')
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O')
    .replace(/=([qrbn])/g, (m, ch) => '=' + ch.toUpperCase())
    .replace(/^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])([QRBNqrbn])([+#]*)$/, (m, sq, piece, chk) => sq + '=' + piece.toUpperCase() + chk);
}

// SAN without check marks, used to compare moves.
function sanKey(san) {
  return normalizeSan(san).replace(/[+#]+$/g, '');
}

// Remove comments {..}, variations (..) and ; line comments, keep the moves.
function stripMarkup(s) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') {
      while (i < s.length && s[i] !== '}') i++;
      out += ' ';
    } else if (ch === ';') {
      while (i < s.length && s[i] !== '\n') i++;
      out += ' ';
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      if (depth > 0) depth--;
    } else if (depth === 0) {
      out += ch;
    }
  }
  return out.replace(/\[%[^\]]*\]/g, ' ');
}

const SAN_RE = /^(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]=[QRBN]|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]|[a-h][1-8][QRBN])[+#]?$/;

// Read PGN text. Returns { headers, moves (SAN strings), result }.
function parsePGN(text) {
  if (typeof text !== 'string') throw new Error('Paste the game first.');
  const src = text.replace(/\r\n?/g, '\n').trim();
  if (!src) throw new Error('Paste the game first. On Chess.com, open the game, click Share, then Copy PGN.');

  const headers = {};
  let i = 0;
  while (i < src.length) {
    const m = /^\[([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\]\s*/.exec(src.slice(i));
    if (!m) break;
    headers[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    i += m[0].length;
  }

  const body = stripMarkup(src.slice(i));
  const tokens = body.split(/\s+/).filter(Boolean);
  const moves = [];
  let result = null;

  for (let raw of tokens) {
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(raw)) {
      result = raw;
      break;
    }
    let tok = raw.replace(/^\d+\.+/, ''); // "12." or "12...e5" -> "e5"
    if (!tok) continue;
    if (/^\$\d+$/.test(tok)) continue;
    tok = normalizeSan(tok);
    if (!tok) continue;
    if (!SAN_RE.test(tok)) {
      throw new Error('Cannot read "' + raw + '". Check that you pasted the whole game as PGN text.');
    }
    moves.push(tok);
  }

  if (!moves.length) {
    throw new Error('No moves found. Paste the PGN of a chess.com game (Share, then Copy PGN).');
  }
  return { headers, moves, result: result || headers.Result || '*' };
}

// Find the legal move that matches a SAN string. Returns the move or null.
function moveFromSAN(state, san) {
  const key = sanKey(san);
  const legal = legalMoves(state);
  for (const m of legal) {
    if (sanKey(toSAN(state, m, legal)) === key) return m;
  }
  return null;
}

// Replay the moves from the start (or a FEN header). Returns { states, moves }.
// states[i] is the position before move i; states[n] is the final position.
function replayGame(parsed) {
  const h = parsed.headers || {};
  let st = h.FEN ? fromFEN(h.FEN) : initState();
  const states = [cloneState(st)];
  const list = [];

  for (let i = 0; i < parsed.moves.length; i++) {
    const raw = parsed.moves[i];
    const legal = legalMoves(st);
    const mv = moveFromSAN(st, raw);
    if (!mv) {
      throw new Error('Move ' + (i + 1) + ' ("' + raw + '") is not legal in this game. Check the game text.');
    }
    const before = cloneState(st);
    const san = toSAN(before, mv, legal);
    applyMove(st, mv);
    list.push({
      san,
      pgnSan: raw,
      from: mv.from,
      to: mv.to,
      uci: sqName(mv.from) + sqName(mv.to) + (mv.promo ? mv.promo.toLowerCase() : ''),
    });
    states.push(cloneState(st));
  }
  return { states, moves: list };
}

// Turn engine info (side-to-move view) into a score from White's view.
// cp is a number in centipawns; mate is kept separately for display.
function whiteInfo(info, turn) {
  if (!info) return null;
  const sign = turn === 'w' ? 1 : -1;
  if (info.mate != null) {
    const mate = info.mate * sign;
    return { cp: (mate > 0 ? 1 : -1) * (2000 - 10 * Math.min(Math.abs(info.mate), 50)), mate };
  }
  if (info.cp != null) return { cp: info.cp * sign, mate: null };
  return null;
}

// Score text from White's view, e.g. "+0.3", "-1.2" or "+M3".
function formatScore(wi) {
  if (!wi || wi.cp == null) return '...';
  if (wi.mate != null) return (wi.mate > 0 ? '+M' : '-M') + Math.abs(wi.mate);
  let v = wi.cp / 100;
  if (Math.abs(v) < 0.05) v = 0;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

// Verdict for one move. before/after are whiteInfo objects with a `best` UCI move.
// Returns 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' or null.
function classifyMove(before, after, playedUci, mover) {
  if (!before || !after || before.cp == null || after.cp == null) return null;
  if (before.failed || after.failed) return null;
  if (playedUci && before.best && playedUci === before.best) return 'best';
  const sign = mover === 'w' ? 1 : -1;
  const drop = sign * before.cp - sign * after.cp;
  if (drop >= BLUNDER_DROP) return 'blunder';
  if (drop >= MISTAKE_DROP) return 'mistake';
  if (drop >= INACCURACY_DROP) return 'inaccuracy';
  return 'good';
}

// Win chance for White, 0..100, from a White-view score in centipawns.
// The same curve that Chess.com and Lichess use to judge moves.
function winPercent(cp) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

// Lc0 gives a value q from -1 (loss) to 1 (win) for the side to move.
// Turn it into a centipawn score on the same win-chance curve as the eval bar,
// so the graph, verdicts and accuracy work the same for both engines.
function qToInfo(q) {
  if (typeof q !== 'number' || !isFinite(q)) return null;
  const pct = Math.min(99.5, Math.max(0.5, 50 + 50 * q));
  const cp = Math.log((pct / 100) / (1 - pct / 100)) / 0.00368208;
  return { cp: Math.round(cp), mate: null };
}

// Accuracy of one move, 0..100. cpBefore and cpAfter are White-view scores
// in centipawns; mover is 'w' or 'b'. A move that keeps the win chance gets 100.
function moveAccuracy(cpBefore, cpAfter, mover) {
  const sign = mover === 'w' ? 1 : -1;
  const drop = winPercent(sign * cpBefore) - winPercent(sign * cpAfter);
  if (drop <= 0) return 100;
  const acc = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

// Average accuracy for one side's moves. results[i] is the White-view score
// before move i ({cp, mate} or {failed}); states[i] is the position before move i.
// Moves that could not be checked are skipped. Returns a number or null.
function sideAccuracy(results, states, color) {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < states.length - 1; i++) {
    if (states[i].turn !== color) continue;
    const a = results[i];
    const b = results[i + 1];
    if (!a || !b || a.failed || b.failed || a.cp == null || b.cp == null) continue;
    sum += moveAccuracy(a.cp, b.cp, color);
    count++;
  }
  return count ? sum / count : null;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parsePGN, replayGame, moveFromSAN, normalizeSan, sanKey, stripMarkup,
    whiteInfo, formatScore, classifyMove,
    winPercent, qToInfo, moveAccuracy, sideAccuracy,
    INACCURACY_DROP, MISTAKE_DROP, BLUNDER_DROP,
  };
}
