import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createBoardCallServer } from "../server.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

async function startServer(environment = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-legal-test-"));
  const server = await createBoardCallServer({ dataDir, environment: { NODE_ENV: "test", ...environment } });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return {
    baseURL: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise(resolve => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    }
  };
}

test("legal routes work directly in production-style navigation", async t => {
  const app = await startServer({ PRIVACY_CONTACT_EMAIL: "rights@boardcalls.com" });
  t.after(() => app.close());

  for (const route of ["/privacy-policy", "/terms-of-play", "/cookies"]) {
    const response = await fetch(`${app.baseURL}${route}`, { headers: { Accept: "text/html" } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /text\/html/);
    assert.match(await response.text(), /<title>BoardCalls/);
  }

  const config = await fetch(`${app.baseURL}/api/config`);
  assert.equal(config.status, 200);
  const configPayload = await config.json();
  assert.equal(configPayload.privacyContactEmail, "rights@boardcalls.com");
  assert.ok(configPayload.countries.some(country => country.code === "BE" && country.name === "Belgium"));
});

test("signup agreement links and policy content stay connected", async () => {
  const appSource = await readFile(join(root, "app.js"), "utf8");

  assert.match(appSource, /href="\/terms-of-play" data-route="termsOfPlay">Terms of Play<\/a>/);
  assert.match(appSource, /href="\/privacy-policy" data-route="privacyPolicy">Privacy Policy<\/a>/);
  assert.match(appSource, /href="\/cookies" data-route="cookieNotice">Cookie Notice<\/a>/);
  assert.match(appSource, /You must agree to the Terms of Play and Privacy Policy to continue\./);
  assert.doesNotMatch(appSource, /name="terms"[^>]*required/);
  assert.match(appSource, /legal\.lastUpdated.*July 19, 2026/);
  assert.match(appSource, /legal\.privacySubtitle/);
  assert.match(appSource, /privacy@boardcalls\.com/);
  assert.match(appSource, /boardcalls\.cookieNotice\.v1/);
  assert.doesNotMatch(appSource, /Green Gambit/i);
});
