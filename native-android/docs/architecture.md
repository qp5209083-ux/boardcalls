# Native Android Architecture

## Scope

This first increment establishes a native Kotlin and Jetpack Compose application without claiming feature parity. Authentication, matchmaking, game, offline-engine, and notification interfaces exist as integration boundaries; the foundation implementations intentionally do not invent server behavior, fake opponents, or bundle an engine or notification provider.

The application uses Material 3, Compose navigation, ViewModels, repository interfaces, Kotlin coroutines and Flow, OkHttp, kotlinx.serialization, and manual dependency injection. `AppContainer` is the composition root. This keeps the initial dependency graph explicit and avoids committing the project to a DI framework before feature implementation requires one.

## Modules

| Module | Responsibility |
| --- | --- |
| `:app` | Application lifecycle, composition root, theme, navigation, environment configuration, and foundation screens |
| `:core:models` | Shared serializable models, connectivity/socket state, and structured app errors |
| `:core:networking` | Native HTTP and WebSocket transport, token headers, connectivity observation, and reconnect policy |
| `:core:security` | Secure session-token abstraction and Android Keystore implementation |
| `:feature:authentication` | Authentication repository boundary, startup session state, ViewModel, and login placeholder |
| `:feature:matchmaking` | Matchmaking repository boundary, ViewModel, and placeholder screen |
| `:feature:game` | Online game repository boundary and native board placeholder |
| `:feature:profile` | Native profile placeholder |
| `:feature:settings` | Native settings placeholder and environment visibility |
| `:feature:offlineengine` | Offline-engine boundary with no bundled or simulated chess engine |
| `:feature:notifications` | Notification boundary with no Firebase credentials or provider implementation |

Feature modules depend on core abstractions, while `:app` assembles concrete implementations. Feature-to-feature dependencies are avoided.

## State And Data Flow

Compose screens observe lifecycle-aware `StateFlow` values exposed by ViewModels. ViewModels call repository interfaces. Repositories will own domain mapping and coordinate the core transports when feature integration is implemented. Raw OkHttp types do not belong in UI state.

The HTTP client returns `NetworkResult` and maps transport failures and non-success responses to structured `AppError` values. The WebSocket client exposes connection status and a bounded stream of raw text/failure events. Event parsing, authoritative snapshot reconciliation, command correlation, and post-reconnect synchronization belong in the game/social repositories and are intentionally not represented as complete behavior yet.

## Security Boundary

- Session tokens are encrypted with AES-256-GCM using a non-exportable key generated in Android Keystore.
- SharedPreferences stores only ciphertext and its random IV. Decryption failure clears unusable ciphertext.
- Native requests send the server-defined `X-BoardCalls-Token` header and `Origin: https://app.boardcalls.com`; tokens are never placed in URLs.
- Preview and production builds disallow cleartext traffic. Local cleartext is limited to the development flavor.
- No credentials, signing keys, OAuth client secrets, Firebase configuration, or production session material are committed.
- Logging must not include tokens, authentication payloads, private messages, or raw signaling data.

The Keystore protects token material at rest but does not make a compromised running process trustworthy. Logout must clear both the server session and local token when authentication integration is completed.

## Lifecycle And Recovery

The transport supports explicit disconnect and bounded exponential reconnect. A feature repository must still perform the protocol-specific recovery steps documented in `backend-protocol.md`: fetch or accept a fresh authoritative snapshot, reject regressive revisions, reset pending commands safely, and re-announce transient call state. Reconnect alone is not state recovery.

## Quality Gates

CI builds the local debug APK, runs JVM unit tests, Android lint with warnings as errors, Detekt, and compiles Compose instrumentation tests. Connected tests and generated screenshots are separate because they require an emulator or physical device.
