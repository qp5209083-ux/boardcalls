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

test("application keeps authoritative move submission outside the adapter", async () => {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(source, /syncChessgroundBoards\(\)/);
  assert.match(source, /sendRealtimeMove\(wireMove, clientMoveId, expectedPositionRevision\)/);
  assert.match(source, /applyMatchSnapshot\(confirmedMatch\)/);
  assert.match(source, /destroyChessgrounds\(app\)/);
  assert.match(source, /class="board-keyboard-grid"/);
});
