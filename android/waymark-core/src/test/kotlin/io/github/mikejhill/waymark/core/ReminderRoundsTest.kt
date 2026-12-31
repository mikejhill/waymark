package io.github.mikejhill.waymark.core

import io.github.mikejhill.waymark.core.FakePhone.Companion.notice
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import java.time.Duration
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import kotlin.test.assertEquals

internal class ReminderRoundsTest {
    private val phone = FakePhone()
    private val background = Executors.newSingleThreadExecutor()
    private var server: NoticeServer? = phone
    private val rounds = ReminderRounds(phone.desk, background) { server }

    @AfterEach
    fun stop() {
        background.shutdownNow()
    }

    /** One reminder that the phone knows of, and whose time has come. */
    private fun begin() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        rounds.sync()
        phone.now = Instant.parse("2026-12-17T10:00:00Z")
    }

    @Test
    fun `what was done elsewhere does not ring`() {
        begin()
        phone.heard = Notices()
        rounds.ring()
        assertEquals(emptyList(), phone.timesShown)
    }

    @Test
    fun `rings all the same when the server takes too long`() {
        begin()
        val end = CountDownLatch(1)
        phone.meanwhile = end::await
        rounds.ring(Duration.ofMillis(50))
        assertEquals(listOf("a"), phone.timesShown)
        end.countDown()
    }

    @Test
    fun `rings beside the page, too, when the server takes too long for it`() {
        begin()
        phone.isWatched = true
        val end = CountDownLatch(1)
        phone.meanwhile = end::await
        rounds.ring(Duration.ofMillis(50))
        assertEquals(listOf("a"), phone.timesShown)
        end.countDown()
    }

    @Test
    fun `rings all the same when asking goes wrong`() {
        begin()
        phone.meanwhile = { error("Not foreseen") }
        rounds.ring()
        assertEquals(listOf("a"), phone.timesShown)
    }

    @Test
    fun `has nothing to do without a server`() {
        server = null
        assertEquals(ReminderDesk.Outcome.STOPPED, rounds.sync())
    }
}
