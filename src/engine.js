import { Chess } from 'chess.js';

// Простой шахматный движок: negamax + alpha-beta + quiescence.
// Оценка в сотых пешки, плюс — лучше белым.
//
// Для скорости используются внутренние методы chess.js 1.0.0
// (_moves / _makeMove / _undoMove): они в разы быстрее moves({verbose:true}),
// потому что не считают SAN. Версия библиотеки зафиксирована в importmap.

const MATE = 30000;
const TIMEOUT = Symbol('timeout');

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// таблицы для белых, индекс 0 = a8, 63 = h1
const PST = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
};

const FILES = 'abcdefgh';

// 0x88-индекс -> "e4"
export function squareName(sq) {
  return FILES[sq & 15] + (8 - (sq >> 4));
}

// внутренний ход движка -> объект для chess.move()
export function toMove(m) {
  const out = { from: squareName(m.from), to: squareName(m.to) };
  if (m.promotion) out.promotion = m.promotion;
  return out;
}

// оценка позиции: плюс — перевес белых
export function evaluate(chess) {
  const board = chess._board;
  let score = 0;

  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const p = board[sq];
    if (!p) continue;

    const r = sq >> 4;
    const c = sq & 15;
    const idx = p.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
    const v = VALUE[p.type] + (PST[p.type] ? PST[p.type][idx] : 0);
    score += p.color === 'w' ? v : -v;
  }

  return score;
}

function evalSide(chess) {
  const e = evaluate(chess);
  return chess._turn === 'w' ? e : -e;
}

function moveScore(m) {
  let s = 0;
  if (m.captured) s += 10 * VALUE[m.captured] - VALUE[m.piece];
  if (m.promotion) s += VALUE[m.promotion];
  if (m.flags & 32 || m.flags & 64) s += 40; // рокировка
  return s;
}

function order(moves) {
  return moves.slice().sort((a, b) => moveScore(b) - moveScore(a));
}

function quiesce(chess, alpha, beta, deadline, qdepth) {
  if (Date.now() > deadline) throw TIMEOUT;

  const stand = evalSide(chess);
  if (qdepth <= 0) return stand;
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;

  const moves = order(
    chess._moves().filter((m) => m.captured || m.promotion)
  );
  if (!moves.length) return alpha;

  for (const m of moves) {
    chess._makeMove(m);
    const score = -quiesce(chess, -beta, -alpha, deadline, qdepth - 1);
    chess._undoMove();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

function negamax(chess, depth, alpha, beta, deadline, ply) {
  if (Date.now() > deadline) throw TIMEOUT;

  const moves = chess._moves();
  if (!moves.length) {
    return chess.isCheck() ? -MATE + ply : 0;
  }

  if (depth <= 0) return quiesce(chess, alpha, beta, deadline, 3);

  let best = -Infinity;

  for (const m of order(moves)) {
    chess._makeMove(m);
    const score = -negamax(chess, depth - 1, -beta, -alpha, deadline, ply + 1);
    chess._undoMove();

    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  return best;
}

function searchRoot(chess, depth, deadline) {
  const moves = order(chess._moves());
  if (!moves.length) return null;

  let alpha = -Infinity;
  let bestMove = moves[0];
  let bestScore = -Infinity;

  for (const m of moves) {
    chess._makeMove(m);
    const score = -negamax(chess, depth - 1, -Infinity, -alpha, deadline, 1);
    chess._undoMove();

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
    if (score > alpha) alpha = score;
  }

  return { move: bestMove, score: bestScore };
}

// Возвращает { move, score } — score с точки зрения того, кто ходит.
export function search(chess, { depth = 4, timeMs = 500 } = {}) {
  const deadline = Date.now() + timeMs;
  // если поиск оборвётся по времени, надо вернуть доску в исходное состояние
  const baseHistory = chess._history.length;
  let best = null;

  for (let d = 1; d <= depth; d++) {
    try {
      const res = searchRoot(chess, d, deadline);
      if (res) best = res;
      if (res && Math.abs(res.score) > MATE - 100) break;
    } catch (err) {
      if (err !== TIMEOUT) throw err;
      while (chess._history.length > baseHistory) chess._undoMove();
      break;
    }
  }

  if (!best) {
    const moves = chess._moves();
    if (moves.length) best = { move: moves[0], score: 0 };
  }

  return best;
}

// Быстрая оценка текущей позиции с точки зрения того, кто ходит.
export function quickScore(chess, timeMs = 200) {
  const res = search(chess, { depth: 2, timeMs });
  return res ? res.score : 0;
}

export { MATE };
