package io.github.mikejhill.waymark.app

import com.tngtech.archunit.base.DescribedPredicate
import com.tngtech.archunit.base.DescribedPredicate.describe
import com.tngtech.archunit.core.domain.JavaCall.Predicates.target
import com.tngtech.archunit.core.domain.JavaClass
import com.tngtech.archunit.core.domain.JavaClass.Predicates.implement
import com.tngtech.archunit.core.domain.JavaClasses
import com.tngtech.archunit.core.domain.properties.HasOwner.Predicates.With.owner
import com.tngtech.archunit.core.importer.ClassFileImporter
import com.tngtech.archunit.core.importer.ImportOption
import com.tngtech.archunit.lang.ArchRule
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses
import com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices
import org.junit.Test
import kotlin.test.assertTrue

/** Holds the modules to their places: the core knows nobody, and only the container knows everybody. */
internal class ArchitectureTest {
    @Test
    fun findsAllModules() {
        // A rule about classes that are not there would always hold.
        listOf("core", "storage", "notifications", "page", "app").forEach { module ->
            assertTrue(CLASSES.any { it.packageName == "$ROOT.$module" }, "No classes of $module")
        }
        PORT_NAMES.forEach { port ->
            assertTrue(CLASSES.contain("$ROOT.core.$port"), "No port $port")
        }
        assertTrue(CLASSES.size > FEWEST, "Only ${CLASSES.size} classes")
    }

    @Test
    fun theCoreKnowsNothingOfAndroid() {
        holds(
            noClasses()
                .that()
                .resideInAPackage("$ROOT.core..")
                .should()
                .dependOnClassesThat()
                .resideInAnyPackage("android..", "androidx..", "org.json.."),
        )
    }

    @Test
    fun theCoreKnowsNoOtherModule() {
        holds(
            classes()
                .that()
                .resideInAPackage("$ROOT.core..")
                .should()
                .onlyDependOnClassesThat()
                .resideOutsideOfPackages(
                    "$ROOT.storage..",
                    "$ROOT.notifications..",
                    "$ROOT.page..",
                    "$ROOT.app..",
                ),
        )
    }

    @Test
    fun adaptersKnowTheCoreButNotEachOther() {
        listOf("storage", "notifications", "page").forEach { adapter ->
            val others = listOf("storage", "notifications", "page", "app").filter { it != adapter }
            holds(
                noClasses()
                    .that()
                    .resideInAPackage("$ROOT.$adapter..")
                    .should()
                    .dependOnClassesThat()
                    .resideInAnyPackage(*others.map { "$ROOT.$it.." }.toTypedArray()),
            )
        }
    }

    @Test
    fun modulesDoNotGoInCircles() {
        holds(slices().matching("$ROOT.(*)..").should().beFreeOfCycles())
    }

    @Test
    fun onlyTheContainerKnowsWhatStoresThings() {
        holds(
            noClasses()
                .that()
                .resideInAPackage("$ROOT.app..")
                .and()
                .haveNameNotMatching(CONTAINER)
                .should()
                .dependOnClassesThat()
                .resideInAPackage("$ROOT.storage.."),
        )
    }

    @Test
    fun onlyTheContainerMakesWhatStandsBehindThePorts() {
        holds(
            noClasses()
                .that()
                .haveNameNotMatching(CONTAINER)
                .should()
                .callConstructorWhere(target(owner(implement(PORTS)))),
        )
    }

    private fun holds(rule: ArchRule) {
        rule.check(CLASSES)
    }

    private companion object {
        const val ROOT = "io.github.mikejhill.waymark"
        const val FEWEST = 60
        const val CONTAINER = ".*\\.AppContainer(\\$.*)?"
        val PORTS: DescribedPredicate<JavaClass> =
            describe("a port of the core") { it.packageName == "$ROOT.core" && it.simpleName in PORT_NAMES }
        val PORT_NAMES =
            setOf(
                "AlarmClock",
                "BookShelf",
                "ConnectionShelf",
                "FileFolder",
                "NoticeBoard",
                "NoticeServer",
                "PageCookies",
                "SignInShelf",
            )
        val CLASSES: JavaClasses =
            ClassFileImporter()
                .withImportOption(ImportOption.DoNotIncludeTests())
                .withImportOption { !it.contains("UnitTest") }
                .importPackages(ROOT)
    }
}
