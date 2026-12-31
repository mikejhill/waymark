package io.github.mikejhill.waymark.page

import android.annotation.SuppressLint
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.core.ServerAddress

/** The line between Waymark's page and the app. No other page gets on it. */
internal class PageLine(
    private val server: () -> ServerAddress,
    private val hear: (PageNews) -> Unit,
) {
    private var reply: ((String) -> Unit)? = null

    /** Whether the page listens. */
    val isOpen: Boolean get() = reply != null

    /** Have a view's pages find the line, from the next one on. */
    fun lay(view: WebView) {
        // A WebView without this is years old. The page then shows, but the app hears nothing of it.
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            return
        }
        val origins = setOf(server().origin)
        WebViewCompat.addWebMessageListener(view, NAME, origins) { _, message, _, isMainFrame, reply ->
            if (isMainFrame) {
                take(message.data.orEmpty(), view.url.orEmpty()) { sayTo(reply, it) }
            }
        }
    }

    /** Say something to the page, if it listens. */
    fun say(text: String) {
        reply?.invoke(text)
    }

    /** The page is about to go. */
    fun close() {
        reply = null
    }

    /** A page said something, and can be answered. */
    fun take(
        text: String,
        address: String,
        reply: (String) -> Unit,
    ) {
        // Home Assistant's own pages have the same origin, and no business with the app.
        val news = PageNews.read(text)?.takeIf { server().holds(address) } ?: return
        if (news == PageNews.Ready) {
            this.reply = reply
        }
        hear(news)
    }

    // Lint does not see that there is something to answer only where the feature is.
    @SuppressLint("RequiresFeature")
    private fun sayTo(
        reply: JavaScriptReplyProxy,
        text: String,
    ) {
        reply.postMessage(text)
    }

    private companion object {
        /** What the page knows the app by. */
        const val NAME = "waymarkApp"
    }
}
