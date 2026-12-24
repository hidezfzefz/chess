'use strict';

// Canvas UI and game flow. Rules live in engine.js, Stockfish 19 in engine-client.js,
// Lc0 (Leela Chess Zero) in vendor/lc0.

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const boardWrap = document.getElementById('boardWrap');
const statusBox = document.getElementById('statusBox');
const statusText = document.getElementById('statusText');
const statusDot = document.getElementById('statusDot');
const movesEl = document.getElementById('moves');
const undoBtn = document.getElementById('undoBtn');
const hintBtn = document.getElementById('hintBtn');
const newBtn = document.getElementById('newBtn');
const promoEl = document.getElementById('promo');
const promoOpts = document.getElementById('promoOpts');
const evalBox = document.getElementById('evalBox');
const evalWhite = document.getElementById('evalWhite');
const evalNum = document.getElementById('evalNum');
const engineNote = document.getElementById('engineNote');
const oppSeg = document.getElementById('oppSeg');
const sideSeg = document.getElementById('sideSeg');
const levelSeg = document.getElementById('levelSeg');
const sideField = document.getElementById('sideField');
const levelField = document.getElementById('levelField');
const levelLabel = document.getElementById('levelLabel');
const playView = document.getElementById('playView');
const reviewView = document.getElementById('reviewView');
const reviewBtn = document.getElementById('reviewBtn');
const headText = document.getElementById('headText');
const pgnModal = document.getElementById('pgnModal');
const pgnInput = document.getElementById('pgnInput');
const pgnSideSeg = document.getElementById('pgnSideSeg');
const pgnEngineSeg = document.getElementById('pgnEngineSeg');
const pgnError = document.getElementById('pgnError');
const pgnSample = document.getElementById('pgnSample');
const pgnCancel = document.getElementById('pgnCancel');
const pgnStart = document.getElementById('pgnStart');
const rvExit = document.getElementById('rvExit');
const rvGame = document.getElementById('rvGame');
const rvStatus = document.getElementById('rvStatus');
const rvStatusMain = document.getElementById('rvStatusMain');
const rvStatusSub = document.getElementById('rvStatusSub');
const rvProgress = document.getElementById('rvProgress');
const rvProgressNum = document.getElementById('rvProgressNum');
const rvProgressLabel = document.getElementById('rvProgressLabel');
const rvBarFill = document.getElementById('rvBarFill');
const rvEvalNum = document.getElementById('rvEvalNum');
const rvEvalWhite = document.getElementById('rvEvalWhite');
const rvSummary = document.getElementById('rvSummary');
const rvGraphWrap = document.getElementById('rvGraphWrap');
const rvGraph = document.getElementById('rvGraph');
const rvGraphHint = document.getElementById('rvGraphHint');
const rvMistakesWrap = document.getElementById('rvMistakesWrap');
const rvMistakesHead = document.getElementById('rvMistakesHead');
const rvMistakes = document.getElementById('rvMistakes');
const rvMoves = document.getElementById('rvMoves');
const rvPrev = document.getElementById('rvPrev');
const rvNext = document.getElementById('rvNext');

const GLYPHS = { K: '\u265A', Q: '\u265B', R: '\u265C', B: '\u265D', N: '\u265E', P: '\u265F' };
const PIECE_NAMES = { Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };
const ENGINE_NAME = 'Stockfish 19';
const LC0_NAME = 'Lc0';
// Lc0 strength comes from thinking time. The network is Maia 1900, a human-like player.
const LC0_LEVELS = {
  casual: { movetime: 300 },
  club: { movetime: 800 },
  strong: { movetime: 1600 },
  max: { movetime: 3000 },
};
const LIGHT = '#e8e4de';
const DARK = '#70747b';
const PIECE_FONT = '"Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", "DejaVu Sans", "Liberation Serif", serif';
const UI_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

let game = initState();
let history = []; // each entry: { state (before the move), san, moved }
let lastMove = null; // { from, to }
let selected = null; // real square index or null
let selMoves = []; // legal moves from the selected square
let pendingPromo = null; // { to } while the player picks a promotion piece
let boardPx = 0;

// Opponent settings
let mode = 'engine'; // 'engine' (Stockfish), 'lc0' or 'human'
let humanColor = 'w';
let levelKey = 'club';
let flipped = false;

// Engine state
const engine = new EngineClient(); // Stockfish: opponent, hints, eval bar and review
let engineStatus = 'loading'; // 'loading' | 'ready' | 'failed'
let engineError = '';

// Lc0 state. Its files (about 16 MB) load only when the player picks Lc0.
const lc0 = { adapter: null, loading: null, status: 'idle', error: '', progress: null };
let lc0Abort = null; // stops the Lc0 search in progress
let engineThinking = false;
let thinkingToken = 0;
let evalInfo = null; // { cp } or { mate }, always from White's view
let evalToken = 0;
let hintBusy = false;
let hintToken = 0;
let hintArrow = null; // { from, to }

// Review state
let screen = 'play'; // 'play' | 'review'
let pgnSide = 'w';
let reviewEngine = 'engine'; // who reviews the game: 'engine' (Stockfish) or 'lc0'
let review = null; // { headers, result, moves, states, userColor, results, verdicts, done, total, prefix, running, failed }
let reviewIndex = 0; // 0 = start position, i = after i half-moves
let reviewToken = 0;
let savedPlay = null; // play position to put back when the review closes
let reviewExtras = null;
let reviewExtrasLoading = null;

/* ---------- Board geometry ---------- */

function toScreen(i) {
  return flipped ? (7 - (i >> 3)) * 8 + (7 - (i & 7)) : i;
}

function fromScreen(s) {
  return flipped ? (7 - (s >> 3)) * 8 + (7 - (s & 7)) : s;
}

function fitCanvas() {
  const size = Math.max(200, Math.min(boardWrap.clientWidth, 640));
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = size + 'px';
  canvas.style.height = size + 'px';
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  boardPx = size;
}

/* ---------- Drawing ---------- */

function markSquare(i, color) {
  const S = boardPx / 8;
  const s = toScreen(i);
  ctx.fillStyle = color;
  ctx.fillRect((s & 7) * S, (s >> 3) * S, S, S);
}

function drawCoords(S) {
  ctx.font = '600 ' + Math.round(S * 0.155) + 'px ' + UI_FONT;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  for (let sc = 0; sc < 8; sc++) {
    const real = fromScreen(7 * 8 + sc);
    const light = (7 + sc) % 2 === 0;
    ctx.fillStyle = light ? 'rgba(38, 40, 44, 0.66)' : 'rgba(255, 243, 240, 0.86)';
    ctx.fillText(FILES[real & 7], (sc + 1) * S - S * 0.07, 8 * S - S * 0.055);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (let sr = 0; sr < 8; sr++) {
    const real = fromScreen(sr * 8);
    const light = (sr + 0) % 2 === 0;
    ctx.fillStyle = light ? 'rgba(38, 40, 44, 0.66)' : 'rgba(255, 243, 240, 0.86)';
    ctx.fillText(String(8 - (real >> 3)), S * 0.07, sr * S + S * 0.055);
  }
}

function drawArrow(arrow, S) {
  const A = toScreen(arrow.from);
  const B = toScreen(arrow.to);
  const x1 = ((A & 7) + 0.5) * S;
  const y1 = ((A >> 3) + 0.5) * S;
  const x2 = ((B & 7) + 0.5) * S;
  const y2 = ((B >> 3) + 0.5) * S;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const head = S * 0.34;
  const ex = x2 - Math.cos(ang) * head;
  const ey = y2 - Math.sin(ang) * head;
  const col = 'rgba(32, 142, 226, 0.94)';

  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineCap = 'round';
  ctx.lineWidth = S * 0.13;
  ctx.beginPath();
  ctx.moveTo(x1 + Math.cos(ang) * S * 0.2, y1 + Math.sin(ang) * S * 0.2);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  const px = Math.cos(ang + Math.PI / 2);
  const py = Math.sin(ang + Math.PI / 2);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(ex + px * head * 0.52, ey + py * head * 0.52);
  ctx.lineTo(ex - px * head * 0.52, ey - py * head * 0.52);
  ctx.closePath();
  ctx.fill();
}

function draw(st) {
  const S = boardPx / 8;
  ctx.clearRect(0, 0, boardPx, boardPx);

  for (let sr = 0; sr < 8; sr++) {
    for (let sc = 0; sc < 8; sc++) {
      ctx.fillStyle = (sr + sc) % 2 === 0 ? LIGHT : DARK;
      ctx.fillRect(sc * S, sr * S, S, S);
    }
  }

  if (lastMove) {
    markSquare(lastMove.from, 'rgba(255, 255, 255, 0.28)');
    markSquare(lastMove.to, 'rgba(255, 255, 255, 0.44)');
  }

  if (st.inChk && !st.over) {
    const k = kingIdx(game.board, game.turn);
    if (k >= 0) markSquare(k, 'rgba(214, 62, 52, 0.62)');
  }

  if (hintArrow) {
    markSquare(hintArrow.from, 'rgba(32, 142, 226, 0.28)');
    markSquare(hintArrow.to, 'rgba(32, 142, 226, 0.4)');
  }

  if (selected !== null) {
    markSquare(selected, 'rgba(255, 255, 255, 0.62)');
    for (const m of selMoves) {
      const t = toScreen(m.to);
      const cx = ((t & 7) + 0.5) * S;
      const cy = ((t >> 3) + 0.5) * S;
      if (game.board[m.to] || m.ep) {
        ctx.beginPath();
        ctx.arc(cx, cy, S * 0.43, 0, Math.PI * 2);
        ctx.lineWidth = S * 0.085;
        ctx.strokeStyle = 'rgba(18, 20, 23, 0.45)';
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, S * 0.15, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(18, 20, 23, 0.35)';
        ctx.fill();
      }
    }
  }

  drawCoords(S);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = Math.round(S * 0.8) + 'px ' + PIECE_FONT;
  ctx.lineJoin = 'round';

  for (let sr = 0; sr < 8; sr++) {
    for (let sc = 0; sc < 8; sc++) {
      const p = game.board[fromScreen(sr * 8 + sc)];
      if (!p) continue;
      const x = (sc + 0.5) * S;
      const y = (sr + 0.5) * S + S * 0.05;
      const g = GLYPHS[p[1]];
      ctx.lineWidth = S * 0.035;
      if (p[0] === 'w') {
        ctx.strokeStyle = '#1b1b1d';
        ctx.fillStyle = '#fffdf9';
      } else {
        ctx.strokeStyle = '#fff3f0';
        ctx.fillStyle = '#141416';
      }
      ctx.strokeText(g, x, y);
      ctx.fillText(g, x, y);
    }
  }

  if (hintArrow) drawArrow(hintArrow, S);
}

/* ---------- Panel rendering ---------- */

function renderMoves() {
  if (history.length === 0) {
    movesEl.innerHTML = '<div class="empty">No moves yet.</div>';
    return;
  }
  let html = '';
  for (let i = 0; i < history.length; i += 2) {
    const white = escapeHtml(history[i].san);
    const black = history[i + 1] ? escapeHtml(history[i + 1].san) : '';
    html +=
      '<div class="mv-row"><span class="num">' + (i / 2 + 1) + '.</span>' +
      '<span class="mv">' + white + '</span><span class="mv">' + black + '</span></div>';
  }
  movesEl.innerHTML = html;
  movesEl.scrollTop = movesEl.scrollHeight;
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

function renderPromo() {
  if (!pendingPromo) {
    promoEl.classList.add('hidden');
    return;
  }
  const opts = selMoves.filter((m) => m.to === pendingPromo.to);
  const color = game.turn;
  promoOpts.innerHTML = '';
  for (const pr of ['Q', 'R', 'B', 'N']) {
    const mv = opts.find((m) => m.promo === pr);
    if (!mv) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'promo-btn' + (color === 'w' ? ' white' : '');
    b.innerHTML =
      '<span class="pg">' + GLYPHS[pr] + '</span>' +
      '<span class="pl">' + PIECE_NAMES[pr] + '</span>';
    b.addEventListener('click', () => {
      pendingPromo = null;
      makeMove(mv);
    });
    promoOpts.appendChild(b);
  }
  promoEl.classList.remove('hidden');
}

function isBot() {
  return mode === 'engine' || mode === 'lc0';
}

function opponentName() {
  return mode === 'lc0' ? LC0_NAME : ENGINE_NAME;
}

function botStatus() {
  return mode === 'lc0' ? lc0.status : engineStatus;
}

function botError() {
  return mode === 'lc0' ? lc0.error : engineError;
}

function syncControls() {
  for (const b of oppSeg.children) b.classList.toggle('on', b.dataset.opp === mode);
  for (const b of sideSeg.children) b.classList.toggle('on', b.dataset.side === humanColor);
  for (const b of levelSeg.children) b.classList.toggle('on', b.dataset.level === levelKey);
  sideField.classList.toggle('hidden', !isBot());
  levelField.classList.toggle('hidden', !isBot());
  levelLabel.textContent = mode === 'lc0' ? 'Lc0 strength' : 'Stockfish strength';
}

function renderEngineNote() {
  engineNote.classList.remove('hidden', 'ok', 'err');
  if (!isBot()) {
    engineNote.classList.add('hidden');
    return;
  }
  const name = opponentName();
  const status = botStatus();
  if (status === 'ready') {
    engineNote.classList.add('ok');
    engineNote.textContent = name + ' is ready';
  } else if (status === 'failed') {
    engineNote.classList.add('err');
    engineNote.textContent = name + ' did not load: ' + (botError() || 'error') + '. Switch to Two players, or reload the page.';
  } else if (mode === 'lc0' && lc0.progress && lc0.progress.total) {
    const pct = Math.min(100, Math.round((lc0.progress.loaded / lc0.progress.total) * 100));
    engineNote.textContent = 'Loading Lc0... ' + pct + '%';
  } else {
    engineNote.textContent = 'Loading ' + name + '...';
  }
}

function renderEval() {
  if (!isBot()) {
    evalBox.classList.add('hidden');
    return;
  }
  evalBox.classList.remove('hidden');
  let frac = 0.5;
  let label = '...';
  let whiteAhead = false;

  if (evalInfo) {
    if (evalInfo.mate != null) {
      const m = evalInfo.mate;
      whiteAhead = m > 0;
      frac = m > 0 ? 1 : 0;
      label = (m > 0 ? 'M' : '-M') + Math.abs(m);
    } else if (evalInfo.cp != null) {
      const cp = evalInfo.cp;
      whiteAhead = cp > 0;
      frac = 1 / (1 + Math.exp(-0.004 * cp));
      const v = cp / 100;
      label = (v > 0 ? '+' : '') + v.toFixed(1);
    }
    frac = Math.min(0.97, Math.max(0.03, frac));
  }

  evalWhite.style.width = (frac * 100) + '%';
  evalNum.textContent = label;
  evalNum.classList.toggle('white-adv', whiteAhead);
  evalNum.classList.toggle('black-adv', !!evalInfo && !whiteAhead);
}

function render() {
  if (screen === 'review') {
    renderReview();
    return;
  }
  const st = getStatus(game);
  syncControls();

  let text = st.text;
  if (engineThinking) text = opponentName() + ' is thinking...';
  else if (isBot() && botStatus() === 'failed' && !st.over && game.turn !== humanColor) {
    text = opponentName() + ' is not available. Switch to Two players.';
  }

  statusText.textContent = text;
  statusBox.classList.toggle('over', st.over);
  statusBox.classList.toggle('thinking', engineThinking);
  statusDot.classList.toggle('black', game.turn === 'b');

  renderEngineNote();
  renderEval();
  renderMoves();
  renderPromo();

  undoBtn.disabled = history.length === 0;
  hintBtn.disabled = engineStatus !== 'ready' || engineThinking || hintBusy || st.over || !!pendingPromo;
  reviewBtn.disabled = engineStatus !== 'ready';

  draw(st);
}

/* ---------- Engine helpers ---------- */

function whitePov(info, turn) {
  if (!info) return null;
  const sign = turn === 'w' ? 1 : -1;
  if (info.mate != null) return { mate: info.mate * sign };
  if (info.cp != null) return { cp: info.cp * sign };
  return null;
}

function uciToMove(moves, uci) {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci || '');
  if (!m) return null;
  const from = sqIndex(m[1]);
  const to = sqIndex(m[2]);
  const promo = m[3] ? m[3].toUpperCase() : null;
  return moves.find((mv) => mv.from === from && mv.to === to && (mv.promo || null) === promo) || null;
}

function stopEngine() {
  thinkingToken++;
  hintToken++;
  engine.cancelAll();
  if (lc0Abort) {
    lc0Abort.abort();
    lc0Abort = null;
  }
  engineThinking = false;
  hintBusy = false;
}

// Load Lc0 the first time it is picked. It downloads about 16 MB of files.
function startLc0() {
  if (lc0.loading) return lc0.loading;
  lc0.status = 'loading';
  lc0.progress = null;
  lc0.loading = (async () => {
    try {
      const mod = await import('./vendor/lc0/adapter.mjs');
      if (lc0.adapter) lc0.adapter.destroy();
      lc0.adapter = mod.create();
      await lc0.adapter.prepare({
        onProgress: (p) => {
          lc0.progress = p;
          if (screen === 'play') renderEngineNote();
        },
      });
      lc0.status = 'ready';
      lc0.error = '';
      if (screen === 'play' && mode === 'lc0') {
        afterPositionChange();
        render();
      }
    } catch (err) {
      lc0.status = 'failed';
      lc0.loading = null;
      lc0.error = (err && err.message) || 'load failed';
      engineThinking = false;
      if (screen === 'play') render();
    }
  })();
  return lc0.loading;
}

async function maybeLc0Move() {
  if (lc0.status === 'failed') {
    engineThinking = false;
    render();
    return;
  }
  if (lc0.status !== 'ready') {
    engineThinking = true;
    startLc0();
    render();
    return;
  }

  const token = ++thinkingToken;
  engineThinking = true;
  selected = null;
  selMoves = [];
  pendingPromo = null;
  hintArrow = null;
  render();

  const controller = new AbortController();
  lc0Abort = controller;
  const level = LC0_LEVELS[levelKey] || LC0_LEVELS.club;
  let res = null;
  try {
    res = await lc0.adapter.analyze({ fen: toFEN(game), movetime: level.movetime, signal: controller.signal, multiPV: 1 });
  } catch (err) {
    res = null; // stopped by the player
  }
  if (token !== thinkingToken) return;
  if (lc0Abort === controller) lc0Abort = null;
  engineThinking = false;

  const now = getStatus(game);
  if (!res || !res.bestmove || now.over) {
    render();
    return;
  }
  const mv = uciToMove(now.moves, res.bestmove);
  if (!mv) {
    render();
    return;
  }
  makeMove(mv);
}

function updateEval() {
  const token = ++evalToken;
  const st = getStatus(game);
  evalInfo = null;

  if (!isBot() || engineStatus !== 'ready' || st.over) {
    renderEval();
    return;
  }

  const turn = game.turn;
  renderEval();
  engine
    .analyze(toFEN(game), (info) => {
      if (token !== evalToken) return;
      evalInfo = whitePov(info, turn);
      renderEval();
    })
    .then((res) => {
      if (token !== evalToken) return;
      if (res && res.info) evalInfo = whitePov(res.info, turn);
      renderEval();
    });
}

async function maybeEngineMove() {
  const st = getStatus(game);
  if (!isBot() || st.over || game.turn === humanColor) {
    engineThinking = false;
    return;
  }
  if (mode === 'lc0') {
    await maybeLc0Move();
    return;
  }
  if (engineStatus === 'loading') {
    engineThinking = true;
    render();
    return;
  }
  if (engineStatus === 'failed') {
    engineThinking = false;
    return;
  }

  const token = ++thinkingToken;
  engineThinking = true;
  selected = null;
  selMoves = [];
  pendingPromo = null;
  hintArrow = null;
  render();

  const turn = game.turn;
  const res = await engine.getMove(toFEN(game), levelKey, (info) => {
    if (token !== thinkingToken) return;
    evalInfo = whitePov(info, turn);
    renderEval();
  });

  if (token !== thinkingToken) return;
  engineThinking = false;

  const now = getStatus(game);
  if (!res || !res.move || now.over) {
    render();
    return;
  }
  const mv = uciToMove(now.moves, res.move);
  if (!mv) {
    render();
    return;
  }
  makeMove(mv);
}

async function requestHint() {
  if (engineStatus !== 'ready' || engineThinking || hintBusy) return;
  const st = getStatus(game);
  if (st.over || pendingPromo) return;

  const token = ++hintToken;
  hintBusy = true;
  const turn = game.turn;
  render();

  const res = await engine.getHint(toFEN(game), (info) => {
    if (token !== hintToken) return;
    evalInfo = whitePov(info, turn);
    renderEval();
  });

  if (token !== hintToken) return;
  hintBusy = false;
  if (res && res.move) {
    if (res.info) evalInfo = whitePov(res.info, turn);
    const now = getStatus(game);
    const mv = uciToMove(now.moves, res.move);
    if (mv && !now.over) hintArrow = { from: mv.from, to: mv.to };
  }
  render();
}

/* ---------- Game flow ---------- */

function afterPositionChange() {
  hintArrow = null;
  const st = getStatus(game);
  if (isBot() && !st.over && game.turn !== humanColor) maybeEngineMove();
  updateEval();
}

function makeMove(m) {
  const st = getStatus(game);
  const san = toSAN(game, m, st.moves);
  history.push({ state: cloneState(game), san, moved: { from: m.from, to: m.to } });
  applyMove(game, m);
  lastMove = { from: m.from, to: m.to };
  selected = null;
  selMoves = [];
  pendingPromo = null;
  afterPositionChange();
  render();
}

function handleSquare(i) {
  if (screen !== 'play') return;
  const st = getStatus(game);
  if (st.over) return;
  if (isBot() && (game.turn !== humanColor || engineThinking)) return;

  if (selected !== null) {
    const targets = selMoves.filter((m) => m.to === i);
    if (targets.length) {
      if (targets.length > 1 && targets[0].promo) {
        pendingPromo = { to: i };
        render();
        return;
      }
      makeMove(targets[0]);
      return;
    }
  }

  const p = game.board[i];
  if (p && p[0] === game.turn) {
    if (selected === i) {
      selected = null;
      selMoves = [];
    } else {
      selected = i;
      selMoves = st.moves.filter((m) => m.from === i);
    }
  } else {
    selected = null;
    selMoves = [];
  }
  render();
}

function undoMove() {
  if (!history.length) return;
  stopEngine();
  hintArrow = null;
  selected = null;
  selMoves = [];
  pendingPromo = null;
  do {
    const entry = history.pop();
    game = entry.state;
  } while (isBot() && history.length && game.turn !== humanColor);
  lastMove = history.length ? history[history.length - 1].moved : null;
  afterPositionChange();
  render();
}

function newGame() {
  stopEngine();
  game = initState();
  history = [];
  lastMove = null;
  hintArrow = null;
  selected = null;
  selMoves = [];
  pendingPromo = null;
  evalInfo = null;
  afterPositionChange();
  render();
}

/* ---------- Game review ---------- */

const PLAY_HEAD = headText.textContent;
const SAMPLE_PGN = [
  '[Event "Lodz"]',
  '[Site "Lodz, Poland"]',
  '[Date "1907.12.26"]',
  '[White "Georg Rotlewi"]',
  '[Black "Akiba Rubinstein"]',
  '[Result "0-1"]',
  '',
  '1. d4 d5 2. Nf3 e6 3. e3 c5 4. c4 Nc6 5. Nc3 Nf6 6. dxc5 Bxc5 7. a3 a6 8. b4 Bd6',
  '9. Bb2 O-O 10. Qd2 Qe7 11. Bd3 dxc4 12. Bxc4 b5 13. Bd3 Rd8 14. Qe2 Bb7 15. O-O Ne5',
  '16. Nxe5 Bxe5 17. f4 Bc7 18. e4 Rac8 19. e5 Bb6+ 20. Kh1 Ng4 21. Be4 Qh4 22. g3 Rxc3',
  '23. gxh4 Rd2 24. Qxd2 Bxe4+ 25. Qg2 Rh3 0-1',
].join('\n');

const VERDICTS = {
  best: { label: 'Best', mark: '\u2605', cls: 'v-best' },
  good: { label: 'Good', mark: '', cls: 'v-good' },
  inaccuracy: { label: 'Inaccuracy', mark: '?!', cls: 'v-inacc' },
  mistake: { label: 'Mistake', mark: '?', cls: 'v-mist' },
  blunder: { label: 'Blunder', mark: '??', cls: 'v-blun' },
};
const BAD_VERDICTS = ['inaccuracy', 'mistake', 'blunder'];

function openPgnModal() {
  pgnError.classList.add('hidden');
  pgnError.textContent = '';
  for (const b of pgnSideSeg.children) b.classList.toggle('on', b.dataset.pgnside === pgnSide);
  for (const b of pgnEngineSeg.children) b.classList.toggle('on', b.dataset.reviewer === reviewEngine);
  pgnModal.classList.remove('hidden');
  pgnInput.focus();
}

function closePgnModal() {
  pgnModal.classList.add('hidden');
}

function showPgnError(msg) {
  pgnError.textContent = msg;
  pgnError.classList.remove('hidden');
}

function enterReview(pgnText, userColor, reviewer) {
  let parsed;
  let replayed;
  try {
    parsed = parsePGN(pgnText);
    replayed = replayGame(parsed);
  } catch (err) {
    showPgnError((err && err.message) || 'Could not read that game.');
    return;
  }

  closePgnModal();
  stopEngine();
  evalToken++;
  if (!savedPlay) savedPlay = { game, lastMove, evalInfo, flipped, hintArrow };

  const total = replayed.moves.length + 1;
  const reviewWith = reviewer === 'lc0' ? LC0_NAME : ENGINE_NAME;
  review = {
    headers: parsed.headers || {},
    result: parsed.result || '*',
    moves: replayed.moves,
    states: replayed.states,
    userColor,
    reviewer: reviewer === 'lc0' ? 'lc0' : 'engine',
    engineName: reviewWith,
    results: new Array(total).fill(null), // one per position: { cp, mate, best, bestSan, bestFrom, bestTo } or { failed }
    verdicts: new Array(replayed.moves.length).fill(null),
    done: 0,
    total,
    prefix: 0,
    running: true,
    failed: false,
  };
  reviewIndex = 0;
  screen = 'review';
  flipped = userColor === 'b';
  selected = null;
  selMoves = [];
  pendingPromo = null;
  hintArrow = null;
  playView.classList.add('hidden');
  reviewView.classList.remove('hidden');
  headText.textContent = reviewWith + ' checked your game. See your accuracy, then use Back and Next, or click a move. A blue arrow shows a better move after a mistake.';
  renderReview();
  runReview();
}

// The main engine plus two extra workers, so the review runs three times faster.
async function getReviewPool() {
  if (!reviewExtras) {
    reviewExtras = [new EngineClient(), new EngineClient()];
    reviewExtrasLoading = Promise.all(reviewExtras.map((c) => c.start().catch(() => null)));
  }
  await reviewExtrasLoading;
  const extras = reviewExtras.filter((c) => c.ready && !c.failed);
  return [engine].concat(extras).filter((c) => c.ready && !c.failed);
}

// How long Lc0 thinks about each position in a review.
const LC0_REVIEW_MOVETIME = 350;

// One position check with Lc0. Returns { move, info } like Stockfish does.
// Lc0 gives a value q, not centipawns, so turn q into a centipawn score.
async function lc0ReviewPosition(fen) {
  if (!lc0.adapter || lc0.status !== 'ready') return null;
  const controller = new AbortController();
  lc0Abort = controller;
  let res = null;
  try {
    res = await lc0.adapter.analyze({ fen, movetime: LC0_REVIEW_MOVETIME, signal: controller.signal, multiPV: 1 });
  } catch (err) {
    res = null; // stopped by the player
  }
  if (lc0Abort === controller) lc0Abort = null;
  if (!res || !res.bestmove) return null;
  const info = qToInfo(res.score ? res.score.root : null);
  if (!info) return null;
  return { move: res.bestmove, info };
}

// Score of a finished position (checkmate, stalemate or a draw). No search needed.
function terminalReviewResult(st) {
  const end = getStatus(st);
  if (!end.over) return null;
  if (end.result === 'w' || end.result === 'b') {
    return {
      cp: end.result === 'w' ? 2000 : -2000,
      mate: end.result === 'w' ? 1 : -1,
      best: null, bestSan: '', bestFrom: -1, bestTo: -1,
    };
  }
  return { cp: 0, mate: null, best: null, bestSan: '', bestFrom: -1, bestTo: -1 };
}

// Turn { move, info } from an engine into a stored review result.
function reviewResultFromMove(st, out) {
  if (!out || !out.move) return null;
  const wi = whiteInfo(out.info, st.turn);
  if (!wi) return null;
  const legal = legalMoves(st);
  const bestMv = uciToMove(legal, out.move);
  return {
    cp: wi.cp,
    mate: wi.mate,
    best: out.move,
    bestSan: bestMv ? toSAN(st, bestMv, legal) : out.move,
    bestFrom: bestMv ? bestMv.from : -1,
    bestTo: bestMv ? bestMv.to : -1,
  };
}

// Store the result of one position and update the verdicts and the view.
function finishReviewPosition(rev, i, res) {
  const total = rev.total;
  rev.results[i] = res;
  // A verdict needs both the position before and after a move. Either may
  // arrive last when several workers run at the same time.
  for (const mi of [i - 1, i]) {
    if (mi < 0 || mi >= rev.moves.length) continue;
    if (!rev.results[mi] || !rev.results[mi + 1]) continue;
    rev.verdicts[mi] = classifyMove(rev.results[mi], rev.results[mi + 1], rev.moves[mi].uci, rev.states[mi].turn);
  }
  rev.done++;
  while (rev.prefix < total && rev.results[rev.prefix]) rev.prefix++;
  if (screen === 'review' && review === rev) {
    reviewIndex = Math.min(rev.prefix, rev.moves.length);
    renderReview();
  }
}

async function runReview() {
  const rev = review;
  const token = ++reviewToken;
  const useLc0 = rev.reviewer === 'lc0';
  let pool;
  if (useLc0) {
    // Lc0 loads on demand. It checks one position at a time.
    await startLc0();
    pool = lc0.status === 'ready' && lc0.adapter ? [lc0] : [];
  } else {
    try {
      pool = await getReviewPool();
    } catch (err) {
      pool = [];
    }
  }
  if (!rev || token !== reviewToken || review !== rev) return;
  if (!pool.length) {
    rev.running = false;
    rev.failed = true;
    renderReview();
    return;
  }

  let next = 0;
  const total = rev.total;
  const worker = async (client) => {
    const withLc0 = client === lc0;
    while (token === reviewToken && next < total) {
      const i = next++;
      const st = rev.states[i];
      let res = terminalReviewResult(st);
      if (!res) {
        let out = null;
        try {
          out = withLc0 ? await lc0ReviewPosition(toFEN(st)) : await client.reviewPosition(toFEN(st));
        } catch (err) {
          out = null;
        }
        if (token !== reviewToken) return;
        res = reviewResultFromMove(st, out);
        if (!res) {
          res = { failed: true };
          rev.failed = true;
        }
      }
      finishReviewPosition(rev, i, res);
    }
  };

  await Promise.all(pool.map((c) => worker(c)));
  if (token !== reviewToken || review !== rev) return;
  rev.running = false;
  reviewIndex = 0;
  renderReview();
}

function exitReview() {
  if (screen !== 'review') return;
  reviewToken++;
  if (review) review.running = false;
  for (const c of [engine].concat(reviewExtras || [])) c.cancel(['review']);
  if (lc0Abort) {
    lc0Abort.abort();
    lc0Abort = null;
  }
  review = null;
  screen = 'play';
  reviewView.classList.add('hidden');
  playView.classList.remove('hidden');
  headText.textContent = PLAY_HEAD;
  if (savedPlay) {
    game = savedPlay.game;
    lastMove = savedPlay.lastMove;
    evalInfo = savedPlay.evalInfo;
    flipped = savedPlay.flipped;
    hintArrow = savedPlay.hintArrow;
    savedPlay = null;
  }
  selected = null;
  selMoves = [];
  pendingPromo = null;
  afterPositionChange();
  render();
}

function jumpReview(idx) {
  if (!review || review.running) return;
  const next = Math.max(0, Math.min(idx, review.moves.length));
  if (next === reviewIndex) return;
  reviewIndex = next;
  renderReview();
}

function renderReviewBoard() {
  const rev = review;
  const idx = Math.max(0, Math.min(reviewIndex, rev.moves.length));
  game = cloneState(rev.states[idx]);
  lastMove = idx > 0 ? { from: rev.moves[idx - 1].from, to: rev.moves[idx - 1].to } : null;
  hintArrow = null;
  if (idx > 0 && !rev.running) {
    const mi = idx - 1;
    const r = rev.results[mi];
    if (r && !r.failed && r.bestFrom >= 0 && BAD_VERDICTS.indexOf(rev.verdicts[mi]) !== -1) {
      hintArrow = { from: r.bestFrom, to: r.bestTo };
    }
  }
  draw(getStatus(game));
}

function renderReviewStatus(rev, idx) {
  rvStatus.classList.remove('v-best', 'v-good', 'v-inacc', 'v-mist', 'v-blun');
  if (idx === 0) {
    rvStatusMain.textContent = 'Start of the game';
    rvStatusSub.textContent = 'Click a move or use Next to step through the game.';
    return;
  }
  const mi = idx - 1;
  const m = rev.moves[mi];
  const v = rev.verdicts[mi];
  const st = rev.states[mi];
  const r = rev.results[mi];
  rvStatusMain.textContent = st.full + (st.turn === 'w' ? '. ' : '... ') + m.san + (v ? ' \u2014 ' + VERDICTS[v].label : '');
  if (v) rvStatus.classList.add(VERDICTS[v].cls);
  if (v && BAD_VERDICTS.indexOf(v) !== -1) {
    rvStatusSub.textContent = r && !r.failed && r.bestSan ? 'Better was ' + r.bestSan + '.' : '';
  } else if (v === 'best') {
    rvStatusSub.textContent = review.engineName + ' picks this move too.';
  } else if (v === 'good') {
    rvStatusSub.textContent = 'A good move.';
  } else {
    rvStatusSub.textContent = review.engineName + ' could not check this move.';
  }
}

function reviewMoveCell(i) {
  const rev = review;
  if (i >= rev.moves.length) return '<span class="rv-mv blank"></span>';
  const m = rev.moves[i];
  const v = rev.verdicts[i];
  const info = v ? VERDICTS[v] : null;
  const mine = rev.states[i].turn === rev.userColor;
  const cur = reviewIndex === i + 1;
  return (
    '<button type="button" class="rv-mv' + (mine ? ' mine' : '') + (cur ? ' cur' : '') + '" data-mi="' + i + '">' +
    '<span class="rv-san">' + escapeHtml(m.san) + '</span>' +
    (info && info.mark ? '<span class="vb ' + info.cls + '">' + escapeHtml(info.mark) + '</span>' : '') +
    '</button>'
  );
}

function plural(n, word) {
  if (n === 1) return n + ' ' + word;
  return n + ' ' + (word === 'inaccuracy' ? 'inaccuracies' : word + 's');
}

const GRAPH_W = 268;
const GRAPH_H = 84;
const GRAPH_MID = GRAPH_H / 2;
const GRAPH_X0 = 5;
const GRAPH_X1 = GRAPH_W - 5;
const GRAPH_BAD_COLOR = { inaccuracy: '#f1d47f', mistake: '#f7ab6f', blunder: '#ff9090' };

function graphPoint(j, total, frac) {
  const x = GRAPH_X0 + (GRAPH_X1 - GRAPH_X0) * (j / Math.max(1, total - 1));
  const y = GRAPH_H - Math.min(0.96, Math.max(0.04, frac)) * GRAPH_H;
  return [x, y];
}

// White's chances for one stored position, 0..1. Same curve as the eval bar.
function resultFrac(res) {
  if (!res || res.failed || res.cp == null) return null;
  if (res.mate != null) return res.mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.004 * res.cp));
}

// Draw the evaluation graph: White above the middle line, Black below.
// It grows while the review runs, and a click jumps to that move.
function renderReviewGraph(rev, idx) {
  const total = rev.total;
  const limit = rev.running ? rev.prefix : total;
  const pts = [];
  for (let j = 0; j < limit; j++) {
    const frac = resultFrac(rev.results[j]);
    if (frac == null) continue;
    const [x, y] = graphPoint(j, total, frac);
    pts.push({ j, x, y });
  }
  if (pts.length < 2) {
    rvGraphWrap.classList.add('hidden');
    rvGraph.innerHTML = '';
    return;
  }
  rvGraphWrap.classList.remove('hidden');
  rvGraph.classList.toggle('live', rev.running);
  rvGraphHint.textContent = rev.running ? 'Checking the game...' : 'Click to jump to a move';

  const line = pts.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
  const area = line + ' L' + pts[pts.length - 1].x.toFixed(1) + ' ' + GRAPH_MID + ' L' + pts[0].x.toFixed(1) + ' ' + GRAPH_MID + ' Z';

  let svg =
    '<defs><linearGradient id="rvGraphGrad" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="' + GRAPH_H + '">' +
    '<stop offset="0" stop-color="#fff3f0" stop-opacity="0.85"/>' +
    '<stop offset="0.5" stop-color="#fff3f0" stop-opacity="0.85"/>' +
    '<stop offset="0.5" stop-color="#0b0b0b" stop-opacity="0.9"/>' +
    '<stop offset="1" stop-color="#0b0b0b" stop-opacity="0.9"/>' +
    '</linearGradient></defs>' +
    '<line x1="' + GRAPH_X0 + '" y1="' + GRAPH_MID + '" x2="' + GRAPH_X1 + '" y2="' + GRAPH_MID + '" stroke="rgba(255,255,255,0.25)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>' +
    '<path d="' + area + '" fill="url(#rvGraphGrad)"/>' +
    '<path d="' + line + '" fill="none" stroke="#fff3f0" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';

  for (let i = 0; i < rev.moves.length; i++) {
    const v = rev.verdicts[i];
    const col = GRAPH_BAD_COLOR[v];
    if (!col) continue;
    const frac = resultFrac(rev.results[i + 1]);
    if (frac == null) continue;
    const [x, y] = graphPoint(i + 1, total, frac);
    svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.6" fill="' + col + '" stroke="#0b0b0b" stroke-width="0.8"/>';
  }

  const curFrac = idx < total ? resultFrac(rev.results[idx]) : null;
  if (curFrac != null) {
    const [cx, cy] = graphPoint(idx, total, curFrac);
    svg += '<line x1="' + cx.toFixed(1) + '" y1="0" x2="' + cx.toFixed(1) + '" y2="' + GRAPH_H + '" stroke="#fff3f0" stroke-opacity="0.45" stroke-width="1" vector-effect="non-scaling-stroke"/>' +
      '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.6" fill="#fff3f0" stroke="#0b0b0b" stroke-width="1"/>';
  }

  rvGraph.innerHTML = svg;
}

function renderReview() {
  const rev = review;
  if (!rev) return;
  const n = rev.moves.length;
  const idx = Math.max(0, Math.min(reviewIndex, n));
  reviewIndex = idx;
  renderReviewBoard();

  const h = rev.headers || {};
  rvGame.innerHTML = escapeHtml((h.White || 'White') + ' vs ' + (h.Black || 'Black')) +
    (rev.result && rev.result !== '*' ? ' <span class="rv-res">\u00b7 ' + escapeHtml(rev.result) + '</span>' : '');

  rvProgressLabel.textContent = rev.engineName + ' is checking the moves';
  if (rev.running) {
    rvStatus.classList.add('hidden');
    rvProgress.classList.remove('hidden');
    rvProgressNum.textContent = rev.done + ' / ' + rev.total;
    rvBarFill.style.width = Math.round((rev.total ? rev.done / rev.total : 1) * 100) + '%';
  } else {
    rvProgress.classList.add('hidden');
    rvStatus.classList.remove('hidden');
    renderReviewStatus(rev, idx);
  }

  // Evaluation of the position on the board
  const res = rev.results[idx];
  let frac = 0.5;
  let label = '...';
  let whiteAhead = false;
  const ok = res && !res.failed && res.cp != null;
  if (ok) {
    whiteAhead = res.mate != null ? res.mate > 0 : res.cp > 0;
    frac = res.mate != null ? (res.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.004 * res.cp));
    frac = Math.min(0.97, Math.max(0.03, frac));
    label = formatScore(res);
  }
  rvEvalWhite.style.width = (frac * 100) + '%';
  rvEvalNum.textContent = label;
  rvEvalNum.classList.toggle('white-adv', ok && whiteAhead);
  rvEvalNum.classList.toggle('black-adv', ok && !whiteAhead);

  renderReviewGraph(rev, idx);

  if (rev.running) {
    rvSummary.classList.add('hidden');
    rvMistakesWrap.classList.add('hidden');
    rvMistakes.innerHTML = '';
  } else {
    const counts = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, none: 0 };
    const mistakes = [];
    for (let i = 0; i < n; i++) {
      if (rev.states[i].turn !== rev.userColor) continue;
      const v = rev.verdicts[i];
      if (!v) { counts.none++; continue; }
      counts[v]++;
      if (BAD_VERDICTS.indexOf(v) !== -1) mistakes.push(i);
    }
    const checked = counts.best + counts.good + counts.inaccuracy + counts.mistake + counts.blunder;
    const sideName = rev.userColor === 'w' ? 'White' : 'Black';
    const oppColor = rev.userColor === 'w' ? 'b' : 'w';
    const oppName = oppColor === 'w' ? 'White' : 'Black';
    const acc = sideAccuracy(rev.results, rev.states, rev.userColor);
    const oppAcc = sideAccuracy(rev.results, rev.states, oppColor);
    let sum = '<div class="rv-sum-line">You played <b>' + sideName + '</b>.</div>';
    if (checked === 0) {
      sum += '<div class="rv-note">' + escapeHtml(rev.engineName) + ' could not check this game. Close the review and try again.</div>';
    } else {
      if (acc != null) {
        sum += '<div class="rv-acc">' +
          '<div class="rv-acc-main"><span class="rv-acc-num">' + acc.toFixed(1) + '%</span>' +
          '<span class="rv-acc-lbl">Your accuracy</span></div>' +
          (oppAcc != null ? '<div class="rv-acc-opp">' + escapeHtml(oppName) + ': ' + oppAcc.toFixed(1) + '%</div>' : '') +
          '</div>';
      }
      if (mistakes.length === 0) sum += '<div class="rv-good-news">No mistakes found. Well played!</div>';
      const chips = [];
      if (counts.blunder) chips.push('<span class="chip v-blun">' + plural(counts.blunder, 'blunder') + '</span>');
      if (counts.mistake) chips.push('<span class="chip v-mist">' + plural(counts.mistake, 'mistake') + '</span>');
      if (counts.inaccuracy) chips.push('<span class="chip v-inacc">' + plural(counts.inaccuracy, 'inaccuracy') + '</span>');
      if (counts.best) chips.push('<span class="chip v-best">' + counts.best + ' best</span>');
      if (counts.good) chips.push('<span class="chip v-good">' + counts.good + ' good</span>');
      if (chips.length) sum += '<div class="rv-chips">' + chips.join('') + '</div>';
      if (counts.none > 0) sum += '<div class="rv-note">' + plural(counts.none, 'move') + ' could not be checked.</div>';
    }
    rvSummary.innerHTML = sum;
    rvSummary.classList.remove('hidden');

    if (mistakes.length) {
      rvMistakesHead.textContent = 'Your mistakes (' + mistakes.length + ')';
      rvMistakes.innerHTML = mistakes.map((mi) => {
        const m = rev.moves[mi];
        const v = rev.verdicts[mi];
        const st = rev.states[mi];
        const r = rev.results[mi];
        const after = rev.results[mi + 1];
        const cur = reviewIndex === mi + 1 ? ' cur' : '';
        return (
          '<button type="button" class="rv-mist ' + VERDICTS[v].cls + cur + '" data-mi="' + mi + '">' +
          '<span class="rv-mist-mv">' + st.full + (st.turn === 'w' ? '. ' : '... ') + '<b>' + escapeHtml(m.san) + '</b></span>' +
          '<span class="vb ' + VERDICTS[v].cls + '">' + escapeHtml(VERDICTS[v].mark) + '</span>' +
          '<span class="rv-mist-txt">' + VERDICTS[v].label + (r && !r.failed && r.bestSan ? ' \u00b7 best ' + escapeHtml(r.bestSan) : '') + '</span>' +
          '<span class="rv-mist-eval">' + (after && !after.failed && after.cp != null ? formatScore(after) : '') + '</span>' +
          '</button>'
        );
      }).join('');
      rvMistakesWrap.classList.remove('hidden');
    } else {
      rvMistakesWrap.classList.add('hidden');
      rvMistakes.innerHTML = '';
    }
  }

  let html = '';
  for (let i = 0; i < n; i += 2) {
    html +=
      '<div class="mv-row"><span class="num">' + (i / 2 + 1) + '.</span>' +
      reviewMoveCell(i) + reviewMoveCell(i + 1) + '</div>';
  }
  rvMoves.innerHTML = html;
  const curCell = rvMoves.querySelector('.rv-mv.cur');
  if (curCell) {
    const row = curCell.closest('.mv-row');
    rvMoves.scrollTop = Math.max(0, row.offsetTop - rvMoves.clientHeight / 2 + row.offsetHeight / 2);
  }

  rvPrev.disabled = rev.running || idx <= 0;
  rvNext.disabled = rev.running || idx >= n;
}

/* ---------- Events ---------- */

canvas.addEventListener('click', (e) => {
  if (pendingPromo) return;
  const rect = canvas.getBoundingClientRect();
  const S = rect.width / 8;
  const sc = Math.floor((e.clientX - rect.left) / S);
  const sr = Math.floor((e.clientY - rect.top) / S);
  if (sc < 0 || sc > 7 || sr < 0 || sr > 7) return;
  handleSquare(fromScreen(sr * 8 + sc));
});

promoEl.addEventListener('click', (e) => {
  if (e.target === promoEl) {
    pendingPromo = null;
    render();
  }
});

undoBtn.addEventListener('click', undoMove);
hintBtn.addEventListener('click', requestHint);
newBtn.addEventListener('click', newGame);

oppSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-opp]');
  if (!btn || btn.dataset.opp === mode) return;
  mode = btn.dataset.opp;
  stopEngine();
  flipped = isBot() && humanColor === 'b';
  hintArrow = null;
  selected = null;
  selMoves = [];
  pendingPromo = null;
  if (mode === 'lc0') startLc0();
  afterPositionChange();
  render();
});

sideSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-side]');
  if (!btn || btn.dataset.side === humanColor) return;
  humanColor = btn.dataset.side;
  stopEngine();
  flipped = isBot() && humanColor === 'b';
  hintArrow = null;
  selected = null;
  selMoves = [];
  pendingPromo = null;
  afterPositionChange();
  render();
});

levelSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-level]');
  if (!btn) return;
  levelKey = btn.dataset.level;
  render();
});

reviewBtn.addEventListener('click', openPgnModal);
pgnCancel.addEventListener('click', closePgnModal);
pgnModal.addEventListener('click', (e) => {
  if (e.target === pgnModal) closePgnModal();
});
pgnSideSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-pgnside]');
  if (!btn) return;
  pgnSide = btn.dataset.pgnside;
  for (const b of pgnSideSeg.children) b.classList.toggle('on', b === btn);
});
pgnEngineSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-reviewer]');
  if (!btn) return;
  reviewEngine = btn.dataset.reviewer;
  for (const b of pgnEngineSeg.children) b.classList.toggle('on', b === btn);
});
pgnSample.addEventListener('click', () => {
  pgnInput.value = SAMPLE_PGN;
  pgnError.classList.add('hidden');
});
pgnStart.addEventListener('click', () => enterReview(pgnInput.value, pgnSide, reviewEngine));
rvExit.addEventListener('click', exitReview);
rvPrev.addEventListener('click', () => jumpReview(reviewIndex - 1));
rvNext.addEventListener('click', () => jumpReview(reviewIndex + 1));
rvGraph.addEventListener('click', (e) => {
  if (!review || review.running) return;
  const rect = rvGraph.getBoundingClientRect();
  if (!rect.width) return;
  const px = ((e.clientX - rect.left) / rect.width) * GRAPH_W;
  const t = (px - GRAPH_X0) / (GRAPH_X1 - GRAPH_X0);
  jumpReview(Math.round(t * (review.total - 1)));
});
rvMistakes.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mi]');
  if (btn) jumpReview(Number(btn.dataset.mi) + 1);
});
rvMoves.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mi]');
  if (btn) jumpReview(Number(btn.dataset.mi) + 1);
});
window.addEventListener('keydown', (e) => {
  if (!pgnModal.classList.contains('hidden')) {
    if (e.key === 'Escape') closePgnModal();
    return;
  }
  if (screen !== 'review' || !review || review.running) return;
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    jumpReview(reviewIndex - 1);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    jumpReview(reviewIndex + 1);
  }
});

window.addEventListener('resize', () => {
  fitCanvas();
  render();
});

/* ---------- Start ---------- */

fitCanvas();
render();

engine
  .start()
  .then(() => {
    engineStatus = 'ready';
    afterPositionChange();
    render();
  })
  .catch((err) => {
    engineStatus = 'failed';
    engineError = (err && err.message) || 'load failed';
    engineThinking = false;
    render();
  });
