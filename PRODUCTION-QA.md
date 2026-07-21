# BoardCalls Production QA Audit

**Audit date:** July 19, 2026

This audit is intentionally limited to verified defects and regression checks. It does not redesign BoardCalls or change the desktop Call Mode layout.

## Verified defects fixed

### Mobile opponent video did not match the local video card

- **Broken:** When both cameras were enabled on a mobile viewport, the opponent was rendered as a full-width primary video while the local player was rendered as a small picture-in-picture tile.
- **Root cause:** `mobileCallStageHTML()` emitted separate `mobile-call-main` and `mobile-call-pip` variants, and the mobile stylesheet assigned them different dimensions, positioning, border treatment, and aspect behavior.
- **Fix:** Both players now use the same `mobile-call-video` card. The two-camera state is a two-column equal grid; a one-camera state centers one card. Both cards use the same 4:3 aspect ratio, two-pixel white border, 12-pixel radius, label placement, and `object-fit: cover`. These rules are contained inside the mobile breakpoint; the desktop call layout is unchanged.

### Mobile camera lifecycle could get stuck after permission, toggling, or interruption

- **Broken:** Camera activation was represented by a boolean around a single `getUserMedia()` attempt. Repeated operations were not serialized, playback rejections were swallowed, and an ended camera track could only turn the UI off rather than recover.
- **Root cause:** The camera button state was not tied to a live track and sender, there was no cancellation generation for an in-flight permission request, and foreground restoration only recovered the microphone/peer connection.
- **Fix:** Camera activation is serialized and generation-guarded. The app verifies `track.readyState`, reuses the peer's video sender with `replaceTrack`, creates a sender only when required, stops only video when camera is disabled, and leaves microphone audio active. Track `mute`, `unmute`, and `ended` events drive the visible camera state. Foreground restoration reacquires an interrupted requested camera. Muted local and remote video elements use `playsinline`, and a rejected `video.play()` shows **Tap to resume video** instead of failing silently.
- **Diagnostics:** The client keeps a bounded, non-sensitive call-state diagnostic buffer and logs only event names, WebRTC state names, camera state, timestamps, and browser error names. It does not log SDP, ICE candidates, credentials, device labels, usernames, or media.

### Remote camera UI could briefly claim video before frames existed

- **Broken:** A signaling message with `camera: true` immediately marked the opponent tile active even if the remote video track had not arrived or was muted.
- **Root cause:** The UI used the peer's announced intent as the media source of truth.
- **Fix:** Announced camera intent is tracked separately. The opponent tile becomes active only when the remote track is live and unmuted, and turns off on track mute/end or an explicit remote camera-off state.

### Rematch was not a rematch

- **Broken:** The completed-game **Rematch** button cleared one player's local state and put only that player into public matchmaking. The opponent received no request, and the next opponent was not guaranteed to be the same person.
- **Root cause:** There was no server rematch model or real-time rematch protocol. The completed-game client also disconnected its match WebSocket immediately, leaving no channel for a post-game request.
- **Fix:** Completed online games keep their authenticated match WebSocket until the player leaves the game screen. Rematch requests are authoritative, scoped to the two participants of the finished match, deduplicated, cancellable, and expire after 45 seconds. The receiver gets an immediate modal containing time control, rated/casual state, Chat Only/Call Mode, and the color-swap rule. Accept creates exactly one new private server match, resets board/clocks/messages/premoves/drawings/call state, preserves settings, and swaps colors. Decline, cancellation, expiration, duplicate requests, crossed requests, and repeated acceptance are handled explicitly.

## TURN/STUN production check

- STUN and TURN URLs are environment-based.
- Static TURN username/credential or time-limited shared-secret credentials are supported.
- TURN credentials are never placed in frontend source or repository defaults.
- `/api/rtc-config` remains restricted to an authenticated participant in an active Call Mode match.
- `/api/health` now reports only the safe status `callRelay: "configured"` or `callRelay: "stun-only"`; it never returns credentials.

The local QA server correctly reported `stun-only` because no local TURN secret was configured. Production TURN availability cannot be proven from repository code alone. After deployment, Render must have `TURN_URLS` plus either `TURN_SHARED_SECRET` or `TURN_USERNAME`/`TURN_CREDENTIAL`, and `https://boardcalls.com/api/health` should report `callRelay: "configured"`.

## Regression coverage

The automated suite covers:

- signup/login/session persistence, welcome email, forgot/change password, code expiry/rate limits, and password visibility controls;
- local and PostgreSQL persistence, legacy import, ratings, friends, reports storage, match history, and the optional dedicated-Neon integration smoke test;
- legal moves, premoves, promotion/en-passant validation, mobile piece color, timers, draws, resignation, and result ratings;
- authenticated real matchmaking, low-latency WebSocket moves, isolation, sequencing, call signaling, TURN configuration, and the full rematch protocol;
- friend requests, blocks, notifications, challenges, public-profile privacy, practice bots/history, and engine-derived review metrics;
- desktop-only board annotations and mobile/desktop layout contracts.

## Executed verification

- Package build script (`pnpm run build`, executing the same `build` script used by npm): passed all server, service, frontend, worker, and migration syntax checks.
- Package test script (`pnpm test`, executing the same `test` script used by npm): 55 passed, 0 failed, 1 skipped. The skipped test is the opt-in destructive Neon smoke test, which requires `TEST_DATABASE_URL` for a dedicated disposable database.
- Browser QA at 390 x 844: live Call Mode page, board fit, result overlay, rematch pending/cancel UI, safe-area sizing, and no horizontal overflow verified. No browser warnings or errors were recorded.
- Desktop breakpoint at 1280 x 900: the mobile call stage remains hidden and the existing desktop result/call layout rules remain active.

## Device-test limitation

This environment does not provide physical iPhone Safari or Android Chrome devices, two physical cameras, mobile-data NAT, or a configured production TURN relay. Therefore it would be inaccurate to claim the full real-device matrix was executed here. The implementation and automated negotiation/rematch tests are complete; final production acceptance should still run:

- iPhone Safari to desktop Chrome;
- Android Chrome to desktop Chrome;
- iPhone to Android and mobile to mobile data;
- camera ON, OFF, and ON repeatedly; app background/foreground; and lock/unlock;
- confirmation that audio continues while video is disabled and `/api/health` reports a configured relay.
