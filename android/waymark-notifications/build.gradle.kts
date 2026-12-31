plugins {
    id("waymark.android-library")
}

android { namespace = "io.github.mikejhill.waymark.notifications" }

dependencies {
    api(project(":waymark-core"))
}
