'use strict';

// Wrapper around the bundled Stockfish 19 worker (vendor/stockfish).
// One job runs at a time; further jobs wait in a queue.
// Every job resolves to { move, info } or to null when it was cancelled.

const ENGINE_URL = 'vendor/stockfish/stockfish-19-lite-single.js';

// Strength levels: Stockfish skill level (0-20) plus a search cap.
const LEVELS = {
  casual: { label: 'Casual', skill: 1, depth: 2, movetime: 300 },
  club: { label: 'Club', skill: 7, depth: 6, movetime: 700 },
  strong: { label: 'Strong', skill: 14, depth: 10, movetime: 1500 },
  max: { label: 'Maximum', skill: 20, depth: 18, movetime: 3000 },
};

const ANALYZE_SETTINGS = { skill: 20, depth: 16, movetime: 400 };
const HINT_SETTINGS = { skill: 20, depth: 14, movetime: 1000 };
const REVIEW_SETTINGS = { skill: 20, depth: 15, movetime: 450 };

class EngineClient {
  constructor() {
    this.worker = null;
    this.ready = false;
    this.failed = false;
    this.jobs = [];
    this.current = null;
    this.loadPromise = null;
  }

  start() {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = new Promise((resolve, reject) => {
      this._resolveLoad = resolve;
      this._rejectLoad = reject;
      let w;
      try {
        w = new Worker(ENGINE_URL);
      } catch (err) {
        this._fail(err);
        return;
      }
      this.worker = w;
      w.onmessage = (ev) => this._onLine(typeof ev.data === 'string' ? ev.data : String(ev.data));
      w.onerror = (ev) => this._fail(new Error((ev && ev.message) || 'Could not load the engine files'));
      this._post('uci');
    });
    return this.loadPromise;
  }

  _fail(err) {
    if (this.failed) return;
    this.failed = true;
    this.error = (err && err.message) || String(err);
    for (const job of this.jobs.splice(0)) job.resolve(null);
    if (this.current) {
      const job = this.current;
      this.current = null;
      job.resolve(null);
    }
    if (this._rejectLoad) this._rejectLoad(err);
  }

  _post(cmd) {
    if (this.worker) this.worker.postMessage(cmd);
  }

  _onLine(line) {
    const text = line.trim();
    if (!this.ready) {
      if (text.indexOf('uciok') === 0) this._post('isready');
      else if (text.indexOf('readyok') === 0) {
        this.ready = true;
        if (this._resolveLoad) this._resolveLoad();
        this._pump();
      }
      return;
    }

    const job = this.current;
    if (!job) return;

    if (text.indexOf('info ') === 0) {
      if (text.indexOf(' score ') === -1 || text.indexOf('bound') !== -1) return;
      const sm = text.match(/ score (cp|mate) (-?\d+)/);
      if (!sm) return;
      const depthM = text.match(/ depth (\d+)/);
      const pvM = text.match(/ pv (.+)$/);
      job.lastInfo = {
        cp: sm[1] === 'cp' ? Number(sm[2]) : null,
        mate: sm[1] === 'mate' ? Number(sm[2]) : null,
        depth: depthM ? Number(depthM[1]) : null,
        pv: pvM ? pvM[1].trim().split(/\s+/) : [],
      };
      if (!job.cancelled && job.onInfo) job.onInfo(job.lastInfo);
    } else if (text.indexOf('bestmove') === 0) {
      const parts = text.split(/\s+/);
      const bm = parts[1];
      const move = bm && bm !== '(none)' && bm !== 'none' ? bm : null;
      this.current = null;
      job.resolve(job.cancelled ? null : { move, info: job.lastInfo || null });
      this._pump();
    }
  }

  _pump() {
    if (this.current || !this.ready || this.failed) return;
    const job = this.jobs.shift();
    if (!job) return;
    if (job.cancelled) {
      job.resolve(null);
      this._pump();
      return;
    }
    this.current = job;
    this._post('setoption name Skill Level value ' + job.skill);
    this._post('position fen ' + job.fen);
    this._post('go depth ' + job.depth + ' movetime ' + job.movetime);
  }

  _enqueue(kind, fen, settings, onInfo) {
    return new Promise((resolve) => {
      this.jobs.push({
        kind, fen,
        skill: settings.skill,
        depth: settings.depth,
        movetime: settings.movetime,
        onInfo: onInfo || null,
        resolve,
        cancelled: false,
        lastInfo: null,
      });
      this._pump();
    });
  }

  // Drop waiting jobs of the given kinds and stop the running one if it matches.
  cancel(kinds) {
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      if (kinds.indexOf(this.jobs[i].kind) !== -1) {
        const job = this.jobs.splice(i, 1)[0];
        job.cancelled = true;
        job.resolve(null);
      }
    }
    if (this.current && kinds.indexOf(this.current.kind) !== -1) {
      this.current.cancelled = true;
      this._post('stop');
    }
  }

  cancelAll() {
    this.cancel(['move', 'analyze', 'hint', 'review']);
  }

  // Ask Stockfish for a move at the given strength level.
  getMove(fen, levelKey, onInfo) {
    return this._enqueue('move', fen, LEVELS[levelKey] || LEVELS.club, onInfo);
  }

  // Short analysis of a position; older analysis jobs are dropped.
  analyze(fen, onInfo) {
    this.cancel(['analyze']);
    return this._enqueue('analyze', fen, ANALYZE_SETTINGS, onInfo);
  }

  // Stronger, longer search used for the hint arrow.
  getHint(fen, onInfo) {
    this.cancel(['hint']);
    return this._enqueue('hint', fen, HINT_SETTINGS, onInfo);
  }

  // One position check for the game review. It does not drop other jobs.
  reviewPosition(fen, onInfo) {
    return this._enqueue('review', fen, REVIEW_SETTINGS, onInfo);
  }
}
