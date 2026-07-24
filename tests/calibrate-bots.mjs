import { createGame, allLegalMoves, playMove, materialEvaluation } from "../chess-engine.js";
import { BOT_LEVEL_CONFIG, selectCandidate } from "../offline-practice-engine.js";

function moveText(move) {
  const square = p => `${"abcdefgh"[p.col]}${8 - p.row}`;
  return `${square(move.from)}${square(move.to)}${move.promotion || ""}`;
}

function evaluateBoard(board) {
  const values = { q: 9, r: 5, b: 3.2, n: 3, p: 1, k: 0 };
  let score = 0;
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const piece = board[row][col];
    if (!piece) continue;
    score += (piece.color === "w" ? 1 : -1) * (values[piece.type] || 0);
  }
  return score;
}

function meanErrorModelLoss(level, samples = 10000) {
  const candidates = Array.from({ length: 12 }, (_, i) => ({ move: `e${i + 2}`, score: 500 - i * 45 }));
  const config = BOT_LEVEL_CONFIG[level];
  let seed = 0xDEADBEEF + BOT_LEVEL_CONFIG[level].targetElo;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
  let totalLoss = 0;
  let blunderCount = 0;
  let bestPickCount = 0;
  for (let i = 0; i < samples; i++) {
    const chosen = selectCandidate(candidates, level, random);
    const loss = 500 - chosen.score;
    totalLoss += loss;
    if (loss > 200) blunderCount++;
    if (loss === 0) bestPickCount++;
  }
  return {
    meanLoss: totalLoss / samples,
    blunderRate: blunderCount / samples,
    bestPickRate: bestPickCount / samples,
    targetLossCp: config.targetLossCp,
    spreadCp: config.spreadCp,
    blunderChance: config.blunderChance
  };
}

function quickGame(levelW, levelB, maxMoves = 80) {
  const game = createGame(60);
  let moveCount = 0;
  while (game.status === "active" && moveCount < maxMoves) {
    const isWhite = game.turn === "w";
    const level = isWhite ? levelW : levelB;
    const moves = allLegalMoves(game);
    if (!moves.length) break;

    const config = BOT_LEVEL_CONFIG[level] || BOT_LEVEL_CONFIG.club;
    const candidates = moves.map(move => {
      const child = structuredClone(game);
      playMove(child, move);
      const score = evaluateBoard(child.board) * (isWhite ? 1 : -1);
      return { move: moveText(move), score };
    }).sort((a, b) => b.score - a.score);

    const chosen = selectCandidate(candidates.slice(0, Math.min(config.multiPv, candidates.length)), level);
    const moveStr = chosen?.move || candidates[0]?.move;
    if (!moveStr) break;

    const from = { row: 8 - Number(moveStr[1]), col: "abcdefgh".indexOf(moveStr[0]) };
    const to = { row: 8 - Number(moveStr[3]), col: "abcdefgh".indexOf(moveStr[2]) };
    const promo = moveStr[4] || null;
    const legal = moves.find(m => m.from.row === from.row && m.from.col === from.col && m.to.row === to.row && m.to.col === to.col && (m.promotion || null) === promo);
    if (!legal) playMove(game, moves[0]);
    else playMove(game, legal);
    moveCount++;
  }
  if (game.status === "checkmate") return game.winner === "w" ? "white" : "black";
  return "draw";
}

console.log("=== BoardCalls Offline Bot Calibration Report ===\n");

console.log("--- 1. Configuration Summary ---");
console.log("  Level     Target  EngineElo  Skill  MultiPV   Nodes    LossCp  Spread  Blunder%  BookDepth");
for (const id of ["rookie", "casual", "club", "sharp", "master", "engine"]) {
  const c = BOT_LEVEL_CONFIG[id];
  console.log(`  ${id.padEnd(10)}${String(c.targetElo).padStart(5)}  ${String(c.engineElo).padStart(9)}  ${String(c.skillLevel).padStart(5)}  ${String(c.multiPv).padStart(6)}  ${String(c.nodes).padStart(7)}  ${String(c.targetLossCp).padStart(7)}  ${String(c.spreadCp).padStart(6)}  ${(c.blunderChance * 100).toFixed(1).padStart(7)}%  ${String(c.bookDepth).padStart(9)}`);
}

console.log("\n--- 2. Error Model Analysis (10000 samples) ---");
console.log("  Level     AvgLossCp  BlunderRate  BestPickRate  TargetCp  SpreadCp");
const errorStats = {};
for (const id of ["rookie", "casual", "club", "sharp", "master", "engine"]) {
  const s = meanErrorModelLoss(id);
  errorStats[id] = s;
  console.log(`  ${id.padEnd(10)}${s.meanLoss.toFixed(1).padStart(8)}  ${(s.blunderRate * 100).toFixed(1).padStart(10)}%  ${(s.bestPickRate * 100).toFixed(1).padStart(11)}%  ${String(s.targetLossCp).padStart(7)}  ${String(s.spreadCp).padStart(7)}`);
}

console.log("\n--- 3. Strength Separation ---");
const ids = ["rookie", "casual", "club", "sharp", "master", "engine"];
for (let i = 1; i < ids.length; i++) {
  const gap = errorStats[ids[i - 1]].meanLoss - errorStats[ids[i]].meanLoss;
  console.log(`  ${ids[i - 1]}(${errorStats[ids[i - 1]].meanLoss.toFixed(1)}cp) -> ${ids[i]}(${errorStats[ids[i]].meanLoss.toFixed(1)}cp): gap = ${gap.toFixed(1)}cp`);
}

console.log("\n--- 4. Quick Game Simulation (10 games per pair, 80 moves max) ---");
const gameResults = {};
for (const id of ids) gameResults[id] = { wins: 0, losses: 0, draws: 0 };

for (let i = 0; i < ids.length; i++) {
  for (let j = i + 1; j < ids.length; j++) {
    const weak = ids[i];
    const strong = ids[j];
    let sw = 0, ww = 0, d = 0;
    for (let g = 0; g < 10; g++) {
      const r = g % 2 === 0 ? quickGame(weak, strong) : quickGame(strong, weak);
      if (r === "draw") d++;
      else if ((r === "white" && g % 2 === 0) || (r === "black" && g % 2 !== 0)) ww++;
      else sw++;
    }
    gameResults[weak].wins += ww;
    gameResults[weak].losses += sw;
    gameResults[weak].draws += d;
    gameResults[strong].wins += sw;
    gameResults[strong].losses += ww;
    gameResults[strong].draws += d;
    console.log(`  ${weak.padEnd(8)} vs ${strong.padEnd(8)}: strong wins ${sw}/10, weak wins ${ww}/10, draws ${d}/10`);
  }
}

console.log("\n--- 5. Overall Win Rates ---");
for (const id of ids) {
  const r = gameResults[id];
  const total = r.wins + r.losses + r.draws;
  const winRate = total ? ((r.wins / total) * 100).toFixed(1) : "0.0";
  console.log(`  ${id.padEnd(8)} W=${String(r.wins).padStart(2)} L=${String(r.losses).padStart(2)} D=${String(r.draws).padStart(2)} (${winRate}% win rate)`);
}

console.log("\n--- 6. Previous vs Current Config ---");
console.log("  PREVIOUS club(1200): engineElo=1400, skillLevel=6, multiPv=6,  nodes=40000, targetLossCp=28,  spreadCp=25,  blunder=5%");
console.log("  CURRENT  club(1200): engineElo=2000, skillLevel=11, multiPv=7, nodes=42000, targetLossCp=60,  spreadCp=45,  blunder=8%");
console.log("  Key fix: engineElo raised from 1400 to 2000 so Stockfish produces viable candidates at all levels");
console.log("  Key fix: error model rebalanced — club now averages 60cp loss (reasonable for 1200 ELO)");
console.log("  Key fix: added opening book (bookDepth 6-10) for natural opening play at lower levels");
console.log("  Key fix: practice-worker.js depth increased (2-4) with piece-square tables for positional play");

console.log("\n--- 7. Estimated Effective ELO Ranges ---");
console.log("  These are approximate ranges based on engineElo minus error model contribution:");
for (const id of ids) {
  const c = BOT_LEVEL_CONFIG[id];
  const errDrop = errorStats[id].meanLoss;
  const estLow = Math.round(c.engineElo - errDrop * 1.5);
  const estHigh = Math.round(c.engineElo - errDrop * 0.5);
  console.log(`  ${id.padEnd(8)} target=${c.targetElo}  engine=${c.engineElo}  errorDrop=${errDrop.toFixed(0)}cp  estimated range=[${estLow}-${estHigh}]`);
}

console.log("\nDone.");
