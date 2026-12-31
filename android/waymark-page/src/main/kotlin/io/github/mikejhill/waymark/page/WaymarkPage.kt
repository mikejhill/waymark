package io.github.mikejhill.waymark.page

import android.annotation.SuppressLint
import android.content.Context
import android.content.MutableContextWrapper
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import io.github.mikejhill.waymark.core.LinkRules
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.core.ServerAddress
import org.json.JSONTokener

/** Waymark's page, and the line between it and the app. */
public class WaymarkPage(
    context: Context,
    server: ServerAddress,
    /** What is around it; it can change while the page stays. */
    public var host: PageHost,
) {
    private val around = MutableContextWrapper(context)

    /** Where Waymark is. The host in it never changes, but Home Assistant tells the path later. */
    public var server: ServerAddress = server
        set(value) {
            field = value
            guide.rules = LinkRules(value)
        }

    private val guide = PageGuide(LinkRules(server)) { host }

    private val line = PageLine({ this.server }) { news -> host.hear(news) }

    /** What to put on the screen. */
    public val view: WebView = make()

    /** Whether the page listens, and a task can be opened in it. */
    public val isListening: Boolean get() = line.isOpen

    /** Whether there is a page to go back to. */
    public val hasBefore: Boolean get() = view.canGoBack()

    /** Open an address. */
    public fun open(address: String) {
        line.close()
        view.loadUrl(address)
    }

    /** Go back one page. */
    public fun goBack() {
        view.goBack()
    }

    /** Have going back end here: what came before was only the way in. */
    public fun forgetBefore() {
        view.clearHistory()
    }

    /** Have the page open a task; nothing happens before it listens. */
    public fun openTask(id: String) {
        line.say(PageNews.openTask(id))
    }

    /** Read something that the page's address keeps in the browser's storage. */
    public fun stored(
        key: String,
        use: (String?) -> Unit,
    ) {
        view.evaluateJavascript("localStorage.getItem('$key')") { json ->
            use(JSONTokener(json.orEmpty().ifEmpty { "null" }).nextValue() as? String)
        }
    }

    /** Keep where the page is, for when Android makes the screen anew. */
    public fun save(state: Bundle) {
        view.saveState(state)
    }

    /** Go where the page was; whether that is known. */
    public fun restore(state: Bundle): Boolean = view.restoreState(state) != null

    /** Take it off the screen, but let it go on working. */
    public fun detach() {
        (view.parent as? ViewGroup)?.removeView(view)
        around.baseContext = around.applicationContext
    }

    /** End it. */
    public fun end() {
        detach()
        view.destroy()
    }

    // Waymark is a program of its own in JavaScript, and comes from the person's own server.
    @SuppressLint("SetJavaScriptEnabled")
    private fun make(): WebView =
        WebView(around).apply {
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
            }
            webViewClient = guide
            webChromeClient = Chooser()
            setDownloadListener { address, _, _, _, _ -> host.fetch(address) }
            line.lay(this)
        }

    /** Has files chosen for the page. */
    private inner class Chooser : WebChromeClient() {
        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams,
        ): Boolean = host.chooseFiles(fileChooserParams, filePathCallback)
    }
}
