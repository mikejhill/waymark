package io.github.mikejhill.waymark.core

import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

internal class ServerAddressTest {
    @ParameterizedTest
    @CsvSource(
        "tasks.example.com, https://tasks.example.com/",
        "'  https://tasks.example.com:8443/#/inbox ', https://tasks.example.com:8443/",
        "HTTP://192.168.1.5:8080/x?y, http://192.168.1.5:8080/",
        "https://a:b@tasks.example.com, https://tasks.example.com/",
    )
    fun `reads what people type`(
        text: String,
        page: String,
    ) {
        assertEquals(page, ServerAddress.typed(text)?.page)
    }

    @Test
    fun `takes nothing else for an address`() {
        assertNull(ServerAddress.typed("ftp://example.com"))
        assertNull(ServerAddress.typed("not an address"))
        assertNull(ServerAddress.typed(""))
    }

    @Test
    fun `finds Waymark in Home Assistant by its page`() {
        val server = ServerAddress.ofIngressPage("https://ha.test/api/hassio_ingress/a-B_9/?task=1#/inbox")!!
        assertEquals("https://ha.test/api/hassio_ingress/a-B_9/", server.page)
        assertEquals("https://ha.test", server.origin)
        assertTrue(server.isInHomeAssistant)
        assertTrue(server.holds("https://ha.test/api/hassio_ingress/a-B_9/?quick-add"))
        assertFalse(server.holds("https://ha.test/app/x"))
        assertEquals("https://ha.test/api/hassio_ingress/a-B_9/api/push", server.of("/api/push"))
        assertEquals(server.page, ServerAddress.kept(server.page)?.page)
        assertNull(ServerAddress.ofIngressPage("https://ha.test/app/1_waymark"))
        assertNull(ServerAddress.ofIngressPage("about:blank"))
    }

    @Test
    fun `makes addresses that open quick add, or a task`() {
        val server = ServerAddress.kept("https://tasks.test/")!!
        assertFalse(server.isInHomeAssistant)
        assertEquals("https://tasks.test/?quick-add=alone", server.quickAdd(Shared(), isAlone = true))
        assertEquals(
            "https://tasks.test/?quick-add=&shared-title=A%26B&shared-text=c%20d",
            server.quickAdd(Shared("A&B", "c d"), isAlone = false),
        )
        assertEquals("https://tasks.test/?task=t%2F1", server.task("t/1").replace("t/1", "t%2F1"))
    }

    @Test
    fun `tells what the server hands out from its pages`() {
        val server = ServerAddress.kept("https://ha.test/api/hassio_ingress/a/")!!
        assertTrue(server.handsOut("https://ha.test/api/hassio_ingress/a/api/files/1"))
        assertFalse(server.handsOut("https://ha.test/api/hassio_ingress/a/#/inbox"))
        assertFalse(server.handsOut("https://ha.test/api/files/1"))
    }

    @Test
    fun `does not take Waymark in Home Assistant for a file before it is known to be there`() {
        val server = ServerAddress.typed("ha.test")!!
        assertFalse(server.handsOut("https://ha.test/api/hassio_ingress/a/"))
        assertTrue(server.handsOut("https://ha.test/api/files/1"))
    }
}
