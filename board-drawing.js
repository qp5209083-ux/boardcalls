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
  for (const wp of via) { if (!validSquare(wp)) throw new TypeError("Valid waypoint squares are required."); }
  const start = { row: from.row, col: from.col };
  const end = { row: to.row, col: to.col };
  const waypoints = via.map(v => ({ row: v.row, col: v.col }));
  const isCircle = start.row === end.row && start.col === end.col && waypoints.length === 0;
  return { type: isCircle ? "circle" : "arrow", from: start, to: end, via: waypoints, color: normalizedColor(color) };
}

function sameDrawing(left, right) {
  if (left.type !== right.type || left.color !== right.color) return false;
  if (left.from.row !== right.from.row || left.from.col !== right.from.col) return false;
  if (left.to.row !== right.to.row || left.to.col !== right.to.col) return false;
  const lv = left.via || [];
  const rv = right.via || [];
  if (lv.length !== rv.length) return false;
  for (let i = 0; i < lv.length; i++) { if (lv[i].row !== rv[i].row || lv[i].col !== rv[i].col) return false; }
  return true;
}

function arrowMarkerId(color) {
  return `board-drawing-arrowhead-${String(color).replace(/[^a-z0-9]/gi, "").toLowerCase() || "color"}`;
}

export function toggleBoardDrawing(drawings, from, to = from, color = BOARD_DRAWING_COLOR, via = []) {
  const next = createBoardDrawing(from, to, color, via);
  const index = drawings.findIndex(drawing => sameDrawing(drawing, next));
  if (index >= 0) return drawings.filter((_, drawingIndex) => drawingIndex !== index);
  return [...drawings, next];
}

function buildArrowPath(points) {
  if (points.length < 2) return "";
  if (points.length === 2) {
    return `M${points[0].x.toFixed(3)} ${points[0].y.toFixed(3)} L${points[1].x.toFixed(3)} ${points[1].y.toFixed(3)}`;
  }
  const mx0 = (points[0].x + points[1].x) / 2;
  const my0 = (points[0].y + points[1].y) / 2;
  let d = `M${points[0].x.toFixed(3)} ${points[0].y.toFixed(3)} L${mx0.toFixed(3)} ${my0.toFixed(3)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const d1x = corner.x - (prev.x + corner.x) / 2;
    const d1y = corner.y - (prev.y + corner.y) / 2;
    const d2x = next.x - corner.x;
    const d2y = next.y - corner.y;
    const len1 = Math.hypot(d1x, d1y) || 1;
    const len2 = Math.hypot(d2x, d2y) || 1;
    const r = Math.min(0.25, len1 * 0.45, len2 * 0.45);
    const endArcX = corner.x + (d2x / len2) * r;
    const endArcY = corner.y + (d2y / len2) * r;
    d += ` Q${corner.x.toFixed(3)} ${corner.y.toFixed(3)} ${endArcX.toFixed(3)} ${endArcY.toFixed(3)}`;
    const midX = (corner.x + next.x) / 2;
    const midY = (corner.y + next.y) / 2;
    d += ` L${midX.toFixed(3)} ${midY.toFixed(3)}`;
  }
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const d2x = last.x - prev.x;
  const d2y = last.y - prev.y;
  const len2 = Math.hypot(d2x, d2y) || 1;
  d += ` L${last.x.toFixed(3)} ${last.y.toFixed(3)}`;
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
      const allPts = [preview.from, ...preview.via, preview.to];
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
