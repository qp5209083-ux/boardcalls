import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.boardcalls.feature.authentication"
    compileSdk = 36
    defaultConfig { minSdk = 26 }
    buildFeatures.compose = true
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlin { compilerOptions.jvmTarget.set(JvmTarget.JVM_17) }
    lint { warningsAsErrors = true }
}

dependencies {
    api(project(":core:models"))
    implementation(project(":core:networking"))
    implementation(project(":core:security"))
    implementation(libs.androidx.lifecycle.viewmodel)
    implementation(libs.kotlinx.coroutines.core)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
