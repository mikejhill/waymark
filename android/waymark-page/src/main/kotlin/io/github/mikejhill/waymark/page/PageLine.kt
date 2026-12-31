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
    private var reply: JavaScriptReplyProxy? = null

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
            // Home Assistant's own pages have the same origin, and no business with the app.
            if (isMainFrame && server().holds(view.url.orEmpty())) {
                take(message.data.orEmpty(), reply)
            }
        }
    }

    /** Say something to the page, if it listens. Lint does not see that it only can where the feature is. */
    @SuppressLint("RequiresFeature")
    fun say(text: String) {
        reply?.postMessage(text)
    }

    /** The page is about to go. */
    fun close() {
        reply = null
    }

    private fun take(
        text: String,
        reply: JavaScriptReplyProxy,
    ) {
        val news = PageNews.read(text) ?: return
        if (news == PageNews.Ready) {
            this.reply = reply
        }
        hear(news)
    }

    private companion object {
        /** What the page knows the app by. */
        const val NAME = "waymarkApp"
    }
}
