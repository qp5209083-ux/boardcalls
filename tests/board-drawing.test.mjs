import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import {
  BOARD_DRAWING_COLOR,
  BOARD_DRAWING_OPACITY,
  boardDisplayPoint,
  boardDrawingOverlayHTML,
  toggleBoardDrawing,
  createBoardDrawing
} from "../board-drawing.js";

const e2 = { row: 6, col: 4 };
const e4 = { row: 4, col: 4 };
const d4 = { row: 4, col: 3 };
const g1 = { row: 7, col: 6 };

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

test("L-shaped arrows with a single waypoint toggle correctly", () => {
  const lShape = toggleBoardDrawing([], e2, d4, BOARD_DRAWING_COLOR, [e4]);
  assert.equal(lShape.length, 1);
  assert.equal(lShape[0].type, "arrow");
  assert.deepEqual(lShape[0].from, e2);
  assert.deepEqual(lShape[0].to, d4);
  assert.deepEqual(lShape[0].via, [e4]);
  assert.deepEqual(toggleBoardDrawing(lShape, e2, d4, BOARD_DRAWING_COLOR, [e4]), []);
});

test("SVG straight arrows use a line element with arrowhead marker", () => {
  const drawings = toggleBoardDrawing([], e2, e4);
  const svg = boardDrawingOverlayHTML(drawings, "w");
  assert.match(svg, /<line class="board-drawing arrow"/);
  assert.match(svg, /marker-end="url\(#board-drawing-arrowhead-/);
  assert.match(svg, /stroke-width=".16"/);
  assert.match(svg, /stroke-linecap="round"/);
  assert.match(svg, /data-from="6,4" data-to="4,4"/);
});

test("SVG circles use a filled circle with low opacity stroke", () => {
  const drawings = toggleBoardDrawing([], e4, e4);
  const svg = boardDrawingOverlayHTML(drawings, "w");
  assert.match(svg, /<circle class="board-drawing circle"/);
  assert.match(svg, /fill-opacity=".13"/);
  assert.match(svg, /stroke-width=".12"/);
});

test("SVG L-shaped arrows use a path with arrowhead and rounded corners", () => {
  const drawings = toggleBoardDrawing([], e2, d4, BOARD_DRAWING_COLOR, [e4]);
  const svg = boardDrawingOverlayHTML(drawings, "w");
  assert.match(svg, /<g class="board-drawing arrow"/);
  assert.match(svg, /<path d="M/);
  assert.match(svg, /fill="#38BDF8"/);
  assert.match(svg, /data-from="6,4" data-to="4,3"/);
  assert.match(svg, /stroke-linecap="round"/);
  assert.match(svg, /stroke-linejoin="round"/);
});

test("arrowhead is only on the final segment", () => {
  const drawings = toggleBoardDrawing([], e2, d4, BOARD_DRAWING_COLOR, [e4]);
  const svg = boardDrawingOverlayHTML(drawings, "w");
  const allArrowPaths = svg.match(/<path d="M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ L[\d.]+ [\d.]+ Z" fill="#38BDF8"\/>/g);
  assert.ok(allArrowPaths, "should have arrowhead polygon(s)");
  const markerOnly = svg.match(/<marker[\s\S]*?<\/marker>/g);
  const markerPathCount = markerOnly ? markerOnly.reduce((n, m) => n + (m.match(/<path /g) || []).length, 0) : 0;
  const arrowheadCount = allArrowPaths.length - markerPathCount;
  assert.equal(arrowheadCount, 1, "only one arrowhead polygon per arrow, on final segment");
});

test("square centers are at half-integer coordinates", () => {
  const a1 = boardDisplayPoint({ row: 7, col: 0 }, "w");
  assert.equal(a1.x, 0.5);
  assert.equal(a1.y, 7.5);
  const h8 = boardDisplayPoint({ row: 0, col: 7 }, "w");
  assert.equal(h8.x, 7.5);
  assert.equal(h8.y, 0.5);
});

test("board flip inverts display coordinates correctly", () => {
  const e4White = boardDisplayPoint(e4, "w");
  const e4Black = boardDisplayPoint(e4, "b");
  assert.equal(e4White.x + e4Black.x, 8);
  assert.equal(e4White.y + e4Black.y, 8);
  const a1White = boardDisplayPoint({ row: 7, col: 0 }, "w");
  const a1Black = boardDisplayPoint({ row: 7, col: 0 }, "b");
  assert.equal(a1White.x + a1Black.x, 8);
  assert.equal(a1White.y + a1Black.y, 8);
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

test("beginBoardDrawing is RMB-only and rejects left-click and draw mode", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const drawingStartHandler = appSource.slice(
    appSource.indexOf("function beginBoardDrawing"),
    appSource.indexOf("function moveBoardDrawing")
  );
  assert.match(drawingStartHandler, /desktopBoardDrawingAvailable\(event\.pointerType\)/);
  assert.match(drawingStartHandler, /event\.pointerType === "mouse" && event\.button === 2/);
  assert.match(drawingStartHandler, /drawingSquareAtPoint\(event\.clientX, event\.clientY\)/, "Chessground hit testing feeds the existing drawing controller");
  assert.doesNotMatch(drawingStartHandler, /drawModePress|boardDrawMode/);
  assert.doesNotMatch(drawingStartHandler, /pathMode|pathWaypoints/);
});

test("direction-change detection uses cross product to identify 90-degree bends", async () => {
  const { ChessAnnotationController } = await import("../board-drawing.js");
  const ctrl = new ChessAnnotationController({ orientation: "w" });
  const e2 = { row: 6, col: 4 };

  const e3 = { row: 5, col: 4 };
  ctrl.pointerDown({ pointerId: 1, clientX: 0, clientY: 0, button: 2, pointerType: "mouse" }, e2);
  ctrl.pointerMove({ pointerId: 1, clientX: 0, clientY: 10 }, e3);
  const result1 = ctrl.pointerUp({ pointerId: 1, clientX: 0, clientY: 10 }, e3);
  assert.ok(result1, "straight arrow should be produced");
  const straightArrow = result1.find(d => d.type === "arrow" && d.from.row === e2.row && d.from.col === e2.col && d.to.row === e3.row && d.to.col === e3.col);
  assert.ok(straightArrow, "straight arrow found");
  assert.deepEqual(straightArrow.via, [], "no waypoint on straight drag");

  ctrl.clear();
  const e4 = { row: 4, col: 4 };
  const d4 = { row: 4, col: 3 };
  ctrl.pointerDown({ pointerId: 2, clientX: 0, clientY: 0, button: 2, pointerType: "mouse" }, e2);
  ctrl.pointerMove({ pointerId: 2, clientX: 0, clientY: 10 }, e3);
  ctrl.pointerMove({ pointerId: 2, clientX: 0, clientY: 20 }, e4);
  ctrl.pointerMove({ pointerId: 2, clientX: 10, clientY: 20 }, d4);
  const result2 = ctrl.pointerUp({ pointerId: 2, clientX: 10, clientY: 20 }, d4);
  assert.ok(result2, "result should exist for bent drag");
  const bentArrow = result2.find(d => d.type === "arrow" && d.from.row === e2.row && d.from.col === e2.col && d.to.row === d4.row && d.to.col === d4.col);
  assert.ok(bentArrow, "bent arrow found");
  assert.equal(bentArrow.via.length, 1, "90-degree bend detected via waypoint");
});

test("no Draw button exists in any view", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.doesNotMatch(appSource, /data-action="toggle-draw-mode"/);
  assert.doesNotMatch(appSource, /data-action="clear-drawings"/);
  assert.doesNotMatch(appSource, /boardDrawingButtonsHTML/);
  assert.doesNotMatch(appSource, /draw-mode-toggle/);
});

test("left-click on the board never draws, even without existing drawings", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const primaryPointerHandler = appSource.slice(
    appSource.indexOf("function clearBoardDrawingsOnPrimaryPointer"),
    appSource.indexOf("function beginBoardDrawing")
  );
  assert.match(primaryPointerHandler, /event\.button !== 0/);
  assert.match(primaryPointerHandler, /desktopBoardDrawingAvailable\(event\.pointerType\)/);
  assert.match(primaryPointerHandler, /closest\("\.chess-board"\)/);
  assert.match(primaryPointerHandler, /clearBoardDrawings\(\)/);
  assert.doesNotMatch(primaryPointerHandler, /preventDefault|stopPropagation|stopImmediatePropagation/);
});

test("Escape clears all drawings instantly", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(appSource, /if \(event\.key === "Escape".*state\.boardDrawings\.length\)/);
  assert.match(appSource, /clearBoardDrawings\(\)/);
  assert.doesNotMatch(appSource, /drawingRuntime\.pathMode/);
});

test("the drawing library never makes network requests or persists data", async () => {
  const drawingSource = await readFile(new URL("../board-drawing.js", import.meta.url), "utf8");
  assert.doesNotMatch(drawingSource, /fetch\(|WebSocket|sendRealtime|apiRequest/);
  assert.doesNotMatch(drawingSource, /localStorage|sessionStorage|indexedDB/);
});

test("the drawing library exports all required functions", async () => {
  const drawingSource = await readFile(new URL("../board-drawing.js", import.meta.url), "utf8");
  assert.match(drawingSource, /export function boardDisplayPoint/);
  assert.match(drawingSource, /export function createBoardDrawing/);
  assert.match(drawingSource, /export function toggleBoardDrawing/);
  assert.match(drawingSource, /export function boardDrawingOverlayHTML/);
  assert.match(drawingSource, /export const BOARD_DRAWING_COLOR/);
  assert.match(drawingSource, /export const BOARD_DRAWING_OPACITY/);
});

test("createBoardDrawing caps via to max 1 waypoint (no multi-segment paths)", () => {
  const multiWaypoint = createBoardDrawing(e2, d4, BOARD_DRAWING_COLOR, [e4, g1, { row: 5, col: 3 }]);
  assert.equal(multiWaypoint.via.length, 1, "only first waypoint kept");
  assert.deepEqual(multiWaypoint.via[0], e4);
});

test("createBoardDrawing produces only circle or arrow types", () => {
  const circle = createBoardDrawing(e4, e4);
  assert.equal(circle.type, "circle");
  assert.deepEqual(circle.via, []);
  const arrow = createBoardDrawing(e2, e4);
  assert.equal(arrow.type, "arrow");
  assert.deepEqual(arrow.via, []);
  const lArrow = createBoardDrawing(e2, d4, BOARD_DRAWING_COLOR, [e4]);
  assert.equal(lArrow.type, "arrow");
  assert.equal(lArrow.via.length, 1);
});

test("SVG L-shaped arrow renders straight segments, no curves", () => {
  const drawings = toggleBoardDrawing([], e2, d4, BOARD_DRAWING_COLOR, [e4]);
  const svg = boardDrawingOverlayHTML(drawings, "w");
  assert.ok(!svg.includes("Q"), "no quadratic Bezier commands in SVG path");
  assert.ok(!svg.includes("C"), "no cubic Bezier commands in SVG path");
  assert.match(svg, /<path d="M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ L[\d.]+ [\d.]+"/, "path uses only M and L commands");
});

test("no freehand points can be stored in a drawing object", () => {
  const drawing = createBoardDrawing(e2, e4);
  assert.ok(!("points" in drawing), "no points array on drawing");
  assert.ok(!("trail" in drawing), "no trail on drawing");
  assert.ok(!("coordinates" in drawing), "no coordinates on drawing");
  assert.deepEqual(Object.keys(drawing).sort(), ["color", "from", "to", "type", "via"]);
});

test("cannot create a 3+ bend annotation — max 1 waypoint enforced", () => {
  const a1 = { row: 6, col: 0 };
  const h8 = { row: 0, col: 7 };
  const waypoints = [{ row: 6, col: 4 }, { row: 3, col: 4 }, { row: 3, col: 7 }];
  const drawing = createBoardDrawing(a1, h8, BOARD_DRAWING_COLOR, waypoints);
  assert.equal(drawing.via.length, 1, "only first waypoint allowed");
});

test("L-shaped arrows are restricted to knight-move geometry only", async () => {
  const { ChessAnnotationController } = await import("../board-drawing.js");

  function simulateDrag(from, to, bendCol) {
    const ctrl = new ChessAnnotationController({ orientation: "w" });
    ctrl.pointerDown({ pointerId: 1, clientX: 0, clientY: 0, button: 2, pointerType: "mouse" }, from);
    ctrl.pointerMove({ pointerId: 1, clientX: 0, clientY: 10 }, { row: from.row, col: bendCol });
    ctrl.pointerMove({ pointerId: 1, clientX: 0, clientY: 20 }, { row: to.row, col: bendCol });
    ctrl.pointerMove({ pointerId: 1, clientX: 10, clientY: 20 }, to);
    const result = ctrl.pointerUp({ pointerId: 1, clientX: 10, clientY: 20 }, to);
    ctrl.clear();
    return result;
  }

  function simulateDragHorizontalFirst(from, to, bendRow) {
    const ctrl = new ChessAnnotationController({ orientation: "w" });
    ctrl.pointerDown({ pointerId: 1, clientX: 0, clientY: 0, button: 2, pointerType: "mouse" }, from);
    ctrl.pointerMove({ pointerId: 1, clientX: 10, clientY: 0 }, { row: bendRow, col: from.col });
    ctrl.pointerMove({ pointerId: 1, clientX: 20, clientY: 0 }, { row: bendRow, col: to.col });
    ctrl.pointerMove({ pointerId: 1, clientX: 20, clientY: 10 }, to);
    const result = ctrl.pointerUp({ pointerId: 1, clientX: 20, clientY: 10 }, to);
    ctrl.clear();
    return result;
  }

  const knightCases = [
    { from: { row: 6, col: 4 }, to: { row: 4, col: 3 }, bendCol: 3, dir: "vert", name: "2 up 1 left" },
    { from: { row: 6, col: 4 }, to: { row: 4, col: 5 }, bendCol: 5, dir: "vert", name: "2 up 1 right" },
    { from: { row: 4, col: 4 }, to: { row: 6, col: 3 }, bendCol: 3, dir: "vert", name: "2 down 1 left" },
    { from: { row: 4, col: 4 }, to: { row: 6, col: 5 }, bendCol: 5, dir: "vert", name: "2 down 1 right" },
    { from: { row: 6, col: 4 }, to: { row: 5, col: 2 }, bendRow: 5, dir: "horiz", name: "1 up 2 left" },
    { from: { row: 6, col: 4 }, to: { row: 5, col: 6 }, bendRow: 5, dir: "horiz", name: "1 up 2 right" },
    { from: { row: 4, col: 4 }, to: { row: 5, col: 2 }, bendRow: 5, dir: "horiz", name: "1 down 2 left" },
    { from: { row: 4, col: 4 }, to: { row: 5, col: 6 }, bendRow: 5, dir: "horiz", name: "1 down 2 right" },
  ];

  for (const { from, to, bendCol, bendRow, dir, name } of knightCases) {
    const result = dir === "vert"
      ? simulateDrag(from, to, bendCol)
      : simulateDragHorizontalFirst(from, to, bendRow);
    const arrow = result.find(d => d.type === "arrow" && d.from.row === from.row && d.from.col === from.col && d.to.row === to.row && d.to.col === to.col);
    assert.ok(arrow, `knight move ${name} should produce an arrow`);
    assert.equal(arrow.via.length, 1, `knight move ${name} should have exactly 1 waypoint`);
  }
});

test("non-knight L-bends produce straight arrows (no waypoint)", async () => {
  const { ChessAnnotationController } = await import("../board-drawing.js");

  const nonKnightCases = [
    { from: { row: 6, col: 4 }, to: { row: 3, col: 6 }, bendCol: 6, name: "3 up 2 right (queen)" },
    { from: { row: 6, col: 4 }, to: { row: 4, col: 1 }, bendCol: 1, name: "2 up 3 left" },
    { from: { row: 6, col: 4 }, to: { row: 2, col: 4 }, bendCol: 4, name: "4 up 0 right (rook)" },
    { from: { row: 6, col: 4 }, to: { row: 6, col: 0 }, bendCol: 0, name: "0 up 4 left (rook)" },
  ];

  for (const { from, to, bendCol, name } of nonKnightCases) {
    const ctrl = new ChessAnnotationController({ orientation: "w" });
    ctrl.pointerDown({ pointerId: 1, clientX: 0, clientY: 0, button: 2, pointerType: "mouse" }, from);
    ctrl.pointerMove({ pointerId: 1, clientX: 0, clientY: 10 }, { row: from.row, col: bendCol });
    ctrl.pointerMove({ pointerId: 1, clientX: 0, clientY: 20 }, { row: to.row, col: bendCol });
    ctrl.pointerMove({ pointerId: 1, clientX: 10, clientY: 20 }, to);
    const result = ctrl.pointerUp({ pointerId: 1, clientX: 10, clientY: 20 }, to);
    const arrow = result.find(d => d.type === "arrow" && d.from.row === from.row && d.from.col === from.col && d.to.row === to.row && d.to.col === to.col);
    assert.ok(arrow, `non-knight bend ${name} should produce an arrow`);
    assert.equal(arrow.via.length, 0, `non-knight bend ${name} must NOT have a waypoint (straight only)`);
    ctrl.clear();
  }
});

test("source code has no freehand, polyline, or pathMode patterns", async () => {
  const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.doesNotMatch(appSource, /pathMode|pathWaypoints|freehand|polyline|rawPath|mouseTrail|pointerTrail/i);
  const drawingSource = await readFile(new URL("../board-drawing.js", import.meta.url), "utf8");
  assert.doesNotMatch(drawingSource, /freehand|polyline|rawPath|catmull|spline|bezier/i);
});

test("ChessAnnotationController exports and basic lifecycle", async () => {
  const { ChessAnnotationController } = await import("../board-drawing.js");
  const ctrl = new ChessAnnotationController({ orientation: "w" });
  assert.deepEqual(ctrl.annotations, []);
  assert.equal(ctrl.hasActiveGesture(), false);
  assert.equal(ctrl.orientation, "w");

  ctrl.setOrientation("b");
  assert.equal(ctrl.orientation, "b");

  ctrl.setAnnotations([{ type: "circle", from: { row: 4, col: 4 }, to: { row: 4, col: 4 }, via: [], color: "#38BDF8" }]);
  assert.equal(ctrl.annotations.length, 1);

  ctrl.clear();
  assert.deepEqual(ctrl.annotations, []);
  assert.equal(ctrl.hasActiveGesture(), false);
});
