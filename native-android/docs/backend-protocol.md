# Existing Backend Protocol

This is an implementation guide for future native repositories, not a new protocol specification. It records behavior verified in the existing server at base commit `c653d44`. Server code and server tests remain authoritative. Do not add native-only routes or event names without a coordinated backend change.

## Authentication

The native client must send `Origin: https://app.boardcalls.com` and, after login, `X-BoardCalls-Token: <session token>`. The server checks the `bc_session` cookie first and then this header. It does not accept `Authorization: Bearer`, a token query parameter, or a WebSocket subprotocol token.

| Method and path | Notes |
| --- | --- |
| `POST /api/auth/signup` | Body includes `email`, `password`, `gender`, and optional `language`. A recognized native origin receives `sessionToken` with `user`. |
| `POST /api/auth/login` | Body includes `email`, `password`, and optional `remember`. A recognized native origin receives `sessionToken` with `user`. |
| `GET /api/auth/session` | Returns `{authenticated,user,config}`. An unauthenticated result is still HTTP 200. |
| `POST /api/auth/logout` | Invalidates the current session and returns `{success:true}`. |
| `POST /api/auth/oauth/google` | Accepts a Google ID token as `credential`; this is the implemented token-login route. |
| `POST /api/auth/password-reset/request` | Starts reset without revealing whether the account exists. |
| `POST /api/auth/password-reset/verify` | Verifies the email/code and returns completion proof. |
| `POST /api/auth/password-reset/complete` | Completes reset with proof and the new password. |

There is currently no implemented `/api/auth/native/exchange` or native OAuth callback contract. Native OAuth must not be built against the aspirational flow in the legacy `ANDROID.md` until a backend route and tests exist.

## Matchmaking And Matches

All operations below require an active authenticated account.

| Method and path | Notes |
| --- | --- |
| `POST /api/matchmaking/join` | `{minutes,mode}` where minutes is 1 through 60 and mode is `chat` or `call`; returns `waiting` or `matched`. |
| `GET /api/matchmaking/status` | Returns `idle`, `waiting`, or `matched` and refreshes a waiting entry. |
| `DELETE /api/matchmaking` | Cancels waiting and returns `idle`. |
| `GET /api/matches/{matchId}` | Returns the participant-authorized authoritative match snapshot. |
| `POST /api/matches/{matchId}/move` | Sends move data, `clientMoveId`, and preferably `expectedPositionRevision`. |
| `POST /api/matches/{matchId}/resign` | Resigns the current game. |
| `POST /api/matches/{matchId}/draw` | `{action}` is `offer`, `accept`, or `decline`. |
| `POST /api/matches/{matchId}/messages` | `{text}` from 1 through 180 characters. |
| `GET /api/rtc-config` | Available only to a participant in an active Call Mode match. |

Waiting entries expire after 30 seconds without join/status refresh. There is no bot fallback. Draw, resign, and chat commands are HTTP-only; resulting snapshots are broadcast over the match socket.

## Match WebSocket

Connect to `/api/realtime?matchId=<URL-encoded match UUID>` using the same native origin and token header as HTTP. The server keeps one match socket per user per match. A newer socket replaces the prior socket, which closes with code `4001` and reason `Replaced by a newer match connection.`

Accepted client event types are:

- `ping`
- `move`, with mandatory `requestId`, move coordinates, and preferably `expectedPositionRevision`
- `rematch-request`
- `rematch-response`
- `rematch-cancel`
- `call-ready`
- `call-state`
- `call-leave`
- `signal`

Server event types are:

- `ready`, containing the authoritative `match`, optional `rtcConfig`, and `serverNow`
- `pong`
- `match-snapshot`, containing `cause`, actor-only `requestId`, and `match`
- `error`, optionally containing `status`, `requestId`, and an authoritative `match`
- `peer-presence`
- `call-peer-ready`, `call-peer-state`, `call-peer-left`, and `call-ended`
- `signal`
- `rematch-request`, `rematch-accepted`, `rematch-declined`, `rematch-cancelled`, `rematch-expired`, and `rematch-error`

Inbound frames are limited to 64 KiB. Slow or flooding clients may be closed with `4008`; account restrictions use `4003`; server shutdown uses `1001`.

## Social WebSocket

Connect to `/api/social-realtime` with no query parameter. The client sends only `ping`. Server events are `social-ready`, `pong`, `online-count`, `presence`, and `social-update`. Feature work should preserve unknown nested social event types rather than treating them as a fatal parse error.

## Revisions And Retry

`revision` increments for all snapshot-affecting changes, including chat and draw metadata. `positionRevision` changes only when the board position or game status changes. A move should use `expectedPositionRevision`; `expectedRevision` is legacy fallback behavior.

Use a stable `clientMoveId` when retrying the same move. The server retains the last 100 IDs per user and returns the current snapshot for a duplicate instead of replaying it. A stale move fails with HTTP/WS status 409 and code `STALE_MATCH_REVISION`.

Clients must ignore snapshots whose `revision` is lower than the latest accepted snapshot. After reconnect, recover from the new `ready` event and/or `GET /api/matches/{matchId}` rather than assuming events were replayed. There is no event replay cursor. Call readiness and device state must be announced again on a new socket.

## Errors And Compatibility

Normal HTTP errors use:

```json
{
  "error": "Human-readable message",
  "code": "STABLE_CODE"
}
```

Responses may add fields such as `retryAfter`, suspension details, or an authoritative match. JSON decoders must tolerate unknown fields, but repository models should preserve details needed by the UI. Important codes include `AUTH_REQUIRED`, `ORIGIN_BLOCKED`, `RATE_LIMITED`, `MATCH_NOT_FOUND`, `MATCH_COMPLETE`, `STALE_MATCH_REVISION`, `NOT_YOUR_TURN`, `ILLEGAL_MOVE`, `INVALID_MESSAGE`, and `MESSAGE_BLOCKED`.

Match WebSocket operation failures normally use `type: "error"`; rematch failures use `type: "rematch-error"`. Upgrade rejection is plain-text HTTP rather than a WebSocket JSON event. No formal schema-version negotiation exists, so additions must remain backward-compatible.

## Known Limits

- Active matches, waiting queues, move idempotency IDs, and rematch requests are process-memory state; a backend process replacement cannot resume them.
- Native repository implementations do not yet parse these events or execute these routes.
- Google native OAuth exchange, push-notification registration, and engine-download protocols are not implemented backend contracts.
