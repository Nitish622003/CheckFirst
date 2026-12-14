import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Release signing (audit P2-8): resolved from mobile/keystore.properties
// (gitignored) or CHECKFIRST_* env vars — never committed. When absent the
// release build stays unsigned (local debug workflow unaffected); create
// mobile/keystore.properties from keystore.properties.example before release.
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) keystorePropsFile.inputStream().use { load(it) }
}
fun releaseSigningValue(propKey: String, envKey: String): String? =
    (keystoreProps.getProperty(propKey) ?: System.getenv(envKey))?.takeIf { it.isNotBlank() }
val releaseStoreFile = releaseSigningValue("storeFile", "CHECKFIRST_STORE_FILE")
val releaseStorePassword = releaseSigningValue("storePassword", "CHECKFIRST_STORE_PASSWORD")
val releaseKeyAlias = releaseSigningValue("keyAlias", "CHECKFIRST_KEY_ALIAS")
val releaseKeyPassword = releaseSigningValue("keyPassword", "CHECKFIRST_KEY_PASSWORD")
val signingInputs = listOf(releaseStoreFile, releaseStorePassword, releaseKeyAlias, releaseKeyPassword)
val hasReleaseSigning = signingInputs.all { it != null }
val isReleaseTaskRequested = gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }
if (isReleaseTaskRequested && !hasReleaseSigning) {
    if (signingInputs.any { it != null }) {
        throw GradleException(
            "Partial release signing config detected: provide all 4 properties " +
                "(storeFile, storePassword, keyAlias, keyPassword) in mobile/keystore.properties or CHECKFIRST_* env vars."
        )
    } else if (!project.hasProperty("allowUnsignedRelease")) {
        throw GradleException(
            "Release build requires signing config (mobile/keystore.properties or CHECKFIRST_* env vars). " +
                "Pass -PallowUnsignedRelease only if an unsigned release APK is intentionally desired."
        )
    }
}

android {
    namespace = "app.checkfirst.shield"
    compileSdk = 37
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "app.checkfirst.shield"
        minSdk = 24
        targetSdk = 36
        versionCode = 3
        versionName = "0.5.0-native"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(requireNotNull(releaseStoreFile))
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (hasReleaseSigning) signingConfig = signingConfigs.getByName("release")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
        isCoreLibraryDesugaringEnabled = true
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_21)
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2026.02.01")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.core:core-splashscreen:1.2.0")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.10.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.10.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.graphics:graphics-shapes:1.0.1")
    implementation("com.patrykandpatrick.vico:compose-m3:2.1.3")
    implementation("dev.chrisbanes.haze:haze:1.7.2")
    // Coil Compose — async image loading w/ caching + crossfade for doc thumbnails/previews.
    // Pinned to 3.2.0 (kotlin-stdlib 2.1.20): Coil 3.7.0 pulls stdlib 2.5.0, whose metadata
    // the project's Kotlin 2.2.10 compiler cannot read (verified 2026-12-12, full UI rebuild).
    implementation("io.coil-kt.coil3:coil-compose:3.2.0")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.work:work-runtime-ktx:2.9.1")
    // EXIF orientation for gallery OCR (Tier 1 accuracy): sideways photos otherwise OCR as garbage.
    implementation("androidx.exifinterface:exifinterface:1.3.7")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition:19.0.1")
    implementation("com.google.mlkit:text-recognition-devanagari:16.0.1")
    implementation("com.google.android.gms:play-services-mlkit-document-scanner:16.0.0-beta1")
    implementation("com.google.mlkit:image-labeling:17.0.9")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")
    implementation("androidx.camera:camera-camera2:1.4.2")
    implementation("androidx.camera:camera-lifecycle:1.4.2")
    implementation("androidx.camera:camera-view:1.4.2")

    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")

    testImplementation("junit:junit:4.13.2")
}
