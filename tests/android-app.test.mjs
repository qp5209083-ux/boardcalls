import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { createBoardCallServer } from "../server.mjs";

const root = new URL("../", import.meta.url);
const nativeOrigin = "https://app.boardcalls.com";
const certificate = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, "0")).join(":").toUpperCase();

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

async function startAndroidServer() {
  const dataDir = await mkdtemp(join(tmpdir(), "boardcall-android-test-"));
  const server = await createBoardCallServer({
    dataDir,
    environment: {
      NODE_ENV: "test",
      NATIVE_APP_ORIGINS: nativeOrigin,
      ANDROID_APP_LINK_SHA256_CERTS: certificate
    },
    sendEmail: async () => {}
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    dataDir,
    server,
    baseURL: `http://127.0.0.1:${server.address().port}`,
    websocketURL: `ws://127.0.0.1:${server.address().port}`
  };
}

test("Android project is a locked-down branded Capacitor app", async () => {
  const [config, manifest, gradle, runtime, browserApp, packageJSON, strings, androidBuilder, styles, launchBackground, nightLaunchBackground] = await Promise.all([
    source("capacitor.config.json"),
    source("android/app/src/main/AndroidManifest.xml"),
    source("android/app/build.gradle"),
    source("android-src/native-runtime.js"),
    source("app.js"),
    source("package.json"),
    source("android/app/src/main/res/values/strings.xml"),
    source("scripts/build-android-web.mjs"),
    source("android/app/src/main/res/values/styles.xml"),
    source("android/app/src/main/res/drawable/boardcalls_launch_background.xml"),
    source("android/app/src/main/res/drawable-night/boardcalls_launch_background.xml")
  ]);

  const parsedConfig = JSON.parse(config);
  const parsedPackage = JSON.parse(packageJSON);
  assert.equal(parsedConfig.appId, "com.boardcall.app");
  assert.equal(parsedConfig.appName, "BoardCalls");
  assert.equal(parsedConfig.webDir, "android-web");
  assert.equal(parsedConfig.server.hostname, "app.boardcalls.com");
  assert.equal(parsedConfig.server.androidScheme, "https");
  assert.equal(parsedConfig.server.cleartext, false);
  assert.equal(parsedConfig.server.url, undefined, "production must not use Capacitor's live-reload server.url");
  assert.equal(parsedConfig.server.errorPath, "offline.html");
  assert.equal(parsedConfig.plugins.SplashScreen.launchAutoHide, true);
  assert.equal(parsedConfig.plugins.SplashScreen.launchShowDuration, 1500);
  assert.equal(parsedConfig.plugins.SplashScreen.androidScaleType, "CENTER_INSIDE");
  assert.equal(parsedConfig.plugins.SplashScreen.showSpinner, false);

  for (const permission of ["INTERNET", "RECORD_AUDIO", "CAMERA", "MODIFY_AUDIO_SETTINGS", "POST_NOTIFICATIONS"]) {
    assert.match(manifest, new RegExp(`android\\.permission\\.${permission}`));
  }
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:screenOrientation="portrait"/);
  assert.match(manifest, /android:autoVerify="true"/);
  assert.match(manifest, /android:host="boardcalls\.com"/);
  assert.match(manifest, /android:pathPrefix="\/u\/"/);
  assert.match(manifest, /android:pathPrefix="\/profile\/"/);
  assert.match(gradle, /applicationId "com\.boardcall\.app"/);
  assert.match(gradle, /versionCode 3/);
  assert.match(gradle, /versionName "1\.1\.1"/);
  assert.match(gradle, /BOARDCALL_ANDROID_KEYSTORE_FILE/);
  assert.match(gradle, /releaseSigningReady/);
  assert.match(strings, /<string name="app_name">BoardCalls<\/string>/);
  assert.match(strings, /<string name="title_activity_main">BoardCalls<\/string>/);

  assert.match(runtime, /@capacitor\/network/);
  assert.match(runtime, /@capacitor\/app/);
  assert.match(runtime, /@capacitor\/push-notifications/);
  assert.match(runtime, /@capacitor\/status-bar/);
  assert.match(runtime, /boardcall:theme/);
  assert.match(runtime, /syncSystemBars\(document\.documentElement\.dataset\.themeVariant\)/);
  assert.match(runtime, /void hideSplash\(\)/);
  assert.match(runtime, /DOMContentLoaded/);
  assert.match(runtime, /window\.setTimeout\(hideSplash, 1200\)/);
  assert.match(runtime, /App\.addListener\("backButton"/);
  assert.match(runtime, /App\.addListener\("appUrlOpen"/);
  assert.match(browserApp, /credentials: apiOrigin \? "include"/);
  assert.match(browserApp, /url\.protocol = url\.protocol === "https:" \? "wss:" : "ws:"/);
  assert.match(browserApp, /You.re offline\. Check your internet connection\./);
  assert.ok(parsedPackage.scripts["android:sync"]);
  assert.ok(parsedPackage.scripts["android:apk"]);
  assert.ok(parsedPackage.scripts["android:aab"]);
  assert.match(parsedPackage.scripts["android:sync"], /android:assets/);
  assert.match(androidBuilder, /boardcalls-logo-light\.jpg/);
  assert.match(androidBuilder, /boardcalls-logo-dark\.jpg/);
  assert.match(androidBuilder, /prefers-color-scheme:dark/);
  assert.match(styles, /@drawable\/boardcalls_launch_background/);
  assert.doesNotMatch(styles, /@drawable\/splash/);
  assert.match(launchBackground, /android:width="144dp"/);
  assert.match(launchBackground, /@drawable\/boardcalls_splash_logo/);
  assert.match(nightLaunchBackground, /#030806/);

  const publicNativeSources = `${config}\n${manifest}\n${runtime}`;
  assert.doesNotMatch(publicNativeSources, /postgres(?:ql)?:\/\//i);
  assert.doesNotMatch(publicNativeSources, /BEGIN (?:RSA |EC )?PRIVATE KEY/);
  assert.doesNotMatch(publicNativeSources, /re_[A-Za-z0-9]{20,}/);
});

test("Android uses the approved BoardCalls artwork without modifying it", async () => {
  const digest = input => createHash("sha256").update(input).digest("hex");
  const [webLight, androidLight, splashLight, webDark, androidDark, splashDark] = await Promise.all([
    readFile(new URL("assets/boardcalls-logo-light.jpg", root)),
    readFile(new URL("android-assets/logo.jpg", root)),
    readFile(new URL("android/app/src/main/res/drawable-nodpi/boardcalls_splash_logo.jpg", root)),
    readFile(new URL("assets/boardcalls-logo-dark.jpg", root)),
    readFile(new URL("android-assets/logo-dark.jpg", root)),
    readFile(new URL("android/app/src/main/res/drawable-night-nodpi/boardcalls_splash_logo.jpg", root))
  ]);
  assert.equal(digest(androidLight), digest(webLight));
  assert.equal(digest(splashLight), digest(webLight));
  assert.equal(digest(androidDark), digest(webDark));
  assert.equal(digest(splashDark), digest(webDark));
});

test("trusted Android origin shares authenticated APIs and real-time connections safely", async t => {
  const app = await startAndroidServer();
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await new Promise(resolve => app.server.close(resolve));
    await rm(app.dataDir, { recursive: true, force: true });
  });

  const preflight = await fetch(`${app.baseURL}/api/auth/signup`, {
    method: "OPTIONS",
    headers: { Origin: nativeOrigin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), nativeOrigin);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");

  const signup = await fetch(`${app.baseURL}/api/auth/signup`, {
    method: "POST",
    headers: { Origin: nativeOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "android@boardcall.test", password: "BoardCalls123!", gender: "male", acceptedTerms: true })
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.headers.get("access-control-allow-origin"), nativeOrigin);
  assert.equal(signup.headers.get("access-control-allow-credentials"), "true");
  const cookie = signup.headers.get("set-cookie").split(";", 1)[0];

  const session = await fetch(`${app.baseURL}/api/auth/session`, {
    headers: { Origin: nativeOrigin, Cookie: cookie }
  });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).authenticated, true);
  assert.equal(session.headers.get("access-control-allow-origin"), nativeOrigin);

  const socialSocket = new WebSocket(`${app.websocketURL}/api/social-realtime`, {
    headers: { Origin: nativeOrigin, Cookie: cookie }
  });
  sockets.push(socialSocket);
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for native social WebSocket.")), 2_000);
    socialSocket.on("message", raw => {
      const message = JSON.parse(raw.toString());
      if (message.type !== "social-ready") return;
      clearTimeout(timer);
      resolve(message);
    });
    socialSocket.once("error", reject);
  });
  assert.equal(ready.type, "social-ready");
  socialSocket.close();

  const blocked = await fetch(`${app.baseURL}/api/profile/username`, {
    method: "PUT",
    headers: { Origin: "https://attacker.example", Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ username: "BlockedOrigin" })
  });
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).code, "ORIGIN_BLOCKED");

  const localHost = new URL(app.baseURL).host;
  const wrongScheme = await fetch(`${app.baseURL}/api/profile/username`, {
    method: "PUT",
    headers: { Origin: `https://${localHost}`, Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ username: "WrongScheme" })
  });
  assert.equal(wrongScheme.status, 403, "an origin with the right host but wrong scheme must remain blocked");
  assert.equal((await wrongScheme.json()).code, "ORIGIN_BLOCKED");

  const links = await fetch(`${app.baseURL}/.well-known/assetlinks.json`);
  assert.equal(links.status, 200);
  const statement = (await links.json())[0];
  assert.equal(statement.target.package_name, "com.boardcall.app");
  assert.deepEqual(statement.target.sha256_cert_fingerprints, [certificate]);
});
