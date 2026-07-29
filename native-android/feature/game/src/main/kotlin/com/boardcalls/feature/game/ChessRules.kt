package com.boardcalls.feature.game

import com.boardcalls.core.models.GameState
import com.boardcalls.core.models.Piece

data class ChessMove(
    val fromRow: Int,
    val fromCol: Int,
    val toRow: Int,
    val toCol: Int,
    val promotion: String? = null,
    val enPassant: Boolean = false,
    val castle: String? = null,
)

@Suppress("CyclomaticComplexMethod", "ComplexCondition", "TooManyFunctions")
object ChessRules {
    fun legalMovesFor(game: GameState, row: Int, col: Int): List<ChessMove> {
        val piece = game.board.getPiece(row, col) ?: return emptyList()
        return pseudoMovesFor(game, row, col).filter { move ->
            !isInCheck(boardAfterMove(game.board, move), piece.color)
        }
    }

    fun premoveMovesFor(game: GameState, row: Int, col: Int): List<ChessMove> {
        val piece = game.board.getPiece(row, col) ?: return emptyList()
        val permissiveBoard = game.board.mapIndexed { r, rowArr ->
            rowArr.mapIndexed { c, cell ->
                if (cell != null && cell.color == piece.color && cell.type != "k" && !(r == row && c == col)) null else cell
            }
        }
        val moves = pseudoMovesFor(game.copy(board = permissiveBoard), row, col).toMutableList()
        if (piece.type == "p") {
            val direction = if (piece.color == "w") -1 else 1
            val promotionRow = if (piece.color == "w") 0 else 7
            for (dc in listOf(-1, 1)) {
                val toRow = row + direction
                val toCol = col + dc
                if (!inside(toRow, toCol)) continue
                val target = game.board.getPiece(toRow, toCol)
                if (target != null) {
                    if (target.color == piece.color && target.type != "k") {
                        if (toRow == promotionRow) {
                            for (promotion in listOf("q", "r", "b", "n")) moves += ChessMove(row, col, toRow, toCol, promotion = promotion)
                        } else {
                            moves += ChessMove(row, col, toRow, toCol)
                        }
                    }
                    continue
                }
                if (toRow == promotionRow) {
                    for (promotion in listOf("q", "r", "b", "n")) {
                        moves += ChessMove(row, col, toRow, toCol, promotion = promotion)
                    }
                } else {
                    moves += ChessMove(row, col, toRow, toCol)
                }
            }
        }
        return moves.distinctBy { listOf(it.toRow, it.toCol, it.promotion ?: "") }
    }

    fun matchingLegalMove(game: GameState, premove: QueuedPremove): ChessMove? =
        legalMovesFor(game, premove.from.first, premove.from.second).find { move ->
            move.toRow == premove.to.first && move.toCol == premove.to.second && move.promotion == premove.promotion
        }

    fun projectPremove(game: GameState, premove: QueuedPremove, playerColor: String): GameState? {
        val move = premoveMovesFor(game.copy(turn = playerColor, status = "active", winner = null), premove.from.first, premove.from.second)
            .find { it.toRow == premove.to.first && it.toCol == premove.to.second && it.promotion == premove.promotion }
            ?: return null
        return game.copy(
            board = boardAfterMove(game.board, move),
            turn = playerColor,
            status = "active",
            winner = null,
        )
    }

    fun projectedGame(game: GameState, queue: List<QueuedPremove>, playerColor: String): GameState {
        var projected = game.copy(turn = playerColor, status = "active", winner = null)
        for (queued in queue) projected = projectPremove(projected, queued, playerColor) ?: break
        return projected.copy(turn = playerColor, status = "active", winner = null)
    }

    private fun pseudoMovesFor(game: GameState, row: Int, col: Int): List<ChessMove> {
        val board = game.board
        val piece = board.getPiece(row, col) ?: return emptyList()
        val moves = mutableListOf<ChessMove>()
        fun addTarget(toRow: Int, toCol: Int): Boolean {
            if (!inside(toRow, toCol)) return false
            val target = board.getPiece(toRow, toCol)
            if (target == null) {
                moves += ChessMove(row, col, toRow, toCol)
                return true
            }
            if (target.color != piece.color && target.type != "k") moves += ChessMove(row, col, toRow, toCol)
            return false
        }
        fun addPawnMove(toRow: Int, toCol: Int, enPassant: Boolean = false) {
            val promotionRow = if (piece.color == "w") 0 else 7
            if (toRow == promotionRow) {
                for (promotion in listOf("q", "r", "b", "n")) {
                    moves += ChessMove(row, col, toRow, toCol, promotion = promotion, enPassant = enPassant)
                }
            } else {
                moves += ChessMove(row, col, toRow, toCol, enPassant = enPassant)
            }
        }

        when (piece.type) {
            "p" -> {
                val direction = if (piece.color == "w") -1 else 1
                val startRow = if (piece.color == "w") 6 else 1
                val one = row + direction
                if (inside(one, col) && board.getPiece(one, col) == null) {
                    addPawnMove(one, col)
                    val two = row + direction * 2
                    if (row == startRow && board.getPiece(two, col) == null) moves += ChessMove(row, col, two, col)
                }
                for (dc in listOf(-1, 1)) {
                    val targetRow = row + direction
                    val targetCol = col + dc
                    if (!inside(targetRow, targetCol)) continue
                    val target = board.getPiece(targetRow, targetCol)
                    val enPassant = game.enPassant
                    if (target != null && target.color != piece.color && target.type != "k") addPawnMove(targetRow, targetCol)
                    else if (enPassant?.row == targetRow && enPassant.col == targetCol) addPawnMove(targetRow, targetCol, enPassant = true)
                }
            }
            "n" -> for ((dr, dc) in knightOffsets) addTarget(row + dr, col + dc)
            "b", "r", "q" -> {
                val directions = buildList {
                    if (piece.type == "b" || piece.type == "q") addAll(diagonalDirections)
                    if (piece.type == "r" || piece.type == "q") addAll(straightDirections)
                }
                for ((dr, dc) in directions) {
                    var r = row + dr
                    var c = col + dc
                    while (inside(r, c)) {
                        if (!addTarget(r, c)) break
                        r += dr
                        c += dc
                    }
                }
            }
            "k" -> {
                for (dr in -1..1) for (dc in -1..1) if (dr != 0 || dc != 0) addTarget(row + dr, col + dc)
                val homeRow = if (piece.color == "w") 7 else 0
                val rights = game.castling[piece.color]
                if (row == homeRow && col == 4 && rights != null && !isInCheck(board, piece.color)) {
                    if (rights.k && board.getPiece(homeRow, 5) == null && board.getPiece(homeRow, 6) == null &&
                        board.getPiece(homeRow, 7)?.let { it.type == "r" && it.color == piece.color } == true &&
                        !squareAttacked(board, homeRow, 5, enemy(piece.color)) && !squareAttacked(board, homeRow, 6, enemy(piece.color))
                    ) moves += ChessMove(row, col, homeRow, 6, castle = "k")
                    if (rights.q && board.getPiece(homeRow, 1) == null && board.getPiece(homeRow, 2) == null && board.getPiece(homeRow, 3) == null &&
                        board.getPiece(homeRow, 0)?.let { it.type == "r" && it.color == piece.color } == true &&
                        !squareAttacked(board, homeRow, 3, enemy(piece.color)) && !squareAttacked(board, homeRow, 2, enemy(piece.color))
                    ) moves += ChessMove(row, col, homeRow, 2, castle = "q")
                }
            }
        }
        return moves
    }

    private fun boardAfterMove(board: List<List<Piece?>>, move: ChessMove): List<List<Piece?>> {
        val next = board.map { it.toMutableList() }.toMutableList()
        val piece = next[move.fromRow][move.fromCol]
        next[move.fromRow][move.fromCol] = null
        if (move.enPassant) next[move.fromRow][move.toCol] = null
        if (move.castle == "k") {
            next[move.toRow][5] = next[move.toRow][7]
            next[move.toRow][7] = null
        }
        if (move.castle == "q") {
            next[move.toRow][3] = next[move.toRow][0]
            next[move.toRow][0] = null
        }
        next[move.toRow][move.toCol] = move.promotion?.let { promotion -> piece?.copy(type = promotion) } ?: piece
        return next
    }

    private fun isInCheck(board: List<List<Piece?>>, color: String): Boolean {
        for (row in 0 until 8) for (col in 0 until 8) {
            val piece = board.getPiece(row, col)
            if (piece?.type == "k" && piece.color == color) return squareAttacked(board, row, col, enemy(color))
        }
        return false
    }

    private fun squareAttacked(board: List<List<Piece?>>, row: Int, col: Int, byColor: String): Boolean {
        val pawnSourceRow = row + if (byColor == "w") 1 else -1
        for (dc in listOf(-1, 1)) if (board.getPiece(pawnSourceRow, col + dc)?.let { it.color == byColor && it.type == "p" } == true) return true
        for ((dr, dc) in knightOffsets) if (board.getPiece(row + dr, col + dc)?.let { it.color == byColor && it.type == "n" } == true) return true
        for (dr in -1..1) for (dc in -1..1) {
            if ((dr != 0 || dc != 0) && board.getPiece(row + dr, col + dc)?.let { it.color == byColor && it.type == "k" } == true) return true
        }
        for ((dr, dc, types) in attackRays) {
            var r = row + dr
            var c = col + dc
            while (inside(r, c)) {
                val piece = board.getPiece(r, c)
                if (piece != null) {
                    if (piece.color == byColor && types.contains(piece.type)) return true
                    break
                }
                r += dr
                c += dc
            }
        }
        return false
    }

    private fun List<List<Piece?>>.getPiece(row: Int, col: Int): Piece? = getOrNull(row)?.getOrNull(col)
    private fun inside(row: Int, col: Int): Boolean = row in 0..7 && col in 0..7
    private fun enemy(color: String): String = if (color == "w") "b" else "w"

    private val knightOffsets = listOf(-2 to -1, -2 to 1, -1 to -2, -1 to 2, 1 to -2, 1 to 2, 2 to -1, 2 to 1)
    private val diagonalDirections = listOf(-1 to -1, -1 to 1, 1 to -1, 1 to 1)
    private val straightDirections = listOf(-1 to 0, 1 to 0, 0 to -1, 0 to 1)
    private val attackRays = listOf(
        Triple(-1, 0, "rq"), Triple(1, 0, "rq"), Triple(0, -1, "rq"), Triple(0, 1, "rq"),
        Triple(-1, -1, "bq"), Triple(-1, 1, "bq"), Triple(1, -1, "bq"), Triple(1, 1, "bq"),
    )
}
