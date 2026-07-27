export const BOARD_DRAWING_COLOR = "#38BDF8";
export const BOARD_DRAWING_OPACITY = 0.72;

function validSquare(square) {
  return square
    && Number.isInteger(square.row)
    && Number.isInteger(square.col)
    && square.row >= 0
    && square.row < 8
    && square.col >= 0
    && square.col < 8;
}

function normalizedColor(color) {
  const value = String(color || "");
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : BOARD_DRAWING_COLOR;
}

export function boardDisplayPoint(square, orientation = "w") {
  if (!validSquare(square)) throw new TypeError("A valid chess square is required.");
  const flipped = orientation === "b";
  return {
    x: (flipped ? 7 - square.col : square.col) + 0.5,
    y: (flipped ? 7 - square.row : square.row) + 0.5
  };
}

export function createBoardDrawing(from, to = from, color = BOARD_DRAWING_COLOR, via = []) {
  if (!validSquare(from) || !validSquare(to)) throw new TypeError("Valid drawing squares are required.");
  const limitedVia = via.slice(0, 1);
  for (const wp of limitedVia) { if (!validSquare(wp)) throw new TypeError("Valid waypoint squares are required."); }
  const start = { row: from.row, col: from.col };
  const end = { row: to.row, col: to.col };
  const waypoints = limitedVia.map(v => ({ row: v.row, col: v.col }));
  const isCircle = start.row === end.row && start.col === end.col && waypoints.length === 0;
  return { type: isCircle ? "circle" : "arrow", from: start, to: end, via: waypoints, color: normalizedColor(color) };
}

function annotationKey(annotation) {
  if (annotation.type === "circle") return `circle:${annotation.from.row},${annotation.from.col}:${annotation.color}`;
  const via = annotation.via?.[0];
  const viaKey = via ? `:${via.row},${via.col}` : "";
  return `arrow:${annotation.from.row},${annotation.from.col}:${annotation.to.row},${annotation.to.col}${viaKey}:${annotation.color}`;
}

function arrowMarkerId(color) {
  return `board-drawing-arrowhead-${String(color).replace(/[^a-z0-9]/gi, "").toLowerCase() || "color"}`;
}

export function toggleBoardDrawing(drawings, from, to = from, color = BOARD_DRAWING_COLOR, via = []) {
  const next = createBoardDrawing(from, to, color, via);
  const key = annotationKey(next);
  const index = drawings.findIndex(drawing => annotationKey(drawing) === key);
  if (index >= 0) return drawings.filter((_, drawingIndex) => drawingIndex !== index);
  return [...drawings, next];
}

function buildArrowPath(points) {
  if (points.length < 2) return "";
  let d = `M${points[0].x.toFixed(3)} ${points[0].y.toFixed(3)}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L${points[i].x.toFixed(3)} ${points[i].y.toFixed(3)}`;
  }
  return d;
}

function arrowheadPolygon(endX, endY, dirX, dirY) {
  const tipX = endX + dirX * 0.08;
  const tipY = endY + dirY * 0.08;
  const baseX = endX - dirX * 0.50;
  const baseY = endY - dirY * 0.50;
  const perpX = -dirY;
  const perpY = dirX;
  const leftX = baseX + perpX * 0.26;
  const leftY = baseY + perpY * 0.26;
  const rightX = baseX - perpX * 0.26;
  const rightY = baseY - perpY * 0.26;
  return `M${tipX.toFixed(3)} ${tipY.toFixed(3)} L${leftX.toFixed(3)} ${leftY.toFixed(3)} L${rightX.toFixed(3)} ${rightY.toFixed(3)} Z`;
}

function drawingMarkup(drawing, orientation, preview = false) {
  const from = boardDisplayPoint(drawing.from, orientation);
  const to = boardDisplayPoint(drawing.to, orientation);
  const className = `board-drawing ${drawing.type}${preview ? " preview" : ""}`;
  const data = `data-from="${drawing.from.row},${drawing.from.col}" data-to="${drawing.to.row},${drawing.to.col}"`;
  if (drawing.type === "circle") {
    return `<circle class="${className}" ${data} cx="${from.x}" cy="${from.y}" r=".34" fill="${drawing.color}" fill-opacity=".13" stroke="${drawing.color}" stroke-width=".12"/>`;
  }
  const via = drawing.via || [];
  if (via.length === 0) {
    const deltaX = to.x - from.x;
    const deltaY = to.y - from.y;
    const length = Math.hypot(deltaX, deltaY) || 1;
    const unitX = deltaX / length;
    const unitY = deltaY / length;
    const startX = from.x + unitX * 0.22;
    const startY = from.y + unitY * 0.22;
    const endX = to.x - unitX * 0.30;
    const endY = to.y - unitY * 0.30;
    return `<line class="${className}" ${data} x1="${startX.toFixed(3)}" y1="${startY.toFixed(3)}" x2="${endX.toFixed(3)}" y2="${endY.toFixed(3)}" stroke="${drawing.color}" stroke-width=".16" stroke-linecap="round" marker-end="url(#${arrowMarkerId(drawing.color)})"/>`;
  }
  const allPoints = [from, ...via.map(v => boardDisplayPoint(v, orientation)), to];
  const dx1 = allPoints[1].x - from.x;
  const dy1 = allPoints[1].y - from.y;
  const len1 = Math.hypot(dx1, dy1) || 1;
  const adjFrom = { x: from.x + (dx1 / len1) * 0.22, y: from.y + (dy1 / len1) * 0.22 };
  const dxLast = allPoints[allPoints.length - 1].x - allPoints[allPoints.length - 2].x;
  const dyLast = allPoints[allPoints.length - 1].y - allPoints[allPoints.length - 2].y;
  const lenLast = Math.hypot(dxLast, dyLast) || 1;
  const adjTo = { x: allPoints[allPoints.length - 1].x - (dxLast / lenLast) * 0.22, y: allPoints[allPoints.length - 1].y - (dyLast / lenLast) * 0.22 };
  const adjustedPoints = [adjFrom, ...allPoints.slice(1, -1), adjTo];
  const pathD = buildArrowPath(adjustedPoints);
  const arrowDirX = dxLast / lenLast;
  const arrowDirY = dyLast / lenLast;
  const arrowPath = arrowheadPolygon(adjTo.x, adjTo.y, arrowDirX, arrowDirY);
  return `<g class="${className}" ${data}><path d="${pathD}" stroke="${drawing.color}" stroke-width=".16" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="${arrowPath}" fill="${drawing.color}"/></g>`;
}

export function boardDrawingOverlayHTML(drawings = [], orientation = "w", preview = null) {
  let visible = [...drawings];
  if (preview) {
    if (preview.via?.length) {
      visible = [...visible, createBoardDrawing(preview.from, preview.to, preview.color || BOARD_DRAWING_COLOR, preview.via)];
    } else {
      visible = [...visible, createBoardDrawing(preview.from, preview.to, preview.color || BOARD_DRAWING_COLOR)];
    }
  }
  const colors = [...new Set(visible.map(drawing => drawing.color))];
  return `<svg class="board-drawing-layer" viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true" data-drawing-count="${drawings.length}">
    <defs>${colors.map(color => `<marker id="${arrowMarkerId(color)}" markerWidth=".58" markerHeight=".58" refX=".5" refY=".29" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L.58 .29 L0 .58 Z" fill="${color}"/></marker>`).join("")}</defs>
    <g opacity="${BOARD_DRAWING_OPACITY}">${visible.map((drawing, index) => drawingMarkup(drawing, orientation, Boolean(preview) && index === visible.length - 1)).join("")}</g>
  </svg>`;
}

function pointLineDistance(point, lineStart, lineEnd) {
  const numerator = Math.abs((lineEnd.y - lineStart.y) * point.x - (lineEnd.x - lineStart.x) * point.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x);
  const denominator = Math.hypot(lineEnd.y - lineStart.y, lineEnd.x - lineStart.x);
  return denominator === 0 ? 0 : numerator / denominator;
}

function detectTurn(samples) {
  if (samples.length < 4) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  let maxDeviationIndex = -1;
  let maxDeviation = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const d = pointLineDistance(samples[i], first, last);
    if (d > maxDeviation) { maxDeviation = d; maxDeviationIndex = i; }
  }
  if (maxDeviationIndex < 0) return null;
  const bend = samples[maxDeviationIndex];
  const v1x = bend.x - first.x;
  const v1y = bend.y - first.y;
  const v2x = last.x - bend.x;
  const v2y = last.y - bend.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 10 || len2 < 10) return null;
  const cosine = (v1x * v2x + v1y * v2y) / (len1 * len2);
  if (Math.abs(cosine) > 0.55) return null;
  return { primaryAxis: Math.abs(v1x) >= Math.abs(v1y) ? "horizontal" : "vertical" };
}

function isKnightMove(start, end) {
  const rowDelta = Math.abs(end.row - start.row);
  const colDelta = Math.abs(end.col - start.col);
  return (rowDelta === 1 && colDelta === 2) || (rowDelta === 2 && colDelta === 1);
}

function classifyArrowGesture(start, end, samples) {
  const turnInfo = detectTurn(samples);
  if (!turnInfo) return { from: start, to: end, via: [] };
  if (!isKnightMove(start, end)) return { from: start, to: end, via: [] };
  let corner;
  if (turnInfo.primaryAxis === "horizontal") {
    corner = { row: start.row, col: end.col };
  } else {
    corner = { row: end.row, col: start.col };
  }
  if (!validSquare(corner) || (corner.row === start.row && corner.col === start.col) || (corner.row === end.row && corner.col === end.col)) {
    return { from: start, to: end, via: [] };
  }
  return { from: start, to: end, via: [corner] };
}

export class ChessAnnotationController {
  constructor(options = {}) {
    this.orientation = options.orientation ?? "w";
    this.annotations = [];
    this.active = null;
    this.dragThresholdPx = options.dragThresholdPx ?? 8;
  }

  pointerDown(event, square) {
    if (!square) return;
    this.active = {
      pointerId: event.pointerId,
      startSquare: square,
      startClientX: event.clientX,
      startClientY: event.clientY,
      samples: [{ x: event.clientX, y: event.clientY, square }]
    };
  }

  pointerMove(event, square) {
    if (!this.active || event.pointerId !== this.active.pointerId) return null;
    // Cap the sample buffer: detectTurn is O(n) over every sample, so a long
    // drag would otherwise make each pointermove progressively more expensive.
    if (this.active.samples.length >= 128) this.active.samples.splice(1, 1);
    this.active.samples.push({ x: event.clientX, y: event.clientY, square });
    const dx = event.clientX - this.active.startClientX;
    const dy = event.clientY - this.active.startClientY;
    if (Math.hypot(dx, dy) < this.dragThresholdPx) return null;
    if (!square || (square.row === this.active.startSquare.row && square.col === this.active.startSquare.col)) return null;
    const gesture = classifyArrowGesture(this.active.startSquare, square, this.active.samples);
    return { from: this.active.startSquare, to: square, color: BOARD_DRAWING_COLOR, via: gesture.via || [] };
  }

  pointerUp(event, square) {
    if (!this.active || event.pointerId !== this.active.pointerId) return null;
    const active = this.active;
    this.active = null;
    const endSquare = square ?? active.startSquare;
    const dx = event.clientX - active.startClientX;
    const dy = event.clientY - active.startClientY;
    const distance = Math.hypot(dx, dy);
    let from = active.startSquare;
    let to = endSquare;
    let via = [];
    if (distance >= this.dragThresholdPx && (to.row !== from.row || to.col !== from.col)) {
      const gesture = classifyArrowGesture(from, to, active.samples);
      via = gesture.via || [];
      from = gesture.from;
      to = gesture.to;
    }
    this.annotations = toggleBoardDrawing(this.annotations, from, to, BOARD_DRAWING_COLOR, via);
    return this.annotations;
  }

  pointerCancel() {
    this.active = null;
    return null;
  }

  clear() {
    this.annotations = [];
    this.active = null;
  }

  setAnnotations(drawings) {
    this.annotations = [...drawings];
  }

  setOrientation(orientation) {
    this.orientation = orientation;
  }

  hasActiveGesture() {
    return this.active !== null;
  }
}
