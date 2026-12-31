package io.github.mikejhill.waymark.app

import android.content.Intent
import android.webkit.WebChromeClient.FileChooserParams

/** What a page asks for when any file will do. */
internal class AnyFile : FileChooserParams() {
    override fun getMode(): Int = MODE_OPEN

    override fun getAcceptTypes(): Array<String> = emptyArray()

    override fun isCaptureEnabled(): Boolean = false

    override fun getTitle(): CharSequence? = null

    override fun getFilenameHint(): String? = null

    override fun createIntent(): Intent = Intent(Intent.ACTION_GET_CONTENT).setType("*/*")
}
