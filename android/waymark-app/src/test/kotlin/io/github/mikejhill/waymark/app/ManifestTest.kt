package io.github.mikejhill.waymark.app

import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.ComponentInfo
import android.content.pm.PackageManager
import android.content.pm.PackageManager.PackageInfoFlags
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.test.core.app.ApplicationProvider
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import kotlin.test.assertEquals

/** The manifest as Android gets it, with what the libraries put in. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
@RunWith(RobolectricTestRunner::class)
internal class ManifestTest {
    private val app = ApplicationProvider.getApplicationContext<TestApp>()
    private val info =
        app.packageManager.getPackageInfo(app.packageName, PackageInfoFlags.of(EVERYTHING.toLong()))

    @Test
    fun asksForNoMoreThanItNeeds() {
        assertEquals(
            setOf(
                "android.permission.ACCESS_NETWORK_STATE",
                "android.permission.INTERNET",
                "android.permission.POST_NOTIFICATIONS",
                "android.permission.RECEIVE_BOOT_COMPLETED",
                // Before Android 13 it is another one, which has to be asked for.
                "android.permission.USE_EXACT_ALARM",
                // AndroidX makes this one, which only the app itself can hold.
                "io.github.mikejhill.waymark.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
            ),
            info.requestedPermissions?.toSet(),
        )
    }

    // The receiver is of AndroidX, and only for Android's own tools.
    @Test
    fun opensOnlyItsScreensAndTheTileToOthers() {
        val parts: List<Array<out ComponentInfo>?> =
            listOf(info.activities, info.receivers, info.services, info.providers)
        val open =
            parts
                .flatMap { it.orEmpty().toList() }
                .filter { it.exported }
                .associate { it.name.substringAfterLast('.') to permissionOf(it) }
        assertEquals(
            mapOf(
                "MainActivity" to null,
                "ProfileInstallReceiver" to "android.permission.DUMP",
                "QuickAddActivity" to null,
                "QuickAddTile" to "android.permission.BIND_QUICK_SETTINGS_TILE",
            ),
            open,
        )
    }

    @Test
    fun leavesNothingToBackups() {
        val flags = checkNotNull(info.applicationInfo).flags
        assertEquals(0, flags and ApplicationInfo.FLAG_ALLOW_BACKUP)
        assertEquals(0, flags and ApplicationInfo.FLAG_TEST_ONLY)
    }

    private fun permissionOf(part: ComponentInfo): String? =
        when (part) {
            is ActivityInfo -> part.permission
            is ServiceInfo -> part.permission
            else -> null
        }

    private companion object {
        const val EVERYTHING =
            PackageManager.GET_PERMISSIONS or PackageManager.GET_ACTIVITIES or PackageManager.GET_RECEIVERS or
                PackageManager.GET_SERVICES or PackageManager.GET_PROVIDERS
    }
}
