# BoardCalls

BoardCalls is a Node.js chess application with a browser frontend, authenticated real-player matchmaking, server-authoritative WebSocket games, peer-to-peer WebRTC Call Mode, secure accounts, real-time friends/challenges/private messages, owner moderation, engine-powered Practice games, synced multi-premoves, private board drawings, move sounds, and game review.

## Does this need Node hosting?

Yes. Deploy BoardCalls as a **Node.js web service**, not a static site.

The HTML, CSS, images, `app.js`, `chess-engine.js`, and `analysis-worker.js` are static assets, but `server.mjs` provides account/session APIs, password recovery, avatar storage, health checks, and move validation. Those features cannot run on static-only hosting.

Supported runtime: Node.js 22.9.0 or newer with npm 11.16.0.

## Run locally

```powershell
npm ci
npm run build
npm test
node server.mjs
```

Open `http://127.0.0.1:4173`. The health check at `http://127.0.0.1:4173/api/health` should return:

```json
{"status":"ok","emailDelivery":"unconfigured","database":"local-development","accountStorage":"local-development","authAvailable":true}
```

In production, healthy storage reports `database: "postgresql"`. `status: "degraded"`, `database: "unavailable"`, or `authAvailable: false` means `DATABASE_URL` is missing. Signup, login, and password reset then return a temporary-service error instead of falling back to an ephemeral file.

The health response reports only non-secret feature states; it never returns paths or provider credentials. The server uses the small `ws` runtime package for authenticated WebSocket rooms. New accounts continue directly to username setup without email verification; a best-effort welcome message is sent after the account and session are created. Four-digit password reset/change codes are never returned to the browser or printed as a development fallback.

## Android application

The repository includes a Capacitor Android project with package ID `com.boardcall.app`. It bundles the shared BoardCalls frontend while connecting over HTTPS/WSS to the same production Node service, Neon database, accounts, matchmaking, games, ratings, friends, notifications, challenges, WebRTC signaling, and server-generated TURN configuration as `boardcalls.com`. It does not contain a database connection or backend secret.

Build commands, Android Studio prerequisites, output paths, signing, App Links, Firebase preparation, production environment settings, and the physical-device QA matrix are documented in [ANDROID.md](ANDROID.md).

## Real-player online games

Competitive online play matches only signed-in BoardCalls accounts with completed usernames. Players are paired by time control and communication mode; if no compatible account is waiting, the queue remains open and does not substitute a computer opponent. Active matches use an authenticated same-origin WebSocket room, so validated moves and match events are pushed to both players immediately. The browser applies a legal local move optimistically, then confirms or rolls it back against the server-authoritative revision. The existing HTTP move route remains as a connection-loss fallback and uses the same move ID to prevent duplicate execution.

Clocks use server timestamps and turn deadlines. Browsers calculate the visible countdown locally instead of writing or polling every second, and the server remains authoritative for timeouts. A heartbeat reports Good, Unstable, or Reconnecting status and restores the latest authoritative snapshot after a connection interruption.

The current live-match queue and active games are held in server memory. Run one Render service instance: a deploy or restart clears waiting and active matches, and multiple instances would not share matches. Before horizontal scaling, move live-match state to a shared service such as Redis while keeping accounts and avatars in their durable store.

The public online-player total counts unique signed-in account IDs with at least one active authenticated match or social WebSocket. Opening more tabs does not increase the total, identities are never included in the public response, and a temporary count failure does not block the app. Presence is currently instance-local, so the displayed total is accurate only while BoardCalls runs one service instance; use shared presence before horizontal scaling.

When a server-authoritative game finishes by checkmate, resignation, draw, stalemate, or timeout, BoardCalls writes the move record and atomic rating/stat updates to PostgreSQL. Home and Profile load only those completed games for the signed-in participant. New accounts display an empty history; no demo opponents or results are inserted. Saved moves can be reopened in Game Review, and other accounts cannot fetch a game they did not play.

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
3. Prefer coturn's time-limited REST credential mechanism: store `TURN_SHARED_SECRET` only in Render and optionally set `TURN_CREDENTIAL_TTL_SECONDS` (default 3600). BoardCalls creates a short-lived HMAC credential per authenticated player and never sends the shared secret to the browser.
4. If the provider only supplies a fixed credential, set `TURN_USERNAME` and `TURN_CREDENTIAL` instead. Keep the credential only in Render; never commit it.
5. Redeploy and verify candidates containing `relay` appear during a cross-network call. Test Wi-Fi to mobile data, not only two devices on the same network.

The public `/api/rtc-config` response is authentication-protected. TURN session credentials must be delivered to the browser for WebRTC to use them; the server-side shared secret is never returned.

## Friends

Every account starts with zero friends. Adding a registered username creates a pending request; the friendship becomes mutual only when the receiver accepts it. Requests, acceptance, removal, blocks, saved notifications, real online presence, and 60-second challenges are synchronized through the authenticated account WebSocket and stored in PostgreSQL. Blocking removes the friendship and pending interactions; unblocking never recreates a friendship automatically.

Friend challenges support Chat Only or Call Mode, 1/3/5/10/custom time, rated or casual play, and the challenger's random/White/Black color preference. Both users are validated as online friends who are not already in a game. Accepting creates one private server-authoritative match; casual results do not change ratings.

## Player country, starting rating, and appearance

New accounts start at **400 Elo**. Migration 005 changes only the database default and does not rewrite ratings for existing accounts; the existing 100-Elo rating floor remains in place. Practice bot Elo values are independent and unchanged.

Players may optionally select an ISO 3166-1 alpha-2 country in Account settings. BoardCalls stores only that chosen two-letter code and displays its accessible Unicode flag in public player contexts. It does not infer country from IP addresses, request geolocation, store precise location, or depend on a paid geo provider. Country is optional and can be removed.

Appearance settings offer Light and Midnight. The preference is stored with the account and cached locally so the correct theme is applied before the main stylesheet paints. Midnight is the default for new and migrated accounts, and the Capacitor runtime keeps Android status/navigation bar colors synchronized with the selected appearance.

## Private friend messages

Accepted friends can open **Chat** from the Friends page or either public profile. Conversations and messages are stored in PostgreSQL, delivered through the authenticated account WebSocket when the recipient is online, and retained for offline delivery. Unread counts are stored per participant and update when the conversation is opened.

Conversation membership is checked on every server request. A third account cannot read a conversation, and new messages are rejected after either participant removes or blocks the other. Existing history remains available to the two participants. Messages are plain text, limited to 2,000 characters, and cannot be edited or deleted. Reporting a received message stores an immutable content snapshot for staff review without exposing that evidence publicly.

## Owner and moderation

Roles and account status are persisted in PostgreSQL. The owner receives BoardCalls's original green verified-owner badge anywhere the role is present in public-safe account data. The badge is an app-owned SVG/CSS mark and does not grant authority; every moderation endpoint independently checks the signed-in database role.

The `/admin` dashboard is available only to active `owner` or `admin` accounts. It supports user/email search, warnings, 24-hour/7-day/permanent suspensions, unban, message/game report review, and a chronological audit history. Admins cannot moderate themselves or an equal/higher role. Suspensions immediately close the user's realtime connections and block authenticated gameplay, social, messaging, and settings actions. Temporary suspensions expire from server time; a permanent suspension has no automatic expiry.

### One-time owner bootstrap

Owner assignment is explicit and server-side. Configure `OWNER_EMAIL` only in the trusted Render environment, create that account through the normal signup flow, then run this once from a trusted Render shell with both `DATABASE_URL` and `OWNER_EMAIL` configured:

```powershell
npm run db:bootstrap-owner
```

The script refuses an invalid or missing `OWNER_EMAIL`, refuses to replace a different existing owner, and never accepts a browser-supplied role. An optional `--email` confirmation remains supported but must exactly match `OWNER_EMAIL`. Do not run it from a public client and do not put database credentials in the repository.

## Practice

`/practice` replaces the old empty Classes page, and `/classes` redirects to it. Six bot profiles use different search depths and engine-evaluated candidate pools in `practice-worker.js`; lower levels select from a wider set of evaluated moves while advanced levels search deeper. Engine calculation runs off the UI thread.

Practice supports no timer or 1/3/5/10/custom minutes, random/White/Black color, legal-move markers, undo, promotion, castling, en passant, resign, rematch, and the existing Game Review. Practice records are stored separately under `practiceGames` and never enter ranked history or change online rating. Ranked matchmaking remains real-account-only.

## Premoves

The Gameplay settings page stores the Premove On/Off preference on the account, so it follows the user across refreshes and devices. When enabled, the browser can queue a practical maximum of 100 private premoves. Each opponent turn executes at most one queued move, the head is revalidated against the authoritative position, and dependent later moves are removed if an earlier move becomes invalid. Promotion choice is stored with the queued move. Escape and the visible **Clear premoves** control cancel the queue, while **Undo premove** removes the latest queued move.

## Private board drawings

Live games, Practice, and Game Review share an orientation-aware desktop SVG drawing layer. With a mouse, right-click a square for a sky-blue circle or right-click and drag between squares for an arrow. Left-clicking the board, **Clear drawings**, or Escape removes local annotations. Board annotation controls and touch/long-press drawing are intentionally unavailable on mobile and tablet layouts; the chess **Offer draw** action remains available.

Drawings exist only in browser memory and are never included in match, chat, WebSocket, or API payloads. They do not change chess state, clocks, move history, premoves, ratings, or engine analysis. The current annotations clear when the position changes, a review move changes, the board resets, a game ends, or the player leaves the board. Logical square coordinates keep drawings aligned when the board flips.

## Public player profiles

Every registered username has a shareable `/u/:username` page (the `/profile/:username` alias also works). Opponents, friends, requests, challenges, notifications, match history, results, and Game Review link to the same profile view. The server returns only public-safe fields: username, avatar, rating, public results, presence, and relationship state. It never returns email, password data, session tokens, settings, notifications, blocked-user lists, or internal user IDs.

Profile actions reuse the real friends and challenge services. The page shows Add Friend, request acceptance, Challenge, Remove, Block, Unblock, or Edit Profile according to the signed-in viewer's relationship. A user who was blocked receives a neutral limited response and cannot infer or invoke private interaction actions. Practice games are kept out of public ranked history.

## Engine-powered Game Review

Game Review analyzes saved online and Practice moves in `analysis-worker.js`. Each move receives an engine-derived BoardCalls quality classification, explanation, recommendation, and target-square marker that follows board orientation. The review summary calculates accuracy, average centipawn loss, error counts, biggest turning point, and missed wins from the analyzed positions.

Estimated Game Ratings are calculated from actual accuracy, centipawn loss, classification distribution, and both players' ratings. Opening, middlegame, and endgame scores use a modular phase heuristic; a phase that did not occur displays a dash instead of an invented score. Review results use a versioned local cache so an older or incomplete analysis is recalculated.

## Deploy the GitHub repository on Render

Repository: `https://github.com/qp5209083-ux/boardcalls`

1. In Render, keep or create a **Web Service** connected to the repository.
2. Set the runtime to Node and use Node.js 22.9.0 or newer with npm 11.16.0.
3. Use these service commands:

   | Setting | Value |
   | --- | --- |
   | Build command | `npm ci && npm run build` |
   | Start command | `npm start` |
   | Health check path | `/api/health` |

4. Keep automatic deploys on the `main` branch if that is how the current live service is configured.
5. Keep the existing secret `DATABASE_URL` connected to the BoardCalls Neon PostgreSQL database. Set `TRUST_PROXY=render`; only a verified Render runtime then treats the **first** `X-Forwarded-For` entry as the real client address, following Render's documented header behavior. Set `RATE_LIMIT_STORE=postgres` for shared production rate limits. Do not also set `TRUST_PROXY_HOPS` on Render.
6. Do not add a persistent disk or `DATA_DIR` for production account storage. PostgreSQL is the production source of truth.
7. Keep the service at one instance while matchmaking uses in-memory live state.
8. Configure email delivery using the steps below.
9. Configure production STUN/TURN using the Call Mode steps above. Do not put TURN secrets in the repository.
10. Deploy. Startup applies unapplied SQL migrations before listening. If no owner exists yet, configure `OWNER_EMAIL` and use the trusted-shell owner bootstrap described above once.
11. Check `/api/health` for `database: "postgresql"`, then test signup, login, reset, a completed rated game, WebSocket reconnection, private messages, and logout.
12. Keep the existing custom domains `boardcalls.com` and `www.boardcalls.com` attached to the same web service. No frontend API or WebSocket URL is needed because the browser uses same-origin `/api/...` and automatically chooses `wss://` on HTTPS.

Production never falls back to `.data` when PostgreSQL is missing or unavailable. A missing `DATABASE_URL` leaves auth disabled with a clear health diagnostic; a failed PostgreSQL connection stops startup with a sanitized error. The connection string is read only from `process.env.DATABASE_URL` and is never returned or logged.

## Neon PostgreSQL storage and migrations

`migrations/001_neon_relational_schema.sql` defines the base account, social, game, report, and legacy-import schema. `migrations/002_direct_chat_and_moderation.sql` adds roles/account status, one-to-one friend conversations, direct messages, unread receipts, suspensions, and append-only moderation actions. `migrations/003_chat_moderation_repair.sql` is a data-preserving repair migration that safely completes a partially initialized optional schema and replaces legacy audit rules with an append-only trigger. `migrations/004_shared_rate_limits.sql` adds expiring, hashed shared limiter buckets without modifying user or game data. `migrations/005_player_country_and_starting_rating.sql` adds the optional country code and changes only the default for newly inserted ratings to 400. Historical migrations 001–004 remain immutable once deployed; future behavior changes must use a new numbered migration. The schema uses primary/foreign keys, normalized unique email and username constraints, relationship uniqueness, status checks, timestamps, and lookup indexes.

`postgres-store.mjs` runs pending migrations on startup. Mutations use serializable PostgreSQL transactions plus a cross-process advisory transaction lock, so a completed game, both ratings, both player statistics, and social/account changes commit together. Reads use a repeatable-read snapshot. Live matchmaking, active chess positions, WebRTC media, and WebSocket rooms stay in memory because they are temporary realtime state.

Local development without `DATABASE_URL` may use `.data/boardcall-accounts.json`. That fallback is explicitly disabled when `NODE_ENV=production`.

To apply migrations manually against the configured Neon database:

```powershell
npm run db:migrate
```

### Import an existing JSON account file

Do not redeploy the old Render container before exporting `.data/boardcall-accounts.json` if it still contains accounts that need to be kept. Treat the export as sensitive because it contains password/session hashes. Keep it outside Git and run:

```powershell
npm run db:import-legacy -- --file C:\private\boardcall-accounts.json
```

The importer preserves compatible IDs, remaps references when an email already exists in PostgreSQL, inserts only missing records, skips conflicts, records a source fingerprint, and returns counts only. Running it again does not duplicate data. It never deletes or modifies the source file and never prints emails, passwords, hashes, tokens, codes, or `DATABASE_URL`. Verify the report and production login/history before securely archiving the old file.

## Configure account email

BoardCalls sends a welcome message after signup and real password reset/change codes through the Resend HTTPS API without adding an SDK dependency. The welcome message is not verification and never blocks account access. The backend sends responsive BoardCalls HTML and plain-text alternatives.

Password recovery uses a random four-digit numeric code. The server stores only a salted hash, expires it after 10 minutes, invalidates it on resend, allows at most five attempts, and enforces a 60-second resend cooldown. Successful verification consumes the code and creates a short-lived random proof for the separate password-completion request. Signed-in password changes also require the current password before the first email code is sent.

1. In Resend, add and verify a sending domain or subdomain that you control, such as `mail.boardcalls.com`.
2. Add the SPF and DKIM records supplied by Resend to the domain DNS. This does not require sharing a GoDaddy password with the application or with a developer.
3. Create a Resend API key.
4. In Render, add these environment variables. Keep the API key in Render's **secret** environment settings:

   ```text
   EMAIL_PROVIDER=resend
   EMAIL_PROVIDER_API_KEY=<value stored only in Render>
   EMAIL_FROM_NAME=BoardCalls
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
| `DATABASE_URL` | Yes | Secret Neon PostgreSQL connection string; read server-side only |
| `OWNER_EMAIL` | Only for owner bootstrap | Intended owner account; used only by the trusted server-side bootstrap command |
| `TRUST_PROXY` | Yes on Render | Set to `render`; in a verified Render runtime the first `X-Forwarded-For` entry is the client |
| `TRUST_PROXY_HOPS` | For another trusted reverse proxy | Explicit trusted hop count; leave empty on Render when using `TRUST_PROXY=render` |
| `RATE_LIMIT_STORE` | Recommended | `postgres` shares limiter state across instances; `memory` is the bounded fallback |
| `RATE_LIMIT_MAX_ENTRIES` | No | Maximum bounded in-memory limiter buckets; defaults to 10,000 |
| `EMAIL_PROVIDER` | Yes for account email | Set to `resend` |
| `EMAIL_PROVIDER_API_KEY` | Yes for account email | Secret Resend API key |
| `EMAIL_FROM_NAME` | Yes for branded email | Set to `BoardCalls` |
| `EMAIL_FROM_ADDRESS` | Yes for account email | Sender on a verified domain, such as `no-reply@boardcalls.com` |
| `APP_URL` | Yes for branded email links | Public HTTPS URL used by the welcome email, such as `https://boardcalls.com` |
| `PRIVACY_CONTACT_EMAIL` | No | Public privacy contact shown in the app; defaults to `privacy@boardcalls.com` |
| `STUN_URLS` | Recommended | Comma-separated STUN URLs; defaults to Google's public STUN endpoint |
| `TURN_URLS` | Yes for production Call Mode | Comma-separated `turn:`/`turns:` relay URLs |
| `TURN_SHARED_SECRET` | Preferred for TURN | Secret used server-side to create short-lived coturn REST credentials |
| `TURN_CREDENTIAL_TTL_SECONDS` | No | Short-lived TURN credential lifetime; defaults to 3600 seconds |
| `TURN_USERNAME` | Provider-dependent | Fixed TURN username when a shared-secret flow is unavailable |
| `TURN_CREDENTIAL` | Provider-dependent | Fixed TURN credential; keep only in Render secrets |
| `NATIVE_APP_ORIGINS` | Yes for Android | Exact trusted Capacitor origin; use `https://app.boardcalls.com` |
| `ANDROID_APP_LINK_SHA256_CERTS` | For verified App Links | Public comma-separated signing-certificate fingerprints; no private keys |

For compatibility with an existing Render service, `RESEND_API_KEY` and `EMAIL_FROM` are still accepted. New deployments should use the provider-neutral variable names above. BoardCalls always applies the BoardCalls sender name to the configured address.

Copy `.env.example` only as a list of variable names. Never commit populated secrets.

## Production diagnostics

At startup, BoardCalls logs configuration presence as booleans only: production mode, PostgreSQL readiness, auth availability, Resend, sender name/address, and `APP_URL`. Authentication logs record request/lookup/password/delivery outcomes without email addresses, passwords, hashes, reset codes, API keys, connection strings, or session tokens. Database logs contain only event names, migration versions, and sanitized error codes. Resend request/response logs include only purpose, HTTP status, acceptance, and whether a provider message ID was returned.

Use `/api/health` to confirm both `emailDelivery: "configured"` and `database: "postgresql"` after every production deploy. The endpoint never exposes environment-variable values or secrets.

## Security behavior

- Passwords are hashed with Node's `scrypt`; plaintext passwords are never stored.
- Login only accepts an existing registered account, and signup rejects an existing email.
- Welcome email delivery is backend-only and is not an account-verification gate; a provider failure never rolls back a successfully created account.
- Password reset/change codes are four random digits generated server-side, stored as salted hashes, expire after 10 minutes, allow five attempts, and enforce 60-second resend cooldowns.
- Verifying a code consumes it and returns a short-lived random proof; only that server-validated proof can complete the password update.
- Password-reset requests use the same public response whether or not an account exists.
- Production persistent data is stored in Neon PostgreSQL; no production file fallback is allowed.
- SQL migrations and legacy imports are idempotent. The importer never overwrites an existing account or deletes the old file.
- Sessions use random server-side tokens in `HttpOnly`, `SameSite=Lax` cookies. Remembered sessions receive a 30-day cookie; normal sessions use a browser-session cookie and a 12-hour server timeout.
- Manual logout invalidates the server session and expires the cookie.
- Uploaded avatars are cropped/resized in the browser, then MIME type, file signature, and size checked again on the server.
- Production state-changing browser requests are same-origin and API responses are not cached.
- Forwarded IP/protocol/host headers are ignored unless a trusted deployment proxy is explicitly configured. Verified Render mode uses Render's documented first `X-Forwarded-For` value; `TRUST_PROXY_HOPS` remains a separate explicit mode for other known proxy topologies.
- Auth, reset/change-password, social, messaging, report, and moderation actions use isolated rate-limit scopes. PostgreSQL-backed buckets are available for multi-instance production; the bounded memory store is the safe fallback.
- Responses include a CSP without `unsafe-eval` or inline scripts, clickjacking/MIME/referrer/permissions protections, cross-origin isolation headers, and HSTS only on secure production requests.
- WebSocket upgrades require the signed-in session, enforce same origin, and authorize the account against the requested match room.
- SDP and ICE payloads are size/type validated and relayed only to the other player in that room.
- Audio/video remains peer-to-peer and is never recorded or persisted by BoardCalls.
- Direct-message membership, friendship, and block status are enforced server-side; report evidence is available only through a staff-authorized endpoint.
- Browser requests cannot assign roles. Owner/admin actions enforce role hierarchy on the server and are recorded in the moderation audit log.
- Suspended accounts are rejected by authenticated HTTP and realtime game actions until the server determines that a temporary ban has expired or staff unbans the account.

## Checks before merging

```powershell
npm ci
npm run build
npm test
node server.mjs
```

The normal test suite runs the migration and critical persistence flows against PGlite, a real PostgreSQL engine compiled to WebAssembly. For an additional disposable Neon smoke test, set `TEST_DATABASE_URL` to a dedicated test database that is different from `DATABASE_URL`; the test refuses to use the production connection.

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
- accepted friends can exchange persistent private messages in real time, offline unread counts survive login, strangers cannot read conversations, removal/blocking stops new messages, and reporting preserves the original message snapshot;
- the owner badge follows the persisted owner role, normal users cannot access `/api/admin`, moderation hierarchy is enforced, and 24-hour/7-day/permanent ban, unban, warning, report resolution, audit, and suspended-account flows work;
- online friends can send, cancel, decline, expire, and accept configured challenges; accepted Call Mode and Chat Only games open the same private match for both players;
- all six Practice bots return legal engine moves, no-timer and timed games start, undo/rematch/resign work, `/classes` redirects, and Practice history never changes ranked rating;
- `/u/:username` and `/profile/:username` open directly, expose no private account fields, respect block state, and reuse real friend/challenge actions;
- Game Review quality markers follow the selected move and flipped board, while ratings and phase scores come from engine data for online and Practice games;
- timers, friends, connection-quality status, ratings, username setup, and game review.
