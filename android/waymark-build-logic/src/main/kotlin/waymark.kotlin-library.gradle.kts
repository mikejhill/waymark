// Plain Kotlin that knows nothing of Android.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("org.jetbrains.kotlin.jvm")
    id("org.jetbrains.kotlin.plugin.serialization")
    id("waymark.quality")
}

java {
    sourceCompatibility = JavaVersion.toVersion(versionOf("bytecode"))
    targetCompatibility = JavaVersion.toVersion(versionOf("bytecode"))
}

kotlin {
    jvmToolchain(versionOf("jdk").toInt())
    explicitApi()
    compilerOptions {
        jvmTarget = JvmTarget.fromTarget(versionOf("bytecode"))
        allWarningsAsErrors = true
        progressiveMode = true
    }
}

dependencies {
    testImplementation(platform(library("junit-bom")))
    testImplementation(library("junit-jupiter"))
    testImplementation(library("kotlin-test-junit5"))
    testRuntimeOnly(library("junit-launcher"))
}

tasks.test { useJUnitPlatform() }
