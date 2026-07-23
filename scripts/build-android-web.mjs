import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const output = resolve(root, "android-web");
const apiOrigin = new URL(process.env.APP_API_URL || "https://boardcalls.com").origin;
const publicOrigin = new URL(process.env.APP_PUBLIC_URL || "https://boardcalls.com").origin;

if (apiOrigin.startsWith("http:") && process.env.NODE_ENV === "production") {
  throw new Error("Android production builds require an HTTPS APP_API_URL.");
}

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "assets"), { recursive: true });
await mkdir(resolve(output, "stockfish"), { recursive: true });

const webFiles = [
  "styles.css",
  "theme-init.js",
  "i18n.js",
  "board-themes.js",
  "boot.js",
  "app.js",
  "board-drawing.js",
  "chess-engine.js",
  "analysis-worker.js",
  "practice-worker.js",
  "offline-practice-engine.js"
];
await Promise.all(webFiles.map(file => cp(resolve(root, file), resolve(output, file))));
await cp(resolve(root, "assets"), resolve(output, "assets"), { recursive: true });
await Promise.all([
  cp(resolve(root, "node_modules", "stockfish", "bin", "stockfish-18-lite-single.js"), resolve(output, "stockfish", "stockfish-18-lite-single.js")),
  cp(resolve(root, "node_modules", "stockfish", "bin", "stockfish-18-lite-single.wasm"), resolve(output, "stockfish", "stockfish-18-lite-single.wasm")),
  cp(resolve(root, "node_modules", "stockfish", "Copying.txt"), resolve(output, "stockfish", "Copying.txt")),
  cp(resolve(root, "THIRD_PARTY_NOTICES.md"), resolve(output, "stockfish", "THIRD_PARTY_NOTICES.md"))
]);

const index = await readFile(resolve(root, "index.html"), "utf8");
const nativeIndex = index.replace(
  '<script type="module" src="/app.js"></script>',
  '<script type="module" src="/native-runtime.js"></script>\n    <script type="module" src="/app.js"></script>'
);
if (nativeIndex === index) throw new Error("Could not inject the BoardCalls native runtime.");
await writeFile(resolve(output, "index.html"), nativeIndex);

await build({
  entryPoints: [resolve(root, "android-src", "native-runtime.js")],
  outfile: resolve(output, "native-runtime.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
  sourcemap: false,
  define: {
    __BOARDCALL_API_ORIGIN__: JSON.stringify(apiOrigin),
    __BOARDCALL_PUBLIC_ORIGIN__: JSON.stringify(publicOrigin)
  }
});

const offlineHTML = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0b211a"><title>BoardCalls - Offline</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));background:radial-gradient(circle at 50% 15%,#e1f7ee,transparent 32rem),#f7faf8;color:#0c201a;font-family:Inter,system-ui,sans-serif}.card{width:min(100%,390px);padding:34px;border:1px solid #dce8e3;border-radius:24px;background:#fff;box-shadow:0 18px 50px rgba(12,48,37,.1);text-align:center}.logo{width:76px;height:76px;border-radius:20px;object-fit:contain}.brand{font-size:26px;font-weight:850}.brand i{color:#0aa36c;font-style:normal}h1{font-size:22px;margin:24px 0 8px}p{color:#687a74;line-height:1.55}button{min-height:48px;width:100%;margin-top:14px;border:0;border-radius:13px;background:#078b5c;color:#fff;font:inherit;font-weight:800}@media(prefers-color-scheme:dark){body{background:radial-gradient(circle at 50% 15%,#123b2f,transparent 32rem),#030806;color:#f1faf6}.card{border-color:#24483c;background:#081b16;box-shadow:0 18px 50px rgba(0,0,0,.42)}p{color:#a8bbb4}}
</style></head><body><main class="card"><picture><source media="(prefers-color-scheme: dark)" srcset="/assets/boardcalls-logo-dark.jpg"><img class="logo" src="/assets/boardcalls-logo-light.jpg" alt="BoardCalls"></picture><div class="brand">Board<i>Calls</i></div><h1>You’re offline.</h1><p>Online features need a connection, but Practice against locally installed bots remains available.</p><button type="button" onclick="location.href='/practice'">Play Offline vs Bot</button></main></body></html>`;
await writeFile(resolve(output, "offline.html"), offlineHTML);

console.log(`BoardCalls Android web assets built for ${apiOrigin}`);
