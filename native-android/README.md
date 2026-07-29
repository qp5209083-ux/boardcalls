# BoardCalls Native Android

This directory contains the isolated native Android application foundation. It does not replace or depend on the legacy Capacitor projects in `../android` and `../android-src`, and it does not render the website in a WebView.

## Requirements

- JDK 21 to run Gradle
- Android SDK platform 36
- Android SDK build tools 36.0.0
- Android Emulator
- API 35 Google APIs x86_64 system image for connected tests

The source and target bytecode level is Java 17. Build from this directory with the checked-in wrapper:

```shell
./gradlew :app:assembleLocalDebug
./gradlew testLocalDebugUnitTest lintLocalDebug detekt :app:compileLocalDebugAndroidTestKotlin
```

On Windows, use `gradlew.bat` instead of `./gradlew`.

## Local Validation Commands

Run the non-emulator gates from `native-android/`:

```shell
./gradlew :app:assembleLocalDebug \
  :feature:authentication:testDebugUnitTest \
  :feature:matchmaking:testDebugUnitTest \
  :feature:game:testDebugUnitTest \
  :core:models:testDebugUnitTest \
  :core:networking:testDebugUnitTest \
  :core:security:testDebugUnitTest \
  :app:compileLocalDebugAndroidTestKotlin \
  :app:lintLocalDebug \
  detekt
```

On Windows:

```powershell
.\gradlew.bat :app:assembleLocalDebug ':feature:authentication:testDebugUnitTest' ':feature:matchmaking:testDebugUnitTest' ':feature:game:testDebugUnitTest' ':core:models:testDebugUnitTest' ':core:networking:testDebugUnitTest' ':core:security:testDebugUnitTest' ':app:compileLocalDebugAndroidTestKotlin' ':app:lintLocalDebug' detekt
```

## Emulator Tests

Connected Android tests are intentionally isolated from production BoardCalls services. They use fake repositories and dependency-injection hooks in the Compose app shell so CI does not require:

- Real Google accounts
- Production credentials
- Production database state
- Manual user input
- External BoardCalls servers

Install the emulator packages locally:

```shell
sdkmanager --install \
  'platform-tools' \
  'platforms;android-36' \
  'build-tools;36.0.0' \
  'emulator' \
  'system-images;android-35;google_apis;x86_64'
```

Create a local AVD:

```shell
avdmanager create avd \
  --name BoardCallsApi35 \
  --package 'system-images;android-35;google_apis;x86_64' \
  --device pixel_6
```

Start it headlessly:

```shell
emulator -avd BoardCallsApi35 -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim
adb wait-for-device
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
```

Run connected tests:

```shell
./gradlew :app:connectedLocalDebugAndroidTest
```

Test reports are written under:

- `app/build/reports/androidTests/connected/`
- `app/build/outputs/androidTest-results/connected/`

The hosted workflow `.github/workflows/native-android-emulator.yml` also captures:

- Logcat: `native-android/build/emulator-artifacts/logcat.txt`
- Emulator properties: `native-android/build/emulator-artifacts/getprop.txt`
- Activity diagnostics: `native-android/build/emulator-artifacts/dumpsys-activity.txt`
- Failure screenshot: `native-android/build/emulator-artifacts/failure-screenshot.png`
- APK outputs: `app/build/outputs/apk/local/debug/`

## Test Authentication

Instrumentation tests do not call live Google Sign-In. The `LoginScreen` is tested directly for the exposed Google action and recoverable configuration failure. App navigation tests inject fake authentication dependencies that simulate unauthenticated startup, authenticated session restoration, and successful authentication state changes.

## Known Emulator Limits

- Connected tests validate the native UI and dependency wiring, not the production Google account flow.
- Local emulator execution requires a working Android SDK and AVD; hosted GitHub Actions is the source of truth when a local emulator is unavailable.
- Call Mode WebRTC behavior is not covered by this emulator suite.

## Environments

| Flavor | Default API | Cleartext |
| --- | --- | --- |
| `local` | `http://10.0.2.2:4173` | Allowed for emulator development |
| `preview` | `https://boardcalls-preview.onrender.com` | Disabled |
| `production` | `https://boardcalls.com` | Disabled |

Local and preview URLs can be overridden without changing source:

```shell
./gradlew :app:assembleLocalDebug -Pboardcalls.local.apiUrl=http://10.0.2.2:4173
./gradlew :app:assemblePreviewDebug -Pboardcalls.preview.apiUrl=https://example.invalid
```

The equivalent environment variables are `BOARDCALLS_LOCAL_API_URL` and `BOARDCALLS_PREVIEW_API_URL`. The native request origin is `https://app.boardcalls.com` for every flavor.

See [`docs/architecture.md`](docs/architecture.md) for module and security boundaries and [`docs/backend-protocol.md`](docs/backend-protocol.md) for the verified server contract.
