package io.github.mikejhill.waymark.storage

import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.provider.MediaStore.Downloads
import io.github.mikejhill.waymark.core.FileFolder
import java.io.IOException
import java.io.OutputStream

/** Saves files in the phone's Downloads folder. */
public class DownloadsFolder(
    private val resolver: ContentResolver,
) : FileFolder {
    override fun save(
        name: String,
        type: String,
        write: (OutputStream) -> Unit,
    ): String {
        val file =
            ContentValues().apply {
                put(Downloads.DISPLAY_NAME, name)
                put(Downloads.MIME_TYPE, type)
                put(Downloads.IS_PENDING, 1)
            }
        val address =
            resolver.insert(Downloads.EXTERNAL_CONTENT_URI, file) ?: throw IOException("No Downloads folder")
        try {
            fill(address, write)
        } catch (error: IOException) {
            resolver.delete(address, null, null)
            throw error
        }
        return address.toString()
    }

    private fun fill(
        address: Uri,
        write: (OutputStream) -> Unit,
    ) {
        val stream = resolver.openOutputStream(address) ?: throw IOException("Can't write to Downloads")
        stream.use(write)
        // Others see it from now on.
        resolver.update(address, ContentValues().apply { put(Downloads.IS_PENDING, 0) }, null, null)
    }
}
