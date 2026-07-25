const ENGINE_URL = "/stockfish/stockfish-18-lite-single.js";

export const BOT_LEVEL_CONFIG = Object.freeze({
  rookie: Object.freeze({ targetElo: 400, engineElo: 1320, skillLevel: 2, multiPv: 10, nodes: 12000, minDelay: 180, targetLossCp: 140, spreadCp: 100, blunderChance: 0.22, missCaptureChance: 0.25, bookDepth: 10 }),
  casual: Object.freeze({ targetElo: 800, engineElo: 1500, skillLevel: 5, multiPv: 8, nodes: 22000, minDelay: 220, targetLossCp: 100, spreadCp: 75, blunderChance: 0.16, missCaptureChance: 0.15, bookDepth: 8 }),
  club:   Object.freeze({ targetElo: 1200, engineElo: 1750, skillLevel: 9, multiPv: 6, nodes: 38000, minDelay: 260, targetLossCp: 60, spreadCp: 45, blunderChance: 0.09, missCaptureChance: 0.06, bookDepth: 6 }),
  sharp:  Object.freeze({ targetElo: 1600, engineElo: 2000, skillLevel: 13, multiPv: 4, nodes: 58000, minDelay: 320, targetLossCp: 28, spreadCp: 22, blunderChance: 0.04, missCaptureChance: 0.02, bookDepth: 4 }),
  master: Object.freeze({ targetElo: 2000, engineElo: 2300, skillLevel: 17, multiPv: 3, nodes: 80000, minDelay: 420, targetLossCp: 12, spreadCp: 12, blunderChance: 0.01, missCaptureChance: 0.005, bookDepth: 2 }),
  engine: Object.freeze({ targetElo: 2400, engineElo: 2600, skillLevel: 20, multiPv: 2, nodes: 100000, minDelay: 520, targetLossCp: 3, spreadCp: 8, blunderChance: 0.001, missCaptureChance: 0.001, bookDepth: 0 })
});

const OPENING_BOOK = new Map([
  ["", [["e2e4", 35], ["d2d4", 30], ["c2c4", 15], ["g1f3", 20]]],
  ["e2e4", [["e7e5", 30], ["c7c5", 25], ["e7e6", 15], ["d7d5", 15], ["c7c6", 15]]],
  ["d2d4", [["d7d5", 30], ["g8f6", 25], ["e7e6", 15], ["f7f5", 15], ["c7c5", 15]]],
  ["c2c4", [["e7e5", 30], ["g8f6", 25], ["e7e6", 20], ["c7c5", 15], ["d7d5", 10]]],
  ["g1f3", [["d7d5", 30], ["g8f6", 30], ["c7c5", 20], ["e7e6", 10], ["b8c6", 10]]],
  ["e2e4 e7e5", [["g1f3", 35], ["f2f4", 15], ["b1c3", 25], ["d2d4", 25]]],
  ["e2e4 c7c5", [["g1f3", 35], ["b1c3", 25], ["c2c3", 15], ["f2f4", 25]]],
  ["e2e4 e7e6", [["d2d4", 35], ["b1c3", 25], ["g1f3", 25], ["f2f4", 15]]],
  ["e2e4 d7d5", [["e4d5", 35], ["b1c3", 25], ["g1f3", 25], ["f2f4", 15]]],
  ["d2d4 d7d5", [["c2c4", 35], ["g1f3", 30], ["b1c3", 25], ["e2e3", 10]]],
  ["d2d4 g8f6", [["c2c4", 35], ["g1f3", 30], ["b1c3", 25], ["c1g5", 10]]],
  ["d2d4 e7e6", [["c2c4", 35], ["g1f3", 30], ["b1c3", 25], ["e2e3", 10]]],
  ["e2e4 e7e5 g1f3", [["b8c6", 35], ["g8f6", 25], ["f7f5", 15], ["d7d6", 25]]],
  ["e2e4 c7c5 g1f3", [["d7d6", 30], ["b8c6", 30], ["e7e6", 25], ["g7g6", 15]]],
  ["d2d4 d7d5 c2c4", [["e7e6", 30], ["c7c6", 30], ["g8f6", 25], ["d5c4", 15]]],
  ["d2d4 g8f6 c2c4", [["e7e6", 30], ["g7g6", 30], ["c7c5", 25], ["e7e5", 15]]],
  ["e2e4 e7e5 g1f3 b8c6", [["f1b5", 30], ["f1c4", 30], ["d2d4", 25], ["b1c3", 15]]],
  ["e2e4 e7e5 g1f3 d7d6", [["d2d4", 35], ["f1c4", 25], ["b1c3", 25], ["d2d3", 15]]],
  ["e2e4 c7c5 g1f3 d7d6", [["d2d4", 35], ["b1c3", 30], ["f1e2", 15], ["c2c3", 20]]],
  ["e2e4 c7c5 g1f3 b8c6", [["d2d4", 35], ["f1b5", 25], ["b1c3", 25], ["c2c3", 15]]],
  ["d2d4 d7d5 c2c4 e7e6", [["b1c3", 35], ["g1f3", 30], ["e2e3", 20], ["c4d5", 15]]],
  ["d2d4 d7d5 c2c4 c7c6", [["b1c3", 35], ["g1f3", 30], ["e2e3", 20], ["c4d5", 15]]],
  ["d2d4 g8f6 c2c4 e7e6", [["b1c3", 35], ["g1f3", 30], ["c1g5", 20], ["e2e3", 15]]],
  ["d2d4 g8f6 c2c4 g7g6", [["b1c3", 35], ["g1f3", 30], ["e2e4", 20], ["f2f3", 15]]],
  ["e2e4 e7e5 g1f3 b8c6 f1b5", [["a7a6", 30], ["g8f6", 30], ["f7f5", 15], ["d7d6", 25]]],
  ["e2e4 e7e5 g1f3 b8c6 f1c4", [["g8f6", 30], ["f7f5", 25], ["c7c6", 25], ["d7d6", 20]]],
  ["e2e4 c7c5 g1f3 d7d6 d2d4", [["c5d4", 35], ["b8c6", 30], ["e7e6", 20], ["g7g6", 15]]],
  ["e2e4 c7c5 g1f3 b8c6 d2d4", [["c5d4", 35], ["g8f6", 25], ["e7e6", 25], ["d7d6", 15]]],
  ["d2d4 d7d5 c2c4 e7e6 b1c3", [["g8f6", 35], ["c7c5", 25], ["f8e7", 25], ["b8c6", 15]]],
  ["d2d4 d7d5 c2c4 c7c6 b1c3", [["g8f6", 35], ["e7e6", 25], ["d5c4", 25], ["b8d7", 15]]],
  ["d2d4 g8f6 c2c4 e7e6 b1c3", [["f8b4", 30], ["d7d5", 30], ["c7c5", 25], ["b7b6", 15]]],
  ["d2d4 g8f6 c2c4 g7g6 b1c3", [["f8g7", 35], ["d7d5", 25], ["c7c5", 25], ["e7e5", 15]]]
]);

function randomUnit() {
  const values = new Uint32Array(1);
  globalThis.crypto?.getRandomValues?.(values);
  return values[0] ? values[0] / 0x100000000 : Math.random();
}

export function lookupBookOpening(history, maxDepth) {
  if (maxDepth <= 0 || !Array.isArray(history)) return null;
  const moveCount = history.length;
  const halfMoves = Math.ceil(moveCount / 2);
  if (halfMoves >= maxDepth) return null;
  const key = history.slice(0, moveCount).map(move => `${"abcdefgh"[move.from.col]}${8 - move.from.row}${"abcdefgh"[move.to.col]}${8 - move.to.row}${move.promotion || ""}`).join(" ");
  const entry = OPENING_BOOK.get(key);
  if (!entry) return null;
  const totalWeight = entry.reduce((sum, e) => sum + e[1], 0);
  let roll = randomUnit() * totalWeight;
  for (const [moveStr, weight] of entry) {
    roll -= weight;
    if (roll <= 0) return moveStr;
  }
  return entry[0][0];
}

export function selectCandidate(candidates, level, random = randomUnit) {
  const config = BOT_LEVEL_CONFIG[level] || BOT_LEVEL_CONFIG.club;
  const playable = candidates.filter(candidate => candidate?.move && Number.isFinite(candidate.score));
  if (playable.length < 2) return playable[0] || null;
  const bestScore = Math.max(...playable.map(candidate => candidate.score));
  const ranked = playable.map(candidate => ({ ...candidate, loss: Math.max(0, bestScore - candidate.score) }));

  const isCapture = move => /x/.test(move) || /[a-h][1-8][a-h][1-8]/.test(move);
  const isBlunder = random() < config.blunderChance;
  let target = isBlunder
    ? config.targetLossCp + config.spreadCp * (1.2 + random() * 1.8)
    : Math.max(0, config.targetLossCp + (random() - .5) * config.spreadCp);

  const missCapture = (config.missCaptureChance || 0) > 0 && random() < config.missCaptureChance;
  if (missCapture && bestScore > 80) {
    target = Math.max(target, bestScore * 0.6 + config.spreadCp);
  }

  const bandwidth = Math.max(10, config.spreadCp * .8);
  const decayExponent = 1.2 + (config.skillLevel / 20) * 0.8;
  const weights = ranked.map(candidate => {
    let deviation = Math.abs(candidate.loss - target) / bandwidth;
    if (missCapture && random() < 0.4 && candidate.loss < 20 && isCapture(candidate.move) && bestScore > 50) {
      deviation = Math.max(deviation, 2.5);
    }
    return Math.exp(-Math.pow(deviation, decayExponent));
  });
  let cursor = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < ranked.length; index++) {
    cursor -= weights[index];
    if (cursor <= 0) return ranked[index];
  }
  return ranked[0];
}

function moveText(move) {
  const square = point => `${"abcdefgh"[point.col]}${8 - point.row}`;
  return `${square(move.from)}${square(move.to)}${move.promotion || ""}`;
}

function positionCommand(game) {
  const moves = (game?.history || []).map(moveText).join(" ");
  return `position startpos${moves ? ` moves ${moves}` : ""}`;
}

function parseInfo(line) {
  if (!line.startsWith("info ") || !line.includes(" pv ")) return null;
  const pv = line.match(/\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)/)?.[1];
  const multiPv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  if (!pv || !scoreMatch) return null;
  const score = scoreMatch[1] === "mate"
    ? Math.sign(Number(scoreMatch[2]) || 1) * (100000 - Math.abs(Number(scoreMatch[2])) * 100)
    : Number(scoreMatch[2]);
  return { move: pv, multiPv, score };
}

export function createOfflinePracticeEngine({ workerUrl = ENGINE_URL } = {}) {
  let worker;
  let readyPromise;
  let resolveReady;
  let rejectReady;
  let active = null;

  function send(command) { worker.postMessage(command); }

  function start() {
    if (worker) return readyPromise;
    readyPromise = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    worker = new Worker(workerUrl);
    const timeout = setTimeout(() => rejectReady(new Error("The offline bot engine did not initialize.")), 10000);
    worker.onerror = () => {
      clearTimeout(timeout);
      const error = new Error("The bundled offline bot engine stopped unexpectedly.");
      rejectReady?.(error);
      active?.reject(error);
      active = null;
    };
    worker.onmessage = event => {
      const line = String(event.data || "");
      if (line === "uciok") { send("isready"); return; }
      if (line === "readyok") { clearTimeout(timeout); resolveReady(); return; }
      if (!active) return;
      const info = parseInfo(line);
      if (info) active.candidates.set(info.multiPv, info);
      const bestMove = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/)?.[1];
      if (!bestMove) return;
      const candidates = [...active.candidates.values()];
      if (!candidates.some(candidate => candidate.move === bestMove)) candidates.push({ move: bestMove, score: Math.max(...candidates.map(candidate => candidate.score), 0) });
      const chosen = selectCandidate(candidates, active.level) || { move: bestMove };
      const pending = active;
      active = null;
      pending.resolve({ move: chosen.move, delay: pending.config.minDelay, score: chosen.score ?? null });
    };
    send("uci");
    return readyPromise;
  }

  return Object.freeze({
    async move(game, level) {
      await start();
      if (active) throw new Error("The offline bot engine is already thinking.");
      const config = BOT_LEVEL_CONFIG[level] || BOT_LEVEL_CONFIG.club;
      const bookMove = lookupBookOpening(game?.history, config.bookDepth);
      if (bookMove) {
        return { move: bookMove, delay: config.minDelay, score: null };
      }
      return new Promise((resolve, reject) => {
        active = { resolve, reject, candidates: new Map(), level, config };
        send("stop");
        send("ucinewgame");
        send("setoption name Threads value 1");
        send("setoption name Hash value 16");
        send(`setoption name Skill Level value ${config.skillLevel}`);
        send("setoption name UCI_LimitStrength value true");
        send(`setoption name UCI_Elo value ${config.engineElo}`);
        send(`setoption name MultiPV value ${config.multiPv}`);
        send(positionCommand(game));
        send(`go nodes ${config.nodes}`);
      });
    },
    stop() {
      if (!worker) return;
      send("stop");
      active?.reject(new Error("Offline bot calculation cancelled."));
      active = null;
    },
    terminate() {
      active?.reject(new Error("Offline bot engine closed."));
      active = null;
      worker?.terminate();
      worker = null;
      readyPromise = null;
    }
  });
}
