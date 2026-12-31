package io.github.mikejhill.waymark.core

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

internal class ConnectionTest {
    private val host = ServerAddress.typed("ha.test")!!
    private val toHomeAssistant = Connection.to(host, ServerSearch.Found.HomeAssistant(START))!!

    @Test
    fun `opens Waymark itself where that is what was found`() {
        val server = ServerAddress.typed("tasks.test")!!
        val connection = assertNotNull(Connection.to(server, ServerSearch.Found.Waymark(server)))
        assertTrue(connection.isReached)
        assertEquals("https://tasks.test/", connection.opening)
        assertSame(connection, connection.after("https://tasks.test$INGRESS"))
        assertNull(connection.afterRefusal())
    }

    @Test
    fun `there is none to nothing`() {
        assertNull(Connection.to(host, ServerSearch.Found.Nothing))
        assertNull(Connection.kept("nothing at all", null))
    }

    @Test
    fun `goes through Home Assistant until that has led to Waymark`() {
        assertFalse(toHomeAssistant.isReached)
        assertEquals(START, toHomeAssistant.opening)
        assertSame(toHomeAssistant, toHomeAssistant.after("https://ha.test/auth/authorize"))
        assertSame(toHomeAssistant, toHomeAssistant.after("https://other.test$INGRESS"))
        val reached = toHomeAssistant.after("https://ha.test$INGRESS?x#/inbox")
        assertTrue(reached.isReached)
        assertEquals("https://ha.test$INGRESS", reached.opening)
        assertSame(reached, reached.after("https://ha.test$INGRESS#/today"))
    }

    @Test
    fun `begins again at Home Assistant when Waymark's address is refused`() {
        val again = assertNotNull(toHomeAssistant.after("https://ha.test$INGRESS").afterRefusal())
        assertEquals(START, again.opening)
        assertNull(again.afterRefusal())
        assertEquals(
            "https://ha.test/api/hassio_ingress/new/",
            again.after("https://ha.test/api/hassio_ingress/new/").opening,
        )
    }

    @Test
    fun `is the same after being kept`() {
        val reached = toHomeAssistant.after("https://ha.test$INGRESS")
        val kept = assertNotNull(Connection.kept(reached.server.page, reached.start))
        assertEquals(reached.opening, kept.opening)
        assertEquals(START, kept.afterRefusal()?.opening)
    }

    private companion object {
        const val START = "https://ha.test/app/1_waymark?waymark-full-page"
        const val INGRESS = "/api/hassio_ingress/a-B_9/"
    }
}
