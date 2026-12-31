// What every module is held to, whatever it is made with.
import kotlinx.kover.gradle.plugin.dsl.CoverageUnit

plugins {
    id("dev.detekt")
    id("org.jetbrains.kotlinx.kover")
    id("org.jlleitschuh.gradle.ktlint")
}

dependencyLocking { lockAllConfigurations() }

ktlint { version = versionOf("ktlint") }

detekt {
    buildUponDefaultConfig = true
    config.setFrom(rootProject.file("config/detekt/detekt.yml"))
}

kover {
    reports {
        verify {
            rule {
                bound {
                    minValue = 90
                    coverageUnits = CoverageUnit.LINE
                }
                bound {
                    minValue = 80
                    coverageUnits = CoverageUnit.BRANCH
                }
            }
        }
    }
}

tasks.withType<Test>().configureEach {
    // Robolectric's Android is large, and modules run beside each other already.
    maxParallelForks = 1
    maxHeapSize = "2g"
    // Tests must not lean on the order they run in; `-PtestSeed=…` replays one.
    val seed = providers.gradleProperty("testSeed").getOrElse("")
    if (seed.isNotEmpty()) {
        systemProperty("junit.jupiter.execution.order.random.seed", seed)
    }
}

// These two know types, which some rules need.
tasks.named("check") { dependsOn("koverVerify", "detektMain", "detektTest") }
