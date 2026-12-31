package io.github.mikejhill.waymark.app

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.webkit.ValueCallback
import android.webkit.WebChromeClient.FileChooserParams
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import io.github.mikejhill.waymark.core.Connection
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.page.PageHost
import io.github.mikejhill.waymark.page.PageProblem
import io.github.mikejhill.waymark.page.WaymarkPage
import java.time.Duration

/** Quick add in a small window over whatever is on the screen. */
internal class QuickAddActivity :
    ComponentActivity(),
    PageHost {
    private val outings = Outings(this)
    private val timer = Handler(Looper.getMainLooper())
    private var page: WaymarkPage? = null
    private lateinit var progress: ProgressBar

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        open()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Opened again, it goes on with what was typed; what is shared now takes its place.
        if (intent.action == Intent.ACTION_SEND) {
            setIntent(intent)
            page?.end()
            open()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        timer.removeCallbacksAndMessages(null)
        page?.end()
    }

    override fun hear(news: PageNews) {
        when (news) {
            PageNews.Ready -> show()
            PageNews.Added -> Toast.makeText(applicationContext, R.string.added, Toast.LENGTH_SHORT).show()
            PageNews.Closed -> close()
            is PageNews.File -> outings.save(news)
            PageNews.Away, PageNews.Settings, PageNews.Sent, is PageNews.Painted -> Unit
        }
    }

    override fun moved(address: String) = Unit

    override fun opened(address: String) = Unit

    override fun failed(problem: PageProblem) {
        openWhole()
    }

    override fun leave(address: Uri) {
        outings.leave(address)
    }

    override fun fetch(address: String) {
        outings.fetch(address)
    }

    // There is nothing to choose files for.
    override fun chooseFiles(
        asked: FileChooserParams,
        files: ValueCallback<Array<Uri>>,
    ): Boolean = false

    override fun died() {
        openWhole()
    }

    private fun open() {
        val connection = container.connections.read()
        if (connection?.isReached == true) load(connection) else openWhole()
    }

    private fun load(connection: Connection) {
        val made = WaymarkPage(this, connection.server, this)
        page = made
        made.view.setBackgroundColor(Color.TRANSPARENT)
        progress = ProgressBar(this)
        val frame = PageFrame(this, made.view, window).view
        val size = FrameLayout.LayoutParams.WRAP_CONTENT
        frame.addView(progress, FrameLayout.LayoutParams(size, size, Gravity.CENTER))
        setContentView(frame)
        timer.removeCallbacksAndMessages(null)
        timer.postDelayed(::openWhole, PATIENCE.toMillis())
        made.open(connection.server.quickAdd(AppLinks.sharedOf(intent), isAlone = true))
    }

    /** The line can be typed in. */
    private fun show() {
        timer.removeCallbacksAndMessages(null)
        progress.isVisible = false
        page?.view?.let { view ->
            view.requestFocus()
            WindowCompat.getInsetsController(window, view).show(WindowInsetsCompat.Type.ime())
        }
    }

    private fun close() {
        page?.let(container.farewell::keep)
        page = null
        finish()
    }

    /** The small window does not come about, as when nobody is signed in: the whole page can tell why. */
    private fun openWhole() {
        startActivity(AppLinks.pageToAdd(this, AppLinks.sharedOf(intent)))
        finish()
    }

    private companion object {
        val PATIENCE: Duration = Duration.ofSeconds(10)
    }
}
