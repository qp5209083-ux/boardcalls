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
  const mobileStage = app.slice(app.indexOf("function cameraControlLabel"), app.indexOf("function connectionIndicatorHTML"));
  const gameView = app.slice(app.indexOf("function gameView()"), app.indexOf("function practiceResultActionsHTML"));
  const mobileCSS = styles.slice(styles.indexOf("@media (max-width: 900px)"), styles.indexOf("@media (max-width: 620px)"));

  assert.match(index, /viewport-fit=cover/);
  assert.match(app, /app-shell \$\{state\.view === "game" \? "is-game-view" : ""\}/);
  assert.match(mobileStage, /const videoActive = remoteActive \|\| localActive/);
  assert.match(mobileStage, /videoActive \? `<div class="mobile-call-video-stage/);
  assert.match(mobileStage, /localActive && remoteActive \? "two-up" : "single"/);
  assert.doesNotMatch(mobileStage, /mobile-call-pip|mobile-call-main/);
  assert.match(mobileStage, /playsinline webkit-playsinline/);
  assert.match(app, /querySelectorAll\('\[data-call-media="local"\]'\)/);
  assert.match(app, /querySelectorAll\('\[data-call-media="remote"\]'\)/);
  assert.ok(gameView.indexOf("${mobileCallStageHTML()}") < gameView.indexOf('<section class="board-wrap">'));
  assert.match(mobileCSS, /\.app-shell\.is-game-view \.mobile-nav\s*\{\s*display:\s*none/);
  assert.match(mobileCSS, /\.mobile-call-stage\s*\{[^}]*order:\s*2/);
  assert.match(mobileCSS, /\.mobile-call-video-stage\.two-up\s*\{[^}]*grid-template-columns:\s*repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(mobileCSS, /\.mobile-call-video\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*3[^}]*border:\s*2px solid/);
  assert.match(mobileCSS, /\.board-wrap\s*\{[^}]*order:\s*3/);
  assert.match(mobileCSS, /\.game-panel\s*\{[^}]*order:\s*4/);
});

test("the upper mobile stage renders every real camera combination without empty video boxes", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const mobileStage = app.slice(app.indexOf("function cameraControlLabel"), app.indexOf("function connectionIndicatorHTML"));
  const context = {
    state: {
      setup: { type: "online", mode: "call" },
      call: { status: "connected", peerPresent: true, mic: true, camera: false, cameraStatus: "off", remoteCamera: false, endedByUser: false, needsPlayback: false, needsVideoPlayback: false, error: "" },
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
  assert.match(localOnly, /mobile-call-video-stage single/);
  assert.match(localOnly, /mobile-local-call-media/);
  assert.doesNotMatch(localOnly, /mobile-remote-call-media/);
  assert.doesNotMatch(localOnly, /mobile-call-main/);

  context.state.call.camera = false;
  context.state.call.remoteCamera = true;
  const remoteOnly = context.renderMobileCallStage();
  assert.match(remoteOnly, /mobile-remote-call-media/);
  assert.doesNotMatch(remoteOnly, /mobile-local-call-media/);
  assert.match(remoteOnly, /mobile-call-video-stage single/);

  context.state.call.camera = true;
  const bothCameras = context.renderMobileCallStage();
  assert.match(bothCameras, /mobile-remote-call-media/);
  assert.match(bothCameras, /mobile-local-call-media/);
  assert.match(bothCameras, /mobile-call-video-stage two-up/);
  assert.doesNotMatch(bothCameras, /mobile-call-pip/);
});

test("Call Mode includes mobile playback recovery and glare-safe cross-device negotiation", async () => {
  const [app, realtime, env] = await Promise.all([
    readFile(new URL("../app.js", import.meta.url), "utf8"),
    readFile(new URL("../realtime-service.mjs", import.meta.url), "utf8"),
    readFile(new URL("../.env.example", import.meta.url), "utf8")
  ]);

  assert.match(app, /Tap to enable call audio/g);
  assert.match(app, /Tap to resume video/g);
  assert.match(app, /remote-call-audio[^>]*autoplay playsinline webkit-playsinline/);
  assert.match(app, /remoteAudio\.muted = state\.call\.deafened/);
  assert.match(app, /remoteAudio\.volume = state\.call\.deafened \? 0 : 1/);
  assert.match(app, /Microphone access is required for voice chat\./);
  assert.match(app, /Camera access was denied\. Audio call will continue\./);
  assert.match(app, /state\.call\.remoteCameraSignaled = Boolean\(message\.camera\)/);
  assert.match(app, /state\.call\.remoteCamera = state\.call\.remoteCameraSignaled && Boolean\(liveRemoteCameraTrack\(\)\)/);
  assert.match(app, /state\.call\.remoteCamera = enabled && state\.call\.remoteCameraSignaled/);
  assert.match(app, /offerCollision/);
  assert.match(app, /setLocalDescription\(\{ type: "rollback" \}\)/);
  assert.match(app, /pendingCandidates\.push\(signal\.candidate\)/);
  assert.match(app, /pendingCandidates\.splice\(0\)/);
  assert.match(app, /peer\.restartIce\(\)/);
  assert.match(app, /oniceconnectionstatechange/);
  assert.match(app, /restoreCallAfterForeground/);
  assert.match(app, /cameraTrack\.onmute/);
  assert.match(app, /cameraTrack\.onunmute/);
  assert.match(app, /cameraTrack\.onended/);
  assert.match(app, /callRuntime\.cameraDesired && !liveLocalCameraTrack\(\)/);
  assert.match(app, /await callRuntime\.videoSender\?\.replaceTrack\(null\)/);
  assert.match(app, /state\.game\?\.status === "active" \|\| state\.resultVisible/);
  assert.match(app, /facingMode: \{ ideal: "user" \}/);
  assert.match(realtime, /match\.mode !== "call"/);
  assert.match(realtime, /opponentsFor\(socket\)/);
  assert.match(env, /^STUN_URLS=/m);
  assert.match(env, /^TURN_URLS=$/m);
  assert.match(env, /^TURN_SHARED_SECRET=$/m);
  assert.doesNotMatch(env, /TURN_(?:SHARED_SECRET|CREDENTIAL)=\S+/);
});
