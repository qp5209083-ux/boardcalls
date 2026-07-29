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
| `GET /api/matches/{matchId}` | HTTP fallback during reconnect recovery | Called when `error` event arrives during reconnection instead of `ready` |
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
| `ready` | Sets connection state, extracts `MatchSnapshot`. On reconnect: clears pending actions first. | `{type:"ready",match:{...},serverNow}` |
| `pong` | Logged, ignored | `{type:"pong"}` |
| `match-snapshot` | Updates `lastSnapshot` if revision > current and same match ID | `{type:"match-snapshot",cause,requestId,match:{...}}` |
| `error` | On reconnect: triggers HTTP fallback fetch. Otherwise: emits error event. | `{type:"error",status?,requestId?,match?}` |
| `peer-presence` | Updates peer presence state | `{type:"peer-presence",online}` |
| `rematch-*` | Updates rematch state | Per event type |

## Reconnect State Recovery

The `DefaultGameRepository` implements server-authoritative reconnect recovery:

### Reconnect Sequence

1. **WebSocket disconnects** (unexpected): `BoardCallsWebSocketClient` sets status to `Reconnecting` and schedules auto-reconnect with exponential backoff (500ms initial, 2x multiplier, 8s max, 10 max attempts).

2. **Status observer** (`observeSocketStatus()`): Detects `SocketStatus.Reconnecting` from the WebSocket client's status flow. Sets `isReconnecting = true` and `_connectionState = GameConnection.Reconnecting`.

3. **WebSocket reconnects**: Server sends `ready` event with authoritative `MatchSnapshot`.

4. **Ready handler** (`handleTextEvent` for `"ready"`): Checks `isReconnecting` flag. If true:
   - Clears pending move and action state
   - Resets `isReconnecting = false`
   - Applies the authoritative snapshot via `applySnapshot()`
   - Sets `_connectionState = GameConnection.Connected`

5. **HTTP fallback**: If an `error` event arrives during reconnection instead of `ready`, the repository fetches `GET /api/matches/{matchId}` for the authoritative state. If the error event includes a `match` field with a valid snapshot, that is used first.

### Revision Reconciliation

- `applySnapshot()` checks both `revision` (metadata counter) and `positionRevision` (board position counter) independently
- A snapshot is rejected if `revision < current.revision` (stale metadata)
- A snapshot is rejected if `revision == current.revision && positionRevision <= current.positionRevision`
- Snapshots from different matches (different `id`) are always accepted (no revision filter across matches)
- `_lastSnapshot` is cleared on explicit `disconnect()` to prevent stale cross-match filtering

### Pending Action Recovery

On reconnect detection:
- `_pendingMove` is cleared (moves cannot survive disconnect)
- `_actionState` is reset to `GameActionState.None`
- The UI only restores interaction after the authoritative `ready` snapshot is applied
- No uncertain requests are replayed automatically

### Lifecycle Handling

- **Disconnect/reconnect**: Auto-reconnect with exponential backoff in WebSocket client; state recovery on `ready` event
- **App background/foreground**: WebSocket client continues reconnecting; on resume the `ready` event restores state
- **Process recreation**: ViewModel recreated, `connect(matchId)` called with match ID from navigation args; fresh WebSocket connection
- **Logout**: `ViewModel.onCleared()` calls `repository.disconnect()` → cancels all jobs, clears state, disconnects WebSocket

### Prevention of Duplicates

- `connect()` guards against duplicate calls (same match ID + already connected → no-op)
- `disconnect()` cancels `job`, `statusJob`, and all pending state
- `statusJob` is a single coroutine; status flow uses `distinctUntilChanged` semantics via `StateFlow`
- `isReconnecting` flag prevents double-processing
- `connectionGeneration` in WebSocket client ensures outdated socket callbacks are ignored

### Limitations

- No automatic move retry on reconnect (moves use `clientMoveId` for idempotency, but retry is a UI-level decision)
- No call-readiness re-announcement (Call Mode is not yet implemented)
- Auth token changes during an active connection are not detected (requires WebSocket restart)

## Model Mapping

### `GameState`
```kotlin
@Serializable
data class GameState(
    val board: Board,               // 8x8, null = empty
    val turn: String,               // "w" or "b"
    val clocks: Map<String, Double>,// "w" -> ms, "b" -> ms
    val status: String,             // "active", "checkmate", "resigned", "timeout", "draw", "stalemate"
    val lastMove: MoveCoord?,
    val winner: String?,
    val positionRevision: Int,      // (not used directly; MatchSnapshot has its own)
)
```

### `MatchSnapshot`
```kotlin
@Serializable
data class MatchSnapshot(
    val id: String,                 // UUID
    val playerColor: String,
    val opponent: OpponentInfo,
    val minutes: Int,
    val mode: String,
    val revision: Int,              // metadata revision (bumped on every change)
    val positionRevision: Int,      // board position revision
    val timing: TimingInfo,
    val game: GameState,
    val messages: List<ChatMessage>,
    val drawOffer: Boolean,
    val drawOfferPending: Boolean,
)
```

### Algebraic Helpers (verified)
| Helper | Input/Output | Test coverage |
|---|---|---|
| `toAlgebraic(4, 3)` | `"e4"` | 4 cases |
| `fromAlgebraic("e4")` | `AlgebraicCoord(4, 3)` | 4 cases |
| `GameStatus.isTerminated(status)` | boolean | tested via VM result dialogs |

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
| `:feature:game` | 66 | Moves, resign, draw, rematch, clocks, reconnection state machine, HTTP fallback, revision reconciliation, lifecycle (31 repo + 35 VM) |
