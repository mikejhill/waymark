package io.github.mikejhill.waymark.app

import android.annotation.SuppressLint
import android.os.Build
import android.service.quicksettings.TileService

/** A button in the quick settings that adds a task. */
internal class QuickAddTile : TileService() {
    override fun onClick() {
        // The page is not for whoever picks the phone up.
        unlockAndRun(::open)
    }

    // The other way is for the versions that do not have the first.
    @SuppressLint("StartActivityAndCollapseDeprecated")
    @Suppress("DEPRECATION")
    private fun open() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(AppLinks(this).quickAdd())
        } else {
            startActivityAndCollapse(AppLinks.quickAdd(this))
        }
    }
}
