'use strict';

// Quick rule checks for engine.js. Run with: node test-engine.js

const E = require('./engine.js');
const assert = require('assert');

let failed = 0;
function check(name, actual, expected) {
  if (actual === expected) {
    console.log('ok   ' + name + ' = ' + actual);
  } else {
    failed++;
    console.log('FAIL ' + name + ': got ' + actual + ', expected ' + expected);
  }
}

const start = E.initState();
check('perft start 1', E.perft(E.cloneState(start), 1), 20);
check('perft start 2', E.perft(E.cloneState(start), 2), 400);
check('perft start 3', E.perft(E.cloneState(start), 3), 8902);
check('perft start 4', E.perft(E.cloneState(start), 4), 197281);

// Kiwipete: castling, en passant, promotions, pins.
const kiwi = E.fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
check('perft kiwipete 1', E.perft(E.cloneState(kiwi), 1), 48);
check('perft kiwipete 2', E.perft(E.cloneState(kiwi), 2), 2039);
check('perft kiwipete 3', E.perft(E.cloneState(kiwi), 3), 97862);

// Position 3 (en passant and promotion edge cases).
const pos3 = E.fromFEN('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
check('perft pos3 1', E.perft(E.cloneState(pos3), 1), 14);
check('perft pos3 2', E.perft(E.cloneState(pos3), 2), 191);
check('perft pos3 3', E.perft(E.cloneState(pos3), 3), 2812);
check('perft pos3 4', E.perft(E.cloneState(pos3), 4), 43238);

// Fool's mate: 1. f3 e5 2. g4 Qh4#
{
  const s = E.cloneState(start);
  const play = (text) => {
    const m = E.legalMoves(s).find((mv) => E.toSAN(s, mv) === text);
    assert(m, 'move not found: ' + text);
    E.applyMove(s, m);
  };
  play('f3');
  play('e5');
  play('g4');
  play('Qh4#');
  const st = E.getStatus(s);
  check('fools mate over', st.over, true);
  check('fools mate text', st.text, 'Black wins by checkmate');
}

// Stalemate: black king a8, white queen c7, white king c6, black to move.
{
  const s = E.fromFEN('k7/2Q5/2K5/8/8/8/8/8 b - - 0 1');
  const st = E.getStatus(s);
  check('stalemate over', st.over, true);
  check('stalemate text', st.text, 'Draw by stalemate');
}

// En passant can only be played right after the double push.
{
  const s = E.fromFEN('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2');
  const eps = E.legalMoves(s).filter((m) => m.ep);
  check('en passant available', eps.length, 1);
  check('en passant san', E.toSAN(s, eps[0]), 'exd6');
}

// Castling SAN and rook movement.
{
  const s = E.fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const castle = E.legalMoves(s).filter((m) => m.castle);
  check('two castles available', castle.length, 2);
  const short = castle.find((m) => m.castle === 'K');
  check('short castle san', E.toSAN(s, short), 'O-O');
  E.applyMove(s, short);
  check('rook on f1', s.board[61], 'wR');
  check('king on g1', s.board[62], 'wK');
  check('h1 empty', s.board[63], null);
}

// FEN output for Stockfish.
{
  const s = E.cloneState(start);
  check('start fen', E.toFEN(s), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const e4 = E.legalMoves(s).find((m) => E.toSAN(s, m) === 'e4');
  E.applyMove(s, e4);
  check('fen after 1.e4', E.toFEN(s), 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
  check('kiwipete fen round trip', E.toFEN(E.fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1')), 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
}

// Promotion offers four choices.
{
  const s = E.fromFEN('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const promos = E.legalMoves(s).filter((m) => m.from === 8);
  check('four promotions', promos.length, 4);
}

if (failed) {
  console.log('\n' + failed + ' check(s) failed');
  process.exit(1);
}
console.log('\nAll checks passed');
