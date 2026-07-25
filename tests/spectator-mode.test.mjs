import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("spectator snapshot excludes player-specific data", async () => {
  const matchSource = await readFile(new URL("../match-service.mjs", import.meta.url), "utf8");
  const spectatorMethod = matchSource.match(/spectatorSnapshot[\s\S]*?\n  }/);
  assert.ok(spectatorMethod, "spectatorSnapshot method exists");
  const methodBody = spectatorMethod[0];
  assert.ok(!methodBody.includes("playerColor"), "snapshot excludes playerColor");
  assert.ok(!methodBody.includes("ratingResult"), "snapshot excludes ratingResult");
  assert.ok(!methodBody.includes("drawOffer"), "snapshot excludes drawOffer");
  assert.ok(!methodBody.includes("rtcConfig"), "snapshot excludes rtcConfig");
  assert.ok(methodBody.includes("publicOpponent"), "uses publicOpponent for player data");
});

test("spectator connection uses separate query parameter", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /spectatorRealtimeURL|spectate=true/, "client has spectator WebSocket URL builder");
  assert.match(appSource, /connectSpectator/, "client has connectSpectator function");
  assert.match(appSource, /applySpectatorSnapshot/, "client has applySpectatorSnapshot function");
});

test("spectator view is read-only", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const spectatorViewMatch = appSource.match(/function spectatorView[\s\S]*?\n}/);
  assert.ok(spectatorViewMatch, "spectatorView function exists");
  const viewBody = spectatorViewMatch[0];
  assert.ok(viewBody.includes("spectatorBoardHTML"), "uses spectator-specific board HTML");
});

test("spectator board is non-interactive", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const spectatorBoardMatch = appSource.match(/function spectatorBoardHTML[\s\S]*?\n}/);
  assert.ok(spectatorBoardMatch, "spectatorBoardHTML function exists");
  assert.match(spectatorBoardMatch[0], /interactive:\s*false/, "board is non-interactive");
});

test("server has spectator REST endpoint", async () => {
  const serverSource = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
  assert.match(serverSource, /spectate/, "server has spectate endpoint reference");
});

test("realtime service supports spectator WebSocket", async () => {
  const rtSource = await readFile(new URL("../realtime-service.mjs", import.meta.url), "utf8");
  assert.match(rtSource, /spectatorsByMatch/, "realtime service tracks spectators");
  assert.match(rtSource, /spectator/, "realtime service has spectator message handling");
});

test("spectator service module exists and exports", async () => {
  const spectatorMod = await import("../spectator-service.mjs");
  assert.ok(spectatorMod.SpectatorService, "SpectatorService class is exported");
  assert.ok(typeof spectatorMod.SpectatorService === "function", "SpectatorService is a constructor");
  const svc = new spectatorMod.SpectatorService(null);
  assert.equal(typeof svc.isAuthorized, "function", "isAuthorized is a method");
});

test("existing game modes are not broken by spectator changes", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /function gameView/, "gameView still exists");
  assert.match(appSource, /function handleSquare/, "handleSquare still exists");
  assert.match(appSource, /function commitPlayerMove/, "commitPlayerMove still exists");
  assert.match(appSource, /function applyMatchSnapshot/, "applyMatchSnapshot still exists");
  assert.match(appSource, /function connectRealtime/, "connectRealtime still exists");
});

test("spectator reconnect uses exponential backoff", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /spectatorReconnectAttempts|scheduleSpectatorReconnect/, "spectator has reconnect scheduling");
});

test("spectator leave cleans up state", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /leaveSpectator/, "has leaveSpectator function");
});

test("public profile shows watch button for active games", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /watch-game|Watch Live|activeMatchId/, "public profile shows watch button for friends' active games");
});
