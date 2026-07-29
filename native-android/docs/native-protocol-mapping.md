# Native Android Protocol Mapping

Evidence-based mapping of backend protocol to native Kotlin models. Verified against server code at base commit `c653d44`.

## Matchmaking HTTP

| Backend route | Native action | Model |
|---|---|---|
| `POST /api/matchmaking/join {minutes,mode}` | `MatchmakingRepository.join(minutes, mode)` | returns `MatchSnapshot` on match, `null` on waiting |
| `GET /api/matchmaking/status` | `MatchmakingRepository.checkStatus()` | refreshes wait time; returns `MatchSnapshot` or `null` |
| `DELETE /api/matchmaking` | `MatchmakingRepository.leave()` | cancels queue |

Error responses are mapped via `errorMessage()` helper extracting from `AppError` sealed subclasses.

## Game HTTP

| Backend route | Native action | Notes |
|---|---|---|
| `GET /api/matches/{matchId}` | `MatchSnapshot` fetch on connect/refresh | Not yet implemented in repository |
| `POST /api/matches/{matchId}/move` | `GameRepository.sendMove(...)` | Requires `clientMoveId`, `expectedPositionRevision` |
| `POST /api/matches/{matchId}/resign` | `GameRepository.resign()` | Returns updated `MatchSnapshot` |
| `POST /api/matches/{matchId}/draw` | `GameRepository.offerDraw()`, `acceptDraw()`, `declineDraw()` | Action in body `{action}` |

## Game WebSocket

| Client event | Native action | Payload |
|---|---|---|
| `ping` | `GameRepository.sendPing()` | `{type:"ping"}` |
| `move` | via socket | `{type:"move",requestId,from:{row,col},to:{row,col},expectedPositionRevision}` |
| `rematch-request` | `GameRepository.requestRematch()` | `{type:"rematch-request",requestId}` |
| `rematch-response` | `GameRepository.respondRematch(requestId, accept)` | `{type:"rematch-response",requestId,accept}` |
| `rematch-cancel` | `GameRepository.cancelRematch(requestId)` | `{type:"rematch-cancel",requestId}` |

| Server event | Native handling | Payload |
|---|---|---|
| `ready` | Sets connection state, extracts `MatchSnapshot` | `{type:"ready",match:{...},serverNow}` |
| `pong` | Logged, ignored | `{type:"pong"}` |
| `match-snapshot` | Updates `lastSnapshot` if revision > current | `{type:"match-snapshot",cause,requestId,match:{...}}` |
| `error` | Sets connection error state | `{type:"error",status?,requestId?,match?}` |
| `peer-presence` | Updates peer presence state | `{type:"peer-presence",online}` |
| `rematch-*` | Updates rematch state | Per event type |

## Model Mapping

### `GameState`
```kotlin
@Serializable
data class GameState(
    val board: List<List<Piece?>>,  // 8x8, null = empty
    val turn: String,               // "w" or "b"
    val clocks: Map<String, Long>,  // "w" -> ms, "b" -> ms
    val status: String,             // "active", "checkmate", "resigned", "timeout", "draw", "stalemate"
    val lastMove: Move?,
    val winner: String?,            // "w" or "b" when terminal
    val moveCount: Int,
    val positionRevision: Int
)
```

Backend board array is row-major with `"wK"` (white king), `"bP"` (black pawn), etc. Empty squares are `null`. Parsed by `parseBoard` algebraic helper.

### `MatchSnapshot`
```kotlin
@Serializable
data class MatchSnapshot(
    val id: String,                // UUID
    val revision: Int,
    val mode: String,              // "chat" or "call"
    val game: GameState?,
    val players: List<PlayerInfo>,
    @SerialName("timeControl") val timeControl: TimeControl,
    val chat: List<ChatMessage>,
    val drawOffer: String?,        // player ID who offered
    val rematch: RematchState?,
    val createdAt: String?         // ISO-8601
)
```

### Algebraic Helpers (verified)
| Helper | Input/Output | Test coverage |
|---|---|---|
| `parseSquare("e4")` | `Pair(4, 3)` | 4 cases |
| `formatSquare(4, 3)` | `"e4"` | 4 cases |
| `parseBoard([...])` | `List<List<Piece?>>` | 6 cases |
| `getSquareColor(0,0)` | `"dark"` | 4 cases |
| `movesEqual(a,b)` | Boolean | 2 cases |
| `combineError`, `combineErrors` | `Result<T>` | 4 cases |
| `toPiece("wK")` | `Piece(Color.WHITE, PieceType.KING)` | 2+2 cases |

## Error Codes

| Code string | Tested handling |
|---|---|
| `"AUTH_REQUIRED"` | Auth error |
| `"ORIGIN_BLOCKED"` | Auth error |
| `"RATE_LIMITED"` | Rate-limit error |
| `"MATCH_NOT_FOUND"` | Match error |
| `"MATCH_COMPLETE"` | Match complete |
| `"STALE_MATCH_REVISION"` | Stale revision |
| `"NOT_YOUR_TURN"` | Not your turn |
| `"ILLEGAL_MOVE"` | Illegal move |
| `"INVALID_MESSAGE"` | Invalid message |
| `"MESSAGE_BLOCKED"` | Message blocked |

## Test Coverage Summary

| Module | Tests | Coverage scope |
|---|---|---|
| `:core:models` | 56 | Serialization, deserialization, algebraic helpers, error codes, edge cases |
| `:feature:matchmaking` | 23 | Queue join/leave/status, error handling (13 repo + 10 VM) |
| `:feature:game` | 50 | Moves, resign, draw, rematch, clocks, reconnection, state management (15 repo + 35 VM) |
