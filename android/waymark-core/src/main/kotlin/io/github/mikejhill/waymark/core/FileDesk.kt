package io.github.mikejhill.waymark.core

import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.io.OutputStream
import java.net.URLDecoder

/** Where people find what they saved. */
public interface FileFolder {
    /**
     * Save a file.
     * @return the address by which other apps can open it.
     * @throws IOException when it cannot be written; nothing is left of it then.
     */
    @Throws(IOException::class)
    public fun save(
        name: String,
        type: String,
        write: (OutputStream) -> Unit,
    ): String
}

/** A file that was saved. */
public data class SavedFile(
    val name: String,
    val type: String,
    val address: String,
)

/** Saves what the page and the server hand out, as a browser would. */
public class FileDesk(
    private val http: OkHttpClient,
    private val cookies: PageCookies,
    private val folder: FileFolder,
) {
    /** Save text that the page made. */
    @Throws(IOException::class)
    public fun save(file: PageNews.File): SavedFile {
        val type = plain(file.type)
        val name = safe(file.name)
        return SavedFile(name, type, folder.save(name, type) { it.write(file.text.toByteArray()) })
    }

    /**
     * Save something of the server's, as whoever is signed in on the page.
     * @throws IOException when it cannot be had or written.
     */
    @Throws(IOException::class)
    public fun fetch(address: String): SavedFile {
        val request =
            Request
                .Builder()
                .url(address)
                .apply { cookies.of(address)?.let { header("cookie", it) } }
                .build()
        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw IOException("The server answered ${response.code}")
            }
            val name = safe(nameOf(response) ?: address.toHttpUrl().pathSegments.last())
            val type = plain(response.header("content-type").orEmpty())
            return SavedFile(name, type, folder.save(name, type) { response.body.byteStream().copyTo(it) })
        }
    }

    private fun nameOf(response: Response): String? {
        val said = response.header("content-disposition").orEmpty()
        val encoded = ENCODED_NAME.find(said)?.groupValues?.get(1)
        // A plus sign is itself here, unlike in what this decodes otherwise.
        return encoded?.let { URLDecoder.decode(it.replace("+", "%2B"), Charsets.UTF_8.name()) }
            ?: NAME.find(said)?.groupValues?.get(1)
    }

    /** A name that stays in its folder. */
    private fun safe(name: String): String = name.replace(UNSAFE, " ").trim(' ', '.').ifEmpty { "file" }

    /** A type without what follows it, such as the encoding. */
    private fun plain(type: String): String =
        type.substringBefore(';').trim().ifEmpty { "application/octet-stream" }

    private companion object {
        val ENCODED_NAME = Regex("""filename\*=UTF-8''([^;]+)""", RegexOption.IGNORE_CASE)
        val NAME = Regex("""filename="([^"]+)"""", RegexOption.IGNORE_CASE)
        val UNSAFE = Regex("""[/\\\p{Cntrl}]+""")
    }
}
