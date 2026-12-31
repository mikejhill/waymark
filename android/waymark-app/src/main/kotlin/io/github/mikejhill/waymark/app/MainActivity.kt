package io.github.mikejhill.waymark.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.ValueCallback
import android.webkit.WebChromeClient.FileChooserParams
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResult
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.lifecycle.Lifecycle
import io.github.mikejhill.waymark.core.Connection
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.page.PageHost
import io.github.mikejhill.waymark.page.PageProblem
import io.github.mikejhill.waymark.page.WaymarkPage

/** Waymark on the whole screen. */
internal class MainActivity :
    ComponentActivity(),
    PageHost {
    private lateinit var connection: Connection
    private lateinit var page: WaymarkPage
    private lateinit var frame: PageFrame
    private val outings = Outings(this)
    private val back by lazy { onBackPressedDispatcher.addCallback(this, enabled = false) { page.goBack() } }

    /** Whether the way leads through Home Assistant still. */
    private var isOnTheWay = false

    /** Whether the signed-in page is there, which reminds by itself while someone looks at it. */
    private var isThere = false
        set(value) {
            field = value
            container.watch.isOn = value && lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        }

    private var files: ValueCallback<Array<Uri>>? = null
    private val chooser =
        registerForActivityResult(StartActivityForResult()) { result ->
            files?.onReceiveValue(chosenIn(result))
            files = null
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val kept = container.connections.read()
        if (kept == null) {
            startActivity(AppLinks.setup(this))
            finish()
            return
        }
        enableEdgeToEdge()
        connection = kept
        page = WaymarkPage(this, kept.server, this)
        frame = PageFrame(this, page.view, window)
        frame.onRetry = { open(target()) }
        frame.onChange = { startActivity(AppLinks.setup(this, isToChange = true)) }
        frame.paint(getColor(R.color.paper))
        setContentView(frame.view)
        if (savedInstanceState == null || !page.restore(savedInstanceState)) {
            begin()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val task = AppLinks.taskOf(intent)
        // Opened from the home screen, it is to be as it was left.
        if (task == null && AppLinks.toAddOf(intent) == null) {
            return
        }
        setIntent(intent)
        if (task != null && page.isListening) page.openTask(task) else begin()
    }

    override fun onStart() {
        super.onStart()
        container.watch.isOn = isThere
        container.reminders.sync()
    }

    override fun onStop() {
        super.onStop()
        container.watch.isOn = false
        // What was changed on the page can mean other reminders.
        container.reminders.syncSoon()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::page.isInitialized) {
            page.save(outState)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        if (::page.isInitialized) {
            page.end()
        }
    }

    override fun hear(news: PageNews) {
        when (news) {
            is PageNews.Painted -> frame.paint(news.rgb)
            is PageNews.File -> outings.save(news)
            PageNews.Settings -> startActivity(AppLinks.setup(this))
            PageNews.Ready -> isThere = true
            PageNews.Away -> isThere = false
            PageNews.Added, PageNews.Closed, PageNews.Sent -> Unit
        }
    }

    override fun moved(address: String) {
        back.isEnabled = page.hasBefore
        val next = connection.after(address)
        if (next !== connection) {
            keep(next)
        }
    }

    override fun opened(address: String) {
        frame.showPage()
        if (!connection.server.holds(address)) {
            return
        }
        if (isOnTheWay) {
            isOnTheWay = false
            page.forgetBefore()
            back.isEnabled = false
            if (target() != connection.opening) {
                open(target())
            }
        }
        if (connection.server.isInHomeAssistant) {
            page.stored(HOME_ASSISTANT_TOKENS) { tokens ->
                container.signIn(tokens)
                container.reminders.sync()
            }
        }
    }

    override fun failed(problem: PageProblem) {
        val again = connection.afterRefusal()
        if (problem == PageProblem.Refused && again != null) {
            keep(again)
            begin()
        } else {
            isThere = false
            frame.showProblem(problem, connection.server.origin)
        }
    }

    override fun leave(address: Uri) {
        outings.leave(address)
    }

    override fun fetch(address: String) {
        outings.fetch(address)
    }

    override fun chooseFiles(
        asked: FileChooserParams,
        files: ValueCallback<Array<Uri>>,
    ): Boolean {
        this.files?.onReceiveValue(null)
        this.files = files
        chooser.launch(asked.createIntent())
        return true
    }

    override fun died() {
        recreate()
    }

    /** The files someone chose, or null when they went back. */
    private fun chosenIn(result: ActivityResult): Array<Uri>? {
        val data = result.data?.takeIf { result.resultCode == RESULT_OK } ?: return null
        val several = data.clipData?.let { clip -> List(clip.itemCount) { clip.getItemAt(it).uri } }
        return (several ?: listOfNotNull(data.data)).toTypedArray()
    }

    private fun begin() {
        isOnTheWay = !connection.isReached
        open(target())
    }

    private fun open(address: String) {
        isThere = false
        page.open(address)
    }

    /** The address that the app was opened for. */
    private fun target(): String {
        val task = AppLinks.taskOf(intent)
        val toAdd = AppLinks.toAddOf(intent)
        return when {
            !connection.isReached -> connection.opening
            task != null -> connection.server.task(task)
            toAdd != null -> connection.server.quickAdd(toAdd, isAlone = false)
            else -> connection.opening
        }
    }

    private fun keep(next: Connection) {
        connection = next
        page.server = next.server
        container.connections.write(next)
    }

    private companion object {
        /** Where Home Assistant's page keeps its sign-in. */
        const val HOME_ASSISTANT_TOKENS = "hassTokens"
    }
}
