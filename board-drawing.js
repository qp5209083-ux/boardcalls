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

export function createBoardDrawing(from, to = from, color = BOARD_DRAWING_COLOR) {
  if (!validSquare(from) || !validSquare(to)) throw new TypeError("Valid drawing squares are required.");
  const start = { row: from.row, col: from.col };
  const end = { row: to.row, col: to.col };
  return {
    type: start.row === end.row && start.col === end.col ? "circle" : "arrow",
    from: start,
    to: end,
    color: normalizedColor(color)
  };
}

function sameDrawing(left, right) {
  return left.type === right.type
    && left.from.row === right.from.row
    && left.from.col === right.from.col
    && left.to.row === right.to.row
    && left.to.col === right.to.col
    && left.color === right.color;
}

function arrowMarkerId(color) {
  return `board-drawing-arrowhead-${String(color).replace(/[^a-z0-9]/gi, "").toLowerCase() || "color"}`;
}

export function toggleBoardDrawing(drawings, from, to = from, color = BOARD_DRAWING_COLOR) {
  const next = createBoardDrawing(from, to, color);
  const index = drawings.findIndex(drawing => sameDrawing(drawing, next));
  if (index >= 0) return drawings.filter((_, drawingIndex) => drawingIndex !== index);
  return [...drawings, next];
}

function drawingMarkup(drawing, orientation, preview = false) {
  const from = boardDisplayPoint(drawing.from, orientation);
  const to = boardDisplayPoint(drawing.to, orientation);
  const className = `board-drawing ${drawing.type}${preview ? " preview" : ""}`;
  const data = `data-from="${drawing.from.row},${drawing.from.col}" data-to="${drawing.to.row},${drawing.to.col}"`;
  if (drawing.type === "circle") {
    return `<circle class="${className}" ${data} cx="${from.x}" cy="${from.y}" r=".34" fill="${drawing.color}" fill-opacity=".13" stroke="${drawing.color}" stroke-width=".12"/>`;
  }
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

export function boardDrawingOverlayHTML(drawings = [], orientation = "w", preview = null) {
  const visible = preview ? [...drawings, createBoardDrawing(preview.from, preview.to, preview.color || BOARD_DRAWING_COLOR)] : drawings;
  const colors = [...new Set(visible.map(drawing => drawing.color))];
  return `<svg class="board-drawing-layer" viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true" data-drawing-count="${drawings.length}">
    <defs>${colors.map(color => `<marker id="${arrowMarkerId(color)}" markerWidth=".58" markerHeight=".58" refX=".5" refY=".29" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L.58 .29 L0 .58 Z" fill="${color}"/></marker>`).join("")}</defs>
    <g opacity="${BOARD_DRAWING_OPACITY}">${visible.map((drawing, index) => drawingMarkup(drawing, orientation, Boolean(preview) && index === visible.length - 1)).join("")}</g>
  </svg>`;
}
