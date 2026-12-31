package io.github.mikejhill.waymark.page

import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient.FileChooserParams
import io.github.mikejhill.waymark.core.PageNews

/** Why a page does not show. */
public sealed interface PageProblem {
    /** Nothing answered. */
    public data object Offline : PageProblem

    /** The phone does not trust the certificate. */
    public data object Untrusted : PageProblem

    /** The page is not there, or not for whoever asks. */
    public data object Refused : PageProblem

    /** The server, or something in front of it, has a problem of its own. */
    public data class Trouble(
        val status: Int,
    ) : PageProblem
}

/** What is around the page, and does what the page cannot. */
public interface PageHost {
    /** The page said something. */
    public fun hear(news: PageNews)

    /** Another address is shown now, or another place in the same page. */
    public fun moved(address: String)

    /** A page is there, whole. */
    public fun opened(address: String)

    /** A page is not there. */
    public fun failed(problem: PageProblem)

    /** A link leads out of Waymark. */
    public fun leave(address: Uri)

    /** A link leads to a file. */
    public fun fetch(address: String)

    /** The page wants files; the answer goes to `files`, null for none. Whether anyone is asked. */
    public fun chooseFiles(
        asked: FileChooserParams,
        files: ValueCallback<Array<Uri>>,
    ): Boolean

    /** Android ended what draws the page, so this one is of no more use. */
    public fun died()
}
