import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import {
  BOARD_DRAWING_COLOR,
  BOARD_DRAWING_OPACITY,
  boardDisplayPoint,
  boardDrawingOverlayHTML,
  toggleBoardDrawing
} from "../board-drawing.js";

const e2 = { row: 6, col: 4 };
const e4 = { row: 4, col: 4 };
const d4 = { row: 4, col: 3 };

test("logical drawing squares stay aligned when the board flips", () => {
  assert.deepEqual(boardDisplayPoint(e2, "w"), { x: 4.5, y: 6.5 });
  assert.deepEqual(boardDisplayPoint(e4, "w"), { x: 4.5, y: 4.5 });
  assert.deepEqual(boardDisplayPoint(e2, "b"), { x: 3.5, y: 1.5 });
  assert.deepEqual(boardDisplayPoint(e4, "b"), { x: 3.5, y: 3.5 });
});

test("right-drag arrows and same-square circles toggle without mutating game data", () => {
  const arrow = toggleBoardDrawing([], e2, e4);
  assert.equal(arrow.length, 1);
  assert.equal(arrow[0].type, "arrow");
  assert.deepEqual(arrow[0].from, e2);
  assert.deepEqual(arrow[0].to, e4);
  assert.equal(arrow[0].color, BOARD_DRAWING_COLOR);
  assert.deepEqual(arrow[0].via, []);
  assert.deepEqual(toggleBoardDrawing(arrow, e2, e4), []);

  const circle = toggleBoardDrawing([], e4, e4);
  assert.deepEqual(circle[0].type, "circle");
  assert.deepEqual(circle[0].from, e4);
  assert.deepEqual(circle[0].to, e4);
  assert.deepEqual(toggleBoardDrawing(circle, e4, e4), []);
});

test("multi-segment arrows toggle with via waypoints", () => {
  const lShape = toggleBoardDrawing([], e2, d4, BOARD_DRAWING_COLOR, [e4]);
  assert.equal(lShape.length, 1);
  assert.equal(lShape[0].type, "arrow");
  assert.deepEqual(lShape[0].from, e2);
  assert.deepEqual(lShape[0].to, d4);
  assert.deepEqual(lShape[0].via, [e4]);
  assert.deepEqual(toggleBoardDrawing(lShape, e2, d4, BOARD_DRAWING_COLOR, [e4]), []);
});

test("SVG drawings use the BoardCall sky blue style and orientation-aware coordinates", () => {
  const drawings = toggleBoardDrawing(toggleBoardDrawing([], e2, e4), e4, e4);
  const white = boardDrawingOverlayHTML(drawings, "w");
  const black = boardDrawingOverlayHTML(drawings, "b");

  assert.equal(BOARD_DRAWING_COLOR, "#38BDF8");
  assert.equal(BOARD_DRAWING_OPACITY, 0.72);
  assert.match(white, /stroke="#38BDF8"/);
  assert.match(white, /fill-opacity="\.13"/);
  assert.match(white, /data-from="6,4" data-to="4,4"/);
  assert.match(black, /data-from="6,4" data-to="4,4"/);
});

test("multi-segment arrow SVG contains path elements with rounded corners", () => {
  const drawings = toggleBoardDrawing([], e2, d4, BOARD_DRAWING_COLOR, [e4]);
  const svg = boardDrawingOverlayHTML(drawings, "w");
  assert.match(svg, /<g class="board-drawing arrow"/);
  assert.match(svg, /<path d="M/);
  assert.match(svg, /fill="#38BDF8"/);
  assert.match(svg, /data-from="6,4" data-to="4,3"/);
  assert.match(svg, /stroke-linecap="round"/);
  assert.match(svg, /stroke-linejoin="round"/);
});

test("path preview renders dashed line with preview circles", () => {
  const pathPreview = { waypoints: [e2, e4, d4], color: BOARD_DRAWING_COLOR };
  const svg = boardDrawingOverlayHTML([], "w", null, pathPreview);
  assert.match(svg, /stroke-dasharray/);
  assert.match(svg, /fill-opacity="\.25"/);
  assert.match(svg, /<circle/);
});

test("the input guard enables drawing only for a desktop mouse", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const guardSource = appSource.slice(
    appSource.indexOf("function desktopBoardDrawingAvailable"),
    appSource.indexOf("function renderBoardDrawingLayer")
  );
  const context = { window: { matchMedia: () => ({ matches: true }) } };
  vm.runInNewContext(`${guardSource}\nthis.drawingAvailable = desktopBoardDrawingAvailable;`, context);

  context.window.matchMedia = query => ({ matches: query.includes("min-width") });
  assert.equal(context.drawingAvailable("mouse"), false, "a coarse/touch input is never allowed to draw");

  context.window.matchMedia = () => ({ matches: true });
  assert.equal(context.drawingAvailable("touch"), false, "touch pointers are never allowed to draw");
  assert.equal(context.drawingAvailable("pen"), false, "pen pointers are never allowed to draw");
  assert.equal(context.drawingAvailable("mouse"), true, "a fine desktop mouse keeps annotation support");
});

test("the browser wiring keeps drawings desktop-only, private, and separate from chess moves", async () => {
  const [appSource, drawingSource, serverSource, stylesSource] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../board-drawing.js", import.meta.url), "utf8"),
    readFile(new URL("../server.mjs", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8")
  ]);

  assert.match(appSource, /addEventListener\("contextmenu"/);
  assert.doesNotMatch(appSource, /BOARD_DRAWING_LONG_PRESS_MS|long press a square/);
  assert.match(appSource, /desktopBoardDrawingAvailable\(event\.pointerType\)/);
  assert.match(appSource, /event\.pointerType === "mouse" && event\.button === 2/);
  assert.match(appSource, /desktop-drawing-control" data-action="toggle-draw-mode"/);
  assert.match(appSource, /desktop-drawing-control" data-action="clear-drawings"/);
  assert.match(stylesSource, /@media \(max-width: 900px\), \(hover: none\), \(pointer: coarse\)[\s\S]*?\.desktop-drawing-control\s*\{\s*display:\s*none\s*!important/);
  const primaryPointerHandler = appSource.slice(
    appSource.indexOf("function clearBoardDrawingsOnPrimaryPointer"),
    appSource.indexOf("function finishPathMode")
  );
  const drawingStartHandler = appSource.slice(
    appSource.indexOf("function beginBoardDrawing"),
    appSource.indexOf("function moveBoardDrawing")
  );
  assert.match(primaryPointerHandler, /event\.button !== 0/);
  assert.match(primaryPointerHandler, /desktopBoardDrawingAvailable\(event\.pointerType\)/);
  assert.match(primaryPointerHandler, /closest\("\.chess-board"\)/);
  assert.match(primaryPointerHandler, /clearBoardDrawings\(\)/);
  assert.doesNotMatch(primaryPointerHandler, /preventDefault|stopPropagation|stopImmediatePropagation/);
  assert.match(drawingStartHandler, /desktopBoardDrawingAvailable\(event\.pointerType\)/);
  assert.match(drawingStartHandler, /drawingRuntime\.pathMode/);
  assert.match(appSource, /addEventListener\("pointerdown", clearBoardDrawingsOnPrimaryPointer\)/);
  assert.match(appSource, /clearBoardDrawings\(\{ disableMode: true \}\)/);
  assert.match(appSource, /data-action="offer-draw"/);
  assert.doesNotMatch(drawingSource, /fetch\(|WebSocket|sendRealtime|apiRequest/);
  assert.match(serverSource, /"board-drawing\.js"/);
});
