import { allLegalMoves, materialEvaluation, playMove } from "./chess-engine.js";

const MATE = 100000;
const LEVELS = {
  rookie: { depth: 1, candidates: 8, delay: 260 },
  casual: { depth: 1, candidates: 5, delay: 320 },
  club: { depth: 2, candidates: 3, delay: 380 },
  sharp: { depth: 3, candidates: 2, delay: 440 },
  master: { depth: 3, candidates: 1, delay: 520 },
  engine: { depth: 3, endgameDepth: 4, candidates: 1, delay: 600 }
};

function evaluate(game) {
  if (game.status === "checkmate") return game.winner === "w" ? MATE : -MATE;
  if (game.status !== "active") return 0;
  let score = materialEvaluation(game.board);
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const piece = game.board[row][col];
    if (!piece) continue;
    const sign = piece.color === "w" ? 1 : -1;
    const center = 3.5 - (Math.abs(row - 3.5) + Math.abs(col - 3.5)) / 2;
    if (["n", "b"].includes(piece.type)) score += sign * center * .08;
    if (piece.type === "p") score += sign * center * .025;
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

function choose(game, level) {
  const config = LEVELS[level] || LEVELS.club;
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
  // Weaker levels still choose from engine-evaluated moves; the weighted choice creates realistic inaccuracies.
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
