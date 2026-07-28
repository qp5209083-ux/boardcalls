import assert from "node:assert/strict";
import test from "node:test";
import { MatchService } from "../match-service.mjs";

const player = (id, username) => ({ id, username, rating: 400 });

test("completed matches and terminal rematch metadata are evicted after retention", () => {
  let now = 1_000;
  const matches = new MatchService({
    now: () => now,
    random: () => 0,
    rematchTtlMs: 1_000,
    completedMatchTtlMs: 2_000
  });
  const white = player("white", "White");
  const black = player("black", "Black");
  const match = matches.createPrivateMatch(white, black, { minutes: 5, color: "w" });
  matches.resign(black, match.id);
  match.historyRecorded = true;
  const request = matches.requestRematch(white, match.id);
  matches.cancelRematch(white, match.id, request.id);

  now += 2_001;
  assert.deepEqual(matches.cleanupMatches(), { completed: [], removed: 1 });
  assert.equal(matches.matches.has(match.id), false);
  assert.equal(matches.userMatches.has(white.id), false);
  assert.equal(matches.userMatches.has(black.id), false);
  assert.equal(matches.rematchRequests.has(request.id), false);
  assert.equal(matches.rematchByMatch.has(match.id), false);
});

test("active matches and completed matches with pending rematches are retained", () => {
  let now = 1_000;
  const matches = new MatchService({
    now: () => now,
    random: () => 0,
    rematchTtlMs: 10_000,
    completedMatchTtlMs: 2_000
  });
  const white = player("white", "White");
  const black = player("black", "Black");
  const active = matches.createPrivateMatch(white, black, { minutes: 5, color: "w" });

  now += 3_000;
  assert.deepEqual(matches.cleanupMatches(), { completed: [], removed: 0 });
  assert.equal(matches.matches.has(active.id), true);

  matches.resign(black, active.id);
  active.historyRecorded = true;
  matches.requestRematch(white, active.id);
  now += 3_000;
  assert.deepEqual(matches.cleanupMatches(), { completed: [], removed: 0 });
  assert.equal(matches.matches.has(active.id), true);
});

test("maintenance times out disconnected matches and waits for durable history before eviction", () => {
  let now = 1_000;
  const matches = new MatchService({ now: () => now, random: () => 0, completedMatchTtlMs: 2_000 });
  const match = matches.createPrivateMatch(player("white", "White"), player("black", "Black"), { minutes: 1, color: "w" });

  now += 60_001;
  const timedOut = matches.cleanupMatches();
  assert.deepEqual(timedOut, { completed: [match], removed: 0 });
  assert.equal(match.game.status, "timeout");
  assert.equal(match.game.winner, "b");

  now += 3_000;
  assert.equal(matches.cleanupMatches().removed, 0);
  match.historyRecorded = true;
  assert.equal(matches.cleanupMatches().removed, 1);
});
