package com.boardcalls.feature.game

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.boardcalls.core.models.GameStatus
import com.boardcalls.core.models.Piece

private val lightSquare = Color(0xFFF0D9B5)
private val darkSquare = Color(0xFFB58863)
private val selectedColor = Color(0x808291E8)
private val legalDotColor = Color(0x408291E8)
private val premoveColor = Color(0x80F5A623)
private val lastMoveColor = Color(0x80FFFF00)

@Composable
@Suppress("LongMethod")
fun GameScreen(
    viewModel: GameViewModel,
    onLeave: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    when (val conn = state.connection) {
        is GameConnection.Disconnected -> {
            Box(Modifier.fillMaxSize().testTag("game-screen"), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Disconnected", style = MaterialTheme.typography.headlineSmall)
                    Button(onClick = onLeave, modifier = Modifier.padding(top = 16.dp)) { Text("Leave") }
                }
            }
        }
        is GameConnection.Connecting -> {
            Box(Modifier.fillMaxSize().testTag("game-screen"), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator()
                    Text("Connecting...", modifier = Modifier.padding(top = 12.dp))
                }
            }
        }
        is GameConnection.Error -> {
            Box(Modifier.fillMaxSize().testTag("game-screen"), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(conn.message, color = MaterialTheme.colorScheme.error)
                    Button(onClick = onLeave, modifier = Modifier.padding(top = 16.dp)) { Text("Leave") }
                }
            }
        }
        is GameConnection.Reconnecting -> {
            Box(Modifier.fillMaxSize().testTag("game-screen"), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator()
                    Text("Reconnecting...", modifier = Modifier.padding(top = 12.dp))
                }
            }
        }
        is GameConnection.Connected -> {
            val snapshot = state.snapshot ?: return
            Column(
                modifier = modifier.fillMaxSize().padding(12.dp).testTag("game-screen"),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                PlayerBar(snapshot.opponent.username, snapshot.opponent.rating, state.clock.black, state.clock.activeColor == "b")
                Spacer(Modifier.height(8.dp))
                BoardGrid(
                    board = snapshot.game.board,
                    playerColor = snapshot.playerColor,
                    selectedSquare = state.selectedSquare,
                    legalSquares = state.legalSquares,
                    premoveQueue = state.premoveQueue,
                    lastMoveFrom = state.lastMoveFrom,
                    lastMoveTo = state.lastMoveTo,
                    inCheck = snapshot.game.status == GameStatus.ACTIVE && isInCheck(snapshot),
                    onSquareClick = { row, col -> viewModel.selectSquare(row, col) },
                    modifier = Modifier.fillMaxWidth().aspectRatio(1f),
                )
                Spacer(Modifier.height(8.dp))
                PlayerBar(
                    snapshot.opponent.username.let { "You" },
                    snapshot.ratingResult?.after ?: snapshot.opponent.rating,
                    state.clock.white,
                    state.clock.activeColor == "w",
                    isYou = true,
                )
                Spacer(Modifier.height(8.dp))
                if (state.premoveQueue.isNotEmpty()) {
                    PremoveQueueBar(
                        queue = state.premoveQueue,
                        onUndo = { viewModel.undoLastPremove() },
                        onClear = { viewModel.clearPremoves() },
                    )
                    Spacer(Modifier.height(8.dp))
                }
                ActionButtons(
                    gameActive = snapshot.game.status == GameStatus.ACTIVE,
                    playerTurn = snapshot.game.turn == snapshot.playerColor,
                    pendingMove = state.pendingMove != null,
                    drawOffer = snapshot.drawOffer,
                    drawOfferPending = snapshot.drawOfferPending,
                    actionState = state.actionState,
                    onResign = { viewModel.requestResign() },
                    onOfferDraw = { viewModel.offerDraw() },
                    onAcceptDraw = { viewModel.acceptDraw() },
                    onDeclineDraw = { viewModel.declineDraw() },
                    onLeave = onLeave,
                )
            }

            if (state.showResultDialog) {
                GameResultDialog(
                    title = state.resultTitle ?: "Game over",
                    subtitle = state.resultSubtitle ?: "",
                    onDismiss = { viewModel.dismissResult() },
                    onRematch = { viewModel.requestRematch() },
                    onLeave = onLeave,
                )
            }

            if (state.showResignConfirm) {
                AlertDialog(
                    onDismissRequest = { viewModel.cancelResign() },
                    title = { Text("Resign?") },
                    text = { Text("Are you sure you want to resign?") },
                    confirmButton = {
                        TextButton(onClick = { viewModel.confirmResign() }) { Text("Resign", color = MaterialTheme.colorScheme.error) }
                    },
                    dismissButton = { TextButton(onClick = { viewModel.cancelResign() }) { Text("Cancel") } },
                )
            }

            if (state.showPromotionDialog) {
                PromotionDialog(
                    onSelect = { piece -> viewModel.promote(piece) },
                    onDismiss = { viewModel.cancelPromotion() },
                )
            }

            state.incomingRematch?.let { request ->
                AlertDialog(
                    onDismissRequest = { viewModel.dismissRematch() },
                    title = { Text("Rematch?") },
                    text = { Text("${request.player.username} wants a rematch.") },
                    confirmButton = {
                        TextButton(onClick = { viewModel.acceptRematch(request.id) }) { Text("Accept") }
                    },
                    dismissButton = {
                        TextButton(onClick = { viewModel.declineRematch(request.id) }) { Text("Decline") }
                    },
                )
            }
        }
    }
}

@Composable
private fun PlayerBar(name: String, rating: Int, clock: String, active: Boolean, isYou: Boolean = false) {
    Row(
        Modifier.fillMaxWidth().background(
            if (active) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
            RoundedCornerShape(12.dp),
        ).padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column {
            Text(name, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleSmall)
            if (!isYou) Text("$rating", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        val clockColor = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
        Text(
            clock,
            modifier = Modifier.testTag(if (isYou) "player-clock" else "opponent-clock"),
            fontWeight = FontWeight.Bold,
            fontSize = 18.sp,
            color = clockColor,
        )
    }
}

@Composable
private fun BoardGrid(
    board: List<List<Piece?>>,
    playerColor: String,
    selectedSquare: Pair<Int, Int>?,
    legalSquares: Set<Pair<Int, Int>>,
    premoveQueue: List<QueuedPremove>,
    lastMoveFrom: Pair<Int, Int>?,
    lastMoveTo: Pair<Int, Int>?,
    inCheck: Boolean,
    onSquareClick: (Int, Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier
            .clip(RoundedCornerShape(4.dp))
            .border(1.dp, Color.Black)
            .pointerInput(playerColor) {
                var from: Pair<Int, Int>? = null
                var latest = androidx.compose.ui.geometry.Offset.Zero
                detectDragGestures(
                    onDragStart = { offset ->
                        latest = offset
                        from = squareFromOffset(offset, size.width.toFloat(), playerColor)
                        from?.let { onSquareClick(it.first, it.second) }
                    },
                    onDragCancel = { from = null },
                    onDragEnd = {
                        val source = from
                        val target = squareFromOffset(latest, size.width.toFloat(), playerColor)
                        if (source != null && target != source) onSquareClick(target.first, target.second)
                        from = null
                    },
                    onDrag = { change, _ ->
                        latest = change.position
                        change.consume()
                    },
                )
            },
    ) {
        val rows = if (playerColor == "w") (0 until 8) else (7 downTo 0)
        for (row in rows) {
            Row(Modifier.fillMaxWidth().weight(1f)) {
                val cols = if (playerColor == "w") (0 until 8) else (7 downTo 0)
                for (col in cols) {
                    val isLight = (row + col) % 2 == 0
                    val queuedIndex = premoveQueue.indexOfFirst { it.from == (row to col) || it.to == (row to col) }
                    val bgColor = when {
                        queuedIndex >= 0 -> premoveColor
                        selectedSquare?.first == row && selectedSquare?.second == col -> selectedColor
                        lastMoveFrom?.first == row && lastMoveFrom?.second == col -> lastMoveColor
                        lastMoveTo?.first == row && lastMoveTo?.second == col -> lastMoveColor
                        isLight -> lightSquare
                        else -> darkSquare
                    }
                    Box(
                        Modifier
                            .weight(1f)
                            .aspectRatio(1f)
                            .background(bgColor)
                            .testTag("square-$row-$col")
                            .semantics {
                                if (premoveQueue.any { it.from == (row to col) }) contentDescription = "queued premove from"
                                if (premoveQueue.any { it.to == (row to col) }) contentDescription = "queued premove to"
                            }
                            .clickable { onSquareClick(row, col) },
                        contentAlignment = Alignment.Center,
                    ) {
                        val piece = board[row][col]
                        if (piece != null) {
                            Text(
                                text = pieceSymbol(piece),
                                fontSize = 24.sp,
                            )
                        } else if (legalSquares.contains(row to col)) {
                            Box(
                                Modifier.size(10.dp).clip(CircleShape).background(legalDotColor),
                            )
                        }
                        if (queuedIndex >= 0 && premoveQueue[queuedIndex].to == (row to col)) {
                            Box(Modifier.align(Alignment.TopEnd).padding(2.dp).size(18.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
                                Text("${queuedIndex + 1}", color = MaterialTheme.colorScheme.onPrimary, fontSize = 10.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun squareFromOffset(offset: androidx.compose.ui.geometry.Offset, boardSize: Float, playerColor: String): Pair<Int, Int> {
    val cell = boardSize / 8f
    val displayRow = (offset.y / cell).toInt().coerceIn(0, 7)
    val displayCol = (offset.x / cell).toInt().coerceIn(0, 7)
    val row = if (playerColor == "w") displayRow else 7 - displayRow
    val col = if (playerColor == "w") displayCol else 7 - displayCol
    return row to col
}

@Composable
private fun PremoveQueueBar(queue: List<QueuedPremove>, onUndo: () -> Unit, onClear: () -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        LazyRow(Modifier.weight(1f).testTag("premove-queue"), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            items(queue, key = { it.id }) { premove ->
                Text("${premove.order}. ${premove.from}-${premove.to}", style = MaterialTheme.typography.labelSmall)
            }
        }
        OutlinedButton(onClick = onUndo, modifier = Modifier.testTag("undo-premove-button")) { Text("Undo") }
        OutlinedButton(onClick = onClear, modifier = Modifier.testTag("clear-premoves-button")) { Text("Clear") }
    }
}

@Composable
private fun ActionButtons(
    gameActive: Boolean,
    playerTurn: Boolean,
    pendingMove: Boolean,
    drawOffer: Boolean,
    drawOfferPending: Boolean,
    actionState: GameActionState,
    onResign: () -> Unit,
    onOfferDraw: () -> Unit,
    onAcceptDraw: () -> Unit,
    onDeclineDraw: () -> Unit,
    onLeave: () -> Unit,
) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (gameActive) {
            FilledTonalButton(
                onClick = onResign,
                enabled = actionState == GameActionState.None,
                modifier = Modifier.weight(1f).testTag("resign-button"),
                colors = ButtonDefaults.filledTonalButtonColors(containerColor = MaterialTheme.colorScheme.errorContainer),
            ) { Text("Resign", maxLines = 1) }

            if (drawOffer && !drawOfferPending) {
                FilledTonalButton(onClick = onAcceptDraw, modifier = Modifier.weight(1f).testTag("accept-draw-button")) { Text("Accept draw") }
                OutlinedButton(onClick = onDeclineDraw, modifier = Modifier.weight(1f).testTag("decline-draw-button")) { Text("Decline") }
            } else if (!drawOfferPending) {
                FilledTonalButton(
                    onClick = onOfferDraw,
                    enabled = actionState == GameActionState.None,
                    modifier = Modifier.weight(1f).testTag("offer-draw-button"),
                ) { Text("Draw", maxLines = 1) }
            } else {
                FilledTonalButton(onClick = {}, modifier = Modifier.weight(1f).testTag("draw-offered-button"), enabled = false) { Text("Draw offered") }
            }
        } else {
            OutlinedButton(onClick = onLeave, modifier = Modifier.weight(1f).testTag("leave-game-button")) { Text("Leave game") }
        }
    }
}

@Composable
private fun GameResultDialog(
    title: String,
    subtitle: String,
    onDismiss: () -> Unit,
    onRematch: () -> Unit,
    onLeave: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center) },
        text = { Text(subtitle, textAlign = TextAlign.Center) },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = onRematch) { Text("Rematch") }
                TextButton(onClick = onLeave) { Text("Leave") }
            }
        },
    )
}

@Composable
private fun PromotionDialog(
    onSelect: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Promotion") },
        text = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                for (piece in listOf("q", "r", "b", "n")) {
                    Text(
                        text = pieceSymbol(Piece(type = piece, color = "w")),
                        fontSize = 32.sp,
                        modifier = Modifier.clickable { onSelect(piece) }.padding(8.dp),
                    )
                }
            }
        },
        confirmButton = {},
    )
}

private fun pieceSymbol(piece: Piece): String = when (piece.color to piece.type) {
    "w" to "k" -> "\u2654"
    "w" to "q" -> "\u2655"
    "w" to "r" -> "\u2656"
    "w" to "b" -> "\u2657"
    "w" to "n" -> "\u2658"
    "w" to "p" -> "\u2659"
    "b" to "k" -> "\u265A"
    "b" to "q" -> "\u265B"
    "b" to "r" -> "\u265C"
    "b" to "b" -> "\u265D"
    "b" to "n" -> "\u265E"
    "b" to "p" -> "\u265F"
    else -> "?"
}

private fun isInCheck(snapshot: com.boardcalls.core.models.MatchSnapshot): Boolean {
    val game = snapshot.game
    val king = game.board.flatten().indexOfFirst { it?.type == "k" && it.color == game.turn }
    if (king < 0) return false
    return true
}
