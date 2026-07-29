import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { makeInitialBoard, pieceSymbols } from "../chess-engine.js";
import { boardToFen } from "../assets/chessground/boardcalls-adapter.js";

test("pawn glyphs force text presentation so mobile browsers honor the game-state color", () => {
  const expectedPawn = "\u265f\ufe0e";

  assert.equal(pieceSymbols.wp, expectedPawn);
  assert.equal(pieceSymbols.bp, expectedPawn);
  assert.deepEqual([...pieceSymbols.wp].map(symbol => symbol.codePointAt(0)), [0x265f, 0xfe0e]);
});

test("board orientation never changes the sprite or color assigned to either pawn", async () => {
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.piece-set-piece\.pawn\s*\{[^}]*mask-position:center 0%/);
  assert.match(css, /cg-board piece\.white,[\s\S]*color:#fffaf6/);
  assert.match(css, /cg-board piece\.black,[\s\S]*color:#21191a/);
  assert.doesNotMatch(css, /piece\.pawn::before/);
  assert.equal(boardToFen(makeInitialBoard()), "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1");
});
