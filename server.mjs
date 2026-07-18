import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createGame, playMove } from "./chess-engine.js";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const configuredPort = Number(process.env.PORT ?? 4173);
const host = process.env.HOST || "0.0.0.0";

if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const port = configuredPort;
const assetsRoot = join(root, "assets");
const publicFiles = new Set([
  "index.html",
  "styles.css",
  "app.js",
  "chess-engine.js",
  "analysis-worker.js"
].map((file) => join(root, file)));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8"
};

async function readJSON(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 250_000) throw new Error("Request body is too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function sendJSON(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, message) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(message);
}

const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self)");

  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "GET" && url.pathname === "/api/health") {
      return sendJSON(res, 200, { status: "ok" });
    }
    if (req.method === "POST" && url.pathname === "/api/validate-move") {
      const payload = await readJSON(req);
      const game = createGame(Number(payload.minutes) || 5);
      for (const savedMove of payload.history || []) {
        if (!playMove(game, savedMove)) return sendJSON(res, 409, { legal: false, reason: "Saved game history is invalid" });
      }
      const record = playMove(game, payload.move || {});
      if (!record) return sendJSON(res, 409, { legal: false, reason: "Move is illegal or promotion choice is missing" });
      return sendJSON(res, 200, {
        legal: true,
        move: { from: record.from, to: record.to, promotion: record.promotion || null, notation: record.notation },
        status: game.status,
        winner: game.winner
      });
    }
    if (url.pathname.startsWith("/api/")) return sendJSON(res, 404, { error: "Not found" });

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      return sendText(res, 405, "Method not allowed");
    }

    let requested;
    try {
      requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    } catch {
      return sendText(res, 400, "Invalid URL");
    }

    let filePath = resolve(root, `.${requested}`);
    if (!filePath.startsWith(`${root}${sep}`)) return sendText(res, 403, "Forbidden");

    let isAsset = filePath.startsWith(`${assetsRoot}${sep}`);
    const isPublicFile = publicFiles.has(filePath);
    const info = isAsset || isPublicFile ? await stat(filePath).catch(() => null) : null;
    if (!info?.isFile()) {
      const acceptsHTML = req.headers.accept?.includes("text/html");
      if (!extname(requested) && acceptsHTML) {
        filePath = join(root, "index.html");
        isAsset = false;
      } else {
        return sendText(res, 404, "Not found");
      }
    }

    const body = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": mime[extname(filePath)] || "application/octet-stream",
      "Cache-Control": isAsset ? "public, max-age=604800" : "no-cache"
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch (error) {
    console.error(error);
    sendText(res, 500, "BoardCall server error");
  }
});

export { server };

server.listen(port, host, () => {
  console.log(`BoardCall is listening on http://${host}:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
  });
}
