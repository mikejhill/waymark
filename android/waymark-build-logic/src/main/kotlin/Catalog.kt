import org.gradle.api.Project
import org.gradle.api.artifacts.MinimalExternalModuleDependency
import org.gradle.api.artifacts.VersionCatalog
import org.gradle.api.artifacts.VersionCatalogsExtension
import org.gradle.api.provider.Provider
import org.gradle.kotlin.dsl.getByType

/** Reads `gradle/libs.versions.toml`, which convention plugins have no accessors for. */
private val Project.catalog: VersionCatalog
    get() = extensions.getByType<VersionCatalogsExtension>().named("libs")

/** A version, by its name in the catalog. */
fun Project.versionOf(name: String): String = catalog.findVersion(name).get().requiredVersion

/** A library, by its name in the catalog. */
fun Project.library(name: String): Provider<MinimalExternalModuleDependency> = catalog.findLibrary(name).get()
