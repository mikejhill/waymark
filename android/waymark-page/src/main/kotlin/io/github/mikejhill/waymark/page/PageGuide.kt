package io.github.mikejhill.waymark.page

import android.graphics.Bitmap
import android.net.http.SslError
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import io.github.mikejhill.waymark.core.LinkRules

/** Leads links where they belong, and tells the host how pages fare. */
internal class PageGuide(
    var rules: LinkRules,
    private val host: () -> PageHost,
) : WebViewClient() {
    /** Whether what shows is the browser's own page about a problem. */
    private var isBroken = false

    override fun shouldOverrideUrlLoading(
        view: WebView,
        request: WebResourceRequest,
    ): Boolean {
        val address = request.url.toString()
        val way =
            if (request.isForMainFrame) {
                rules.of(
                    address,
                    view.url,
                    request.isRedirect,
                )
            } else {
                LinkRules.Way.HERE
            }
        when (way) {
            LinkRules.Way.HERE -> Unit
            LinkRules.Way.FILE -> host().fetch(address)
            LinkRules.Way.BROWSER -> host().leave(request.url)
        }
        return way != LinkRules.Way.HERE
    }

    override fun onPageStarted(
        view: WebView,
        url: String,
        favicon: Bitmap?,
    ) {
        isBroken = false
    }

    override fun doUpdateVisitedHistory(
        view: WebView,
        url: String,
        isReload: Boolean,
    ) {
        host().moved(url)
    }

    override fun onPageFinished(
        view: WebView,
        url: String,
    ) {
        if (!isBroken) {
            host().opened(url)
        }
    }

    override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError?,
    ) {
        if (request.isForMainFrame) {
            fail(PageProblem.Offline)
        }
    }

    override fun onReceivedHttpError(
        view: WebView,
        request: WebResourceRequest,
        errorResponse: WebResourceResponse,
    ) {
        if (request.isForMainFrame) {
            val status = errorResponse.statusCode
            fail(if (status in REFUSALS) PageProblem.Refused else PageProblem.Trouble(status))
        }
    }

    override fun onReceivedSslError(
        view: WebView,
        handler: SslErrorHandler,
        error: SslError,
    ) {
        handler.cancel()
        // Something on the page can come from elsewhere, and is then left out.
        if (error.url == view.url) {
            fail(PageProblem.Untrusted)
        }
    }

    override fun onRenderProcessGone(
        view: WebView,
        detail: RenderProcessGoneDetail,
    ): Boolean {
        host().died()
        return true
    }

    private fun fail(problem: PageProblem) {
        // A certificate that is not trusted is told of twice, the second time as no connection.
        if (!isBroken) {
            isBroken = true
            host().failed(problem)
        }
    }

    private companion object {
        /** Signed out, not allowed, and gone. */
        val REFUSALS = setOf(401, 403, 404)
    }
}
