# BoardCalls Native Android

This directory contains the isolated native Android application foundation. It does not replace or depend on the legacy Capacitor projects in `../android` and `../android-src`, and it does not render the website in a WebView.

## Requirements

- JDK 21 to run Gradle
- Android SDK platform 36
- Android SDK build tools 36.0.0

The source and target bytecode level is Java 17. Build from this directory with the checked-in wrapper:

```shell
./gradlew :app:assembleLocalDebug
./gradlew testLocalDebugUnitTest lintLocalDebug detekt :app:compileLocalDebugAndroidTestKotlin
```

On Windows, use `gradlew.bat` instead of `./gradlew`.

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
