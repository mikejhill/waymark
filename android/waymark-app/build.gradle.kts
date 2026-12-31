import groovy.json.JsonSlurper

plugins {
    id("waymark.android-application")
}

/** Waymark's own version, as the server and the page have it. */
val release: String =
    (
        JsonSlurper().parseText(
            providers.fileContents(layout.settingsDirectory.file("../package.json")).asText.get(),
        ) as Map<*, *>
    )["version"].toString()

/** A number that grows with each version: 1.20.3 is 1020003. */
val number: Int =
    release.split(".").map(String::toInt).let { (major, minor, patch) ->
        major * 1_000_000 + minor * 1_000 +
            patch
    }

/** Where the key is that releases are signed with; there is none in a checkout. */
val keyStore = providers.environmentVariable("WAYMARK_KEYSTORE")

android {
    namespace = "io.github.mikejhill.waymark.app"
    defaultConfig {
        applicationId = "io.github.mikejhill.waymark"
        versionCode = number
        versionName = release
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    buildFeatures { buildConfig = false }
    signingConfigs {
        if (keyStore.isPresent) {
            create("release") {
                storeFile = file(keyStore.get())
                storePassword = providers.environmentVariable("WAYMARK_KEYSTORE_PASSWORD").get()
                keyAlias = providers.environmentVariable("WAYMARK_KEY_ALIAS").get()
                keyPassword = providers.environmentVariable("WAYMARK_KEY_PASSWORD").get()
            }
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.findByName("release") }
    }
}

dependencies {
    implementation(project(":waymark-core"))
    implementation(project(":waymark-notifications"))
    implementation(project(":waymark-page"))
    implementation(project(":waymark-storage"))
    implementation(libs.androidx.activity)

    testImplementation(libs.archunit)
    testImplementation(libs.mockwebserver)

    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.kotlin.test)
    androidTestImplementation(libs.uiautomator)
}
