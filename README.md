# BoardCall

BoardCall is a Node.js chess application with a browser frontend, server-validated moves, secure accounts, email verification, remembered sessions, profile pictures, premoves, move sounds, and game review.

## Does this need Node hosting?

Yes. Deploy BoardCall as a **Node.js web service**, not a static site.

The HTML, CSS, images, `app.js`, `chess-engine.js`, and `analysis-worker.js` are static assets, but `server.mjs` provides account/session APIs, verification and password flows, avatar storage, health checks, and move validation. Those features cannot run on static-only hosting.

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

No third-party runtime package is required. Verification and password codes are never returned to the browser or printed as a development fallback. Signup reports a clear delivery error until a real email provider is configured.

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
7. Configure email delivery using the steps below.
8. Deploy. Check the homepage, `/api/health`, signup verification, login, one legal chess move, and logout before promoting the deploy.
9. Keep the existing custom domains `boardcalls.com` and `www.boardcalls.com` attached to the same web service. No frontend API URL is needed because the browser uses same-origin `/api/...` paths.

Render uses an ephemeral filesystem by default. A persistent disk is required for this file-backed account store to survive a redeploy or restart. Render currently supports persistent disks on paid web services; if the current service is free, upgrade it or migrate the account store to a managed database before accepting real user accounts. See [Render persistent disks](https://render.com/docs/disks) and [Render web services](https://render.com/docs/web-services).

## Configure verification email

BoardCall sends real transactional verification messages through the Resend HTTPS API without adding an SDK dependency. The backend creates the code and sends both a responsive BoardCall HTML email and a plain-text alternative.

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

5. Redeploy and complete a real signup and password-reset email test.

Do not put the actual API key in `.env.example`, source code, Git commits, screenshots, issues, or pull requests. Resend requires a verified domain for general recipients; see [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction) and [send-email API](https://resend.com/docs/api-reference/emails/send-email).

## Environment variables

| Variable | Required in production | Purpose |
| --- | --- | --- |
| `PORT` | Supplied by Render | Port used by `server.mjs` |
| `HOST` | No | Bind address; defaults to `0.0.0.0` |
| `NODE_ENV` | Yes | Set to `production` |
| `DATA_DIR` | Yes for durable accounts | Persistent account/session/avatar directory |
| `EMAIL_PROVIDER` | Yes for verification email | Set to `resend` |
| `EMAIL_PROVIDER_API_KEY` | Yes for verification email | Secret Resend API key |
| `EMAIL_FROM_NAME` | Yes for branded email | Set to `BoardCall` |
| `EMAIL_FROM_ADDRESS` | Yes for verification email | Sender on a verified domain |

For compatibility with an existing Render service, `RESEND_API_KEY` and `EMAIL_FROM` are still accepted. New deployments should use the provider-neutral variable names above. BoardCall always applies the BoardCall sender name to the configured address.

Copy `.env.example` only as a list of variable names. Never commit populated secrets.

## Security behavior

- Passwords are hashed with Node's `scrypt`; plaintext passwords are never stored.
- Login only accepts an existing registered account, and signup rejects an existing email.
- Verification and password codes are generated server-side, stored as hashes, expire after 10 minutes, allow five attempts, and enforce resend cooldowns.
- Resending generates a different six-digit code and invalidates the previous code only after the new email is accepted by the provider.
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

- new signup, duplicate signup, missing-account login, existing-account login, remember me, refresh, and logout;
- correct, wrong, expired, and resent verification codes;
- password reset and signed-in password change;
- avatar upload in profile, lobby, board, result, friends, chat, and call views;
- legal and cancelled premoves, including promotion and en passant;
- move/capture/check/checkmate/start/end sounds and the sound toggle;
- online chess, matchmaking, timers, friends, chat, call controls, ratings, username setup, and game review.
