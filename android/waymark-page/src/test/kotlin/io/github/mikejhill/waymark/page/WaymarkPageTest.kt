package io.github.mikejhill.waymark.page

import android.app.Activity
import android.net.Uri
import android.net.http.SslCertificate
import android.net.http.SslError
import android.os.Bundle
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient.FileChooserParams
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.FrameLayout
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.core.ServerAddress
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadow.api.Shadow
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
internal class WaymarkPageTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val host = FakeHost()
    private val page = WaymarkPage(activity, assertNotNull(ServerAddress.typed(HOME)), host)
    private val view = shadowOf(page.view)
    private val guide = page.view.webViewClient

    @Test
    fun keepsWhatWaymarkStoresAndStaysOutOfThePhonesFiles() {
        val settings = page.view.settings
        assertTrue(settings.javaScriptEnabled)
        assertTrue(settings.domStorageEnabled)
        assertFalse(settings.allowFileAccess)
        assertFalse(settings.allowContentAccess)
    }

    @Test
    fun opensAndGoesBack() {
        page.open("$HOME/")
        assertEquals("$HOME/", view.lastLoadedUrl)
        view.pushEntryToHistory("$HOME/")
        assertFalse(page.hasBefore)
        view.pushEntryToHistory("$HOME/?task=a")
        assertTrue(page.hasBefore)
        page.goBack()
        assertEquals("$HOME/", page.view.url)
        view.pushEntryToHistory("$HOME/?task=b")
        page.forgetBefore()
        assertFalse(page.hasBefore)
    }

    @Test
    fun leadsLinksWhereTheyBelong() {
        page.open("$HOME/")
        assertFalse(presses("$HOME/?task=a"))
        assertTrue(presses("$HOME/api/files/a"))
        assertTrue(presses("https://example.org/"))
        assertEquals(listOf("fetch $HOME/api/files/a", "leave https://example.org/"), host.heard)
    }

    @Test
    fun leavesFramesInThePageAlone() {
        assertFalse(presses("https://example.org/", isMain = false))
        assertEquals(emptyList(), host.heard)
    }

    @Test
    fun goesByItsNewAddress() {
        page.open("$HOME/")
        assertFalse(presses("$HOME$INGRESS/api/files/a"))
        page.server = assertNotNull(ServerAddress.ofIngressPage("$HOME$INGRESS/"))
        assertTrue(presses("$HOME$INGRESS/api/files/a"))
    }

    @Test
    fun fetchesWhatTheServerSendsAsAFile() {
        view.downloadListener.onDownloadStart("$HOME/export.csv", "", "", "text/csv", 1)
        assertEquals(listOf("fetch $HOME/export.csv"), host.heard)
    }

    @Test
    fun tellsWhereItIs() {
        guide.onPageStarted(page.view, "$HOME/", null)
        guide.doUpdateVisitedHistory(page.view, "$HOME/", false)
        guide.onPageFinished(page.view, "$HOME/")
        assertEquals(listOf("moved $HOME/", "opened $HOME/"), host.heard)
    }

    @Test
    fun tellsOnceWhyThereIsNoPage() {
        guide.onPageStarted(page.view, "$HOME/", null)
        guide.onReceivedError(page.view, request("$HOME/"), null)
        guide.onReceivedError(page.view, request("$HOME/"), null)
        guide.onPageFinished(page.view, "$HOME/")
        assertEquals(listOf("failed Offline"), host.heard)
    }

    @Test
    fun isThereAgainAfterAProblem() {
        guide.onReceivedError(page.view, request("$HOME/"), null)
        guide.onPageStarted(page.view, "$HOME/", null)
        guide.onPageFinished(page.view, "$HOME/")
        assertEquals(listOf("failed Offline", "opened $HOME/"), host.heard)
    }

    @Test
    fun tellsRefusalsFromTrouble() {
        val statuses = listOf(401, 403, 404, 500, 502)
        statuses.forEach { status ->
            guide.onPageStarted(page.view, "$HOME/", null)
            guide.onReceivedHttpError(page.view, request("$HOME/"), response(status))
        }
        assertEquals(
            listOf("Refused", "Refused", "Refused", "Trouble(status=500)", "Trouble(status=502)"),
            host.heard.map { it.removePrefix("failed ") },
        )
    }

    @Test
    fun shrugsOffWhatIsMissingInThePage() {
        guide.onReceivedError(page.view, request("$HOME/icon.png", isMain = false), null)
        guide.onReceivedHttpError(page.view, request("$HOME/icon.png", isMain = false), response(404))
        assertEquals(emptyList(), host.heard)
    }

    @Test
    fun doesNotGoOnWithoutTrust() {
        page.open("$HOME/")
        val handler = Shadow.newInstanceOf(SslErrorHandler::class.java)
        guide.onReceivedSslError(page.view, handler, untrusted("https://example.org/a.png"))
        assertEquals(emptyList(), host.heard)
        guide.onReceivedSslError(page.view, handler, untrusted("$HOME/"))
        assertEquals(listOf("failed Untrusted"), host.heard)
        assertTrue(shadowOf(handler).wasCancelCalled())
        assertFalse(shadowOf(handler).wasProceedCalled())
    }

    @Test
    fun outlivesWhatDrawsThePage() {
        assertTrue(guide.onRenderProcessGone(page.view, Killed))
        assertEquals(listOf("died"), host.heard)
    }

    @Test
    fun asksForFiles() {
        val asked = Asked()
        val chosen = ValueCallback<Array<Uri>> {}
        assertTrue(assertNotNull(page.view.webChromeClient).onShowFileChooser(page.view, chosen, asked))
        assertSame(chosen, host.files)
    }

    @Test
    fun readsWhatTheBrowserStores() {
        val read = mutableListOf<String?>()
        page.stored("hassTokens", read::add)
        assertEquals("localStorage.getItem('hassTokens')", view.lastEvaluatedJavascript)
        view.lastEvaluatedJavascriptCallback.onReceiveValue(""""{\"a\":1}"""")
        page.stored("hassTokens", read::add)
        view.lastEvaluatedJavascriptCallback.onReceiveValue("null")
        assertEquals(listOf("""{"a":1}""", null), read)
    }

    @Test
    fun comesBackWhereItWas() {
        view.pushEntryToHistory("$HOME/?task=a")
        val state = Bundle().also(page::save)
        val next = WaymarkPage(activity, page.server, host)
        assertTrue(next.restore(state))
        assertEquals("$HOME/?task=a", next.view.url)
        assertFalse(next.restore(Bundle()))
    }

    @Test
    fun goesOnOffTheScreenUntilItIsEnded() {
        val screen = FrameLayout(activity).apply { addView(page.view) }
        page.detach()
        assertNull(page.view.parent)
        assertEquals(0, screen.childCount)
        assertFalse(view.wasDestroyCalled())
        page.end()
        assertTrue(view.wasDestroyCalled())
    }

    private fun presses(
        address: String,
        isMain: Boolean = true,
    ): Boolean = guide.shouldOverrideUrlLoading(page.view, request(address, isMain))

    private fun request(
        address: String,
        isMain: Boolean = true,
    ) = object : WebResourceRequest {
        override fun getUrl(): Uri = Uri.parse(address)

        override fun isForMainFrame(): Boolean = isMain

        override fun isRedirect(): Boolean = false

        override fun hasGesture(): Boolean = true

        override fun getMethod(): String = "GET"

        override fun getRequestHeaders(): Map<String, String> = emptyMap()
    }

    private fun response(status: Int) =
        WebResourceResponse("text/html", "utf-8", status, "Problem", emptyMap(), null)

    private fun untrusted(address: String) =
        SslError(SslError.SSL_UNTRUSTED, Shadow.newInstanceOf(SslCertificate::class.java), address)

    // Apps are not to make these, but tests have to.
    @Suppress("DEPRECATION")
    private object Killed : RenderProcessGoneDetail() {
        override fun didCrash(): Boolean = false

        override fun rendererPriorityAtExit(): Int = WebView.RENDERER_PRIORITY_IMPORTANT
    }

    /** The page wants any file. */
    private class Asked : FileChooserParams() {
        override fun getMode(): Int = MODE_OPEN

        override fun getAcceptTypes(): Array<String> = emptyArray()

        override fun isCaptureEnabled(): Boolean = false

        override fun getTitle(): CharSequence? = null

        override fun getFilenameHint(): String? = null

        override fun createIntent() = null
    }

    /** Writes down what the page has to say. */
    private class FakeHost : PageHost {
        val heard = mutableListOf<String>()
        var files: ValueCallback<Array<Uri>>? = null

        override fun hear(news: PageNews) {
            heard += "hear $news"
        }

        override fun moved(address: String) {
            heard += "moved $address"
        }

        override fun opened(address: String) {
            heard += "opened $address"
        }

        override fun failed(problem: PageProblem) {
            heard += "failed $problem"
        }

        override fun leave(address: Uri) {
            heard += "leave $address"
        }

        override fun fetch(address: String) {
            heard += "fetch $address"
        }

        override fun chooseFiles(
            asked: FileChooserParams,
            files: ValueCallback<Array<Uri>>,
        ): Boolean {
            this.files = files
            return true
        }

        override fun died() {
            heard += "died"
        }
    }

    private companion object {
        const val HOME = "https://tasks.example.com"
        const val INGRESS = "/api/hassio_ingress/abc"
    }
}
