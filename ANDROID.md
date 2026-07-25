# BoardCalls Android

BoardCalls Android is a Capacitor 8 client for the existing BoardCalls service. It is not a separate product or data silo.

## Architecture

The APK bundles the existing HTML, CSS, chess engine, Practice worker, analysis worker, and application code. Capacitor provides the Android shell and native lifecycle/network integrations.

```text
BoardCalls Android (https://app.boardcalls.com local WebView origin)
        | HTTPS API + secure HttpOnly session cookie
        | WSS game/social channels + WebRTC signaling
        v
https://boardcalls.com (existing Node service)
        |
        v
Existing Neon PostgreSQL, matchmaking, ratings, friends, games and notifications
```

`server.url` is deliberately not used. It is intended for live reload, while the release APK serves bundled assets from Capacitor's secure local origin. `APP_API_URL` defaults to `https://boardcalls.com`; it is converted to WSS by the shared frontend for real-time channels. The APK never connects to Neon or Resend directly.

Authentication continues to use the server's secure `HttpOnly` session cookie in Android WebView's cookie store. Passwords, database credentials, email keys, TURN shared secrets, and session tokens are not stored in JavaScript or bundled configuration.

## Google OAuth and deep links

Google OAuth uses the system browser instead of the embedded WebView because Google blocks embedded WebView authentication. The flow:

1. The `oauthButtonsHTML()` helper in `app.js` creates an absolute `<a href="https://boardcalls.com/api/auth/oauth/google/start?platform=android">` link for native builds.
2. `native-runtime.js` intercepts clicks on OAuth links and opens them with `window.open(url, "_system")` in the system browser.
3. The server's OAuth start route encodes the platform in the OAuth `state` parameter.
4. After Google authentication, the callback route detects `state=platform%3Dandroid` and redirects to a custom deep link: `boardcalls://auth/callback?token=PENDING_TOKEN`.
5. The Android manifest includes an intent filter for the `boardcalls://` scheme with host `auth` and path prefix `/callback`.
6. When the system browser navigates to `boardcalls://auth/callback`, Android opens the BoardCalls app. The `native-runtime.js` `publishDeepLink` function detects the OAuth callback, fires a `boardcall:native-oauth-callback` event with the token.
7. `app.js` listens for this event, calls `POST /api/auth/native/exchange` with the token, and receives either a session (existing user), a `needsOnboarding` flag (new user), or a `needsAccountLinking` flag (email match).

The pending OAuth token is a server-side hashed value that expires after 15 minutes. The exchange endpoint (`/api/auth/native/exchange`) validates the token, finds or creates the appropriate state, and returns the result. No Google tokens, session tokens, or secrets are ever placed in the deep link URL.

### Custom scheme configuration

The custom URL scheme `boardcalls://auth/callback` is registered in `android/app/src/main/AndroidManifest.xml`:

```xml
<intent-filter>
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="boardcalls" android:host="auth" android:pathPrefix="/callback" />
</intent-filter>
```

No additional Google Cloud Console configuration is needed — the redirect URI registered with Google remains `https://boardcalls.com/api/auth/oauth/google/callback`. Only the final redirect from the server to the app uses the custom scheme.

## Project identity

- App name: `BoardCalls`
- Application/package ID: `com.boardcall.app`
- Version name: `1.1.1`
- Version code: `3`
- Minimum Android API: 24
- Target/compile Android API: 36
- Default orientation: portrait
- Icon and splash sources: the approved `android-assets/logo.jpg` and `android-assets/logo-dark.jpg` BoardCalls artwork

## Prerequisites

Install:

- Node.js 22 or newer for Capacitor 8 tooling
- Android Studio with Android SDK Platform 36 and Build Tools 36
- Java 21

The BoardCalls Node server itself remains compatible with the version declared in `package.json`, but the Android toolchain should use Node 22+.

## Build and open the project

From the repository root:

```powershell
npm install
npm run build
npm test
npm run android:sync
npm run android:assets
npm run android:open
```

`android:sync` rebuilds `android-web`, bundles the native runtime, synchronizes Capacitor plugins, and deterministically regenerates the native light/dark icon and splash resources from the approved artwork.

Android launchers do not consistently switch an app icon at runtime with the selected in-app theme. BoardCalls therefore uses the light artwork as the stable launcher icon, while Android night splash resources and all in-app/loading logos switch to the dark artwork automatically.

The native launch screen uses a fixed-size centered logo instead of stretching the artwork to the device viewport. Capacitor auto-hides it after 1.5 seconds, while the bundled runtime also dismisses it immediately with lifecycle-event and timeout fallbacks so a missed WebView event cannot leave the app stuck on the splash.

The production service URL is the default. To target a different HTTPS staging deployment for a test build:

```powershell
$env:APP_API_URL="https://staging.boardcalls.com"
$env:APP_PUBLIC_URL="https://staging.boardcalls.com"
npm run android:sync
```

Do not use localhost or HTTP for a production build. WebRTC, cookies, and production transport require secure origins.

## APK and AAB outputs

With Java and the Android SDK configured:

```powershell
npm run android:apk
npm run android:aab
```

Expected outputs:

- Debug APK: `android/app/build/outputs/apk/debug/app-debug.apk`
- Release AAB: `android/app/build/outputs/bundle/release/app-release.aab`

You can also use Android Studio:

1. Run `npm run android:sync`.
2. Run `npm run android:open`.
3. Select **Build > Build APK(s)** for a debug APK.
4. Select **Build > Generate Signed Bundle / APK** for a Play-ready signed APK or AAB.

The `Android build` GitHub Actions workflow runs the web/server checks, syncs Capacitor, builds a debug APK and release AAB, and uploads both in the `boardcalls-android-<commit>` workflow artifact. CI artifacts are for review/testing until a production upload key is configured.

## Release signing

No signing key or password is committed.

Create an upload key locally in Android Studio or with Java's `keytool`, then choose one of these safe configurations:

1. Copy `android/keystore.properties.example` to `android/keystore.properties`, point it at the local keystore, and fill in local values. The real file and all `*.jks`/`*.keystore` files are ignored by Git.
2. In CI, provide these as encrypted secrets/environment variables:

   - `BOARDCALL_ANDROID_KEYSTORE_FILE`
   - `BOARDCALL_ANDROID_KEYSTORE_PASSWORD`
   - `BOARDCALL_ANDROID_KEY_ALIAS`
   - `BOARDCALL_ANDROID_KEY_PASSWORD`

When all four values are present, Gradle signs the release build. Without them, the release bundle is intentionally unsigned.

## Production backend configuration

Set this explicitly on the existing BoardCalls Render service:

```text
NATIVE_APP_ORIGINS=https://app.boardcalls.com
```

The server only reflects that exact trusted origin and allows credentials for it. Website same-origin requests continue unchanged. State-changing requests and WebSocket upgrades from other cross-origins remain blocked.

Keep all existing server-only variables on Render, including `DATABASE_URL`, email provider keys, and TURN shared secrets. None belong in the Android project.

## Camera, microphone and Call Mode

The manifest declares `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, and `INTERNET`. Camera and microphone hardware are optional so installation is not restricted to a particular device class.

The existing Call Mode remains the implementation:

- microphone permission is requested by `getUserMedia` when Call Mode starts;
- camera permission is requested only when the user turns on video;
- the front camera is preferred;
- audio/video use the existing peer-to-peer WebRTC connection;
- SDP/ICE use the existing authenticated match WebSocket;
- TURN credentials continue to come from the server's authenticated RTC configuration endpoint;
- denying camera keeps audio active, and denying microphone shows the existing BoardCalls error instead of crashing.

Physical cross-network media tests are required before a Play Store release, particularly Android-to-PC, Android-to-mobile-browser, and Android-to-Android with a TURN relay candidate.

## Notifications

Existing in-app friend, challenge, rematch, presence, and game notifications work through the same authenticated real-time channels.

Capacitor Push Notifications is installed and a permission/registration bridge is exposed as `window.BoardCallsNativePush`. FCM delivery is intentionally not faked. To add remote push later:

1. Create a Firebase Android app for `com.boardcall.app`.
2. Put `google-services.json` in `android/app/` locally or through an encrypted CI secret. It is ignored by Git.
3. Add a server-side device-token registration table/API and a trusted FCM sender.
4. Request permission from a clear user action and call the prepared registration bridge.

Until that server work and Firebase credential are configured, only the fully functional in-app real-time notifications are promised.

## Android App Links

The manifest prepares verified links for:

- `https://boardcalls.com/u/:username`
- `https://boardcalls.com/profile/:username`
- the same paths on `www.boardcalls.com`

The server exposes `/.well-known/assetlinks.json` only after the signing fingerprint is configured. Add the public SHA-256 certificate fingerprint to Render:

```text
ANDROID_APP_LINK_SHA256_CERTS=AA:BB:...:FF
```

Multiple public fingerprints can be comma-separated, for example for an upload/debug certificate and the Google Play app-signing certificate. This fingerprint is public metadata, not a private key. Game/invite links are not claimed until those deployed web routes exist.

## Navigation and offline behavior

- Android back closes the current modal/result first.
- Back during an active game opens the existing resign confirmation instead of closing the app.
- Back from profiles/settings returns through history; back at the app root minimizes the app.
- App foregrounding reconnects the real-time game/social connection and restores Call Mode when appropriate.
- The Network plugin and browser events show `You’re offline. Check your internet connection.` when disconnected.
- Backend startup/failure shows `BoardCalls is temporarily unavailable. Try again.` with a Retry action.
- A bundled branded `offline.html` prevents a blank WebView error page.

## Required release QA

Automated tests cover the Android configuration, exact trusted-origin CORS, authenticated native session reuse, native-origin WebSocket access, hostile-origin rejection, deep-link metadata, secure transport configuration, and all existing BoardCalls web/server regressions.

Before releasing, use at least two real accounts and physical devices to verify:

- web signup to Android login, Android signup to web login, password reset, welcome email and Remember Me;
- Android-to-PC, Android-to-mobile-web and Android-to-Android matchmaking/moves/timers/premoves/promotion/rematch;
- microphone and camera in both directions on separate networks with TURN;
- friends, presence, challenges, match history, profile pictures, ratings and notifications shared across clients;
- Practice and Game Review performance on low/mid-range Android hardware;
- process background/foreground, network loss/recovery, keyboard overlap, safe areas and back behavior;
- signed App Links after the release certificate fingerprint is deployed.

No automated test can truthfully replace the physical-device WebRTC and Google Play signing checks.
