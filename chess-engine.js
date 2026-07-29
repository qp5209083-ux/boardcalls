const backRank = ["r", "n", "b", "q", "k", "b", "n", "r"];
const values = { p: 1, n: 3, b: 3.15, r: 5, q: 9, k: 0 };

export const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
export const pieceSymbols = {
  wk: "♚", wq: "♛", wr: "♜", wb: "♝", wn: "♞", wp: "♟︎",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟︎"
};

export function makeInitialBoard() {
  return Array.from({ length: 8 }, (_, row) => Array.from({ length: 8 }, (_, col) => {
    if (row === 0) return { type: backRank[col], color: "b" };
    if (row === 1) return { type: "p", color: "b" };
    if (row === 6) return { type: "p", color: "w" };
    if (row === 7) return { type: backRank[col], color: "w" };
    return null;
  }));
}

export function cloneBoard(board) {
  return board.map(row => row.map(piece => piece ? { ...piece } : null));
}

export function createGame(minutes = 5) {
  const board = makeInitialBoard();
  const game = {
    board,
    turn: "w",
    castling: { w: { k: true, q: true }, b: { k: true, q: true } },
    enPassant: null,
    halfmove: 0,
    fullmove: 1,
    history: [],
    snapshots: [cloneBoard(board)],
    evaluations: [0],
    status: "active",
    winner: null,
    lastMove: null,
    clocks: { w: minutes * 60, b: minutes * 60 },
    positionKeys: []
  };
  game.positionKeys.push(positionKey(game));
  return game;
}

export function toAlgebraic(row, col) {
  return `${files[col]}${8 - row}`;
}

export function fromAlgebraic(square) {
  return { row: 8 - Number(square[1]), col: files.indexOf(square[0].toLowerCase()) };
}

function inside(row, col) { return row >= 0 && row < 8 && col >= 0 && col < 8; }
function enemy(color) { return color === "w" ? "b" : "w"; }

export function locateKing(board, color) {
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      if (board[row][col]?.type === "k" && board[row][col]?.color === color) return { row, col };
    }
  }
  return null;
}

export function squareAttacked(board, row, col, byColor) {
  const pawnSourceRow = row + (byColor === "w" ? 1 : -1);
  for (const dc of [-1, 1]) {
    const piece = board[pawnSourceRow]?.[col + dc];
    if (piece?.color === byColor && piece.type === "p") return true;
  }

  for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
    const piece = board[row + dr]?.[col + dc];
    if (piece?.color === byColor && piece.type === "n") return true;
  }

  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const piece = board[row + dr]?.[col + dc];
      if (piece?.color === byColor && piece.type === "k") return true;
    }
  }

  const rays = [
    [-1,0,"rq"], [1,0,"rq"], [0,-1,"rq"], [0,1,"rq"],
    [-1,-1,"bq"], [-1,1,"bq"], [1,-1,"bq"], [1,1,"bq"]
  ];
  for (const [dr, dc, types] of rays) {
    let r = row + dr;
    let c = col + dc;
    while (inside(r, c)) {
      const piece = board[r][c];
      if (piece) {
        if (piece.color === byColor && types.includes(piece.type)) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }
  return false;
}

export function isInCheck(board, color) {
  const king = locateKing(board, color);
  return king ? squareAttacked(board, king.row, king.col, enemy(color)) : false;
}

function pushTarget(moves, board, color, from, row, col, extra = {}) {
  if (!inside(row, col)) return false;
  const target = board[row][col];
  if (!target) {
    moves.push({ from, to: { row, col }, ...extra });
    return true;
  }
  if (target.color !== color && target.type !== "k") moves.push({ from, to: { row, col }, capture: target, ...extra });
  return false;
}

function pseudoMoves(state, row, col) {
  const { board } = state;
  const piece = board[row]?.[col];
  if (!piece) return [];
  const color = piece.color;
  const from = { row, col };
  const moves = [];

  if (piece.type === "p") {
    const direction = color === "w" ? -1 : 1;
    const startRow = color === "w" ? 6 : 1;
    const promotionRow = color === "w" ? 0 : 7;
    const addPawnMove = (to, extra = {}) => {
      if (to.row === promotionRow) {
        for (const promotion of ["q", "r", "b", "n"]) moves.push({ from, to, ...extra, promotion });
      } else {
        moves.push({ from, to, ...extra });
      }
    };
    const one = row + direction;
    if (inside(one, col) && !board[one][col]) {
      addPawnMove({ row: one, col });
      const two = row + direction * 2;
      if (row === startRow && !board[two][col]) moves.push({ from, to: { row: two, col }, doublePawn: true });
    }
    for (const dc of [-1, 1]) {
      const r = row + direction;
      const c = col + dc;
      if (!inside(r, c)) continue;
      const target = board[r][c];
      if (target && target.color !== color && target.type !== "k") {
        addPawnMove({ row: r, col: c }, { capture: target });
      } else if (state.enPassant?.row === r && state.enPassant?.col === c) {
        moves.push({ from, to: { row: r, col: c }, enPassant: true, capture: { type: "p", color: enemy(color) } });
      }
    }
  }

  if (piece.type === "n") {
    for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
      pushTarget(moves, board, color, from, row + dr, col + dc);
    }
  }

  if (["b", "r", "q"].includes(piece.type)) {
    const directions = [];
    if (["r", "q"].includes(piece.type)) directions.push([-1,0],[1,0],[0,-1],[0,1]);
    if (["b", "q"].includes(piece.type)) directions.push([-1,-1],[-1,1],[1,-1],[1,1]);
    for (const [dr, dc] of directions) {
      let r = row + dr;
      let c = col + dc;
      while (inside(r, c)) {
        if (!pushTarget(moves, board, color, from, r, c)) break;
        r += dr;
        c += dc;
      }
    }
  }

  if (piece.type === "k") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr || dc) pushTarget(moves, board, color, from, row + dr, col + dc);
      }
    }
    const homeRow = color === "w" ? 7 : 0;
    if (row === homeRow && col === 4 && !isInCheck(board, color)) {
      if (state.castling[color].k && !board[homeRow][5] && !board[homeRow][6]
        && board[homeRow][7]?.type === "r" && board[homeRow][7]?.color === color
        && !squareAttacked(board, homeRow, 5, enemy(color)) && !squareAttacked(board, homeRow, 6, enemy(color))) {
        moves.push({ from, to: { row: homeRow, col: 6 }, castle: "k" });
      }
      if (state.castling[color].q && !board[homeRow][1] && !board[homeRow][2] && !board[homeRow][3]
        && board[homeRow][0]?.type === "r" && board[homeRow][0]?.color === color
        && !squareAttacked(board, homeRow, 3, enemy(color)) && !squareAttacked(board, homeRow, 2, enemy(color))) {
        moves.push({ from, to: { row: homeRow, col: 2 }, castle: "q" });
      }
    }
  }
  return moves;
}

function boardAfterMove(board, move) {
  const next = cloneBoard(board);
  const piece = next[move.from.row][move.from.col];
  next[move.from.row][move.from.col] = null;
  if (move.enPassant) next[move.from.row][move.to.col] = null;
  if (move.castle === "k") {
    next[move.to.row][5] = next[move.to.row][7];
    next[move.to.row][7] = null;
  }
  if (move.castle === "q") {
    next[move.to.row][3] = next[move.to.row][0];
    next[move.to.row][0] = null;
  }
  next[move.to.row][move.to.col] = move.promotion ? { type: move.promotion, color: piece.color } : piece;
  return next;
}

export function legalMovesFor(state, row, col) {
  const piece = state.board[row]?.[col];
  if (!piece) return [];
  return pseudoMoves(state, row, col).filter(move => !isInCheck(boardAfterMove(state.board, move), piece.color));
}

export function premoveMovesFor(state, row, col) {
  const piece = state.board[row]?.[col];
  if (!piece) return [];
  const moves = pseudoMoves(state, row, col);
  if (piece.type === "p") {
    const direction = piece.color === "w" ? -1 : 1;
    const promotionRow = piece.color === "w" ? 0 : 7;
    for (const dc of [-1, 1]) {
      const to = { row: row + direction, col: col + dc };
      if (!inside(to.row, to.col) || state.board[to.row][to.col]) continue;
      if (to.row === promotionRow) {
        for (const promotion of ["q", "r", "b", "n"]) moves.push({ from: { row, col }, to, promotion, anticipatedCapture: true });
      } else {
        moves.push({ from: { row, col }, to, anticipatedCapture: true });
      }
    }
  }
  const seen = new Set();
  return moves.filter(move => {
    const key = `${move.to.row},${move.to.col},${move.promotion || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function speculativeTargets(board, color, row, col) {
  const targets = [];
  const piece = board[row]?.[col];
  if (!piece) return targets;
  const addFriendly = (toRow, toCol) => {
    if (!inside(toRow, toCol)) return;
    const target = board[toRow][toCol];
    if (target && target.color === color && target.type !== "k") targets.push({ row: toRow, col: toCol });
  };
  if (piece.type === "n") {
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) addFriendly(row + dr, col + dc);
  }
  if (piece.type === "k") {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) addFriendly(row + dr, col + dc);
  }
  if (["b", "r", "q"].includes(piece.type)) {
    const directions = [];
    if (["r", "q"].includes(piece.type)) directions.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    if (["b", "q"].includes(piece.type)) directions.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    for (const [dr, dc] of directions) {
      let r = row + dr;
      let c = col + dc;
      while (inside(r, c)) {
        const target = board[r][c];
        if (target) {
          if (target.color === color && target.type !== "k") {
            targets.push({ row: r, col: c });
            r += dr;
            c += dc;
            continue;
          }
          break;
        }
        r += dr;
        c += dc;
      }
    }
  }
  return targets;
}

export function speculativePremoveMovesFor(state, row, col) {
  const piece = state.board[row]?.[col];
  if (!piece) return [];
  const permissiveBoard = state.board.map((rowArr, r) => rowArr.map((cell, c) =>
    (cell && cell.color === piece.color && cell.type !== "k" && !(r === row && c === col)) ? null : cell
  ));
  const moves = pseudoMoves({ ...state, board: permissiveBoard }, row, col);
  if (piece.type === "p") {
    const direction = piece.color === "w" ? -1 : 1;
    const promotionRow = piece.color === "w" ? 0 : 7;
    for (const dc of [-1, 1]) {
      const to = { row: row + direction, col: col + dc };
      if (!inside(to.row, to.col)) continue;
      const target = state.board[to.row][to.col];
      if (target) {
        if (target.color === piece.color && target.type !== "k") {
          if (to.row === promotionRow) {
            for (const promotion of ["q", "r", "b", "n"]) moves.push({ from: { row, col }, to, promotion, speculative: true });
          } else {
            moves.push({ from: { row, col }, to, speculative: true });
          }
        }
        continue;
      }
      if (to.row === promotionRow) {
        for (const promotion of ["q", "r", "b", "n"]) moves.push({ from: { row, col }, to, promotion, anticipatedCapture: true });
      } else {
        moves.push({ from: { row, col }, to, anticipatedCapture: true });
      }
    }
  }
  const seen = new Set();
  return moves.filter(move => {
    const key = `${move.to.row},${move.to.col},${move.promotion || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function allLegalMoves(state, color = state.turn) {
  const result = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      if (state.board[row][col]?.color === color) result.push(...legalMovesFor(state, row, col));
    }
  }
  return result;
}

export function materialEvaluation(board) {
  let score = 0;
  for (const row of board) for (const piece of row) if (piece) score += values[piece.type] * (piece.color === "w" ? 1 : -1);
  return Math.round(score * 10) / 10;
}

function isInsufficient(board) {
  const pieces = board.flat().filter(Boolean);
  const nonKings = pieces.filter(p => p.type !== "k");
  if (nonKings.length === 0) return true;
  if (nonKings.length === 1 && ["b", "n"].includes(nonKings[0].type)) return true;
  if (!nonKings.every(piece => piece.type === "b")) return false;
  const squareColors = [];
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    if (board[row][col]?.type === "b") squareColors.push((row + col) % 2);
  }
  return squareColors.every(color => color === squareColors[0]);
}

export function positionKey(state) {
  const pieces = state.board.map(row => row.map(piece => piece ? `${piece.color}${piece.type}` : "--").join("")).join("/");
  const rights = `${state.castling.w.k ? "K" : ""}${state.castling.w.q ? "Q" : ""}${state.castling.b.k ? "k" : ""}${state.castling.b.q ? "q" : ""}` || "-";
  const enPassant = state.enPassant ? toAlgebraic(state.enPassant.row, state.enPassant.col) : "-";
  return `${pieces} ${state.turn} ${rights} ${enPassant}`;
}

function notationFor(state, move, movedPiece, captured) {
  if (move.castle === "k") return "O-O";
  if (move.castle === "q") return "O-O-O";
  const pieceName = movedPiece.type === "p" ? "" : movedPiece.type.toUpperCase();
  const pawnFile = movedPiece.type === "p" && captured ? files[move.from.col] : "";
  const takes = captured ? "x" : "";
  const destination = toAlgebraic(move.to.row, move.to.col);
  const promotion = move.promotion ? `=${move.promotion.toUpperCase()}` : "";
  return `${pieceName}${pawnFile}${takes}${destination}${promotion}`;
}

function updateCastling(state, movedPiece, move, captured) {
  const color = movedPiece.color;
  if (movedPiece.type === "k") state.castling[color] = { k: false, q: false };
  if (movedPiece.type === "r") {
    const home = color === "w" ? 7 : 0;
    if (move.from.row === home && move.from.col === 0) state.castling[color].q = false;
    if (move.from.row === home && move.from.col === 7) state.castling[color].k = false;
  }
  if (captured?.type === "r") {
    const captureColor = captured.color;
    const home = captureColor === "w" ? 7 : 0;
    if (move.to.row === home && move.to.col === 0) state.castling[captureColor].q = false;
    if (move.to.row === home && move.to.col === 7) state.castling[captureColor].k = false;
  }
}

export function playMove(state, move) {
  if (state.status !== "active") return null;
  const candidates = legalMovesFor(state, move.from.row, move.from.col).filter(candidate =>
    candidate.to.row === move.to.row && candidate.to.col === move.to.col
  );
  const isPromotion = candidates.some(candidate => candidate.promotion);
  if (isPromotion && !["q", "r", "b", "n"].includes(move.promotion)) return null;
  const legal = candidates.find(candidate => !isPromotion || candidate.promotion === move.promotion);
  if (!legal) return null;

  const evaluationBefore = materialEvaluation(state.board);
  const movedPiece = { ...state.board[legal.from.row][legal.from.col] };
  const captured = legal.enPassant
    ? state.board[legal.from.row][legal.to.col]
    : state.board[legal.to.row][legal.to.col];
  let notation = notationFor(state, legal, movedPiece, captured);
  state.board = boardAfterMove(state.board, legal);
  updateCastling(state, movedPiece, legal, captured);
  state.enPassant = legal.doublePawn ? { row: (legal.from.row + legal.to.row) / 2, col: legal.from.col } : null;
  state.halfmove = movedPiece.type === "p" || captured ? 0 : state.halfmove + 1;
  if (state.turn === "b") state.fullmove += 1;
  state.turn = enemy(state.turn);
  state.lastMove = { from: legal.from, to: legal.to };
  state.positionKeys ||= [];
  state.positionKeys.push(positionKey(state));

  const replies = allLegalMoves(state, state.turn);
  const checked = isInCheck(state.board, state.turn);
  if (replies.length === 0) {
    if (checked) {
      state.status = "checkmate";
      state.winner = enemy(state.turn);
      notation += "#";
    } else {
      state.status = "stalemate";
    }
  } else if (state.halfmove >= 100 || isInsufficient(state.board)
    || state.positionKeys.filter(key => key === state.positionKeys.at(-1)).length >= 3) {
    state.status = "draw";
  } else if (checked) notation += "+";

  const evaluationAfter = materialEvaluation(state.board);
  const classification = classifyMove({
    captured,
    evaluationBefore,
    evaluationAfter,
    color: movedPiece.color,
    notation,
    status: state.status,
    winner: state.winner,
    castle: legal.castle,
    index: state.history.length
  });
  const record = {
    ...legal,
    color: movedPiece.color,
    piece: movedPiece.type,
    capture: captured ? { ...captured } : null,
    notation,
    classification,
    evaluation: evaluationAfter
  };
  state.history.push(record);
  state.snapshots.push(cloneBoard(state.board));
  state.evaluations.push(record.evaluation);
  return record;
}

function classifyMove({ captured, evaluationBefore, evaluationAfter, color, notation, status, winner, castle, index }) {
  if (status === "checkmate" && winner === color) return "Best Move";
  const moverSwing = (evaluationAfter - evaluationBefore) * (color === "w" ? 1 : -1);
  if (moverSwing <= -4) return "Blunder";
  if (moverSwing <= -2) return "Mistake";
  if (moverSwing <= -0.75) return "Inaccuracy";
  if (captured?.type === "q") return "Excellent Move";
  if (notation.endsWith("+")) return "Excellent Move";
  if (castle) return "Best Move";
  if (captured && ["r", "n", "b"].includes(captured.type)) return "Excellent Move";
  if (captured) return "Good Move";
  if (index === 0 || index === 2) return "Best Move";
  return "Good Move";
}

export function playCoordinateMove(state, from, to, promotion = null) {
  return playMove(state, { from: fromAlgebraic(from), to: fromAlgebraic(to), promotion });
}

export function resignGame(state, color) {
  if (state.status !== "active") return;
  state.status = "resigned";
  state.winner = enemy(color);
}

export function timeoutGame(state, color) {
  if (state.status !== "active") return;
  state.status = "timeout";
  state.winner = enemy(color);
}

export function capturedPieces(history) {
  return {
    w: history.filter(move => move.capture?.color === "b").map(move => move.capture),
    b: history.filter(move => move.capture?.color === "w").map(move => move.capture)
  };
}
