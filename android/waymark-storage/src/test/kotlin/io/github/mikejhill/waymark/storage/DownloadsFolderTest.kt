package io.github.mikejhill.waymark.storage

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.MediaStore.Downloads
import androidx.core.net.toUri
import androidx.test.core.app.ApplicationProvider
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.io.IOException
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

@RunWith(RobolectricTestRunner::class)
internal class DownloadsFolderTest {
    @get:Rule
    val disk = TemporaryFolder()

    private val folder = DownloadsFolder(ApplicationProvider.getApplicationContext<Context>().contentResolver)

    @Before
    fun start() {
        FakeMedia.file = disk.newFile()
        FakeMedia.entry = null
        FakeMedia.isFull = false
        Robolectric.setupContentProvider(FakeMedia::class.java, Downloads.EXTERNAL_CONTENT_URI.authority)
    }

    @Test
    fun savesAFileThatOthersSeeOnceItIsWhole() {
        val address =
            folder.save("Home.csv", "text/csv") {
                assertEquals(1, FakeMedia.entry?.getAsInteger(Downloads.IS_PENDING))
                it.write("a,b".toByteArray())
            }
        assertEquals("a,b", FakeMedia.file.readText())
        assertEquals(FakeMedia.ADDRESS, address)
        assertEquals("Home.csv", FakeMedia.entry?.getAsString(Downloads.DISPLAY_NAME))
        assertEquals("text/csv", FakeMedia.entry?.getAsString(Downloads.MIME_TYPE))
        assertEquals(0, FakeMedia.entry?.getAsInteger(Downloads.IS_PENDING))
    }

    @Test
    fun leavesNothingOfAFileThatBrokeOff() {
        assertFailsWith<IOException> { folder.save("Home.csv", "text/csv") { throw IOException("Gone") } }
        assertNull(FakeMedia.entry)
    }

    @Test
    fun saysSoWhenThereIsNoRoom() {
        FakeMedia.isFull = true
        assertFailsWith<IOException> { folder.save("Home.csv", "text/csv") {} }
    }

    /** The phone's list of downloads, with room for one. */
    internal class FakeMedia : ContentProvider() {
        override fun onCreate(): Boolean = true

        override fun insert(
            uri: Uri,
            values: ContentValues?,
        ): Uri? {
            entry = values
            return ADDRESS.toUri().takeUnless { isFull }
        }

        override fun update(
            uri: Uri,
            values: ContentValues?,
            selection: String?,
            selectionArgs: Array<String>?,
        ): Int {
            entry?.putAll(values)
            return 1
        }

        override fun delete(
            uri: Uri,
            selection: String?,
            selectionArgs: Array<String>?,
        ): Int {
            entry = null
            return 1
        }

        override fun openFile(
            uri: Uri,
            mode: String,
        ): ParcelFileDescriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))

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
            var entry: ContentValues? = null
            var isFull = false
        }
    }
}
