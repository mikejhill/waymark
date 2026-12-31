package io.github.mikejhill.waymark.core

import java.time.Duration
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** Decides when the server is asked, and how long anything waits for it. */
public class ReminderRounds(
    private val desk: ReminderDesk,
    private val background: ExecutorService,
    /** The server to ask, or null while the app is not connected to one; looked up anew each time. */
    private val server: () -> NoticeServer?,
) {
    /** One round with the server, however long it takes. */
    public fun sync(): ReminderDesk.Outcome = server()?.let(desk::sync) ?: ReminderDesk.Outcome.STOPPED

    /**
     * The alarm went off. What was done elsewhere meanwhile need not ring, so the server is asked first,
     * but nobody misses a reminder for a slow connection.
     */
    public fun ring(patience: Duration = PATIENCE) {
        val round = background.submit(::sync)
        try {
            round.get(patience.toMillis(), TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            // It goes on by itself, and what it finds is shown then.
        } catch (_: ExecutionException) {
            // Whatever went wrong there, the reminder is due.
        }
        desk.ring()
    }

    private companion object {
        /** Android gives an alarm about ten seconds in all. */
        val PATIENCE: Duration = Duration.ofSeconds(5)
    }
}
