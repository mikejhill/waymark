package io.github.mikejhill.waymark.app

import io.github.mikejhill.waymark.core.Answer
import io.github.mikejhill.waymark.core.Notice
import io.github.mikejhill.waymark.core.ReminderDesk
import io.github.mikejhill.waymark.core.ReminderRounds
import io.github.mikejhill.waymark.notifications.RoundSchedule
import java.time.Clock
import java.time.Duration
import java.util.concurrent.ExecutorService

/** What happens to reminders when Android, or someone, does something. None of it holds up the screen. */
internal class Reminders(
    private val desk: ReminderDesk,
    private val rounds: ReminderRounds,
    private val schedule: RoundSchedule,
    private val background: ExecutorService,
    private val clock: Clock,
) {
    /** Hear from the server now. */
    fun sync(done: (ReminderDesk.Outcome) -> Unit = {}) {
        background.execute { done(rounds.sync()) }
    }

    /** Hear from the server when Android sees fit, which is at once if there is a connection. */
    fun syncSoon() {
        schedule.soon()
    }

    /** The alarm went off. */
    fun ring(done: () -> Unit) {
        background.execute {
            rounds.ring()
            done()
        }
    }

    /** The phone was restarted, its clock changed, or the app is another version: alarms are gone, or wrong. */
    fun setAgain(done: () -> Unit) {
        background.execute {
            // As with an alarm, the server is asked first: the page tells of nothing without a connection.
            rounds.ring()
            schedule.soon()
            done()
        }
    }

    /** Someone chose something on a notification. The server hears of it now, or once there is a connection. */
    fun answer(
        id: String,
        choose: (Notice) -> Answer,
        done: () -> Unit,
    ) {
        background.execute {
            desk.answer(id, choose)
            schedule.soon()
            done()
        }
    }

    /** Put one off for the usual while. */
    fun later(notice: Notice): Answer = Answer.snooze(notice, clock.instant() + WHILE)

    /** Put one off until words say. */
    fun later(
        notice: Notice,
        words: String,
    ): Answer = Answer.snooze(notice, words, clock.instant())

    private companion object {
        val WHILE: Duration = Duration.ofMinutes(10)
    }
}
