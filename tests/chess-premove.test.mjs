import assert from "node:assert/strict";
import test from "node:test";
import {
  createGame,
  fromAlgebraic,
  legalMovesFor,
  playCoordinateMove,
  playMove,
  premoveMovesFor,
  speculativePremoveMovesFor
} from "../chess-engine.js";

function moveTo(moves, square, promotion = null) {
  const to = fromAlgebraic(square);
  return moves.find(move => move.to.row === to.row && move.to.col === to.col && (move.promotion || null) === promotion);
}

test("a legal premove is revalidated and executes after the opponent move", () => {
  const game = createGame(5);
  game.turn = "b";
  const from = fromAlgebraic("g1");
  const queued = moveTo(premoveMovesFor(game, from.row, from.col), "f3");
  assert.ok(queued);
  assert.ok(playCoordinateMove(game, "d7", "d5"));
  const legal = moveTo(legalMovesFor(game, from.row, from.col), "f3");
  assert.ok(legal);
  assert.ok(playMove(game, legal));
  assert.equal(game.board[fromAlgebraic("f3").row][fromAlgebraic("f3").col]?.type, "n");
});

test("a premove that leaves the king in check is cancelled on revalidation", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][4] = { type: "k", color: "w" };
  game.board[6][4] = { type: "r", color: "w" };
  game.board[0][4] = { type: "r", color: "b" };
  game.board[0][0] = { type: "k", color: "b" };
  game.turn = "b";
  const queued = moveTo(premoveMovesFor(game, 6, 4), "f2");
  assert.ok(queued, "premove UI may queue the geometric rook move");
  game.turn = "w";
  assert.equal(moveTo(legalMovesFor(game, 6, 4), "f2"), undefined, "execution rejects the pinned move");
});

test("anticipated en passant and promotion premoves are represented and revalidated", () => {
  const game = createGame(5);
  assert.ok(playCoordinateMove(game, "e2", "e4"));
  assert.ok(playCoordinateMove(game, "a7", "a6"));
  assert.ok(playCoordinateMove(game, "e4", "e5"));
  const whitePawn = fromAlgebraic("e5");
  assert.ok(moveTo(premoveMovesFor(game, whitePawn.row, whitePawn.col), "d6"));
  assert.ok(playCoordinateMove(game, "d7", "d5"));
  const enPassant = moveTo(legalMovesFor(game, whitePawn.row, whitePawn.col), "d6");
  assert.ok(enPassant?.enPassant);
  assert.ok(playMove(game, enPassant));
  assert.equal(game.board[fromAlgebraic("d5").row][fromAlgebraic("d5").col], null);

  const promotionGame = createGame(5);
  promotionGame.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  promotionGame.board[7][4] = { type: "k", color: "w" };
  promotionGame.board[0][4] = { type: "k", color: "b" };
  promotionGame.board[1][0] = { type: "p", color: "w" };
  promotionGame.turn = "b";
  assert.ok(moveTo(premoveMovesFor(promotionGame, 1, 0), "a8", "q"));
  promotionGame.turn = "w";
  const promotion = moveTo(legalMovesFor(promotionGame, 1, 0), "a8", "q");
  assert.ok(playMove(promotionGame, promotion));
  assert.equal(promotionGame.board[0][0]?.type, "q");
});

test("later premoves are selected from the projected board after earlier queued moves", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[fromAlgebraic("h1").row][fromAlgebraic("h1").col] = { type: "k", color: "w" };
  game.board[fromAlgebraic("h8").row][fromAlgebraic("h8").col] = { type: "k", color: "b" };
  game.board[fromAlgebraic("a2").row][fromAlgebraic("a2").col] = { type: "q", color: "w" };
  game.board[fromAlgebraic("c2").row][fromAlgebraic("c2").col] = { type: "n", color: "w" };
  game.turn = "b";

  const blockedQueen = fromAlgebraic("a2");
  assert.equal(moveTo(premoveMovesFor(game, blockedQueen.row, blockedQueen.col), "h2"), undefined);

  const projected = structuredClone(game);
  projected.turn = "w";
  const knight = fromAlgebraic("c2");
  const firstPremove = moveTo(premoveMovesFor(projected, knight.row, knight.col), "b4");
  assert.ok(firstPremove);
  assert.ok(playMove(projected, firstPremove));
  projected.turn = "w";

  assert.ok(moveTo(premoveMovesFor(projected, blockedQueen.row, blockedQueen.col), "h2"), "the first premove opens the queen's projected path");
});

test("speculative king premove onto friendly-occupied square is accepted at queue time", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][4] = { type: "k", color: "w" };
  game.board[7][5] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.turn = "b";
  assert.ok(moveTo(speculativePremoveMovesFor(game, 7, 4), "f1"), "king can premove onto friendly knight square");
});

test("normal on-turn king move onto friendly square remains illegal", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][4] = { type: "k", color: "w" };
  game.board[7][5] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.turn = "w";
  assert.equal(moveTo(legalMovesFor(game, 7, 4), "f1"), undefined, "normal move to friendly square is illegal");
});

test("speculative king premove executes when knight is captured and move is legal", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][4] = { type: "k", color: "w" };
  game.board[7][5] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.turn = "b";
  assert.ok(moveTo(speculativePremoveMovesFor(game, 7, 4), "f1"), "queue accepts speculative move");
  game.board[7][5] = null;
  game.turn = "w";
  assert.ok(moveTo(legalMovesFor(game, 7, 4), "f1"), "execution valid after knight removed");
});

test("speculative king premove discarded when knight remains", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][4] = { type: "k", color: "w" };
  game.board[7][5] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.turn = "b";
  assert.ok(moveTo(speculativePremoveMovesFor(game, 7, 4), "f1"));
  game.turn = "w";
  assert.equal(moveTo(legalMovesFor(game, 7, 4), "f1"), undefined, "execution rejects when knight still present");
});

test("speculative king premove discarded when destination is attacked", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][4] = { type: "k", color: "w" };
  game.board[7][5] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.board[0][5] = { type: "q", color: "b" };
  game.turn = "b";
  assert.ok(moveTo(speculativePremoveMovesFor(game, 7, 4), "f1"), "queue accepts speculative move");
  game.board[7][5] = null;
  game.turn = "w";
  assert.equal(moveTo(legalMovesFor(game, 7, 4), "f1"), undefined, "execution rejects when f1 attacked by queen on h8");
});

test("speculative sliding premove through friendly piece accepted at queue time", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][0] = { type: "r", color: "w" };
  game.board[7][1] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.board[0][7] = { type: "k", color: "w" };
  game.turn = "b";
  assert.ok(moveTo(speculativePremoveMovesFor(game, 7, 0), "c1"), "rook can premove through friendly knight to c1");
});

test("speculative sliding premove discarded at execution if path remains blocked", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][0] = { type: "r", color: "w" };
  game.board[7][1] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.board[0][7] = { type: "k", color: "w" };
  game.turn = "w";
  assert.equal(moveTo(legalMovesFor(game, 7, 0), "c1"), undefined, "execution rejects when path blocked by knight");
});

test("speculative sliding premove executes when path becomes clear", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[7][0] = { type: "r", color: "w" };
  game.board[7][1] = { type: "n", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.board[0][7] = { type: "k", color: "w" };
  game.turn = "b";
  assert.ok(moveTo(speculativePremoveMovesFor(game, 7, 0), "c1"));
  game.board[7][1] = null;
  game.turn = "w";
  assert.ok(moveTo(legalMovesFor(game, 7, 0), "c1"), "execution valid when path cleared");
});

test("speculative pawn diagonal premove to currently empty square can be queued", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[6][4] = { type: "p", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.board[0][7] = { type: "k", color: "w" };
  game.turn = "b";
  assert.ok(moveTo(speculativePremoveMovesFor(game, 6, 4), "d3"), "pawn diagonal to empty square is speculative");
});

test("speculative pawn diagonal executes only if capturable enemy piece appears", () => {
  const game = createGame(5);
  game.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  game.board[6][4] = { type: "p", color: "w" };
  game.board[0][0] = { type: "k", color: "b" };
  game.board[0][7] = { type: "k", color: "w" };
  game.turn = "w";
  assert.equal(moveTo(legalMovesFor(game, 6, 4), "d3"), undefined, "execution rejects when empty target has no capturable piece");
  game.board[5][3] = { type: "n", color: "b" };
  assert.ok(moveTo(legalMovesFor(game, 6, 4), "d3"), "execution valid when enemy piece appears on d3");
});
