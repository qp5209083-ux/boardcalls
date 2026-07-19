import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { makeInitialBoard, pieceSymbols } from "../chess-engine.js";

test("pawn glyphs force text presentation so mobile browsers honor the game-state color", () => {
  const expectedPawn = "\u265f\ufe0e";

  assert.equal(pieceSymbols.wp, expectedPawn);
  assert.equal(pieceSymbols.bp, expectedPawn);
  assert.deepEqual([...pieceSymbols.wp].map(symbol => symbol.codePointAt(0)), [0x265f, 0xfe0e]);
});

test("board orientation never changes the CSS color assigned to either pawn", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const start = app.indexOf("function boardHTML");
  const end = app.indexOf("function drawingSquareFromElement", start);
  const boardRenderer = app.slice(start, end);
  const state = {
    boardOrientation: "w",
    boardDrawMode: false,
    boardDrawings: [],
    game: null,
    legal: [],
    playerColor: "w",
    practice: { setup: { showLegal: true } },
    premoveLegal: [],
    premoveSelection: null,
    premoves: [],
    selected: null,
    setup: { type: "online" },
    view: "game"
  };
  const context = {
    boardDrawingOverlayHTML: () => "",
    files: ["a", "b", "c", "d", "e", "f", "g", "h"],
    isInCheck: () => false,
    pieceSymbols,
    promotionSelectorHTML: () => "",
    qualityMarkerHTML: () => "",
    state,
    toAlgebraic: (row, col) => `${"abcdefgh"[col]}${8 - row}`
  };
  vm.runInNewContext(`${boardRenderer}\nthis.renderBoard = boardHTML;`, context);

  const board = makeInitialBoard();
  for (const orientation of ["w", "b"]) {
    const html = context.renderBoard(board, { orientation, review: true, gameContext: null });
    const whitePawnSquare = html.match(/<button[^>]*data-board-square="6,0"[\s\S]*?<\/button>/)?.[0] || "";
    const blackPawnSquare = html.match(/<button[^>]*data-board-square="1,0"[\s\S]*?<\/button>/)?.[0] || "";

    assert.match(whitePawnSquare, /class="piece white/);
    assert.match(blackPawnSquare, /class="piece black/);
    assert.match(whitePawnSquare, /♟︎/);
    assert.match(blackPawnSquare, /♟︎/);
  }
});
