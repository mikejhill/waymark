plugins {
    id("waymark.android-library")
}

android { namespace = "io.github.mikejhill.waymark.page" }

dependencies {
    api(project(":waymark-core"))
    implementation(libs.androidx.webkit)
}
