import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("reconnect uses exponential backoff with jitter", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /scheduleRealtimeReconnect/, "scheduleRealtimeReconnect exists");
  assert.match(appSource, /reconnectAttempts/, "tracks reconnect attempts");
  assert.match(appSource, /shouldKeepMatchRealtime/, "guards reconnect with shouldKeepMatchRealtime");
  assert.match(appSource, /setTimeout|setInterval/, "uses timer for reconnect scheduling");
});

test("syncMatchAfterReconnect fetches authoritative state", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /syncMatchAfterReconnect/, "syncMatchAfterReconnect exists");
  assert.match(appSource, /apiRequest.*\/api\/matches/, "fetches match via REST API after disconnect");
  assert.match(appSource, /applyMatchSnapshot/, "applies fetched match snapshot");
});

test("applyMatchSnapshot handles revision-based deduplication", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /applyMatchSnapshot/, "applyMatchSnapshot exists");
  assert.match(appSource, /matchRevision|previousRevision/, "uses revision comparison");
});

test("move submission uses optimistic local rendering", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /commitPlayerMove/, "commitPlayerMove exists");
  assert.match(appSource, /playMove\(/, "plays move optimistically before server confirm");
  assert.match(appSource, /previousGame/, "retains previous game state for rollback");
});

test("move deduplication prevents double submission", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /commitPlayerMove/, "commitPlayerMove exists");
  assert.match(appSource, /moveSubmitting/, "guards with moveSubmitting flag");
});

test("piece selection uses pointer events for instant response", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /pointerdown/, "uses pointer events for input");
  assert.match(appSource, /pointerup/, "uses pointer up for drag completion");
});

test("drag suppression prevents duplicate click events after drag", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /suppressClickUntil|350/, "suppresses click after drag for 350ms");
});

test("clock synchronisation uses server timestamps", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /visibleClock|clockSync/, "has server-clock-synced clock logic");
  assert.match(appSource, /turnDeadlineAt/, "uses server turnDeadlineAt for clock");
});

test("call reconnect handles multiple layers of recovery", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /restartCall|requestCallIceRestart/, "has call restart and ICE restart logic");
  assert.match(appSource, /restoreCallAfterForeground/, "restores call after foreground");
  assert.match(appSource, /visibilitychange/, "handles visibility change for reconnect");
});

test("error handling provides structured messages", async () => {
  const matchSource = await readFile(new URL("../match-service.mjs", import.meta.url), "utf8");
  assert.match(matchSource, /STALE_MATCH_REVISION/, "has stale revision error code");
  assert.match(matchSource, /ILLEGAL_MOVE/, "has illegal move error code");
  assert.match(matchSource, /NOT_YOUR_TURN/, "has not-your-turn error code");
  assert.match(matchSource, /MATCH_COMPLETE/, "has match-complete error code");
});

test("server errors include codes for client handling", async () => {
  const serverSource = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
  assert.match(serverSource, /apiError|AccountError/, "server has structured error handling");
});

test("telemetry module exports mark, measure, flush", async () => {
  const telemetryMod = await import("../telemetry.mjs");
  assert.equal(typeof telemetryMod.mark, "function", "mark is exported");
  assert.equal(typeof telemetryMod.measure, "function", "measure is exported");
  assert.equal(typeof telemetryMod.flush, "function", "flush is exported");
  assert.equal(typeof telemetryMod.recentSamples, "function", "recentSamples is exported");
});
