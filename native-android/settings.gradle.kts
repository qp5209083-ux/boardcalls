pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "BoardCallsNative"

include(
    ":app",
    ":core:models",
    ":core:networking",
    ":core:security",
    ":feature:authentication",
    ":feature:matchmaking",
    ":feature:game",
    ":feature:profile",
    ":feature:settings",
    ":feature:offlineengine",
    ":feature:notifications",
)
