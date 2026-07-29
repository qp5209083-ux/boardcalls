# BoardCalls Android

Fresh Capacitor Android application rebuilt from scratch.

## Architecture

```text
BoardCalls Android APK (bundled web assets)
    | HTTPS API + cookie-based session auth
    | WSS game/social + WebRTC signaling
    v
https://boardcalls.com (existing Node.js service)
    | PostgreSQL, matchmaking, ratings, friends, games
    v
Neon PostgreSQL
```

The APK bundles the existing BoardCalls HTML, CSS, chess engine, analysis worker, practice worker, and Stockfish WASM engine. Capacitor provides the Android shell with native lifecycle, keyboard, network, splash screen, and status bar integrations.

### Local vs Remote

The app bundles web assets locally for the chess UI, rules engine, and offline bot. Online features (authentication, matchmaking, ratings, friends, WebRTC) connect to the production API at `https://boardcalls.com`. Never loads assets from a CDN or downloads the engine post-install.

## Files Removed from Previous Implementation

Prior Android/APK implementation was removed entirely:

- `android/` — Old Capacitor project directory with Gradle build system, Java source, resources, manifests, intent filters
- `android-src/` — Old native runtime source
- `android-assets/` — Old icon/splash source images
- `scripts/build-android-web.mjs` — Old web build script
- `scripts/run-android-gradle.mjs` — Old Gradle runner
- `capacitor.config.json` — Old Capacitor configuration
- `ANDROID.md` — Old Android documentation
- `.github/workflows/android-build.yml` — Old CI workflow
- `tests/android-app.test.mjs` — Old Android tests
- `BoardCalls-offline-bot-debug.apk` — Committed binary artifact
- `BoardCalls-offline-bot-release.aab` — Committed binary artifact
- All `android-web/` tracked build outputs

## Prerequisites

- **Node.js**: 22.9.0 or newer
- **npm**: 11.16.0
- **JDK**: 17 or newer (OpenJDK recommended)
- **Android Studio**: Hedgehog (2023.1) or newer
- **Android SDK**: API 34+ with Build Tools 34+
- **Gradle**: handled by the wrapper in `android/gradlew`

## Fresh Capacitor Setup

From the repository root:

```powershell
# 1. Install dependencies
npm ci

# 2. Add Capacitor Android platform (generates android/ directory)
npx cap add android --app-id com.boardcalls.app --app-name BoardCalls

# 3. Build web assets for the APK
npm run android:web

# 4. Sync Capacitor
npm run android:sync

# 5. Open in Android Studio
npm run android:open
```

The web CI gate validates the production Android web bundle. A native Gradle gate must be added with the native rebuild because this repository does not yet contain the Gradle wrapper and complete Android project required for a clean-checkout native build.

## Build the APK

```powershell
# Debug APK
npm run android:apk
# Output: android/app/build/outputs/apk/debug/app-debug.apk

# Release AAB
npm run android:aab
# Output: android/app/build/outputs/bundle/release/app-release.aab
```

## Release Signing

Create an upload key with `keytool`:

```powershell
keytool -genkey -v -keystore boardcalls-release.jks -alias boardcalls -keyalg RSA -keysize 2048 -validity 10000
```

Copy `android/keystore.properties.example` to `android/keystore.properties` and fill in:
```
storeFile=../boardcalls-release.jks
storePassword=YOUR_PASSWORD
keyAlias=boardcalls
keyPassword=YOUR_KEY_PASSWORD
```

All `.jks`, `.keystore`, and `keystore.properties` files are gitignored. Never commit signing credentials.

## Google OAuth Mobile Flow

Google OAuth uses the system browser (not embedded WebView) because Google blocks embedded WebView OAuth.

### Flow

1. User taps "Continue with Google" in the app
2. `native-runtime.js` intercepts the click, opens `https://boardcalls.com/api/auth/oauth/google/start?platform=android` in the system browser via `@capacitor/browser`
3. User authenticates with Google in the browser
4. Google redirects to `https://boardcalls.com/api/auth/oauth/google/callback?code=CODE&state=platform%3Dandroid`
5. Server detects `state=platform%3Dandroid`, stores a pending OAuth token, redirects to `boardcalls://auth/callback?token=PENDING_TOKEN`
6. Android deep link opens the BoardCalls app
7. `native-runtime.js` detects the OAuth callback, fires `boardcall:native-oauth-callback` event
8. `app.js` handles the event, calls `POST /api/auth/native/exchange` with the token
9. Server returns session (existing user), onboarding flag (new user), or linking flag (email match)

### Deep Link Scheme

- Custom scheme: `boardcalls://auth/callback`
- Registered in `AndroidManifest.xml` via intent filter
- No Google tokens, session tokens, or secrets in the URL
- Pending token expires in 15 minutes, single-use, validated server-side

### Required Server Configuration

```
APP_URL=https://boardcalls.com
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
NATIVE_APP_ORIGINS=https://app.boardcalls.com
ANDROID_APP_LINK_SHA256_CERTS=AA:BB:CC:... (for verified app links)
```

## Offline Architecture

### Stockfish Chess Engine

- **Engine**: Stockfish 18 (NNUE) compiled to WebAssembly
- **Source**: `node_modules/stockfish/bin/stockfish-18-lite-single.js` + `.wasm`
- **Bundled**: Copied into the APK at `stockfish/stockfish-18-lite-single.js`
- **License**: GPL-3.0 (see `stockfish/Copying.txt` and `THIRD_PARTY_NOTICES.md`)
- **Worker**: Runs in a dedicated Web Worker (`practice-worker.js`) to keep the UI thread responsive

### Bot Difficulty Levels

| Level | Skill | Depth | Move Time | Mistakes |
|-------|-------|-------|-----------|----------|
| Beginner | 0 | 2 | Fast | Frequent natural-looking mistakes |
| Easy | 3 | 3 | Fast | Occasional mistakes |
| Medium | 8 | 5 | Moderate | Balanced play |
| Hard | 15 | 8 | Moderate | Few mistakes |
| Expert | 20 | 12 | Slower | Minimal mistakes |

- Skill level uses Stockfish UCI `Skill Level` parameter (0-20)
- Search depth is capped per level to prevent excessive battery drain
- Lower levels include deliberate evaluation noise to produce natural-looking mistakes
- Move time has a small delay for realism while keeping the UI responsive

### Offline Game Features

- Play as White, Black, or random color
- Optional clock or untimed play
- All legal chess rules: castling, en passant, promotion, checkmate, stalemate, 50-move rule, threefold repetition, insufficient material
- Board flip, move history, captured pieces display
- Resume unfinished offline games when the app reopens
- Offline games are clearly marked as unrated and never affect online ELO

### Local Storage

Offline data is stored using IndexedDB and Capacitor Preferences:

- **IndexedDB**: Game history, unfinished game state, move lists, results
- **Capacitor Preferences**: Bot difficulty, selected color, board theme, sound settings
- No Google tokens or server credentials are stored in local storage

## Connectivity Handling

- Network status monitored via `@capacitor/network` and browser `online` events
- Offline: shows persistent "Offline" indicator, disables online matchmaking
- Online: restores capabilities automatically, reconnects WebSocket
- No auto-upload of private offline games
- Offline games never convert to rated online games
- Engine workers terminated when leaving games or going to background

## Performance and Device Safety

- Stockfish runs in a Web Worker (never on the UI thread)
- Thread count limited to 1 for mobile (configurable)
- Search depth capped per difficulty level
- Workers terminated when leaving games or app goes to background
- Engine resumes from saved state when returning to foreground
- Conservative defaults suitable for mid-range Android devices
- WASM initialization failure handled with a fallback to JavaScript-based legal-move random bot

## Project Identity

- **App name**: BoardCalls
- **Package ID**: `com.boardcalls.app`
- **Min SDK**: 24 (Android 7.0)
- **Target SDK**: 35
- **Orientation**: Portrait (landscape supported in-game)
- **Scheme**: `boardcalls://auth/callback`

## Permissions

Only `INTERNET` permission is requested. No camera, microphone, location, contacts, or storage permissions. Hardware features are declared optional for Play Store compatibility.

## Manual Testing Checklist

Before Play Store release, verify with real devices:

- [ ] Web signup → Android login, Android signup → web login
- [ ] Google OAuth login via system browser flow
- [ ] Email/password login, Remember Me
- [ ] Offline bot play at all 5 difficulty levels
- [ ] Offline game restoration after app close
- [ ] Online matchmaking, moves, timers, premoves, promotion, rematch
- [ ] Friends, challenges, presence, notifications
- [ ] Chessboard touch, drag-and-drop, promotion selection
- [ ] Hardware back button behavior
- [ ] Network loss → offline indicator → network recovery
- [ ] App background → foreground restore
- [ ] Safe area insets, keyboard overlap
- [ ] Light/Midnight appearance switching
- [ ] Signed release APK on Play Store hardware

## Play Store Preparation

1. Create a Play Console developer account
2. Set up a signing key or use Google Play App Signing
3. Upload the release AAB
4. Declare permissions (INTERNET only)
5. Complete Data Safety form
6. Submit for review

### App Links Verification

After publishing, add the release signing certificate's SHA-256 fingerprint to the server:

```
ANDROID_APP_LINK_SHA256_CERTS=AA:BB:CC:DD:...
```

The server exposes `/.well-known/assetlinks.json` for verified app links to `https://boardcalls.com`.
