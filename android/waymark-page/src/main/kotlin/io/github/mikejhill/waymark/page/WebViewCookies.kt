package io.github.mikejhill.waymark.page

import android.webkit.CookieManager
import android.webkit.WebStorage
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewFeature
import io.github.mikejhill.waymark.core.PageCookies

/** The cookies of the page, and all else it keeps on the phone. */
public class WebViewCookies : PageCookies {
    // Made anew each time: a phone that is updating its WebView has none for a moment.
    private val cookies get() = CookieManager.getInstance()

    override fun of(address: String): String? = cookies.getCookie(address)

    override fun keep(
        address: String,
        cookie: String,
    ) {
        cookies.setCookie(address, cookie)
        cookies.flush()
    }

    /** Forget all of it: whoever connects next is someone else. */
    public fun clear() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
            WebStorageCompat.deleteBrowsingData(WebStorage.getInstance()) {}
        } else {
            WebStorage.getInstance().deleteAllData()
            cookies.removeAllCookies(null)
        }
    }
}
