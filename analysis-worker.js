import {
  allLegalMoves,
  createGame,
  materialEvaluation,
  playMove,
  toAlgebraic
} from "./chess-engine.js";

const MATE_SCORE = 100000;
const BOOK_LINES = [
  ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6"],
  ["e2e4", "c7c5", "g1f3", "d7d6"],
  ["e2e4", "e7e6", "d2d4", "d7d5"],
  ["e2e4", "d7d6", "d2d4", "g8f6"],
  ["d2d4", "d7d5", "c2c4", "e7e6"],
  ["c2c4", "e7e5", "b1c3", "g8f6"]
];

const CONFIG = {
  depth: 2,
  endgameDepth: 3,
  quiescenceDepth: 4,
  thresholds: { excellent: .018, good: .055, inaccuracy: .12, mistake: .25 },
  uniqueMoveGap: .075
};

export const REVIEW_CATEGORIES = ["Brilliant", "Great Move", "Best Move", "Excellent", "Good", "Book", "Inaccuracy", "Mistake", "Blunder", "Missed Win"];
export const REVIEW_PHASES = ["opening", "middlegame", "endgame"];

function cloneGame(game) {
  return structuredClone(game);
}

function moveKey(move) {
  return `${toAlgebraic(move.from.row, move.from.col)}${toAlgebraic(move.to.row, move.to.col)}${move.promotion || ""}`;
}

function orderedMoves(game) {
  const pieceValue = { q: 9, r: 5, b: 3.2, n: 3, p: 1, k: 0 };
  return allLegalMoves(game).sort((a, b) => {
    const priority = move => (move.capture ? pieceValue[move.capture.type] * 20 : 0) + (move.promotion ? pieceValue[move.promotion] * 10 : 0) + (3.5 - Math.abs(move.to.row - 3.5) - Math.abs(move.to.col - 3.5));
    return priority(b) - priority(a) || moveKey(a).localeCompare(moveKey(b));
  });
}

function positionalEvaluation(game) {
  if (game.status === "checkmate") return game.winner === "w" ? MATE_SCORE : -MATE_SCORE;
  if (game.status !== "active") return 0;
  let score = materialEvaluation(game.board);
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const piece = game.board[row][col];
    if (!piece) continue;
    const sign = piece.color === "w" ? 1 : -1;
    const center = Math.max(0, 3.5 - (Math.abs(row - 3.5) + Math.abs(col - 3.5)) / 2);
    if (["n", "b"].includes(piece.type)) score += sign * center * .07;
    if (piece.type === "p") score += sign * center * .025;
  }
  return Math.round(score * 100) / 100;
}

function quiescence(game, alpha, beta, ply) {
  if (game.status !== "active") {
    const score = positionalEvaluation(game);
    return { score: Math.abs(score) >= MATE_SCORE ? score - Math.sign(score) * ply : score, pv: [] };
  }
  const stand = positionalEvaluation(game);
  if (stand >= beta) return { score: beta, pv: [] };
  alpha = Math.max(alpha, stand);
  if (ply >= CONFIG.quiescenceDepth) return { score: alpha, pv: [] };
  const captures = orderedMoves(game).filter(m => m.capture || m.promotion);
  if (!captures.length) return { score: stand, pv: [] };
  let bestScore = stand;
  let bestPv = [];
  for (const move of captures) {
    const child = cloneGame(game);
    if (!playMove(child, move)) continue;
    const result = quiescence(child, alpha, beta, ply + 1);
    if (result.score > bestScore) {
      bestScore = result.score;
      bestPv = [moveKey(move), ...result.pv];
    }
    alpha = Math.max(alpha, bestScore);
    if (alpha >= beta) break;
  }
  return { score: bestScore, pv: bestPv };
}

function search(game, depth, alpha = -Infinity, beta = Infinity, ply = 0) {
  if (game.status !== "active") {
    const score = positionalEvaluation(game);
    return { score: Math.abs(score) >= MATE_SCORE ? score - Math.sign(score) * ply : score, pv: [] };
  }
  if (depth <= 0) return quiescence(game, alpha, beta, ply);
  const maximizing = game.turn === "w";
  let bestScore = maximizing ? -Infinity : Infinity;
  let bestPv = [];
  for (const move of orderedMoves(game)) {
    const child = cloneGame(game);
    if (!playMove(child, move)) continue;
    const result = search(child, depth - 1, alpha, beta, ply + 1);
    if ((maximizing && result.score > bestScore) || (!maximizing && result.score < bestScore)) {
      bestScore = result.score;
      bestPv = [moveKey(move), ...result.pv];
    }
    if (maximizing) alpha = Math.max(alpha, bestScore);
    else beta = Math.min(beta, bestScore);
    if (beta <= alpha) break;
  }
  return { score: Number.isFinite(bestScore) ? bestScore : positionalEvaluation(game), pv: bestPv };
}

function analyzePosition(game) {
  if (game.status !== "active") return { score: positionalEvaluation(game), bestMove: null, bestNotation: null, pv: [], uniqueGap: 0 };
  const maximizing = game.turn === "w";
  const depth = game.board.flat().filter(Boolean).length <= 12 ? CONFIG.endgameDepth : CONFIG.depth;
  const candidates = [];
  for (const move of orderedMoves(game)) {
    const child = cloneGame(game);
    const record = playMove(child, move);
    if (!record) continue;
    const result = search(child, depth - 1, -Infinity, Infinity, 1);
    candidates.push({ move, key: moveKey(move), notation: record.notation, score: result.score, pv: [moveKey(move), ...result.pv] });
  }
  candidates.sort((a, b) => maximizing ? b.score - a.score : a.score - b.score);
  const best = candidates[0];
  const second = candidates[1];
  const gap = best && second ? Math.abs(winProbability(best.score) - winProbability(second.score)) : 0;
  return {
    score: best?.score ?? positionalEvaluation(game),
    bestMove: best?.key || null,
    bestNotation: best?.notation || null,
    pv: best?.pv || [],
    uniqueGap: gap,
    alternatives: candidates.slice(0, 5).map(candidate => ({ move: candidate.key, notation: candidate.notation, score: candidate.score }))
  };
}

function winProbability(score) {
  if (score >= MATE_SCORE - 1000) return 1;
  if (score <= -MATE_SCORE + 1000) return 0;
  return 1 / (1 + Math.exp(-score / 3.2));
}

function moverProbability(score, color) {
  const white = winProbability(score);
  return color === "w" ? white : 1 - white;
}

function mateValue(score) {
  if (Math.abs(score) < MATE_SCORE - 1000) return null;
  const plies = Math.max(1, MATE_SCORE - Math.abs(score));
  return Math.sign(score) * Math.max(1, Math.ceil(plies / 2));
}

function scorePayload(score) {
  const mate = mateValue(score);
  return mate ? { type: "mate", mate, pawns: null, cp: null } : { type: "cp", mate: null, pawns: Math.round(score * 100) / 100, cp: Math.round(score * 100) };
}

function isBookMove(prefix) {
  return BOOK_LINES.some(line => prefix.length <= line.length && prefix.every((move, index) => move === line[index]));
}

function materialSwing(before, after, color) {
  return (materialEvaluation(after.board) - materialEvaluation(before.board)) * (color === "w" ? 1 : -1);
}

function classifyMove(context) {
  const { color, playedKey, bestMove, beforeScore, afterScore, uniqueGap, book, immediateMaterialSwing } = context;
  const beforeChance = moverProbability(beforeScore, color);
  const afterChance = moverProbability(afterScore, color);
  const loss = Math.max(0, beforeChance - afterChance);
  const bestMate = mateValue(beforeScore);
  const afterMate = mateValue(afterScore);
  const moverMateBefore = bestMate && Math.sign(bestMate) === (color === "w" ? 1 : -1);
  const moverMateAfter = afterMate && Math.sign(afterMate) === (color === "w" ? 1 : -1);
  const allowsMate = afterMate && Math.sign(afterMate) !== (color === "w" ? 1 : -1);
  if (book) return { classification: "Book", loss };
  if ((moverMateBefore && !moverMateAfter) || (beforeChance > .9 && afterChance < .62)) return { classification: "Missed Win", loss };
  if (allowsMate || loss >= CONFIG.thresholds.mistake) return { classification: "Blunder", loss };
  if (loss >= CONFIG.thresholds.inaccuracy) return { classification: "Mistake", loss };
  if (loss >= CONFIG.thresholds.good) return { classification: "Inaccuracy", loss };
  const isBest = playedKey === bestMove || loss < .006;
  if (isBest && immediateMaterialSwing <= -1.5 && afterChance > .7 && uniqueGap >= CONFIG.uniqueMoveGap) return { classification: "Brilliant", loss };
  if (isBest && uniqueGap >= CONFIG.uniqueMoveGap && beforeChance < .88) return { classification: "Great Move", loss };
  if (isBest) return { classification: "Best Move", loss };
  if (loss <= CONFIG.thresholds.excellent) return { classification: "Excellent", loss };
  return { classification: "Good", loss };
}

function formatEvaluation(payload) {
  if (payload.type === "mate") return payload.mate > 0 ? `White has mate in ${payload.mate}` : `Black has mate in ${Math.abs(payload.mate)}`;
  if (Math.abs(payload.pawns) < .15) return "The position is approximately equal";
  return `${payload.pawns > 0 ? "White" : "Black"} is ahead by ${Math.abs(payload.pawns).toFixed(1)}`;
}

function explanationFor(result) {
  const before = result.evaluationBefore;
  const after = result.evaluationAfter;
  if (result.classification === "Book") return "A recognized opening move in the local theory book.";
  if (result.classification === "Missed Win" && before.type === "mate") return `The engine found a forced mate with ${result.bestNotation}.`;
  if (result.classification === "Blunder" && after.type === "mate") return `This allows ${formatEvaluation(after).toLowerCase()}.`;
  if (result.immediateMaterialSwing <= -7) return "This move immediately loses queen-level material.";
  if (result.immediateMaterialSwing <= -4) return "This move immediately loses rook-level material.";
  if (["Best Move", "Great Move", "Brilliant"].includes(result.classification)) return `${result.bestNotation} preserves the engine's strongest continuation.`;
  return `${formatEvaluation(before)}; after the move, ${formatEvaluation(after).toLowerCase()}.`;
}

function pvToNotation(game, pv) {
  const position = cloneGame(game);
  const notation = [];
  for (const key of pv.slice(0, 6)) {
    const move = allLegalMoves(position).find(candidate => moveKey(candidate) === key);
    if (!move) break;
    const record = playMove(position, move);
    if (!record) break;
    notation.push(record.notation);
  }
  return notation;
}

function accuracyFor(records, color) {
  const moves = records.filter(move => move.color === color);
  if (!moves.length) return 100;
  const totalLoss = moves.reduce((sum, move) => sum + move.centipawnLoss, 0);
  const acpl = totalLoss / moves.length;
  return Math.round(Math.max(0, Math.min(100,
    103.1668 * Math.exp(-0.0424711 * acpl) - 3.1668
  )) * 10) / 10;
}

function phaseFor(game, plyIndex, book) {
  if (book || plyIndex < 20) return "opening";
  const pieces = game.board.flat().filter(Boolean);
  const queens = pieces.filter(piece => piece.type === "q").length;
  const nonPawnValue = pieces.reduce((total, piece) => total + ({ q: 9, r: 5, b: 3.2, n: 3, p: 0, k: 0 }[piece.type] || 0), 0);
  return queens === 0 || nonPawnValue <= 22 ? "endgame" : "middlegame";
}

function centipawnLoss(beforeScore, afterScore, color) {
  if (Math.abs(beforeScore) >= MATE_SCORE - 1000 || Math.abs(afterScore) >= MATE_SCORE - 1000) {
    return Math.round(Math.max(0, moverProbability(beforeScore, color) - moverProbability(afterScore, color)) * 1000);
  }
  const signedLoss = color === "w" ? beforeScore - afterScore : afterScore - beforeScore;
  return Math.round(Math.max(0, Math.min(20, signedLoss)) * 100);
}

function countsFor(records) {
  return Object.fromEntries(REVIEW_CATEGORIES.map(category => [category, records.filter(move => move.classification === category).length]));
}

function phaseMetrics(records, color, phase) {
  const moves = records.filter(move => move.color === color && move.phase === phase);
  if (!moves.length) return null;
  const accuracy = accuracyFor(moves, color);
  const averageCentipawnLoss = Math.round(moves.reduce((sum, move) => sum + move.centipawnLoss, 0) / moves.length);
  const counts = countsFor(moves);
  const score = Math.round(Math.max(0, Math.min(100,
    accuracy
    + counts.Brilliant * 2.5
    + counts["Great Move"] * 1.5
    - counts.Inaccuracy * 3
    - counts.Mistake * 7
    - counts.Blunder * 15
    - counts["Missed Win"] * 12
    - Math.min(20, averageCentipawnLoss / 12)
  )));
  return { moves: moves.length, accuracy, averageCentipawnLoss, counts, score };
}

export function estimatePerformanceRating({ currentRating = 400, opponentRating = 400, accuracy = 0, averageCentipawnLoss = 0, counts = {} }) {
  const effectiveScore = accuracy / 100;
  const opponent = Number(opponentRating) || 400;
  const base = effectiveScore >= 1 ? opponent + 400
    : effectiveScore <= 0 ? opponent - 400
    : opponent + -400 * Math.log10(1 / effectiveScore - 1);
  return Math.round(Math.max(100, Math.min(3200, base)) / 10) * 10;
}

function performanceFor(records, ratings = {}) {
  const output = {};
  for (const color of ["w", "b"]) {
    const moves = records.filter(move => move.color === color);
    const accuracy = accuracyFor(records, color);
    const averageCentipawnLoss = moves.length ? Math.round(moves.reduce((sum, move) => sum + move.centipawnLoss, 0) / moves.length) : 0;
    const counts = countsFor(moves);
    output[color] = {
      accuracy,
      averageCentipawnLoss,
      counts,
      rating: estimatePerformanceRating({
        currentRating: Number(ratings[color]) || 400,
        opponentRating: Number(ratings[color === "w" ? "b" : "w"]) || 400,
        accuracy,
        averageCentipawnLoss,
        counts
      }),
      phases: Object.fromEntries(REVIEW_PHASES.map(phase => [phase, phaseMetrics(records, color, phase)]))
    };
  }
  return output;
}

export function summaryFor(records, ratings = {}) {
  const counts = color => countsFor(records.filter(move => move.color === color));
  const severity = move => move.winProbabilityLoss + (move.classification === "Missed Win" ? .3 : 0);
  const turningPoint = records.reduce((best, move) => !best || severity(move) > severity(best) ? move : best, null);
  const bestMove = records.reduce((best, move) => !best || move.uniqueGap > best.uniqueGap ? move : best, null);
  const missed = records.filter(move => move.classification === "Missed Win").sort((a, b) => b.winProbabilityLoss - a.winProbabilityLoss)[0] || null;
  const performance = performanceFor(records, ratings);
  const evalHistory = [{ ply: 0, score: records[0]?.evaluationBefore || scorePayload(0), color: "w" }];
  for (const record of records) {
    evalHistory.push({ ply: record.index + 1, score: record.evaluationAfter, color: record.color });
  }
  return {
    accuracy: { w: accuracyFor(records, "w"), b: accuracyFor(records, "b") },
    counts: { w: counts("w"), b: counts("b") },
    averageCentipawnLoss: { w: performance.w.averageCentipawnLoss, b: performance.b.averageCentipawnLoss },
    gameRating: { w: performance.w.rating, b: performance.b.rating },
    phases: { w: performance.w.phases, b: performance.b.phases },
    turningPointIndex: turningPoint?.index ?? null,
    bestMoveIndex: bestMove?.index ?? null,
    missedOpportunityIndex: missed?.index ?? null,
    evalHistory
  };
}

export async function analyzeGame(payload) {
  const game = createGame(payload.minutes || 10);
  const records = [];
  const playedPrefix = [];
  for (let index = 0; index < payload.moves.length; index++) {
    const source = payload.moves[index];
    const before = cloneGame(game);
    const beforeAnalysis = analyzePosition(before);
    const playedKey = `${toAlgebraic(source.from.row, source.from.col)}${toAlgebraic(source.to.row, source.to.col)}${source.promotion || ""}`;
    const played = playMove(game, { from: source.from, to: source.to, promotion: source.promotion });
    if (!played) throw new Error(`Saved move ${index + 1} is illegal`);
    const afterAnalysis = analyzePosition(game);
    playedPrefix.push(playedKey);
    const book = isBookMove(playedPrefix);
    const phase = phaseFor(before, index, book);
    const immediateMaterial = materialSwing(before, game, source.color);
    const classified = classifyMove({
      color: source.color,
      playedKey,
      bestMove: beforeAnalysis.bestMove,
      beforeScore: beforeAnalysis.score,
      afterScore: afterAnalysis.score,
      uniqueGap: beforeAnalysis.uniqueGap,
      book,
      immediateMaterialSwing: immediateMaterial
    });
    const record = {
      index,
      color: source.color,
      playedMove: playedKey,
      playedNotation: played.notation,
      bestMove: beforeAnalysis.bestMove,
      bestNotation: beforeAnalysis.bestNotation,
      principalVariation: pvToNotation(before, beforeAnalysis.pv),
      alternatives: beforeAnalysis.alternatives.map(alternative => ({ ...alternative, evaluation: scorePayload(alternative.score) })),
      evaluationBefore: scorePayload(beforeAnalysis.score),
      evaluationAfter: scorePayload(afterAnalysis.score),
      winProbabilityLoss: classified.loss,
      centipawnLoss: centipawnLoss(beforeAnalysis.score, afterAnalysis.score, source.color),
      moveAccuracy: Math.round(Math.max(0, Math.min(100,
        103.1668 * Math.exp(-0.0424711 * centipawnLoss(beforeAnalysis.score, afterAnalysis.score, source.color)) - 3.1668
      )) * 10) / 10,
      classification: classified.classification,
      phase,
      uniqueGap: beforeAnalysis.uniqueGap,
      immediateMaterialSwing: immediateMaterial,
      explanation: ""
    };
    record.explanation = explanationFor(record);
    records.push(record);
    if (typeof self !== "undefined") self.postMessage({ type: "progress", progress: Math.round(((index + 1) / payload.moves.length) * 100), partial: record });
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return { version: 3, engine: "BoardCalls Engine 3.0", depth: CONFIG.depth, records, summary: summaryFor(records, payload.ratings) };
}

if (typeof self !== "undefined") self.addEventListener("message", async event => {
  if (event.data?.type !== "analyze") return;
  try {
    const analysis = await analyzeGame(event.data);
    self.postMessage({ type: "complete", analysis, signature: event.data.signature });
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  }
});
