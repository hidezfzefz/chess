'use strict';

// Node checks for the PGN reader and review scoring. Run: node test-review.js

const assert = require('assert');
const E = require('./engine.js');
const R = require('./review.js');
global.initState = E.initState;
global.fromFEN = E.fromFEN;
global.cloneState = E.cloneState;
global.legalMoves = E.legalMoves;
global.applyMove = E.applyMove;
global.toSAN = E.toSAN;
global.sqName = E.sqName;

let passed = 0;
function ok(name, fn) {
  fn();
  passed++;
  console.log('ok - ' + name);
}

const SAMPLE = `[Event "Lodz"]
[Site "Lodz, Poland"]
[Date "1907.12.26"]
[White "Georg Rotlewi"]
[Black "Akiba Rubinstein"]
[Result "0-1"]

1.d4 d5 2.Nf3 e6 3.e3 c5 4.c4 Nc6 5.Nc3 Nf6 6.dxc5 Bxc5 7.a3 a6 8.b4
Bd6 9.Bb2 O-O 10.Qd2 Qe7 11.Bd3 dxc4 12.Bxc4 b5 13.Bd3 Rd8 14.Qe2 Bb7
15.O-O Ne5 16.Nxe5 Bxe5 17.f4 Bc7 18.e4 Rac8 19.e5 Bb6+ 20.Kh1 Ng4
21.Be4 Qh4 22.g3 Rxc3 23.gxh4 Rd2 24.Qxd2 Bxe4+ 25.Qg2 Rh3 0-1`;

const CHESSCOM = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2025.03.01"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]
[TimeControl "600"]

1. e4 {[%clk 0:10:00]} e5 {[%clk 0:09:58]} 2. Bc4 {[%clk 0:09:50]} Nc6 {[%clk 0:09:40]}
3. Qh5 {[%clk 0:09:30]} Nf6?? {[%clk 0:09:20]} 4. Qxf7# 1-0`;

ok('parse chess.com PGN with headers and clock comments', () => {
  const p = R.parsePGN(CHESSCOM);
  assert.strictEqual(p.headers.White, 'Alice');
  assert.strictEqual(p.headers.Black, 'Bob');
  assert.strictEqual(p.result, '1-0');
  assert.deepStrictEqual(p.moves, ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#']);
});

ok('replay scholar mate to checkmate', () => {
  const g = R.replayGame(R.parsePGN(CHESSCOM));
  assert.strictEqual(g.moves.length, 7);
  assert.strictEqual(g.states.length, 8);
  const st = E.getStatus(g.states[7]);
  assert.strictEqual(st.over, true);
  assert.strictEqual(st.result, 'w');
  assert.strictEqual(g.moves[6].san, 'Qxf7#');
  assert.strictEqual(g.moves[6].uci, 'h5f7');
});

ok('parse and replay full game with variations and annotations', () => {
  const messy = SAMPLE
    .replace('10.Qd2', '10.Qd2?! (10. cxd5 exd5 11. Be2 {better})')
    .replace('22.g3', '22. g3 $2');
  const p = R.parsePGN(messy);
  assert.strictEqual(p.moves.length, 50);
  assert.strictEqual(p.result, '0-1');
  const g = R.replayGame(p);
  assert.strictEqual(g.moves.length, 50);
  assert.strictEqual(g.states.length, 51);
  assert.strictEqual(g.moves[0].san, 'd4');
  assert.strictEqual(g.moves[30].san, 'Nxe5'); // 16. Nxe5
  assert.strictEqual(g.moves[31].san, 'Bxe5'); // 16... Bxe5
  assert.strictEqual(g.moves[32].san, 'f4'); // 17. f4
  assert.strictEqual(g.moves[43].san, 'Rxc3'); // 22... Rxc3
  assert.strictEqual(g.moves[49].san, 'Rh3'); // 25... Rh3
  assert.strictEqual(E.toFEN(g.states[0]), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  // After 25...Rh3 White is lost but the game is not over on the board.
  const last = E.getStatus(g.states[50]);
  assert.strictEqual(last.over, false);
  assert.strictEqual(last.inChk, false);
});

ok('normalize SAN variants', () => {
  assert.strictEqual(R.sanKey('0-0'), 'O-O');
  assert.strictEqual(R.sanKey('0-0-0+'), 'O-O-O');
  assert.strictEqual(R.sanKey('e8q'), 'e8=Q');
  assert.strictEqual(R.sanKey('e8Q+'), 'e8=Q');
  assert.strictEqual(R.sanKey('Qh5!?'), 'Qh5');
  assert.strictEqual(R.sanKey('Nf6??'), 'Nf6');
  assert.strictEqual(R.sanKey('Qxf7#'), 'Qxf7');
});

ok('illegal move gives a clear error', () => {
  assert.throws(() => {
    R.replayGame(R.parsePGN('1. e4 e5 2. Ke3'));
  }, /Move 3 \("Ke3"\) is not legal/);
});

ok('garbage text gives a clear error', () => {
  assert.throws(() => R.parsePGN('hello world'), /Cannot read "hello"/);
  assert.throws(() => R.parsePGN('   '), /Paste the game first/);
  assert.throws(() => R.parsePGN('[Event "x"]\n\n0-1'), /No moves found/);
});

ok('promotion with = works in a game', () => {
  const g = R.replayGame(R.parsePGN('1. b4 a5 2. bxa5 b6 3. axb6 Nc6 4. b7 Nf6 5. bxa8=Q'));
  assert.strictEqual(g.moves[8].san, 'bxa8=Q');
  assert.strictEqual(g.moves[8].uci, 'b7a8q');
});

ok('whiteInfo flips scores for Black', () => {
  assert.deepStrictEqual(R.whiteInfo({ cp: 35, mate: null }, 'w'), { cp: 35, mate: null });
  assert.deepStrictEqual(R.whiteInfo({ cp: 35, mate: null }, 'b'), { cp: -35, mate: null });
  assert.strictEqual(R.whiteInfo({ cp: null, mate: 3 }, 'w').mate, 3);
  assert.strictEqual(R.whiteInfo({ cp: null, mate: 3 }, 'b').mate, -3);
  assert.strictEqual(R.whiteInfo(null, 'w'), null);
  // A side to move that gets mated has a negative score.
  const wMated = R.whiteInfo({ cp: null, mate: -3 }, 'w');
  assert.strictEqual(wMated.mate, -3);
  assert.ok(wMated.cp < 0);
  const bMated = R.whiteInfo({ cp: null, mate: -3 }, 'b');
  assert.strictEqual(bMated.mate, 3);
  assert.ok(bMated.cp > 0);
  // Sanity check with the real game: Black mates White after 25...Rh3.
  assert.deepStrictEqual(R.whiteInfo({ cp: null, mate: 3 }, 'b'), { cp: -1970, mate: -3 });
});

ok('formatScore text', () => {
  assert.strictEqual(R.formatScore({ cp: 32, mate: null }), '+0.3');
  assert.strictEqual(R.formatScore({ cp: -120, mate: null }), '-1.2');
  assert.strictEqual(R.formatScore({ cp: 0, mate: null }), '0.0');
  assert.strictEqual(R.formatScore({ cp: -2, mate: null }), '0.0');
  assert.strictEqual(R.formatScore({ cp: 1970, mate: 3 }), '+M3');
  assert.strictEqual(R.formatScore({ cp: -1970, mate: -3 }), '-M3');
  assert.strictEqual(R.formatScore({ cp: -3000, mate: -2 }), '-M2');
  assert.strictEqual(R.formatScore(null), '...');
});

ok('classifyMove verdicts', () => {
  const w = (cp, best) => ({ cp, mate: null, best: best || 'e2e4' });
  assert.strictEqual(R.classifyMove(w(20), w(20, 'x'), 'e2e4', 'w'), 'best');
  assert.strictEqual(R.classifyMove(w(20), w(10), 'd2d4', 'w'), 'good');
  assert.strictEqual(R.classifyMove(w(20), w(-40), 'd2d4', 'w'), 'inaccuracy');
  assert.strictEqual(R.classifyMove(w(20), w(-100), 'd2d4', 'w'), 'mistake');
  assert.strictEqual(R.classifyMove(w(20), w(-300), 'd2d4', 'w'), 'blunder');
  // From Black's view the signs flip.
  assert.strictEqual(R.classifyMove(w(-20), w(300), 'd7d5', 'b'), 'blunder');
  assert.strictEqual(R.classifyMove(w(-20), w(5), 'd7d5', 'b'), 'good');
  assert.strictEqual(R.classifyMove({ failed: true }, w(0), 'd2d4', 'w'), null);
  assert.strictEqual(R.classifyMove(null, w(0), 'd2d4', 'w'), null);
});

ok('moveAccuracy rewards moves that keep the win chance', () => {
  const close = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 0.01 : tol);
  assert.ok(close(R.moveAccuracy(20, 20, 'w'), 100));
  assert.ok(close(R.moveAccuracy(-80, 600, 'w'), 100), 'a move that gains is not penalised');
  assert.ok(close(R.moveAccuracy(600, -80, 'b'), 100), 'Black gaining also counts');
  // A 200 cp loss from an equal position is a clear drop in accuracy.
  const small = R.moveAccuracy(0, -20, 'w');
  const mid = R.moveAccuracy(0, -80, 'w');
  const big = R.moveAccuracy(0, -300, 'w');
  assert.ok(small > 85 && small < 98, 'small drop: ' + small);
  assert.ok(mid < small && mid > 60 && mid < 85, 'mid drop: ' + mid);
  assert.ok(big < mid && big > 15 && big < 45, 'big drop: ' + big);
  // From Black's view the signs flip.
  assert.ok(close(R.moveAccuracy(200, 0, 'b'), 100));
  assert.ok(close(R.moveAccuracy(0, 200, 'b'), R.moveAccuracy(0, -200, 'w')), 'the same loss scores the same for either side');
  assert.ok(close(R.moveAccuracy(0, 0, 'w'), 100));
  assert.strictEqual(R.winPercent(0), 50);
  assert.ok(R.winPercent(1000) > 95 && R.winPercent(1000) < 100);
  assert.ok(R.winPercent(-1000) > 0 && R.winPercent(-1000) < 5);
});

ok('qToInfo turns Lc0 values into centipawns', () => {
  assert.deepStrictEqual(R.qToInfo(0), { cp: 0, mate: null });
  const up = R.qToInfo(0.5);
  assert.ok(up.cp > 270 && up.cp < 320, 'q=0.5: ' + up.cp);
  assert.strictEqual(up.mate, null);
  assert.strictEqual(R.qToInfo(-0.5).cp, -up.cp);
  assert.ok(R.qToInfo(0.9).cp > up.cp);
  assert.ok(R.qToInfo(0.99).cp > 1000);
  assert.ok(R.qToInfo(-0.99).cp < -1000);
  assert.strictEqual(R.qToInfo(NaN), null);
  assert.strictEqual(R.qToInfo(null), null);
  assert.strictEqual(R.qToInfo(undefined), null);
  // Same win-chance curve as the eval bar: the score keeps the value of q.
  for (const q of [-0.8, -0.25, 0.1, 0.6]) {
    const p = 50 + 50 * q;
    assert.ok(Math.abs(R.winPercent(R.qToInfo(q).cp) - p) < 0.6, 'win chance for q=' + q);
  }
});

ok('sideAccuracy averages only that side\'s checked moves', () => {
  const st = (turn) => ({ turn });
  const states = [st('w'), st('b'), st('w'), st('b'), st('w')];
  const results = [
    { cp: 20, mate: null },
    { cp: -20, mate: null },
    { cp: 0, mate: null },
    { cp: 0, mate: null },
    { failed: true },
  ];
  const w = R.sideAccuracy(results, states, 'w');
  const b = R.sideAccuracy(results, states, 'b');
  // White: move 1 (20 -> -20, a big drop) and move 3 (0 -> 0, perfect).
  const expectW = (R.moveAccuracy(20, -20, 'w') + R.moveAccuracy(0, 0, 'w')) / 2;
  assert.ok(Math.abs(w - expectW) < 1e-9, 'white average');
  // Black: move 2 (-20 -> 0, a small drop from Black's view); move 4 has no result after it.
  assert.ok(Math.abs(b - R.moveAccuracy(-20, 0, 'b')) < 1e-9, 'black average');
  assert.strictEqual(R.sideAccuracy([], [], 'w'), null);
  assert.strictEqual(R.sideAccuracy([{ failed: true }, { failed: true }], [st('w'), st('b')], 'w'), null);
  // Played games: a perfect game scores 100.
  const perfectStates = [st('w'), st('b')];
  const perfect = [{ cp: 15, mate: null }, { cp: 15, mate: null }];
  assert.ok(Math.abs(R.sideAccuracy(perfect, perfectStates, 'w') - 100) < 1e-9);
});

console.log('\nAll ' + passed + ' review checks passed.');
