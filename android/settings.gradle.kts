pluginManagement {
    includeBuild("waymark-build-logic")
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "waymark-android"

// What the app does, without Android.
include("waymark-core")

// One part of Android each, behind the core's interfaces.
include("waymark-storage")
include("waymark-notifications")
include("waymark-page")

// The screens, the manifest, and the one place that puts it all together.
include("waymark-app")
