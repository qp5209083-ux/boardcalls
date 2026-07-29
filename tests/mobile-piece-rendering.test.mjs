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

test("board orientation never changes the per-piece asset or finish assigned to either pawn", async () => {
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.chess-piece-icon\.pawn\s*\{\s*--piece-white-image:var\(--piece-white-pawn-image\);\s*--piece-black-image:var\(--piece-black-pawn-image\)/);
  assert.match(css, /cg-board piece\.white,[\s\S]*--piece-image:var\(--piece-white-image\)/);
  assert.match(css, /cg-board piece\.black,[\s\S]*--piece-image:var\(--piece-black-image\)/);
  assert.match(css, /background-image:\s*var\(--piece-image\)/);
  assert.doesNotMatch(css, /\[data-orientation[^}]*--piece-(?:white|black)-(?:pawn-)?image/);
  assert.equal(boardToFen(makeInitialBoard()), "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1");
});
