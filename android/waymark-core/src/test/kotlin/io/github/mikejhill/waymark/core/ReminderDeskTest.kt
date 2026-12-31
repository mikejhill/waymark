package io.github.mikejhill.waymark.core

import io.github.mikejhill.waymark.core.FakePhone.Companion.notice
import io.github.mikejhill.waymark.core.ReminderDesk.Outcome
import org.junit.jupiter.api.Test
import java.time.Duration
import java.time.Instant
import java.util.concurrent.CountDownLatch
import kotlin.concurrent.thread
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

internal class ReminderDeskTest {
    private val phone = FakePhone()

    @Test
    fun `reminders come on time without a connection, each once`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00"), notice("b", "11:00")))
        assertEquals(Outcome.DONE, phone.sync())
        assertEquals(Instant.parse("2026-12-17T10:00:00Z"), phone.alarm)
        phone.failure = OfflineException()
        phone.wait(Duration.ofMinutes(61))
        assertEquals(setOf("a"), phone.showing())
        assertEquals(Instant.parse("2026-12-17T11:00:00Z"), phone.alarm)
        phone.wait(Duration.ofHours(1))
        assertEquals(Outcome.AGAIN, phone.sync())
        assertEquals(listOf("a", "b"), phone.timesShown)
        assertNull(phone.alarm)
    }

    @Test
    fun `one that rang is not shown again when the server has it too`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        phone.sync()
        phone.wait(Duration.ofHours(1))
        // Swiped away.
        phone.remove("a")
        phone.sync()
        phone.heard = Notices(waiting = listOf(notice("a", "10:00")))
        phone.sync()
        assertEquals(listOf("a"), phone.timesShown)
    }

    @Test
    fun `news is shown when it is heard, but not what was there before the phone`() {
        phone.heard = Notices(waiting = listOf(notice("old", "08:00")))
        phone.sync()
        assertEquals(emptySet(), phone.showing())
        phone.heard = Notices(waiting = listOf(notice("old", "08:00"), notice("new", "09:00")))
        phone.sync()
        assertEquals(setOf("new"), phone.showing())
    }

    @Test
    fun `one that was read or done elsewhere goes away`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        phone.sync()
        phone.wait(Duration.ofHours(1))
        phone.heard = Notices()
        phone.sync()
        assertEquals(emptySet(), phone.showing())
    }

    @Test
    fun `one that was put off elsewhere goes away until then`() {
        phone.heard = Notices(waiting = listOf(notice("old", "08:00")))
        phone.sync()
        phone.heard = Notices(waiting = listOf(notice("a", "09:00")))
        phone.sync()
        phone.heard = Notices(coming = listOf(notice("a", "11:00")))
        phone.sync()
        assertEquals(emptySet(), phone.showing())
        phone.wait(Duration.ofHours(2))
        assertEquals(setOf("a"), phone.showing())
    }

    @Test
    fun `whoever looks at Waymark is told there`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        phone.sync()
        phone.isWatched = true
        phone.wait(Duration.ofHours(1))
        assertEquals(emptyList(), phone.timesShown)
        phone.isWatched = false
        phone.sync()
        assertEquals(emptyList(), phone.timesShown)
    }

    @Test
    fun `whoever looks at Waymark without a connection is told by the phone`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        phone.sync()
        phone.isWatched = true
        phone.failure = OfflineException()
        phone.sync()
        phone.wait(Duration.ofHours(1))
        assertEquals(listOf("a"), phone.timesShown)
    }

    @Test
    fun `an answer goes to the server once there is a connection`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        phone.sync()
        phone.wait(Duration.ofHours(1))
        phone.failure = OfflineException()
        phone.desk.answer("a", Answer::complete)
        assertEquals(emptySet(), phone.showing())
        assertEquals(Outcome.AGAIN, phone.sync())
        phone.failure = null
        phone.heard = Notices()
        assertEquals(Outcome.DONE, phone.sync())
        assertEquals(listOf(Answer("a", Answer.Action.COMPLETE, completions = 0)), phone.answered)
    }

    @Test
    fun `a snoozed one comes back by itself`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        phone.sync()
        phone.wait(Duration.ofHours(1))
        phone.desk.answer("a") { Answer.snooze(it, phone.now + Duration.ofMinutes(10)) }
        assertEquals(emptySet(), phone.showing())
        phone.wait(Duration.ofMinutes(10))
        assertEquals(setOf("a"), phone.showing())
        assertEquals(listOf("a", "a"), phone.timesShown)
        // The server writes the same moment in another way.
        phone.heard = Notices(waiting = listOf(notice("a", "10:10").copy(at = "2026-12-17T10:10:00.000Z")))
        phone.sync()
        assertEquals(listOf("a", "a"), phone.timesShown)
    }

    @Test
    fun `an answer given while the server is asked is not undone by what it says`() {
        phone.heard = Notices(waiting = listOf(notice("a", "08:00")))
        phone.sync()
        phone.meanwhile = { phone.desk.answer("a", Answer::complete) }
        assertEquals(Outcome.AGAIN, phone.sync())
        phone.meanwhile = {}
        phone.heard = Notices()
        assertEquals(Outcome.DONE, phone.sync())
        assertEquals(1, phone.answered.size)
        assertEquals(emptyList(), phone.timesShown)
    }

    @Test
    fun `words that are no time put the notification back, with the reason`() {
        phone.heard = Notices(waiting = listOf(notice("a", "08:00")))
        phone.sync()
        phone.desk.answer("a") { Answer.snooze(it, "later", phone.now) }
        phone.refusal = RefusedException(400, "Write a time to come")
        assertEquals(Outcome.DONE, phone.sync())
        assertEquals(mapOf<String, String?>("a" to "Write a time to come"), phone.up)
    }

    @Test
    fun `an answer to what the server does not know yet is tried again, but not for ever`() {
        phone.heard = Notices(coming = listOf(notice("a", "10:00")))
        phone.sync()
        phone.wait(Duration.ofHours(1))
        phone.desk.answer("a", Answer::complete)
        phone.refusal = RefusedException(404, "No such notification")
        repeat(4) { assertEquals(Outcome.AGAIN, phone.sync()) }
        assertEquals(Outcome.DONE, phone.sync())
    }

    @Test
    fun `says so when nobody is signed in, until someone is`() {
        phone.failure = SignedOutException()
        assertEquals(Outcome.STOPPED, phone.sync())
        assertTrue(phone.isSignedOutShown)
        phone.failure = RefusedException(403, "Banned")
        assertEquals(Outcome.STOPPED, phone.sync())
        phone.failure = null
        phone.sync()
        assertEquals(false, phone.isSignedOutShown)
    }

    @Test
    fun `leaves it to the page to say so while someone is looking at it`() {
        phone.isWatched = true
        phone.failure = SignedOutException()
        assertEquals(Outcome.STOPPED, phone.sync())
        assertEquals(false, phone.isSignedOutShown)
    }

    @Test
    fun `tells the board which notification was typed into`() {
        phone.heard = Notices(waiting = listOf(notice("a", "08:00"), notice("b", "08:00")))
        phone.sync()
        phone.desk.answer("a", Answer::complete)
        phone.desk.answer("b") { Answer.snooze(it, "2h", phone.now) }
        assertEquals(listOf("b"), phone.typedInto)
    }

    @Test
    fun `an answer to something unknown is nothing`() {
        phone.desk.answer("a", Answer::complete)
        assertEquals(Outcome.DONE, phone.sync())
        assertEquals(emptyList(), phone.answered)
    }

    @Test
    fun `two rounds at once send each answer once, and lose none`() {
        phone.heard = Notices(waiting = listOf(notice("a", "08:00"), notice("b", "08:30")))
        phone.sync()
        phone.desk.answer("a", Answer::complete)
        phone.desk.answer("b", Answer::complete)
        phone.heard = Notices()
        val isSecondStarted = CountDownLatch(1)
        val second =
            thread(start = false) {
                isSecondStarted.countDown()
                phone.sync()
            }
        phone.beforeAnswer = {
            phone.beforeAnswer = {}
            second.start()
            isSecondStarted.await()
            // Time for the second round to get in the way of this one, if it could.
            second.join(OVERLAP_MILLIS)
        }
        phone.sync()
        second.join()
        assertEquals(listOf("a", "b"), phone.answered.map { it.id })
    }

    private companion object {
        const val OVERLAP_MILLIS = 200L
    }
}
