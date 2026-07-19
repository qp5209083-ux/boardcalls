import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("Call Mode uses a collapsible upper mobile video stage and game-only navigation", async () => {
  const [app, styles, index] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8"),
    readFile(new URL("../index.html", import.meta.url), "utf8")
  ]);
  const mobileStage = app.slice(app.indexOf("function mobileCallStageHTML"), app.indexOf("function connectionIndicatorHTML"));
  const gameView = app.slice(app.indexOf("function gameView()"), app.indexOf("function practiceResultActionsHTML"));
  const mobileCSS = styles.slice(styles.indexOf("@media (max-width: 900px)"), styles.indexOf("@media (max-width: 620px)"));

  assert.match(index, /viewport-fit=cover/);
  assert.match(app, /app-shell \$\{state\.view === "game" \? "is-game-view" : ""\}/);
  assert.match(mobileStage, /const videoActive = remoteActive \|\| localActive/);
  assert.match(mobileStage, /videoActive \? `<div class="mobile-call-video-stage/);
  assert.match(mobileStage, /const localVideo = localActive \?[\s\S]*remoteActive \? "mobile-call-pip" : "mobile-call-main"/);
  assert.match(mobileStage, /localActive && !remoteActive \? "local-only"/);
  assert.match(mobileStage, /playsinline webkit-playsinline/);
  assert.match(app, /querySelectorAll\('\[data-call-media="local"\]'\)/);
  assert.match(app, /querySelectorAll\('\[data-call-media="remote"\]'\)/);
  assert.ok(gameView.indexOf("${mobileCallStageHTML()}") < gameView.indexOf('<section class="board-wrap">'));
  assert.match(mobileCSS, /\.app-shell\.is-game-view \.mobile-nav\s*\{\s*display:\s*none/);
  assert.match(mobileCSS, /\.mobile-call-stage\s*\{[^}]*order:\s*2/);
  assert.match(mobileCSS, /\.board-wrap\s*\{[^}]*order:\s*3/);
  assert.match(mobileCSS, /\.game-panel\s*\{[^}]*order:\s*4/);
});

test("the upper mobile stage renders every real camera combination without empty video boxes", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const mobileStage = app.slice(app.indexOf("function mobileCallStageHTML"), app.indexOf("function connectionIndicatorHTML"));
  const context = {
    state: {
      setup: { type: "online", mode: "call" },
      call: { status: "connected", peerPresent: true, mic: true, camera: false, remoteCamera: false, endedByUser: false, needsPlayback: false, error: "" },
      user: { username: "MobilePlayer" }
    },
    callRuntime: { localStream: {} },
    opponent: () => ({ username: "RemotePlayer", avatar: "" }),
    profileAvatar: () => "<span>remote avatar</span>",
    profileName: value => value,
    avatar: () => "<span>local avatar</span>",
    icon: () => "<svg></svg>",
    escapeHTML: value => value
  };
  vm.runInNewContext(`${mobileStage}\nthis.renderMobileCallStage = mobileCallStageHTML;`, context);

  const audioOnly = context.renderMobileCallStage();
  assert.match(audioOnly, /audio-only/);
  assert.doesNotMatch(audioOnly, /mobile-call-video-stage/);

  context.state.call.camera = true;
  const localOnly = context.renderMobileCallStage();
  assert.match(localOnly, /mobile-call-video-stage local-only/);
  assert.match(localOnly, /mobile-local-call-media/);
  assert.doesNotMatch(localOnly, /mobile-remote-call-media/);
  assert.match(localOnly, /mobile-call-main/);

  context.state.call.camera = false;
  context.state.call.remoteCamera = true;
  const remoteOnly = context.renderMobileCallStage();
  assert.match(remoteOnly, /mobile-remote-call-media/);
  assert.doesNotMatch(remoteOnly, /mobile-local-call-media/);
  assert.match(remoteOnly, /mobile-call-main/);

  context.state.call.camera = true;
  const bothCameras = context.renderMobileCallStage();
  assert.match(bothCameras, /mobile-remote-call-media/);
  assert.match(bothCameras, /mobile-local-call-media/);
  assert.match(bothCameras, /mobile-call-pip/);
});

test("Call Mode includes mobile playback recovery and glare-safe cross-device negotiation", async () => {
  const [app, realtime, env] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../realtime-service.mjs", import.meta.url), "utf8"),
    readFile(new URL("../.env.example", import.meta.url), "utf8")
  ]);

  assert.match(app, /Tap to enable call audio/g);
  assert.match(app, /remote-call-audio[^>]*autoplay playsinline webkit-playsinline/);
  assert.match(app, /remoteAudio\.muted = false/);
  assert.match(app, /remoteAudio\.volume = 1/);
  assert.match(app, /Microphone access is required for voice chat\./);
  assert.match(app, /Camera access was denied\. Audio call will continue\./);
  assert.match(app, /state\.call\.remoteCamera = Boolean\(message\.camera\)/);
  assert.match(app, /offerCollision/);
  assert.match(app, /setLocalDescription\(\{ type: "rollback" \}\)/);
  assert.match(app, /pendingCandidates\.push\(signal\.candidate\)/);
  assert.match(app, /pendingCandidates\.splice\(0\)/);
  assert.match(app, /peer\.restartIce\(\)/);
  assert.match(app, /oniceconnectionstatechange/);
  assert.match(app, /restoreCallAfterForeground/);
  assert.match(app, /facingMode: \{ ideal: "user" \}/);
  assert.match(realtime, /match\.mode !== "call"/);
  assert.match(realtime, /opponentsFor\(socket\)/);
  assert.match(env, /^STUN_URLS=/m);
  assert.match(env, /^TURN_URLS=$/m);
  assert.match(env, /^TURN_SHARED_SECRET=$/m);
  assert.doesNotMatch(env, /TURN_(?:SHARED_SECRET|CREDENTIAL)=\S+/);
});
