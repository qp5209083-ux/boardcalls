import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { boardToFen, keyToSquare, movesToDests, squareToKey } from "../assets/chessground/boardcalls-adapter.js";
import { makeInitialBoard } from "../chess-engine.js";

test("Chessground adapter maps BoardCalls coordinates and initial position", () => {
  assert.equal(squareToKey({ row: 7, col: 0 }), "a1");
  assert.equal(squareToKey({ row: 0, col: 7 }), "h8");
  assert.deepEqual(keyToSquare("e4"), { row: 4, col: 4 });
  assert.equal(squareToKey({ row: -1, col: 0 }), null);
  assert.equal(keyToSquare("z9"), null);
  assert.equal(boardToFen(makeInitialBoard()), "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1");
});

test("Chessground destinations preserve promotions and special-move coordinates", () => {
  const moves = [
    { from: { row: 6, col: 4 }, to: { row: 4, col: 4 } },
    { from: { row: 6, col: 4 }, to: { row: 5, col: 4 } },
    { from: { row: 1, col: 0 }, to: { row: 0, col: 0 }, promotion: "q" },
    { from: { row: 1, col: 0 }, to: { row: 0, col: 0 }, promotion: "n" }
  ];
  const dests = movesToDests(moves);
  assert.deepEqual(dests.get("e2"), ["e4", "e3"]);
  assert.deepEqual(dests.get("a7"), ["a8"], "promotion choices share one visual destination");
});

test("adapter disables Chessground drawings and keeps callbacks outside networking", async () => {
  const source = await readFile(new URL("../assets/chessground/boardcalls-adapter.js", import.meta.url), "utf8");
  assert.match(source, /drawable:\s*\{[\s\S]*enabled:\s*false/);
  assert.match(source, /visible:\s*false/);
  assert.match(source, /syncChessground/);
  assert.match(source, /new BoardCallsChessground\(element, props, callbacks\)/, "listeners bind from the real initial board mode");
  assert.match(source, /api\.set\(this\.config\(props\)\)/);
  assert.match(source, /api\.destroy\(\)/);
  assert.match(source, /resizeObserver\?\.disconnect\(\)/);
  assert.doesNotMatch(source, /WebSocket|apiRequest|sendRealtime|commitPlayerMove/);
});

test("adapter preserves queued premoves across ordinary board updates", async () => {
  const source = await readFile(new URL("../assets/chessground/boardcalls-adapter.js", import.meta.url), "utf8");
  const update = source.slice(source.indexOf("update(props"), source.indexOf("destroy()"));
  assert.doesNotMatch(update, /api\.cancelPremove\(\);\s*this\.api\.set/, "generic api.set updates must not cancel premoves");
  assert.match(update, /props\.cancelPremove \|\| props\.premoveResetKey !== this\.premoveResetKey/);
  assert.match(update, /this\.api\.set\(this\.config\(props\)\)/);
});

test("adapter reports click and drag premove setting through the same callback", async () => {
  const source = await readFile(new URL("../assets/chessground/boardcalls-adapter.js", import.meta.url), "utf8");
  const premovable = source.slice(source.indexOf("premovable:"), source.indexOf("predroppable:"));
  assert.match(premovable, /events:\s*\{[\s\S]*set:\s*\(from, to\) =>/);
  assert.match(premovable, /this\.callbacks\.onPremove\?\.\(keyToSquare\(from\), keyToSquare\(to\)\)/);
  assert.doesNotMatch(premovable, /stats\?\.dragged/);
});

test("application keeps authoritative move submission outside the adapter", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(source, /syncChessgroundBoards\(\)/);
  assert.match(source, /sendRealtimeMove\(wireMove, clientMoveId, expectedPositionRevision\)/);
  assert.match(source, /applyMatchSnapshot\(confirmedMatch\)/);
  assert.match(source, /destroyChessgrounds\(app\)/);
  assert.match(source, /class="board-keyboard-grid"/);
});

test("application separates harmless updates from explicit premove reset conditions", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const sync = source.slice(source.indexOf("function syncChessgroundBoards"), source.indexOf("function renderGameLiveUpdate"));
  const snapshot = source.slice(source.indexOf("function applyMatchSnapshot"), source.indexOf("function openMatchedGame"));
  assert.match(sync, /premoveResetKey: `\$\{state\.gameId \|\| "local"\}:\$\{state\.playerColor\}:\$\{state\.game\.status === "active" \? "active" : "ended"\}`/);
  assert.match(snapshot, /!sameMatch \|\| previousPlayerColor !== match\.playerColor \|\| state\.game\.status !== "active"/);
  assert.doesNotMatch(snapshot, /metadataChanged[\s\S]{0,160}clearPremove\(/);
});

test("application appends, executes, and preserves queued premove tails through authoritative paths", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const makeQueued = source.slice(source.indexOf("function makeQueuedPremove"), source.indexOf("function projectedPremoveGame"));
  const queue = source.slice(source.indexOf("function queuePremove"), source.indexOf("const publicRoutes"));
  const attempt = source.slice(source.indexOf("async function attemptPremove"), source.indexOf("function choosePromotion"));
  const practice = source.slice(source.indexOf("async function playPracticeBotMove"), source.indexOf("function startPracticeGame"));
  const commit = source.slice(source.indexOf("async function commitPlayerMove"), source.indexOf("async function attemptPremove"));
  assert.match(source, /const PREMOVE_QUEUE_CAP = 100/);
  assert.match(queue, /state\.premoves = \[\.\.\.state\.premoves, makeQueuedPremove\(move\)\]/, "new premoves append to the queue");
  assert.match(makeQueued, /id: `premove-\$\{order\}`/);
  assert.match(attempt, /legalMovesFor\(state\.game, queued\.from\.row, queued\.from\.col\)/, "execution revalidates on the authoritative board");
  assert.match(attempt, /state\.premoves\.shift\(\);\s*await commitPlayerMove\(legal, \{ fromPremove: true \}\)/, "queued premove is cleared before submission");
  assert.match(attempt, /rebuildPremoveTailAfterHeadDrop\(state\.premoves\.slice\(1\)\)/, "illegal heads rebuild dependent tail state");
  assert.match(practice, /void attemptPremove\(\)/, "bot moves use the same premove attempt path");
  assert.match(commit, /fromPremove && state\.setup\.type === "online"[\s\S]*sendRealtimeMove\(wireMove, clientMoveId, expectedPositionRevision\)/, "online premoves submit before local mutation");
  assert.match(commit, /rebuildPremoveTailAfterHeadDrop\(\)/, "server rejection rebuilds the remaining queue");
});

test("application exposes queue undo and transform-based drag cleanup", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(source, /function undoLastPremove\(\)/);
  assert.match(source, /data-action="undo-premove"/);
  assert.match(source, /requestAnimationFrame\(\(\) => \{/);
  assert.match(source, /translate3d\(\$\{dragRuntime\.x\}px, \$\{dragRuntime\.y\}px, 0\)/);
  assert.match(source, /lostpointercapture", clearPieceDrag/);
});

test("application supports conditional premoves onto friendly-occupied squares", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(source, /speculativePremoveMovesFor/);
  assert.match(source, /import \{[\s\S]*speculativePremoveMovesFor[\s\S]*\} from/);
  const appQueue = source.slice(source.indexOf("function rebuildPremoveQueueFrom"), source.indexOf("function rebuildPremoveTailAfterHeadDrop"));
  assert.match(appQueue, /speculativePremoveMovesFor/, "rebuild uses speculative moves");
  const projected = source.slice(source.indexOf("function projectedPremoveGame"), source.indexOf("function rebuildPremoveQueueFrom"));
  assert.match(projected, /projected\.board\[queued\.to\.row\]\?\.\[queued\.to\.col\]\?\.color === state\.playerColor/, "projection clears friendly piece at destination");
  const allMoves = source.slice(source.indexOf("function allBoardMoves"), source.indexOf("function chessgroundAnimationDuration"));
  assert.match(allMoves, /speculativePremoveMovesFor/, "Chessground destinations use speculative moves");
});

test("right-click clears premoves and prevents context menu on the board", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(source, /function handleRightClickBoard/);
  assert.match(source, /event\.button !== 2/);
  assert.match(source, /\.closest\("\.chess-board"\)/);
  assert.match(source, /clearPieceDrag\(\)[\s\S]{0,60}clearPremove\(\)/, "RMB clears drag and premoves");
});

test("right-click context menu stays intact outside the board", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const ctxSection = source.slice(source.indexOf("addEventListener(\"contextmenu\""), source.indexOf("addEventListener(\"pointerdown\", clearBoardDrawingsOnPrimaryPointer)"));
  assert.match(ctxSection, /\.chess-board/, "contextmenu checked only inside chess-board");
});

test("no duplicate lostpointercapture listener exists", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const lpc = source.match(/lostpointercapture/g);
  assert.ok(lpc);
  assert.equal(lpc.length, 1, "single lostpointercapture registration");
});

test("conditional premove source uses speculativePremoveMovesFor in handleSquare", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const handleSquare = source.slice(source.indexOf("function handleSquare"), source.indexOf("function clearPieceDrag"));
  assert.match(handleSquare, /speculativePremoveMovesFor/, "off-turn selection uses speculative moves");
  assert.match(handleSquare, /legalMovesFor\(state\.game/, "normal moves still use strict legalMovesFor");
});

test("attemptPremove still uses strict legalMovesFor for execution", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const attempt = source.slice(source.indexOf("async function attemptPremove"), source.indexOf("function choosePromotion"));
  assert.match(attempt, /legalMovesFor\(state\.game/, "execution validation remains strict");
  assert.doesNotMatch(attempt, /speculativePremoveMovesFor/, "queue-entry lenient function not used at execution");
});
