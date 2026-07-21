import assert from "node:assert/strict";
import test from "node:test";
import {
  createGame,
  fromAlgebraic,
  legalMovesFor,
  playCoordinateMove,
  playMove,
  premoveMovesFor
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
