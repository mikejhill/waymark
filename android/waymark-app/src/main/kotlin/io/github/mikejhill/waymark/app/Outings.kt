package io.github.mikejhill.waymark.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.core.net.toUri
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.core.SavedFile
import java.io.IOException

/** Does for a page what leads out of it: other sites, and files. */
internal class Outings(
    private val screen: Activity,
) {
    /** Open a link in the app that is for it, usually the browser. */
    fun leave(address: Uri) {
        // Others, such as intent: and file:, let a page reach into the phone.
        if (address.scheme !in SCHEMES || !start(Intent(Intent.ACTION_VIEW, address))) {
            say(screen.getString(R.string.no_app_for_link))
        }
    }

    /** Save a file of the server's, and open it. */
    fun fetch(address: String) {
        say(screen.getString(R.string.downloading))
        save { screen.container.files.fetch(address) }
    }

    /** Save a file the page made. */
    fun save(file: PageNews.File) {
        save { screen.container.files.save(file) }
    }

    private fun save(work: () -> SavedFile) {
        screen.container.background.execute {
            val saved =
                try {
                    work()
                } catch (_: IOException) {
                    null
                }
            screen.runOnUiThread {
                if (saved ==
                    null
                ) {
                    say(screen.getString(R.string.not_saved))
                } else {
                    show(saved)
                }
            }
        }
    }

    private fun show(file: SavedFile) {
        say(screen.getString(R.string.saved, file.name))
        if (!screen.isDestroyed) {
            start(
                Intent(Intent.ACTION_VIEW)
                    .setDataAndType(file.address.toUri(), file.type)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
            )
        }
    }

    private fun start(intent: Intent): Boolean =
        try {
            screen.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }

    private fun say(text: String) {
        Toast.makeText(screen.applicationContext, text, Toast.LENGTH_LONG).show()
    }

    private companion object {
        val SCHEMES = setOf("http", "https", "mailto", "tel")
    }
}
