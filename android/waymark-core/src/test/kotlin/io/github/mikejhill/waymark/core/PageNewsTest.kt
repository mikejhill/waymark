package io.github.mikejhill.waymark.core

import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import kotlin.test.assertEquals
import kotlin.test.assertNull

internal class PageNewsTest {
    @Test
    fun `knows each word of the page's`() {
        assertEquals(
            listOf(PageNews.Ready, PageNews.Added, PageNews.Closed, PageNews.Sent, PageNews.Settings),
            listOf("ready", "added", "closed", "sent", "settings").map(PageNews::read),
        )
    }

    @Test
    fun `reads the background`() {
        assertEquals(PageNews.Painted(0x01FF10), PageNews.read("""{"background":"rgb(1, 255, 16)"}"""))
    }

    @Test
    fun `reads a file`() {
        assertEquals(
            PageNews.File("Home.csv", "text/csv", "a,b\nc"),
            PageNews.read("""{"file":{"name":"Home.csv","type":"text/csv","text":"a,b\nc"}}"""),
        )
    }

    @ParameterizedTest
    @ValueSource(
        strings = [
            "",
            "Ready",
            "{}",
            "null",
            """{"background":"rgb(1, 256, 16)"}""",
            """{"background":"rgba(0, 0, 0, 0)"}""",
            """{"file":{"name":"a","type":"text/csv"}}""",
            """{"file":{"name":"a","text":"b"}}""",
            """{"file":{"type":"text/csv","text":"b"}}""",
        ],
    )
    fun `takes no heed of anything else`(text: String) {
        assertNull(PageNews.read(text))
    }

    @Test
    fun `asks for a task`() {
        assertEquals("""{"openTask":"t1"}""", PageNews.openTask("t1"))
    }
}
