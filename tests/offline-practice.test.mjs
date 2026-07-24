import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { BOT_LEVEL_CONFIG, selectCandidate, lookupBookOpening } from "../offline-practice-engine.js";
import { createGame, playCoordinateMove } from "../chess-engine.js";

test("offline bot levels have a strictly increasing bounded strength curve", () => {
  const levels = ["rookie", "casual", "club", "sharp", "master", "engine"].map(id => BOT_LEVEL_CONFIG[id]);
  for (let index = 1; index < levels.length; index++) {
    assert.ok(levels[index].targetElo > levels[index - 1].targetElo);
    assert.ok(levels[index].engineElo > levels[index - 1].engineElo);
    assert.ok(levels[index].skillLevel > levels[index - 1].skillLevel);
    assert.ok(levels[index].nodes > levels[index - 1].nodes);
    assert.ok(levels[index].targetLossCp < levels[index - 1].targetLossCp);
    assert.ok(levels[index].blunderChance <= levels[index - 1].blunderChance);
    assert.ok(levels[index].multiPv <= levels[index - 1].multiPv);
    assert.ok(levels[index].bookDepth <= levels[index - 1].bookDepth);
  }
  assert.ok(levels.every(level => level.nodes <= 100000));
  assert.ok(levels.every(level => level.multiPv >= 2 && level.multiPv <= 12));
  assert.ok(levels[0].targetLossCp >= 100, "lowest level must have meaningful error");
  assert.ok(levels[levels.length - 1].targetLossCp <= 5, "highest level must have near-zero error");
  assert.ok(levels[0].engineElo >= 1400, "base engine must produce viable candidates");
  assert.ok(levels[levels.length - 1].engineElo >= 2600, "top engine must be strong");
});

test("candidate error model chooses progressively smaller evaluation losses", () => {
  const candidates = Array.from({ length: 12 }, (_, index) => ({ move: `a${index + 1}`, score: 500 - index * 55 }));
  const meanLoss = level => {
    let seed = 0x12345678;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let total = 0;
    for (let game = 0; game < 2000; game++) total += 500 - selectCandidate(candidates, level, random).score;
    return total / 2000;
  };
  const losses = ["rookie", "casual", "club", "sharp", "master", "engine"].map(meanLoss);
  for (let index = 1; index < losses.length; index++) assert.ok(losses[index] < losses[index - 1], `${losses[index]} must be below ${losses[index - 1]}`);
});

test("each bot level uses distinct engine parameters that match its target ELO", () => {
  const levels = ["rookie", "casual", "club", "sharp", "master", "engine"];
  for (const id of levels) {
    const cfg = BOT_LEVEL_CONFIG[id];
    assert.ok(cfg.engineElo >= cfg.targetElo, `${id}: engineElo (${cfg.engineElo}) must >= targetElo (${cfg.targetElo})`);
    assert.ok(cfg.skillLevel >= 0 && cfg.skillLevel <= 20, `${id}: skillLevel (${cfg.skillLevel}) must be 0-20`);
    assert.ok(cfg.nodes >= 10000, `${id}: nodes (${cfg.nodes}) must be >= 10000 for search quality`);
    assert.ok(cfg.targetLossCp >= 0, `${id}: targetLossCp (${cfg.targetLossCp}) must be non-negative`);
    assert.ok(cfg.blunderChance >= 0 && cfg.blunderChance < 1, `${id}: blunderChance (${cfg.blunderChance}) must be 0-1`);
    assert.ok(typeof cfg.bookDepth === "number" && cfg.bookDepth >= 0, `${id}: bookDepth must be non-negative`);
  }
  assert.ok(BOT_LEVEL_CONFIG.rookie.engineElo >= 1400, "rookie base engine must produce viable candidates");
  assert.ok(BOT_LEVEL_CONFIG.engine.engineElo >= 2600, "engine base engine must be strong");
  assert.ok(BOT_LEVEL_CONFIG.club.targetLossCp < 80, "club error must be under 80cp");
  assert.ok(BOT_LEVEL_CONFIG.club.targetLossCp > 30, "club error must be above 30cp for realistic play");
});

test("mean candidate loss separation between adjacent levels is meaningful", () => {
  const candidates = Array.from({ length: 12 }, (_, i) => ({ move: `e${i + 2}`, score: 400 - i * 45 }));
  let seed = 0xABCDEF01;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
  const meanLoss = level => {
    let total = 0;
    for (let i = 0; i < 5000; i++) total += 400 - selectCandidate(candidates, level, random).score;
    return total / 5000;
  };
  const id = ["rookie", "casual", "club", "sharp", "master", "engine"];
  const losses = id.map(meanLoss);
  for (let i = 1; i < losses.length; i++) {
    const gap = losses[i - 1] - losses[i];
    const minGap = i >= 4 ? 1 : 5;
    assert.ok(gap > minGap, `gap between ${id[i - 1]} (${losses[i - 1].toFixed(1)}cp) and ${id[i]} (${losses[i].toFixed(1)}cp) must be > ${minGap}cp, got ${gap.toFixed(1)}`);
  }
  assert.ok(losses[0] > 40, "rookie must have substantial mean loss (>40cp)");
  assert.ok(losses[losses.length - 1] < 8, "engine must have minimal mean loss (<8cp)");
  const rookieLoss = losses[0];
  const casualLoss = losses[1];
  assert.ok(rookieLoss - casualLoss > 15, "rookie must be clearly weaker than casual");
  const clubLoss = losses[2];
  assert.ok(casualLoss - clubLoss > 15, "casual must be clearly weaker than club");
});

test("opening book lookup returns valid moves for known positions", () => {
  const startBook = lookupBookOpening([], 10);
  assert.ok(startBook, "starting position should have book moves");
  assert.ok(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(startBook), "book move must be valid algebraic");

  const afterE4 = lookupBookOpening([{ from: { row: 6, col: 4 }, to: { row: 4, col: 4 } }], 10);
  assert.ok(afterE4, "after 1.e4 should have book moves");

  const noBook = lookupBookOpening([{ from: { row: 6, col: 4 }, to: { row: 4, col: 4 } }], 0);
  assert.equal(noBook, null, "bookDepth 0 should not use book");

  const tooDeep = lookupBookOpening([
    { from: { row: 6, col: 4 }, to: { row: 4, col: 4 } },
    { from: { row: 1, col: 4 }, to: { row: 3, col: 4 } },
    { from: { row: 7, col: 5 }, to: { row: 5, col: 3 } },
    { from: { row: 0, col: 1 }, to: { row: 2, col: 2 } },
    { from: { row: 7, col: 6 }, to: { row: 5, col: 5 } },
    { from: { row: 0, col: 5 }, to: { row: 1, col: 6 } },
    { from: { row: 5, col: 5 }, to: { row: 4, col: 4 } },
    { from: { row: 1, col: 6 }, to: { row: 2, col: 5 } },
    { from: { row: 4, col: 4 }, to: { row: 3, col: 3 } },
    { from: { row: 2, col: 5 }, to: { row: 1, col: 4 } }
  ], 5);
  assert.equal(tooDeep, null, "should not use book beyond bookDepth");
});

test("local chess rules detect threefold repetition without a server", () => {
  const game = createGame(60);
  for (const [from, to] of [
    ["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"],
    ["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"]
  ]) assert.ok(playCoordinateMove(game, from, to));
  assert.equal(game.status, "draw");
});

test("Android bundle script packages Stockfish locally and offline entry bypasses backend failure", async () => {
  const [builder, app, runtime] = await Promise.all([
    readFile(new URL("../scripts/build-android-web.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../android-src/native-runtime.js", import.meta.url), "utf8")
  ]);
  assert.match(builder, /stockfish-18-lite-single\.wasm/);
  assert.match(builder, /Copying\.txt/);
  assert.match(runtime, /localPracticeEngine/);
  assert.match(app, /BoardCalls Android started in offline Practice mode/);
  assert.match(app, /boardcall:offline-practice-games-v1/);
  assert.match(app, /state\.practice\.localOnly/);
});
