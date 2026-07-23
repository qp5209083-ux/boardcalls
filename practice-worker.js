import { allLegalMoves, materialEvaluation, playMove } from "./chess-engine.js";

const MATE = 100000;
const LEVELS = {
  rookie: { depth: 2, candidates: 10, delay: 260, bookDepth: 10 },
  casual: { depth: 2, candidates: 7, delay: 320, bookDepth: 8 },
  club: { depth: 3, candidates: 5, delay: 380, bookDepth: 6 },
  sharp: { depth: 3, candidates: 3, delay: 440, bookDepth: 3 },
  master: { depth: 4, candidates: 2, delay: 520, bookDepth: 1 },
  engine: { depth: 4, endgameDepth: 5, candidates: 1, delay: 600, bookDepth: 0 }
};

const PAWN_TABLE = [
   0,  0,  0,  0,  0,  0,  0,  0,
   5,  5,  5,  5,  5,  5,  5,  5,
   1,  1,  2,  3,  3,  2,  1,  1,
   0,  0,  1,  2,  2,  1,  0,  0,
   0,  0,  0,  1,  1,  0,  0,  0,
   0, -1, -1,  0,  0, -1, -1,  0,
   0,  1,  1, -2, -2,  1,  1,  0,
   0,  0,  0,  0,  0,  0,  0,  0
];
const KNIGHT_TABLE = [
  -5, -4, -3, -3, -3, -3, -4, -5,
  -4, -2,  0,  0,  0,  0, -2, -4,
  -3,  0,  1,  1,  1,  1,  0, -3,
  -3,  0,  1,  2,  2,  1,  0, -3,
  -3,  0,  1,  2,  2,  1,  0, -3,
  -3,  0,  1,  1,  1,  1,  0, -3,
  -4, -2,  0,  0,  0,  0, -2, -4,
  -5, -4, -3, -3, -3, -3, -4, -5
];
const BISHOP_TABLE = [
  -2, -1, -1, -1, -1, -1, -1, -2,
  -1,  0,  0,  0,  0,  0,  0, -1,
  -1,  0,  1,  1,  1,  1,  0, -1,
  -1,  0,  1,  1,  1,  1,  0, -1,
  -1,  0,  1,  1,  1,  1,  0, -1,
  -1,  0,  1,  1,  1,  1,  0, -1,
  -1,  0,  0,  0,  0,  0,  0, -1,
  -2, -1, -1, -1, -1, -1, -1, -2
];
const ROOK_TABLE = [
   0,  0,  0,  0,  0,  0,  0,  0,
   1,  1,  1,  1,  1,  1,  1,  1,
   0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0
];
const KING_TABLE = [
  -3, -4, -4, -5, -5, -4, -4, -3,
  -3, -4, -4, -5, -5, -4, -4, -3,
  -3, -4, -4, -5, -5, -4, -4, -3,
  -3, -4, -4, -5, -5, -4, -4, -3,
  -2, -3, -3, -4, -4, -3, -3, -2,
  -1, -2, -2, -2, -2, -2, -2, -1,
   2,  2,  0,  0,  0,  0,  2,  2,
   2,  3,  1,  0,  0,  1,  3,  2
];
const PST = { p: PAWN_TABLE, n: KNIGHT_TABLE, b: BISHOP_TABLE, r: ROOK_TABLE, q: null, k: KING_TABLE };

function evaluate(game) {
  if (game.status === "checkmate") return game.winner === "w" ? MATE : -MATE;
  if (game.status !== "active") return 0;
  let score = materialEvaluation(game.board);
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const piece = game.board[row][col];
    if (!piece) continue;
    const sign = piece.color === "w" ? 1 : -1;
    const table = PST[piece.type];
    if (table) {
      const index = piece.color === "w" ? (7 - row) * 8 + col : row * 8 + col;
      score += sign * table[index] * 0.04;
    }
    const center = 3.5 - (Math.abs(row - 3.5) + Math.abs(col - 3.5)) / 2;
    if (["n", "b"].includes(piece.type)) score += sign * center * .06;
    if (piece.type === "p") score += sign * center * .02;
  }
  return score;
}

function ordered(game) {
  const value = { q: 9, r: 5, b: 3.2, n: 3, p: 1, k: 0 };
  return allLegalMoves(game).sort((a, b) =>
    ((b.capture ? value[b.capture.type] : 0) + (b.promotion ? 8 : 0))
    - ((a.capture ? value[a.capture.type] : 0) + (a.promotion ? 8 : 0))
  );
}

function minimax(game, depth, alpha, beta) {
  if (depth <= 0 || game.status !== "active") return evaluate(game);
  const maximizing = game.turn === "w";
  let best = maximizing ? -Infinity : Infinity;
  for (const move of ordered(game)) {
    const child = structuredClone(game);
    if (!playMove(child, move)) continue;
    const score = minimax(child, depth - 1, alpha, beta);
    best = maximizing ? Math.max(best, score) : Math.min(best, score);
    if (maximizing) alpha = Math.max(alpha, best);
    else beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return Number.isFinite(best) ? best : evaluate(game);
}

const OPENING_BOOK = new Map([
  ["", [["e2e4", 35], ["d2d4", 30], ["c2c4", 15], ["g1f3", 20]]],
  ["e2e4", [["e7e5", 30], ["c7c5", 25], ["e7e6", 15], ["d7d5", 15], ["c7c6", 15]]],
  ["d2d4", [["d7d5", 30], ["g8f6", 25], ["e7e6", 15], ["f7f5", 15], ["c7c5", 15]]],
  ["e2e4 e7e5", [["g1f3", 35], ["f2f4", 15], ["b1c3", 25], ["d2d4", 25]]],
  ["e2e4 c7c5", [["g1f3", 35], ["b1c3", 25], ["c2c3", 15], ["f2f4", 25]]],
  ["d2d4 d7d5", [["c2c4", 35], ["g1f3", 30], ["b1c3", 25], ["e2e3", 10]]],
  ["e2e4 e7e5 g1f3", [["b8c6", 35], ["g8f6", 25], ["f7f5", 15], ["d7d6", 25]]],
  ["e2e4 c7c5 g1f3", [["d7d6", 30], ["b8c6", 30], ["e7e6", 25], ["g7g6", 15]]],
  ["d2d4 d7d5 c2c4", [["e7e6", 30], ["c7c6", 30], ["g8f6", 25], ["d5c4", 15]]],
  ["e2e4 e7e5 g1f3 b8c6", [["f1b5", 30], ["f1c4", 30], ["d2d4", 25], ["b1c3", 15]]],
  ["e2e4 c7c5 g1f3 d7d6", [["d2d4", 35], ["b1c3", 30], ["f1e2", 15], ["c2c3", 20]]],
  ["d2d4 d7d5 c2c4 e7e6", [["b1c3", 35], ["g1f3", 30], ["e2e3", 20], ["c4d5", 15]]],
  ["e2e4 e7e5 g1f3 b8c6 f1b5", [["a7a6", 30], ["g8f6", 30], ["f7f5", 15], ["d7d6", 25]]],
  ["e2e4 c7c5 g1f3 d7d6 d2d4", [["c5d4", 35], ["b8c6", 30], ["e7e6", 20], ["g7g6", 15]]],
  ["d2d4 d7d5 c2c4 e7e6 b1c3", [["g8f6", 35], ["c7c5", 25], ["f8e7", 25], ["b8c6", 15]]],
  ["d2d4 g8f6 c2c4 g7g6 b1c3", [["f8g7", 35], ["d7d5", 25], ["c7c5", 25], ["e7e5", 15]]]
]);

function lookupBookOpening(history, maxDepth) {
  if (maxDepth <= 0 || !Array.isArray(history)) return null;
  const moveCount = history.length;
  const halfMoves = Math.ceil(moveCount / 2);
  if (halfMoves >= maxDepth) return null;
  const key = history.map(move => {
    const sq = p => `${"abcdefgh"[p.col]}${8 - p.row}`;
    return `${sq(move.from)}${sq(move.to)}${move.promotion || ""}`;
  }).join(" ");
  const entry = OPENING_BOOK.get(key);
  if (!entry) return null;
  const totalWeight = entry.reduce((sum, e) => sum + e[1], 0);
  let roll = Math.random() * totalWeight;
  for (const [moveStr, weight] of entry) {
    roll -= weight;
    if (roll <= 0) return moveStr;
  }
  return entry[0][0];
}

function choose(game, level) {
  const config = LEVELS[level] || LEVELS.club;
  const bookMove = lookupBookOpening(game?.history, config.bookDepth);
  if (bookMove) {
    const from = { row: 8 - Number(bookMove[1]), col: "abcdefgh".indexOf(bookMove[0]) };
    const to = { row: 8 - Number(bookMove[3]), col: "abcdefgh".indexOf(bookMove[2]) };
    const promo = bookMove[4] || null;
    const legal = allLegalMoves(game).find(m => m.from.row === from.row && m.from.col === from.col && m.to.row === to.row && m.to.col === to.col && (m.promotion || null) === promo);
    if (legal) return { move: legal, delay: config.delay, score: 0 };
  }
  const pieceCount = game.board.flat().filter(Boolean).length;
  const depth = config.endgameDepth && pieceCount <= 14 ? config.endgameDepth : config.depth;
  const maximizing = game.turn === "w";
  const scored = ordered(game).map(move => {
    const child = structuredClone(game);
    playMove(child, move);
    return { move, score: minimax(child, depth - 1, -Infinity, Infinity) };
  }).sort((a, b) => maximizing ? b.score - a.score : a.score - b.score);
  if (!scored.length) return null;
  const pool = scored.slice(0, Math.min(config.candidates, scored.length));
  const index = Math.min(pool.length - 1, Math.floor((Math.random() ** .7) * pool.length));
  return { move: pool[index].move, delay: config.delay, score: pool[index].score };
}

self.onmessage = event => {
  const { type, requestId, game, level } = event.data || {};
  if (type !== "move" || !game) return;
  try {
    const selected = choose(game, level);
    self.postMessage({ type: "move", requestId, ...selected });
  } catch (error) {
    self.postMessage({ type: "error", requestId, message: error?.message || "The practice engine could not choose a move." });
  }
};
