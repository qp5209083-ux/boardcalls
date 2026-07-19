import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  BOARD_DRAWING_COLOR,
  BOARD_DRAWING_OPACITY,
  boardDisplayPoint,
  boardDrawingOverlayHTML,
  toggleBoardDrawing
} from "../board-drawing.js";

const e2 = { row: 6, col: 4 };
const e4 = { row: 4, col: 4 };

test("logical drawing squares stay aligned when the board flips", () => {
  assert.deepEqual(boardDisplayPoint(e2, "w"), { x: 4.5, y: 6.5 });
  assert.deepEqual(boardDisplayPoint(e4, "w"), { x: 4.5, y: 4.5 });
  assert.deepEqual(boardDisplayPoint(e2, "b"), { x: 3.5, y: 1.5 });
  assert.deepEqual(boardDisplayPoint(e4, "b"), { x: 3.5, y: 3.5 });
});

test("right-drag arrows and same-square circles toggle without mutating game data", () => {
  const arrow = toggleBoardDrawing([], e2, e4);
  assert.equal(arrow.length, 1);
  assert.deepEqual(arrow[0], { type: "arrow", from: e2, to: e4, color: BOARD_DRAWING_COLOR });
  assert.deepEqual(toggleBoardDrawing(arrow, e2, e4), []);

  const circle = toggleBoardDrawing([], e4, e4);
  assert.deepEqual(circle[0], { type: "circle", from: e4, to: e4, color: BOARD_DRAWING_COLOR });
  assert.deepEqual(toggleBoardDrawing(circle, e4, e4), []);
});

test("SVG drawings use the BoardCall sky blue style and orientation-aware coordinates", () => {
  const drawings = toggleBoardDrawing(toggleBoardDrawing([], e2, e4), e4, e4);
  const white = boardDrawingOverlayHTML(drawings, "w");
  const black = boardDrawingOverlayHTML(drawings, "b");

  assert.equal(BOARD_DRAWING_COLOR, "#38BDF8");
  assert.equal(BOARD_DRAWING_OPACITY, 0.72);
  assert.match(white, /stroke="#38BDF8"/);
  assert.match(white, /fill-opacity="\.13"/);
  assert.match(white, /stroke-linecap="round"/);
  assert.match(white, /marker-end="url\(#board-drawing-arrowhead-38bdf8\)"/);
  assert.match(white, /data-from="6,4" data-to="4,4" x1="4\.500" y1="6\.280"/);
  assert.match(black, /data-from="6,4" data-to="4,4" x1="3\.500" y1="1\.720"/);
});

test("the browser wiring keeps drawings private and separate from chess moves", async () => {
  const [appSource, drawingSource, serverSource] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../board-drawing.js", import.meta.url), "utf8"),
    readFile(new URL("../server.mjs", import.meta.url), "utf8")
  ]);

  assert.match(appSource, /addEventListener\("contextmenu"/);
  assert.match(appSource, /BOARD_DRAWING_LONG_PRESS_MS = 340/);
  assert.match(appSource, /data-action="toggle-draw-mode"/);
  assert.match(appSource, /data-action="clear-drawings"/);
  const primaryPointerHandler = appSource.slice(
    appSource.indexOf("function clearBoardDrawingsOnPrimaryPointer"),
    appSource.indexOf("function activateBoardDrawing")
  );
  assert.match(primaryPointerHandler, /event\.button !== 0/);
  assert.match(primaryPointerHandler, /closest\("\.chess-board"\)/);
  assert.match(primaryPointerHandler, /clearBoardDrawings\(\)/);
  assert.doesNotMatch(primaryPointerHandler, /preventDefault|stopPropagation|stopImmediatePropagation/);
  assert.match(appSource, /addEventListener\("pointerdown", clearBoardDrawingsOnPrimaryPointer\)/);
  assert.match(appSource, /clearBoardDrawings\(\{ disableMode: true \}\)/);
  assert.doesNotMatch(drawingSource, /fetch\(|WebSocket|sendRealtime|apiRequest/);
  assert.match(serverSource, /"board-drawing\.js"/);
});
