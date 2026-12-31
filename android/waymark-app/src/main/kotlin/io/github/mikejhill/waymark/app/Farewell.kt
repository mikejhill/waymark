package io.github.mikejhill.waymark.app

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.ValueCallback
import android.webkit.WebChromeClient.FileChooserParams
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.page.PageHost
import io.github.mikejhill.waymark.page.PageProblem
import io.github.mikejhill.waymark.page.WaymarkPage
import java.time.Duration

/**
 * Lets pages that are off the screen send what was added. What does not get through in time is kept by the
 * page, and goes with the next one that opens.
 */
internal class Farewell(
    /** What was added can have a reminder. */
    private val onSent: () -> Unit,
) {
    private val timer = Handler(Looper.getMainLooper())

    /** Take a page over, until it is done. */
    fun keep(page: WaymarkPage) {
        val last = Last(page)
        page.host = last
        page.detach()
        timer.postDelayed(last::end, PATIENCE.toMillis())
    }

    /** What is around such a page: nothing but an ear. */
    private inner class Last(
        private val page: WaymarkPage,
    ) : PageHost {
        private var isOver = false

        fun end() {
            if (!isOver) {
                isOver = true
                page.end()
            }
        }

        override fun hear(news: PageNews) {
            if (news == PageNews.Sent) {
                onSent()
                // Not while the page is talking.
                timer.post(::end)
            }
        }

        override fun moved(address: String) = Unit

        override fun opened(address: String) = Unit

        override fun failed(problem: PageProblem) = Unit

        override fun leave(address: Uri) = Unit

        override fun fetch(address: String) = Unit

        override fun chooseFiles(
            asked: FileChooserParams,
            files: ValueCallback<Array<Uri>>,
        ): Boolean = false

        override fun died() {
            end()
        }
    }

    private companion object {
        val PATIENCE: Duration = Duration.ofSeconds(15)
    }
}
