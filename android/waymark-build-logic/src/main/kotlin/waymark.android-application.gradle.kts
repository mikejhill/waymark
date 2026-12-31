// The app itself.
plugins {
    id("com.android.application")
    id("waymark.quality")
    id("waymark.android-rules")
}

android {
    defaultConfig { targetSdk = versionOf("targetSdk").toInt() }
}
