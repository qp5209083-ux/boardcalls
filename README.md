# BoardCall

BoardCall is a Node.js chess application with a browser frontend, authenticated real-player matchmaking, server-authoritative WebSocket games, peer-to-peer WebRTC Call Mode, secure accounts, real-time friends/challenges, engine-powered Practice games, synced multi-premoves, private board drawings, move sounds, and game review.

## Does this need Node hosting?

Yes. Deploy BoardCall as a **Node.js web service**, not a static site.

The HTML, CSS, images, `app.js`, `chess-engine.js`, and `analysis-worker.js` are static assets, but `server.mjs` provides account/session APIs, password recovery, avatar storage, health checks, and move validation. Those features cannot run on static-only hosting.

Supported runtime: Node.js 18 or newer.

## Run locally

```powershell
npm install
npm run build
npm test
node server.mjs
```

Open `http://127.0.0.1:4173`. The health check at `http://127.0.0.1:4173/api/health` should return:

```json
{"status":"ok","emailDelivery":"unconfigured","accountStorage":"local-development","authAvailable":true}
```

In production, `status: "degraded"`, `accountStorage: "ephemeral-blocked"`, or `authAvailable: false` means BoardCall has no durable account directory. Signup, login, and password reset then return a temporary-service error instead of writing users to a container that Render can erase.

The health response reports only non-secret feature states; it never returns paths or provider credentials. The server uses the small `ws` runtime package for authenticated WebSocket rooms. New accounts continue directly to username setup without email verification; a best-effort welcome message is sent after the account and session are created. Four-digit password reset/change codes are never returned to the browser or printed as a development fallback.

## Real-player online games

Competitive online play matches only signed-in BoardCall accounts with completed usernames. Players are paired by time control and communication mode; if no compatible account is waiting, the queue remains open and does not substitute a computer opponent. Active matches use an authenticated same-origin WebSocket room, so validated moves and match events are pushed to both players immediately. The browser applies a legal local move optimistically, then confirms or rolls it back against the server-authoritative revision. The existing HTTP move route remains as a connection-loss fallback and uses the same move ID to prevent duplicate execution.

Clocks use server timestamps and turn deadlines. Browsers calculate the visible countdown locally instead of writing or polling every second, and the server remains authoritative for timeouts. A heartbeat reports Good, Unstable, or Reconnecting status and restores the latest authoritative snapshot after a connection interruption.

The current live-match queue and active games are held in server memory. Run one Render service instance: a deploy or restart clears waiting and active matches, and multiple instances would not share matches. Before horizontal scaling, move live-match state to a shared service such as Redis while keeping accounts and avatars in their durable store.

When a server-authoritative game finishes by checkmate, resignation, draw, stalemate, or timeout, BoardCall writes a compact move record to the account database under `DATA_DIR`. Home and Profile load only those completed games for the signed-in participant. New accounts display an empty history; no demo opponents or results are inserted. Saved moves can be reopened in Game Review, and other accounts cannot fetch a game they did not play.

## Real Call Mode

Call Mode uses WebRTC for peer-to-peer audio and optional video. Audio/video is not sent through the chess WebSocket, is not recorded, and is not stored. The WebSocket carries only authenticated SDP/ICE signaling between the two account IDs in the same match. The UI reports Connected only after `RTCPeerConnection.connectionState` is actually `connected`.

- Microphone access is requested after a Call Mode match opens. Mute/unmute changes the real audio track's `enabled` state.
- Camera starts off. Enabling it acquires a video track and uses `RTCRtpSender.replaceTrack`; disabling it replaces the track with `null` and stops the camera capture without restarting audio.
- The peer connection and all local media tracks are closed when the player leaves the call, leaves the match view, logs out, the page closes, or the match ends.
- Safari's `playsinline` requirement is applied. If autoplay is blocked, the call panel displays a user-gesture button to start remote audio.
- Chess moves and media use separate transports, so degraded video does not block the server-authoritative game channel.

WebRTC requires HTTPS outside localhost. The deployed `https://boardcalls.com` domain satisfies that browser requirement.

### Configure STUN and TURN

STUN alone is not enough for production Call Mode. Configure a TURN service before enabling Call Mode for live users, especially for mobile-data, carrier NAT, corporate, and restrictive firewall connections.

1. Obtain TURN URLs and credentials from a TURN service you control or trust.
2. In Render, set `STUN_URLS` and `TURN_URLS` as comma-separated URL lists.
3. Prefer coturn's time-limited REST credential mechanism: store `TURN_SHARED_SECRET` only in Render and optionally set `TURN_CREDENTIAL_TTL_SECONDS` (default 3600). BoardCall creates a short-lived HMAC credential per authenticated player and never sends the shared secret to the browser.
4. If the provider only supplies a fixed credential, set `TURN_USERNAME` and `TURN_CREDENTIAL` instead. Keep the credential only in Render; never commit it.
5. Redeploy and verify candidates containing `relay` appear during a cross-network call. Test Wi-Fi to mobile data, not only two devices on the same network.

The public `/api/rtc-config` response is authentication-protected. TURN session credentials must be delivered to the browser for WebRTC to use them; the server-side shared secret is never returned.

## Friends

Every account starts with zero friends. Adding a registered username creates a pending request; the friendship becomes mutual only when the receiver accepts it. Requests, acceptance, removal, blocks, saved notifications, real online presence, and 60-second challenges are synchronized through the authenticated account WebSocket and stored under `DATA_DIR`. Blocking removes the friendship and pending interactions; unblocking never recreates a friendship automatically.

Friend challenges support Chat Only or Call Mode, 1/3/5/10/custom time, rated or casual play, and the challenger's random/White/Black color preference. Both users are validated as online friends who are not already in a game. Accepting creates one private server-authoritative match; casual results do not change ratings.

## Practice

`/practice` replaces the old empty Classes page, and `/classes` redirects to it. Six bot profiles use different search depths and engine-evaluated candidate pools in `practice-worker.js`; lower levels select from a wider set of evaluated moves while advanced levels search deeper. Engine calculation runs off the UI thread.

Practice supports no timer or 1/3/5/10/custom minutes, random/White/Black color, legal-move markers, undo, promotion, castling, en passant, resign, rematch, and the existing Game Review. Practice records are stored separately under `practiceGames` and never enter ranked history or change online rating. Ranked matchmaking remains real-account-only.

## Premoves

The Gameplay settings page stores the Premove On/Off preference on the account, so it follows the user across refreshes and devices. When enabled, the browser can queue up to five private premoves. Each executes at most once after a new opponent move, is revalidated against the authoritative position, and clears the remaining queue if it becomes illegal. Promotion choice is stored with the queued move. Escape and the visible **Clear premoves** control cancel the queue.

## Private board drawings

Live games, Practice, and Game Review share an orientation-aware SVG drawing layer. Right-click a square for a sky-blue circle, or right-click and drag between squares for an arrow. On touch devices, enable **Draw**, hold a square, and then release on that square for a circle or drag to another square for an arrow. **Clear drawings** and Escape remove the local annotations.

Drawings exist only in browser memory and are never included in match, chat, WebSocket, or API payloads. They do not change chess state, clocks, move history, premoves, ratings, or engine analysis. The current annotations clear when the position changes, a review move changes, the board resets, a game ends, or the player leaves the board. Logical square coordinates keep drawings aligned when the board flips.

## Public player profiles

Every registered username has a shareable `/u/:username` page (the `/profile/:username` alias also works). Opponents, friends, requests, challenges, notifications, match history, results, and Game Review link to the same profile view. The server returns only public-safe fields: username, avatar, rating, public results, presence, and relationship state. It never returns email, password data, session tokens, settings, notifications, blocked-user lists, or internal user IDs.

Profile actions reuse the real friends and challenge services. The page shows Add Friend, request acceptance, Challenge, Remove, Block, Unblock, or Edit Profile according to the signed-in viewer's relationship. A user who was blocked receives a neutral limited response and cannot infer or invoke private interaction actions. Practice games are kept out of public ranked history.

## Engine-powered Game Review

Game Review analyzes saved online and Practice moves in `analysis-worker.js`. Each move receives an engine-derived BoardCall quality classification, explanation, recommendation, and target-square marker that follows board orientation. The review summary calculates accuracy, average centipawn loss, error counts, biggest turning point, and missed wins from the analyzed positions.

Estimated Game Ratings are calculated from actual accuracy, centipawn loss, classification distribution, and both players' ratings. Opening, middlegame, and endgame scores use a modular phase heuristic; a phase that did not occur displays a dash instead of an invented score. Review results use a versioned local cache so an older or incomplete analysis is recalculated.

## Deploy the GitHub repository on Render

Repository: `https://github.com/qp5209083-ux/boardcalls`

1. In Render, keep or create a **Web Service** connected to the repository.
2. Set the runtime to Node and use Node.js 18 or newer.
3. Use these service commands:

   | Setting | Value |
   | --- | --- |
   | Build command | `npm install && npm run build` |
   | Start command | `npm start` |
   | Health check path | `/api/health` |

4. Keep automatic deploys on the `main` branch if that is how the current live service is configured.
5. Add a Render persistent disk with mount path `/var/data`. Only files under the mount path survive deploys and restarts.
6. Add the environment variable `DATA_DIR=/var/data/boardcall`.
7. Keep the service at one instance while matchmaking uses in-memory live state.
8. Configure email delivery using the steps below.
9. Configure production STUN/TURN using the Call Mode steps above. Do not put TURN secrets in the repository.
10. Deploy. Check the homepage, `/api/health`, signup, login, a two-account match with one legal move from each player, WebSocket reconnection, and logout before promoting the deploy.
11. Keep the existing custom domains `boardcalls.com` and `www.boardcalls.com` attached to the same web service. No frontend API or WebSocket URL is needed because the browser uses same-origin `/api/...` and automatically chooses `wss://` on HTTPS.

Render uses an ephemeral filesystem by default. A persistent disk is required for this file-backed account store to survive a redeploy or restart. Render currently supports persistent disks on paid web services; if the current service is free, upgrade it or migrate the account store to a managed database before accepting real user accounts. See [Render persistent disks](https://render.com/docs/disks) and [Render web services](https://render.com/docs/web-services).

Production deliberately refuses account creation, login, and password reset when durable storage is not configured. This prevents a deployment from silently creating users in repo-local `.data` and later claiming those users do not exist after a restart.

If the live service already has users in its ephemeral `.data/boardcall-accounts.json`, export that file securely from the running Render instance **before** attaching a disk, restarting, or redeploying. The file contains password hashes and active session hashes, so keep it private. Restore it as `/var/data/boardcall/boardcall-accounts.json`, set `DATA_DIR=/var/data/boardcall`, and only then restart. Do not replace a non-empty persistent account file with an empty file. If the old container has already been replaced, its ephemeral file cannot be recovered from this repository.

## Configure account email

BoardCall sends a welcome message after signup and real password reset/change codes through the Resend HTTPS API without adding an SDK dependency. The welcome message is not verification and never blocks account access. The backend sends responsive BoardCall HTML and plain-text alternatives.

Password recovery uses a random four-digit numeric code. The server stores only a salted hash, expires it after 10 minutes, invalidates it on resend, allows at most five attempts, and enforces a 60-second resend cooldown. Successful verification consumes the code and creates a short-lived random proof for the separate password-completion request. Signed-in password changes also require the current password before the first email code is sent.

1. In Resend, add and verify a sending domain or subdomain that you control, such as `mail.boardcalls.com`.
2. Add the SPF and DKIM records supplied by Resend to the domain DNS. This does not require sharing a GoDaddy password with the application or with a developer.
3. Create a Resend API key.
4. In Render, add these environment variables. Keep the API key in Render's **secret** environment settings:

   ```text
   EMAIL_PROVIDER=resend
   EMAIL_PROVIDER_API_KEY=<value stored only in Render>
   EMAIL_FROM_NAME=BoardCall
   EMAIL_FROM_ADDRESS=no-reply@boardcalls.com
   APP_URL=https://boardcalls.com
   ```

5. Redeploy and perform real inbox tests for a new-account welcome message, forgot-password code, resend, and signed-in password change.

Do not put the actual API key in `.env.example`, source code, Git commits, screenshots, issues, or pull requests. Resend requires a verified domain for general recipients; see [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction) and [send-email API](https://resend.com/docs/api-reference/emails/send-email).

## Environment variables

| Variable | Required in production | Purpose |
| --- | --- | --- |
| `PORT` | Supplied by Render | Port used by `server.mjs` |
| `HOST` | No | Bind address; defaults to `0.0.0.0` |
| `NODE_ENV` | Yes | Set to `production` |
| `DATA_DIR` | Yes for durable accounts | Persistent account/session/avatar directory |
| `EMAIL_PROVIDER` | Yes for account email | Set to `resend` |
| `EMAIL_PROVIDER_API_KEY` | Yes for account email | Secret Resend API key |
| `EMAIL_FROM_NAME` | Yes for branded email | Set to `BoardCall` |
| `EMAIL_FROM_ADDRESS` | Yes for account email | Sender on a verified domain, such as `no-reply@boardcalls.com` |
| `APP_URL` | Yes for branded email links | Public HTTPS URL used by the welcome email, such as `https://boardcalls.com` |
| `PRIVACY_CONTACT_EMAIL` | No | Public privacy contact shown in the app; defaults to `privacy@boardcalls.com` |
| `STUN_URLS` | Recommended | Comma-separated STUN URLs; defaults to Google's public STUN endpoint |
| `TURN_URLS` | Yes for production Call Mode | Comma-separated `turn:`/`turns:` relay URLs |
| `TURN_SHARED_SECRET` | Preferred for TURN | Secret used server-side to create short-lived coturn REST credentials |
| `TURN_CREDENTIAL_TTL_SECONDS` | No | Short-lived TURN credential lifetime; defaults to 3600 seconds |
| `TURN_USERNAME` | Provider-dependent | Fixed TURN username when a shared-secret flow is unavailable |
| `TURN_CREDENTIAL` | Provider-dependent | Fixed TURN credential; keep only in Render secrets |

For compatibility with an existing Render service, `RESEND_API_KEY` and `EMAIL_FROM` are still accepted. New deployments should use the provider-neutral variable names above. BoardCall always applies the BoardCall sender name to the configured address.

Copy `.env.example` only as a list of variable names. Never commit populated secrets.

## Production diagnostics

At startup, BoardCall logs configuration presence as booleans only: production mode, durable account storage, auth availability, Resend, sender name/address, and `APP_URL`. Authentication logs record request/lookup/password/delivery outcomes without email addresses, passwords, hashes, reset codes, API keys, or session tokens. Resend request/response logs include only purpose, HTTP status, acceptance, and whether a provider message ID was returned.

Use `/api/health` to confirm both `emailDelivery: "configured"` and `accountStorage: "persistent"` after every production deploy. The endpoint never exposes environment-variable values or secrets.

## Security behavior

- Passwords are hashed with Node's `scrypt`; plaintext passwords are never stored.
- Login only accepts an existing registered account, and signup rejects an existing email.
- Welcome email delivery is backend-only and is not an account-verification gate; a provider failure never rolls back a successfully created account.
- Password reset/change codes are four random digits generated server-side, stored as salted hashes, expire after 10 minutes, allow five attempts, and enforce 60-second resend cooldowns.
- Verifying a code consumes it and returns a short-lived random proof; only that server-validated proof can complete the password update.
- Password-reset requests use the same public response whether or not an account exists.
- Sessions use random server-side tokens in `HttpOnly`, `SameSite=Lax` cookies. Remembered sessions receive a 30-day cookie; normal sessions use a browser-session cookie and a 12-hour server timeout.
- Manual logout invalidates the server session and expires the cookie.
- Uploaded avatars are cropped/resized in the browser, then MIME type, file signature, and size checked again on the server.
- Production state-changing browser requests are same-origin and API responses are not cached.
- WebSocket upgrades require the signed-in session, enforce same origin, and authorize the account against the requested match room.
- SDP and ICE payloads are size/type validated and relayed only to the other player in that room.
- Audio/video remains peer-to-peer and is never recorded or persisted by BoardCall.

## Checks before merging

```powershell
npm install
npm run build
npm test
node server.mjs
```

Then verify on desktop and mobile:

- `/privacy-policy` and `/terms-of-play` open directly, signup links reach them, and the agreement checkbox is enforced;
- new signup, duplicate signup, missing-account login, existing-account login, remember me, refresh, and logout;
- immediate signup and username setup without email verification;
- welcome email content and delivery after signup without an email-verification gate;
- correct, wrong, expired, resent, single-use, and attempt-limited four-digit password reset/change codes;
- avatar upload in profile, lobby, board, result, friends, chat, and call views;
- Premove On/Off persistence, a five-move queue, one execution per opponent turn, illegal-queue clearing, promotion, castling, and en passant;
- private sky-blue arrows/circles, flipped-board coordinates, duplicate toggling, context-menu suppression, Draw mode, and drawing cleanup without affecting moves or premoves;
- move/capture/check/checkmate/start/end sounds and the sound toggle;
- two signed-in accounts can match, exchange legal moves and chat, and see the same clocks/result;
- two independent sessions receive moves over WebSocket immediately, duplicate/stale move IDs are rejected, and reconnect restores the authoritative revision;
- in Call Mode, both players grant microphone access and hear each other; muting disables the actual outgoing audio track and unmuting restores it;
- either player can independently enable/disable camera without interrupting audio, and the remote video never covers the board;
- leaving, resigning, ending the game, closing the page, and reconnecting clean up or restore media correctly;
- production Call Mode works PC-to-PC, iPhone-to-PC, PC-to-iPhone, and mobile-to-mobile across Wi-Fi and mobile data with a TURN relay candidate;
- a lone signed-in account remains waiting without receiving a bot opponent;
- a new account displays no recent games, a completed match appears once for both participants with the correct result, and only participants can open its saved moves;
- a new account displays zero friends; request/accept/decline/remove/block/unblock update both accounts, persist offline notifications, and synchronize without refresh;
- online friends can send, cancel, decline, expire, and accept configured challenges; accepted Call Mode and Chat Only games open the same private match for both players;
- all six Practice bots return legal engine moves, no-timer and timed games start, undo/rematch/resign work, `/classes` redirects, and Practice history never changes ranked rating;
- `/u/:username` and `/profile/:username` open directly, expose no private account fields, respect block state, and reuse real friend/challenge actions;
- Game Review quality markers follow the selected move and flipped board, while ratings and phase scores come from engine data for online and Practice games;
- timers, friends, connection-quality status, ratings, username setup, and game review.
