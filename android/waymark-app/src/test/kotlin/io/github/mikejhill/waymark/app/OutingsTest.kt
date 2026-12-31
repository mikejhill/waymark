package io.github.mikejhill.waymark.app

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.MediaStore.Downloads
import androidx.core.net.toUri
import androidx.test.core.app.ApplicationProvider
import io.github.mikejhill.waymark.core.PageNews
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowToast
import java.io.File
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** What becomes of files, from the page to what opens them. */
@RunWith(RobolectricTestRunner::class)
internal class OutingsTest {
    @get:Rule
    val disk = TemporaryFolder()

    private val app = ApplicationProvider.getApplicationContext<TestApp>()

    @Before
    fun start() {
        OneFile.file = disk.newFile()
        OneFile.isFull = false
        Robolectric.setupContentProvider(OneFile::class.java, Downloads.EXTERNAL_CONTENT_URI.authority)
    }

    @Test
    fun savesAndOpensWhatThePageMade() {
        app.connectTo(TestApp.HOME)
        val activity = open()
        activity.hear(PageNews.File("Home.csv", "text/csv", "a,b"))
        assertEquals("a,b", OneFile.file.readText())
        assertOpens(shadowOf(activity).nextStartedActivity, "text/csv")
        assertEquals("Saved to Downloads: Home.csv", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun savesAndOpensWhatTheServerHas() {
        MockWebServer().use { web ->
            web.dispatcher = Anything
            web.start()
            val address = "http://localhost:${web.port}"
            app.connectTo(address)
            val activity = open()
            activity.fetch("$address/api/files/1")
            assertEquals("Hello", OneFile.file.readText())
            assertOpens(shadowOf(activity).nextStartedActivity, "text/plain")
        }
    }

    @Test
    fun saysWhenAFileCannotBeSaved() {
        app.connectTo(TestApp.HOME)
        val activity = open()
        OneFile.isFull = true
        activity.hear(PageNews.File("Home.csv", "text/csv", "a,b"))
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals(app.getString(R.string.not_saved), ShadowToast.getTextOfLatestToast())
    }

    private fun open(): MainActivity = Robolectric.buildActivity(MainActivity::class.java).setup().get()

    private fun assertOpens(
        intent: Intent,
        type: String,
    ) {
        assertEquals(OneFile.ADDRESS.toUri(), intent.data)
        assertEquals(type, intent.type)
        assertEquals(
            Intent.FLAG_GRANT_READ_URI_PERMISSION,
            intent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION,
        )
    }

    /** Has the same file under every address. */
    private object Anything : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse =
            MockResponse
                .Builder()
                .addHeader("content-type", "text/plain")
                .body("Hello")
                .build()
    }

    /** The phone's downloads, with room for one. */
    internal class OneFile : ContentProvider() {
        override fun onCreate(): Boolean = true

        override fun insert(
            uri: Uri,
            values: ContentValues?,
        ): Uri? = ADDRESS.toUri().takeUnless { isFull }

        override fun openFile(
            uri: Uri,
            mode: String,
        ): ParcelFileDescriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))

        override fun update(
            uri: Uri,
            values: ContentValues?,
            selection: String?,
            selectionArgs: Array<String>?,
        ): Int = 1

        override fun delete(
            uri: Uri,
            selection: String?,
            selectionArgs: Array<String>?,
        ): Int = 1

        override fun getType(uri: Uri): String? = null

        override fun query(
            uri: Uri,
            projection: Array<String>?,
            selection: String?,
            selectionArgs: Array<String>?,
            sortOrder: String?,
        ): Cursor? = null

        companion object {
            const val ADDRESS = "content://media/external/downloads/1"
            lateinit var file: File
            var isFull = false
        }
    }
}
