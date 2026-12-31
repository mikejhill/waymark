plugins {
    id("waymark.android-library")
}

android { namespace = "io.github.mikejhill.waymark.storage" }

dependencies {
    api(project(":waymark-core"))
    implementation(libs.androidx.core)
}

// Only a phone has a key store; the tests on the emulator use it.
kover {
    reports { filters { excludes { classes("io.github.mikejhill.waymark.storage.KeystoreKeys") } } }
}
