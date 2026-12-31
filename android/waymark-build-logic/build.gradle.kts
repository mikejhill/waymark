plugins {
    `kotlin-dsl`
}

dependencies {
    implementation(libs.plugin.android)
    implementation(libs.plugin.detekt)
    implementation(libs.plugin.kotlin)
    implementation(libs.plugin.kover)
    implementation(libs.plugin.ktlint)
    implementation(libs.plugin.serialization)
}

dependencyLocking { lockAllConfigurations() }
