import assert from "node:assert/strict";
import test from "node:test";
import { analyzeGame, estimatePerformanceRating, summaryFor } from "../analysis-worker.js";

test("game ratings and phase scores are derived from analyzed move data", () => {
  const records = [
    { index: 0, color: "w", phase: "opening", classification: "Best Move", winProbabilityLoss: .002, centipawnLoss: 4, uniqueGap: .08 },
    { index: 1, color: "b", phase: "opening", classification: "Inaccuracy", winProbabilityLoss: .08, centipawnLoss: 68, uniqueGap: .02 },
    { index: 2, color: "w", phase: "middlegame", classification: "Brilliant", winProbabilityLoss: 0, centipawnLoss: 0, uniqueGap: .2 },
    { index: 3, color: "b", phase: "middlegame", classification: "Blunder", winProbabilityLoss: .31, centipawnLoss: 320, uniqueGap: .01 },
    { index: 4, color: "w", phase: "endgame", classification: "Great Move", winProbabilityLoss: .001, centipawnLoss: 2, uniqueGap: .12 },
    { index: 5, color: "b", phase: "endgame", classification: "Mistake", winProbabilityLoss: .16, centipawnLoss: 140, uniqueGap: .03 }
  ];
  const summary = summaryFor(records, { w: 1200, b: 1200 });
  assert.ok(summary.gameRating.w > summary.gameRating.b);
  assert.ok(summary.accuracy.w > summary.accuracy.b);
  assert.ok(summary.averageCentipawnLoss.w < summary.averageCentipawnLoss.b);
  assert.equal(summary.phases.w.opening.moves, 1);
  assert.equal(summary.phases.w.endgame.moves, 1);
  assert.equal(summary.counts.w.Brilliant, 1);
  assert.equal(summary.counts.b.Blunder, 1);
  assert.notEqual(summary.gameRating.w, 700, "ratings must not be a fixed display value");
});

test("performance formula rewards accuracy and penalizes real analysis errors", () => {
  const strong = estimatePerformanceRating({ currentRating: 1300, opponentRating: 1350, accuracy: 94, averageCentipawnLoss: 18, counts: { Brilliant: 1, "Best Move": 5 } });
  const weak = estimatePerformanceRating({ currentRating: 1300, opponentRating: 1350, accuracy: 61, averageCentipawnLoss: 145, counts: { Blunder: 2, Mistake: 3, Inaccuracy: 2 } });
  assert.ok(strong > weak);
  assert.ok(strong <= 3200 && weak >= 100);
});

test("background engine emits a real classification, phase, ACPL, and game rating", async () => {
  const analysis = await analyzeGame({
    minutes: 5,
    ratings: { w: 1180, b: 1240 },
    moves: [
      { color: "w", from: { row: 6, col: 4 }, to: { row: 4, col: 4 } },
      { color: "b", from: { row: 1, col: 4 }, to: { row: 3, col: 4 } },
      { color: "w", from: { row: 7, col: 6 }, to: { row: 5, col: 5 } },
      { color: "b", from: { row: 0, col: 1 }, to: { row: 2, col: 2 } }
    ]
  });
  assert.equal(analysis.version, 2);
  assert.equal(analysis.records.length, 4);
  assert.ok(analysis.records.every(record => typeof record.classification === "string" && record.phase === "opening"));
  assert.ok(analysis.records.every(record => Number.isFinite(record.centipawnLoss)));
  assert.ok(Number.isFinite(analysis.summary.gameRating.w));
  assert.ok(Number.isFinite(analysis.summary.gameRating.b));
  assert.equal(analysis.summary.phases.w.endgame, null);
});
