// What modules with Android in them share.
import com.android.build.api.dsl.CommonExtension
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.dsl.KotlinAndroidProjectExtension

extensions.configure<CommonExtension>("android") {
    compileSdk = versionOf("compileSdk").toInt()
    defaultConfig.minSdk = versionOf("minSdk").toInt()
    compileOptions.sourceCompatibility = JavaVersion.toVersion(versionOf("bytecode"))
    compileOptions.targetCompatibility = JavaVersion.toVersion(versionOf("bytecode"))
    testOptions.unitTests.isIncludeAndroidResources = true
    lint.apply {
        warningsAsErrors = true
        abortOnError = true
        checkDependencies = true
        checkTestSources = true
        // These change with the calendar, not with the code; Dependabot tells of new versions.
        disable += setOf("AndroidGradlePluginVersion", "GradleDependency", "NewerVersionAvailable", "OldTargetApi")
    }
}

extensions.configure<KotlinAndroidProjectExtension>("kotlin") {
    jvmToolchain(versionOf("jdk").toInt())
    compilerOptions {
        jvmTarget.set(JvmTarget.fromTarget(versionOf("bytecode")))
        allWarningsAsErrors.set(true)
        progressiveMode.set(true)
    }
}

dependencies {
    "testImplementation"(platform(library("junit-bom")))
    "testImplementation"(library("androidx-test-core"))
    "testImplementation"(library("junit4"))
    "testImplementation"(library("kotlin-test"))
    "testImplementation"(library("robolectric"))
    "testRuntimeOnly"(library("junit-launcher"))
    // Robolectric's runner is JUnit 4's.
    "testRuntimeOnly"(library("junit-vintage"))
}

tasks.withType<Test>().configureEach { useJUnitPlatform() }
