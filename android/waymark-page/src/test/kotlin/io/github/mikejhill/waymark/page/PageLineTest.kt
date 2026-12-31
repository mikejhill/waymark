package io.github.mikejhill.waymark.page

import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.core.ServerAddress
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

internal class PageLineTest {
    private val server = assertNotNull(ServerAddress.ofIngressPage("$HOME/"))
    private val heard = mutableListOf<PageNews>()
    private val said = mutableListOf<String>()
    private val line = PageLine({ server }, heard::add)

    @Test
    fun answersOnceThePageListens() {
        line.say("early")
        assertFalse(line.isOpen)
        line.take("ready", "$HOME/", said::add)
        assertTrue(line.isOpen)
        line.say("now")
        assertEquals(listOf("now"), said)
        assertEquals(listOf<PageNews>(PageNews.Ready), heard)
    }

    @Test
    fun hearsNothingFromHomeAssistantsOwnPages() {
        line.take("ready", "https://home.example.com/lovelace", said::add)
        assertFalse(line.isOpen)
        assertEquals(emptyList(), heard)
    }

    @Test
    fun makesNothingOfWhatItDoesNotKnow() {
        line.take("dance", "$HOME/", said::add)
        assertEquals(emptyList(), heard)
    }

    @Test
    fun closesWithThePage() {
        line.take("ready", "$HOME/", said::add)
        line.close()
        line.say("late")
        assertFalse(line.isOpen)
        assertEquals(emptyList(), said)
    }

    private companion object {
        const val HOME = "https://home.example.com/api/hassio_ingress/abc"
    }
}
