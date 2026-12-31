package io.github.mikejhill.waymark.core

import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

internal class FileDeskTest {
    private val web = MockWebServer()
    private val folder = FakeFolder()
    private val desk = FileDesk(OkHttpClient(), SignedIn, folder)

    @BeforeEach
    fun start() {
        web.start()
    }

    @AfterEach
    fun stop() {
        web.close()
    }

    private fun answer(
        disposition: String?,
        type: String? = "text/csv; charset=utf-8",
    ) {
        val response = MockResponse.Builder().body("a,b")
        disposition?.let { response.setHeader("content-disposition", it) }
        type?.let { response.setHeader("content-type", it) }
        web.enqueue(response.build())
    }

    @Test
    fun `saves what the server hands out, signed in as the page is`() {
        answer("inline; filename*=UTF-8''Caf%C3%A9+1.csv")
        val saved = desk.fetch(web.url("/api/files/7").toString())
        assertEquals(SavedFile("Café+1.csv", "text/csv", "saved:Café+1.csv"), saved)
        assertEquals("a,b", folder.files["Café+1.csv"])
        assertEquals("waymark_session=s", web.takeRequest().headers["cookie"])
    }

    @ParameterizedTest
    @CsvSource(
        """'attachment; filename="waymark-export.zip"', waymark-export.zip""",
        """'attachment; filename="../../x"', x""",
        """'attachment; filename="..."', file""",
        ", 7",
    )
    fun `finds a name that stays in its folder`(
        disposition: String?,
        name: String,
    ) {
        answer(disposition)
        assertEquals(name, desk.fetch(web.url("/api/files/7").toString()).name)
    }

    @Test
    fun `takes a file of no type for bytes`() {
        answer(null, null)
        assertEquals("application/octet-stream", desk.fetch(web.url("/7").toString()).type)
    }

    @Test
    fun `saves nothing when the server refuses`() {
        web.enqueue(MockResponse(404, body = "Not found"))
        val error = assertFailsWith<IOException> { desk.fetch(web.url("/api/files/7").toString()) }
        assertEquals("The server answered 404", error.message)
        assertEquals(emptyMap(), folder.files)
    }

    @Test
    fun `saves text the page made`() {
        val saved = desk.save(PageNews.File("Home.csv", "text/csv;charset=utf-8", "é"))
        assertEquals(SavedFile("Home.csv", "text/csv", "saved:Home.csv"), saved)
        assertEquals("é", folder.files["Home.csv"])
    }

    /** A folder in memory. */
    private class FakeFolder : FileFolder {
        val files = mutableMapOf<String, String>()

        override fun save(
            name: String,
            type: String,
            write: (OutputStream) -> Unit,
        ): String {
            files[name] = ByteArrayOutputStream().also(write).toString(Charsets.UTF_8)
            return "saved:$name"
        }
    }

    /** The cookies of a page where someone is signed in. */
    private object SignedIn : PageCookies {
        override fun of(address: String): String = "waymark_session=s"

        override fun keep(
            address: String,
            cookie: String,
        ) = Unit
    }
}
