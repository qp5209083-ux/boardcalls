import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

fun String.asBuildConfigString(): String = "\"${replace("\\", "\\\\").replace("\"", "\\\"")}\""

val localApiUrl = providers.gradleProperty("boardcalls.local.apiUrl")
    .orElse(providers.environmentVariable("BOARDCALLS_LOCAL_API_URL"))
    .orElse("http://10.0.2.2:4173")
val previewApiUrl = providers.gradleProperty("boardcalls.preview.apiUrl")
    .orElse(providers.environmentVariable("BOARDCALLS_PREVIEW_API_URL"))
    .orElse("https://boardcalls-preview.onrender.com")

android {
    namespace = "com.boardcalls.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.boardcalls.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables.useSupportLibrary = true
    }

    buildTypes {
        debug {
            isDebuggable = true
        }
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    flavorDimensions += "environment"
    productFlavors {
        create("local") {
            dimension = "environment"
            buildConfigField("String", "ENVIRONMENT_NAME", "local".asBuildConfigString())
            buildConfigField("String", "API_BASE_URL", localApiUrl.get().asBuildConfigString())
            buildConfigField("String", "WEB_SOCKET_BASE_URL", localApiUrl.get().replaceFirst("http", "ws").asBuildConfigString())
            buildConfigField("String", "NATIVE_ORIGIN", "https://app.boardcalls.com".asBuildConfigString())
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
        create("preview") {
            dimension = "environment"
            buildConfigField("String", "ENVIRONMENT_NAME", "preview".asBuildConfigString())
            buildConfigField("String", "API_BASE_URL", previewApiUrl.get().asBuildConfigString())
            buildConfigField("String", "WEB_SOCKET_BASE_URL", previewApiUrl.get().replaceFirst("http", "ws").asBuildConfigString())
            buildConfigField("String", "NATIVE_ORIGIN", "https://app.boardcalls.com".asBuildConfigString())
            manifestPlaceholders["usesCleartextTraffic"] = "false"
        }
        create("production") {
            dimension = "environment"
            buildConfigField("String", "ENVIRONMENT_NAME", "production".asBuildConfigString())
            buildConfigField("String", "API_BASE_URL", "https://boardcalls.com".asBuildConfigString())
            buildConfigField("String", "WEB_SOCKET_BASE_URL", "wss://boardcalls.com".asBuildConfigString())
            buildConfigField("String", "NATIVE_ORIGIN", "https://app.boardcalls.com".asBuildConfigString())
            manifestPlaceholders["usesCleartextTraffic"] = "false"
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlin {
        compilerOptions.jvmTarget.set(JvmTarget.JVM_17)
    }
    lint {
        abortOnError = true
        checkDependencies = true
        warningsAsErrors = true
        disable += setOf("AndroidGradlePluginVersion", "GradleDependency", "NewerVersionAvailable", "OldTargetApi")
    }
    packaging.resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
}

dependencies {
    implementation(project(":core:models"))
    implementation(project(":core:networking"))
    implementation(project(":core:security"))
    implementation(project(":feature:authentication"))
    implementation(project(":feature:matchmaking"))
    implementation(project(":feature:game"))
    implementation(project(":feature:profile"))
    implementation(project(":feature:settings"))
    implementation(project(":feature:offlineengine"))
    implementation(project(":feature:notifications"))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.material)
    debugImplementation(libs.androidx.compose.ui.tooling)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    testImplementation(libs.junit)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.test.ext)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
}
