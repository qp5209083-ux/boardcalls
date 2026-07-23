const ENGINE_URL = "/stockfish/stockfish-18-lite-single.js";

export const BOT_LEVEL_CONFIG = Object.freeze({
  rookie: Object.freeze({ targetElo: 400, engineElo: 900, skillLevel: 1, multiPv: 10, nodes: 15000, minDelay: 180, targetLossCp: 100, spreadCp: 80, blunderChance: 0.22 }),
  casual: Object.freeze({ targetElo: 800, engineElo: 1100, skillLevel: 3, multiPv: 8, nodes: 25000, minDelay: 220, targetLossCp: 55, spreadCp: 50, blunderChance: 0.12 }),
  club: Object.freeze({ targetElo: 1200, engineElo: 1400, skillLevel: 6, multiPv: 6, nodes: 40000, minDelay: 260, targetLossCp: 28, spreadCp: 25, blunderChance: 0.05 }),
  sharp: Object.freeze({ targetElo: 1600, engineElo: 1700, skillLevel: 10, multiPv: 4, nodes: 60000, minDelay: 320, targetLossCp: 12, spreadCp: 14, blunderChance: 0.02 }),
  master: Object.freeze({ targetElo: 2000, engineElo: 2100, skillLevel: 15, multiPv: 3, nodes: 80000, minDelay: 420, targetLossCp: 4, spreadCp: 6, blunderChance: 0.005 }),
  engine: Object.freeze({ targetElo: 2400, engineElo: 2500, skillLevel: 20, multiPv: 2, nodes: 100000, minDelay: 520, targetLossCp: 0, spreadCp: 3, blunderChance: 0.001 })
});

function randomUnit() {
  const values = new Uint32Array(1);
  globalThis.crypto?.getRandomValues?.(values);
  return values[0] ? values[0] / 0x100000000 : Math.random();
}

export function selectCandidate(candidates, level, random = randomUnit) {
  const config = BOT_LEVEL_CONFIG[level] || BOT_LEVEL_CONFIG.club;
  const playable = candidates.filter(candidate => candidate?.move && Number.isFinite(candidate.score));
  if (playable.length < 2) return playable[0] || null;
  const bestScore = Math.max(...playable.map(candidate => candidate.score));
  const ranked = playable.map(candidate => ({ ...candidate, loss: Math.max(0, bestScore - candidate.score) }));
  const target = random() < config.blunderChance
    ? config.targetLossCp + config.spreadCp * (1.2 + random() * 1.8)
    : Math.max(0, config.targetLossCp + (random() - .5) * config.spreadCp);
  const weights = ranked.map(candidate => Math.exp(-Math.abs(candidate.loss - target) / Math.max(12, config.spreadCp * .65)));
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
