# BoardCall

BoardCall is a browser chess application served by a small Node.js server. The frontend is plain HTML, CSS, and JavaScript; there is no bundler and no third-party runtime dependency.

## Hosting requirement

Use **Node.js hosting**, not static-only hosting, for the application as it currently exists.

The HTML, CSS, images, `app.js`, `chess-engine.js`, and `analysis-worker.js` are static-compatible. However, live play sends moves to `POST /api/validate-move`, which is implemented by `server.mjs`. A static host cannot run that endpoint, so move validation would fail unless the API were moved to a serverless function or another backend.

Supported runtime: Node.js 18 or newer.

## Local production check

From the folder that contains this README:

```powershell
npm install
npm run build
npm test
$env:PORT=4173
$env:HOST="127.0.0.1"
npm start
```

Then open `http://127.0.0.1:4173` and check `http://127.0.0.1:4173/api/health`. The health endpoint should return:

```json
{"status":"ok"}
```

`npm run build` performs production syntax checks. It does not create a bundle because the browser loads the app's native ES modules directly.

## Deploy with GoDaddy Node.js Hosting

GoDaddy Node.js Hosting is the most direct option when both the hosting and domain should remain in GoDaddy. At the time of writing, GoDaddy labels this product as beta.

1. Run the local production check above and stop the local server with `Ctrl+C`.
2. Create a ZIP whose root contains `package.json`, `server.mjs`, `index.html`, `app.js`, `chess-engine.js`, `analysis-worker.js`, `styles.css`, `assets/`, and `tests/`.
3. Do not include `node_modules/`, `.env`, log files, passwords, API keys, or access tokens. The included `.gitignore` excludes these local files.
4. In GoDaddy, open **Node.js Hosting**, choose **Upload ZIP**, select the archive, and choose **Deploy**.
5. Wait for deployment to finish, then open the private preview URL.
6. Verify both the preview homepage and `/api/health` on that preview domain.
7. In the app settings, connect the GoDaddy domain. Use the domain at its root, for example `example.com`, so the frontend and `/api` remain on the same origin.
8. Select **Publish Now**.
9. Open `https://example.com`, play a legal move, refresh the page, and verify `https://example.com/api/health` returns `{"status":"ok"}`.

GoDaddy supplies `PORT`; do not add a fixed production port. No application secret is required for this prototype. If secrets are introduced later, store them in the hosting environment settings and read them through `process.env`.

Official GoDaddy instructions: [deploy a Node.js app](https://www.godaddy.com/en-uk/help/deploy-your-ai-created-app-with-godaddy-nodejs-hosting-42908).

## Deploy with another Node.js host and keep the domain at GoDaddy

Any managed host that can run Node.js 18+ and keep a web process running will work.

Configure the hosting service with these exact project settings:

| Setting | Value |
| --- | --- |
| Project/root directory | Folder containing `package.json` |
| Runtime | Node.js 18 or newer |
| Install command | `npm install` |
| Build command | `npm run build` |
| Start command | `npm start` |
| Health-check path | `/api/health` |
| Environment | `NODE_ENV=production` |

The hosting platform must pass its assigned port in `PORT`. The server binds to `0.0.0.0` by default, which is required by most managed hosts.

After the host gives you its custom-domain DNS values:

1. Sign in to the GoDaddy **Domain Portfolio**.
2. Select the domain, then select **DNS**.
3. Copy the records supplied by the host exactly. Usually this means one of the following:
   - If the host gives an IPv4 address, create or edit an **A** record with **Name** `@` and **Value** set to that IP address.
   - If the host gives a hostname, create or edit a **CNAME** record with **Name** `www` and **Value** set to that hostname. Do not include `https://` or a path.
4. Remove only conflicting `@` or `www` records. Do not change MX or TXT records used by email.
5. In the hosting dashboard, add both `example.com` and `www.example.com`, choose the preferred domain, and enable its managed HTTPS certificate.
6. If the provider asks for custom nameservers instead of DNS records, change nameservers only after checking that any existing email DNS records have also been recreated at the new DNS provider.
7. DNS changes often appear within an hour but can take up to 48 hours globally.

GoDaddy DNS references: [A records](https://www.godaddy.com/en-uk/help/add-or-edit-an-a-record-42546), [CNAME records](https://www.godaddy.com/en-uk/help/add-a-cname-record-19236), and [nameservers](https://www.godaddy.com/en-uk/help/change-my-domain-nameservers-664).

## Production behavior

- `npm start` runs `server.mjs`.
- `npm run build` checks all server and frontend JavaScript for syntax errors.
- Static files and browser modules use production-safe same-origin root paths.
- API requests remain same-origin at `/api/validate-move`.
- Unknown API and asset paths return 404; extensionless browser routes fall back to `index.html`.
- `/api/health` is available for platform health checks.
- The server uses `process.env.PORT` and optional `process.env.HOST`.
- Common security headers are included, and internal server errors are not sent to the browser.

## Current product limitations

This is still a high-fidelity prototype. Authentication, durable game storage, internet-scale matchmaking, anti-cheat, and real WebRTC signaling are not yet implemented as production backend services. Same-device friend-game updates currently use `BroadcastChannel`, so deploying the app does not by itself create cross-device multiplayer.

GitHub connection test for BoardCall.
