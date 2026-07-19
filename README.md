# BoardCall

BoardCall is a Node.js chess application with a browser frontend, authenticated real-player matchmaking, server-authoritative live games, secure accounts, remembered sessions, password recovery, profile pictures, premoves, move sounds, and game review.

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
{"status":"ok"}
```

No third-party runtime package is required. New accounts continue directly to username setup without email verification. Password reset/change codes are never returned to the browser or printed as a development fallback.

## Real-player online games

Competitive online play matches only signed-in BoardCall accounts with completed usernames. Players are paired by time control and communication mode; if no compatible account is waiting, the queue remains open and does not substitute a computer opponent. Moves, clocks, chat, draw offers, and resignations are validated and synchronized by `server.mjs`.

The current live-match queue and active games are held in server memory. Run one Render service instance: a deploy or restart clears waiting and active matches, and multiple instances would not share matches. Before horizontal scaling, move live-match state to a shared service such as Redis while keeping accounts and avatars in their durable store.

When a server-authoritative game finishes by checkmate, resignation, draw, stalemate, or timeout, BoardCall writes a compact move record to the account database under `DATA_DIR`. Home and Profile load only those completed games for the signed-in participant. New accounts display an empty history; no demo opponents or results are inserted. Saved moves can be reopened in Game Review, and other accounts cannot fetch a game they did not play.

## Friends

Every account starts with zero friends. The browser loads the signed-in user's real friend list from the server, and a player appears only after the user adds that registered account by its exact username. Friend records are stored with the account data under `DATA_DIR`; no demo profiles are inserted. Adding a friend is one-way, so it does not automatically change the other player's list. Users can remove a friend at any time.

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
9. Deploy. Check the homepage, `/api/health`, signup, login, a two-account match with one legal move from each player, and logout before promoting the deploy.
10. Keep the existing custom domains `boardcalls.com` and `www.boardcalls.com` attached to the same web service. No frontend API URL is needed because the browser uses same-origin `/api/...` paths.

Render uses an ephemeral filesystem by default. A persistent disk is required for this file-backed account store to survive a redeploy or restart. Render currently supports persistent disks on paid web services; if the current service is free, upgrade it or migrate the account store to a managed database before accepting real user accounts. See [Render persistent disks](https://render.com/docs/disks) and [Render web services](https://render.com/docs/web-services).

## Configure password recovery email

BoardCall sends real password reset and signed-in password change codes through the Resend HTTPS API without adding an SDK dependency. The backend creates the code and sends both a responsive BoardCall HTML email and a plain-text alternative.

1. In Resend, add and verify a sending domain or subdomain that you control, such as `mail.boardcalls.com`.
2. Add the SPF and DKIM records supplied by Resend to the domain DNS. This does not require sharing a GoDaddy password with the application or with a developer.
3. Create a Resend API key.
4. In Render, add these environment variables. Keep the API key in Render's **secret** environment settings:

   ```text
   EMAIL_PROVIDER=resend
   EMAIL_PROVIDER_API_KEY=<value stored only in Render>
   EMAIL_FROM_NAME=BoardCall
   EMAIL_FROM_ADDRESS=verify@mail.boardcalls.com
   ```

5. Redeploy, create an account directly, and complete a real password-reset inbox test.

Do not put the actual API key in `.env.example`, source code, Git commits, screenshots, issues, or pull requests. Resend requires a verified domain for general recipients; see [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction) and [send-email API](https://resend.com/docs/api-reference/emails/send-email).

## Environment variables

| Variable | Required in production | Purpose |
| --- | --- | --- |
| `PORT` | Supplied by Render | Port used by `server.mjs` |
| `HOST` | No | Bind address; defaults to `0.0.0.0` |
| `NODE_ENV` | Yes | Set to `production` |
| `DATA_DIR` | Yes for durable accounts | Persistent account/session/avatar directory |
| `EMAIL_PROVIDER` | Yes for password email | Set to `resend` |
| `EMAIL_PROVIDER_API_KEY` | Yes for password email | Secret Resend API key |
| `EMAIL_FROM_NAME` | Yes for branded email | Set to `BoardCall` |
| `EMAIL_FROM_ADDRESS` | Yes for password email | Sender on a verified domain |
| `PRIVACY_CONTACT_EMAIL` | No | Public privacy contact shown in the app; defaults to `privacy@boardcalls.com` |

For compatibility with an existing Render service, `RESEND_API_KEY` and `EMAIL_FROM` are still accepted. New deployments should use the provider-neutral variable names above. BoardCall always applies the BoardCall sender name to the configured address.

Copy `.env.example` only as a list of variable names. Never commit populated secrets.

## Security behavior

- Passwords are hashed with Node's `scrypt`; plaintext passwords are never stored.
- Login only accepts an existing registered account, and signup rejects an existing email.
- Password reset/change codes are generated server-side, stored as hashes, expire after 10 minutes, allow five attempts, and enforce request cooldowns.
- Password-reset requests use the same public response whether or not an account exists.
- Sessions use random server-side tokens in `HttpOnly`, `SameSite=Lax` cookies. Remembered sessions receive a 30-day cookie; normal sessions use a browser-session cookie and a 12-hour server timeout.
- Manual logout invalidates the server session and expires the cookie.
- Uploaded avatars are cropped/resized in the browser, then MIME type, file signature, and size checked again on the server.
- Production state-changing browser requests are same-origin and API responses are not cached.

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
- correct, wrong, and expired password reset/change codes;
- avatar upload in profile, lobby, board, result, friends, chat, and call views;
- legal and cancelled premoves, including promotion and en passant;
- move/capture/check/checkmate/start/end sounds and the sound toggle;
- two signed-in accounts can match, exchange legal moves and chat, and see the same clocks/result;
- a lone signed-in account remains waiting without receiving a bot opponent;
- a new account displays no recent games, a completed match appears once for both participants with the correct result, and only participants can open its saved moves;
- a new account displays zero friends, adding an existing username creates one durable entry, and removing it restores the empty state;
- timers, friends, call controls, ratings, username setup, and game review.
