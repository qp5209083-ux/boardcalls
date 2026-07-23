export const BOARD_DRAWING_COLOR = "#38BDF8";
export const BOARD_DRAWING_OPACITY = 0.72;
const CORNER_RADIUS = 0.25;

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

function pointsEqual(a, b) { return a.x === b.x && a.y === b.y; }

function buildArrowPath(points) {
  if (points.length < 2) return "";
  if (points.length === 2) {
    return `M${points[0].x.toFixed(3)} ${points[0].y.toFixed(3)} L${points[1].x.toFixed(3)} ${points[1].y.toFixed(3)}`;
  }
  const segments = [];
  for (let i = 0; i < points.length - 1; i++) {
    segments.push({ from: points[i], to: points[i + 1] });
  }
  let d = `M${segments[0].from.x.toFixed(3)} ${segments[0].from.y.toFixed(3)}`;
  if (segments.length === 1) {
    d += ` L${segments[0].to.x.toFixed(3)} ${segments[0].to.y.toFixed(3)}`;
    return d;
  }
  const mx0 = (segments[0].from.x + segments[0].to.x) / 2;
  const my0 = (segments[0].from.y + segments[0].to.y) / 2;
  d += ` L${mx0.toFixed(3)} ${my0.toFixed(3)}`;
  for (let i = 0; i < segments.length - 1; i++) {
    const prevSeg = segments[i];
    const nextSeg = segments[i + 1];
    const midX = (prevSeg.to.x + nextSeg.from.x) / 2;
    const midY = (prevSeg.to.y + nextSeg.from.y) / 2;
    const cornerX = prevSeg.to.x;
    const cornerY = prevSeg.to.y;
    const d1x = cornerX - (prevSeg.from.x + cornerX) / 2;
    const d1y = cornerY - (prevSeg.from.y + cornerY) / 2;
    const d2x = nextSeg.to.x - cornerX;
    const d2y = nextSeg.to.y - cornerY;
    const len1 = Math.hypot(d1x, d1y) || 1;
    const len2 = Math.hypot(d2x, d2y) || 1;
    const r = Math.min(CORNER_RADIUS, len1 * 0.45, len2 * 0.45);
    const startArcX = cornerX - (d1x / len1) * r;
    const startArcY = cornerY - (d1y / len1) * r;
    const endArcX = cornerX + (d2x / len2) * r;
    const endArcY = cornerY + (d2y / len2) * r;
    if (i === 0) {
      const firstMidX = (prevSeg.from.x + prevSeg.to.x) / 2;
      const firstMidY = (prevSeg.from.y + prevSeg.to.y) / 2;
      const dFirstX = cornerX - firstMidX;
      const dFirstY = cornerY - firstMidY;
      const lenFirst = Math.hypot(dFirstX, dFirstY) || 1;
      const rFirst = Math.min(CORNER_RADIUS, lenFirst * 0.45);
      startArcX !== startArcX;
      const adjustedStartX = cornerX - (dFirstX / lenFirst) * rFirst;
      const adjustedStartY = cornerY - (dFirstY / lenFirst) * rFirst;
      d = d.replace(/L[\d.]+ [\d.]+$/, `L${adjustedStartX.toFixed(3)} ${adjustedStartY.toFixed(3)}`);
    }
    d += ` Q${cornerX.toFixed(3)} ${cornerY.toFixed(3)} ${endArcX.toFixed(3)} ${endArcY.toFixed(3)}`;
    if (i === segments.length - 2) {
      const lastMidX = (nextSeg.from.x + nextSeg.to.x) / 2;
      const lastMidY = (nextSeg.from.y + nextSeg.to.y) / 2;
      d += ` L${lastMidX.toFixed(3)} ${lastMidY.toFixed(3)}`;
      d += ` L${nextSeg.to.x.toFixed(3)} ${nextSeg.to.y.toFixed(3)}`;
    } else {
      d += ` L${midX.toFixed(3)} ${midY.toFixed(3)}`;
    }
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
  const allPoints = [from, ...via.map(v => boardDisplayPoint(v, orientation)), to];
  if (allPoints.length === 2) {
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
  const adjustedFrom = { x: from.x + (allPoints[1].x - from.x) * 0.22 / (Math.hypot(allPoints[1].x - from.x, allPoints[1].y - from.y) / Math.hypot(allPoints[1].x - from.x, allPoints[1].y - from.y) || 1), y: from.y + (allPoints[1].y - from.y) * 0.22 / (Math.hypot(allPoints[1].x - from.x, allPoints[1].y - from.y) / Math.hypot(allPoints[1].x - from.x, allPoints[1].y - from.y) || 1) };
  const dx1 = allPoints[1].x - from.x;
  const dy1 = allPoints[1].y - from.y;
  const len1 = Math.hypot(dx1, dy1) || 1;
  const adjFrom = { x: from.x + (dx1 / len1) * 0.22, y: from.y + (dy1 / len1) * 0.22 };
  const lastTwo = allPoints.slice(-2);
  const dxLast = lastTwo[1].x - lastTwo[0].x;
  const dyLast = lastTwo[1].y - lastTwo[0].y;
  const lenLast = Math.hypot(dxLast, dyLast) || 1;
  const adjTo = { x: lastTwo[1].x - (dxLast / lenLast) * 0.22, y: lastTwo[1].y - (dyLast / lenLast) * 0.22 };
  const adjustedPoints = [adjFrom, ...allPoints.slice(1, -1), adjTo];
  const pathD = buildArrowPath(adjustedPoints);
  const arrowDirX = dxLast / lenLast;
  const arrowDirY = dyLast / lenLast;
  const arrowPath = arrowheadPolygon(adjTo.x, adjTo.y, arrowDirX, arrowDirY);
  return `<g class="${className}" ${data}><path d="${pathD}" stroke="${drawing.color}" stroke-width=".16" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="${arrowPath}" fill="${drawing.color}"/></g>`;
}

function pathMarkup(waypoints, color, orientation) {
  if (waypoints.length < 2) return "";
  const points = waypoints.map(wp => boardDisplayPoint(wp, orientation));
  const dx = points[points.length - 1].x - points[points.length - 2].x;
  const dy = points[points.length - 1].y - points[points.length - 2].y;
  const len = Math.hypot(dx, dy) || 1;
  const adjTo = { x: points[points.length - 1].x - (dx / len) * 0.22, y: points[points.length - 1].y - (dy / len) * 0.22 };
  const dx1 = points[1].x - points[0].x;
  const dy1 = points[1].y - points[0].y;
  const len1 = Math.hypot(dx1, dy1) || 1;
  const adjFrom = { x: points[0].x + (dx1 / len1) * 0.15, y: points[0].y + (dy1 / len1) * 0.15 };
  const adjustedPoints = [adjFrom, ...points.slice(1, -1), adjTo];
  const pathD = buildArrowPath(adjustedPoints);
  const previewCircles = points.map(p => `<circle cx="${p.x.toFixed(3)}" cy="${p.y.toFixed(3)}" r=".18" fill="${color}" fill-opacity=".25"/>`).join("");
  return `<path d="${pathD}" stroke="${color}" stroke-width=".14" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-dasharray=".2 .15" opacity=".65"/>${previewCircles}`;
}

export function boardDrawingOverlayHTML(drawings = [], orientation = "w", preview = null, pathPreview = null) {
  let visible = [...drawings];
  if (preview) visible.push(createBoardDrawing(preview.from, preview.to, preview.color || BOARD_DRAWING_COLOR));
  const colors = [...new Set(visible.map(drawing => drawing.color))];
  if (pathPreview?.waypoints?.length >= 2) colors.push(pathPreview.color || BOARD_DRAWING_COLOR);
  let body = visible.map((drawing, index) => drawingMarkup(drawing, orientation, Boolean(preview) && index === visible.length - 1)).join("");
  if (pathPreview?.waypoints?.length >= 2) {
    body += pathMarkup(pathPreview.waypoints, pathPreview.color || BOARD_DRAWING_COLOR, orientation);
  }
  return `<svg class="board-drawing-layer" viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true" data-drawing-count="${drawings.length}">
    <defs>${colors.map(color => `<marker id="${arrowMarkerId(color)}" markerWidth=".58" markerHeight=".58" refX=".5" refY=".29" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L.58 .29 L0 .58 Z" fill="${color}"/></marker>`).join("")}</defs>
    <g opacity="${BOARD_DRAWING_OPACITY}">${body}</g>
  </svg>`;
}
