package io.github.mikejhill.waymark.core

import java.time.Clock
import java.time.Instant

/** Keeps the book on the phone. */
public interface BookShelf {
    /** The book as it was left. */
    public fun read(): NoticeBook

    /** Keep a newer one. */
    public fun write(book: NoticeBook)
}

/** The notifications on the screen. */
public interface NoticeBoard {
    /** Whether someone is looking at Waymark, whose page then tells them itself. */
    public val isWatched: Boolean

    /** Put one up; `problem` says what was wrong with an answer to it. */
    public fun show(
        notice: Notice,
        problem: String? = null,
    )

    /** The ids of those that are up. */
    public fun showing(): Set<String>

    /** Take one down; phones treat one that was typed into differently. */
    public fun remove(
        id: String,
        wasTypedInto: Boolean = false,
    )

    /** Say, or stop saying, that nothing comes until Waymark is opened. */
    public fun sayIsSignedOut(isSignedOut: Boolean)
}

/** Wakes the app. */
public interface AlarmClock {
    /** Wake it at a moment, instead of any set before; null for never. */
    public fun set(at: Instant?)
}

/** Has reminders come on time, with or without a connection, and sees that answers arrive. */
public class ReminderDesk(
    private val shelf: BookShelf,
    private val board: NoticeBoard,
    private val alarm: AlarmClock,
    private val clock: Clock,
) {
    /** One round at a time: two would send the same answer twice, and then drop the one after it. */
    private val round = Any()

    /** Whether the server was heard in the last round. The page hears of reminders from it, too. */
    @Volatile
    private var isInReach = false

    /** How a round with the server went. */
    public enum class Outcome {
        /** All is as the server has it. */
        DONE,

        /** Something is left to send, or the server was out of reach. */
        AGAIN,

        /** Nothing more can be done until Waymark is opened, or for a while. */
        STOPPED,
    }

    /** Show what is due, and set the alarm for what comes next. */
    public fun ring() {
        change { book ->
            val due = book.due(clock.instant())
            if (!(board.isWatched && isInReach)) {
                due.forEach { notice -> board.show(notice) }
            }
            book.afterShowing(due)
        }
    }

    /** Take what someone chose on a notification. It reaches the server with the next round. */
    public fun answer(
        id: String,
        choose: (Notice) -> Answer,
    ) {
        var wasTypedInto = false
        change { book ->
            val answer = book.find(id)?.let(choose)
            wasTypedInto = answer?.phrase != null
            answer?.let(book::afterAnswer) ?: book
        }
        board.remove(id, wasTypedInto)
    }

    /** Send the answers, hear what is new, and show it. */
    public fun sync(server: NoticeServer): Outcome {
        val outcome =
            try {
                synchronized(round) { hear(server) }
            } catch (_: OfflineException) {
                Outcome.AGAIN
            } catch (_: SignedOutException) {
                // Whoever is looking at Waymark sees that it asks them to sign in.
                if (!board.isWatched) {
                    board.sayIsSignedOut(true)
                }
                Outcome.STOPPED
            } catch (_: RefusedException) {
                Outcome.STOPPED
            }
        return outcome
    }

    /** A round, when nothing is in its way. */
    private fun hear(server: NoticeServer): Outcome {
        isInReach = false
        send(server)
        val heard = server.notices(HOURS_AHEAD)
        isInReach = true
        change { book -> book.afterHearing(heard) }
        board.sayIsSignedOut(false)
        val book = shelf.read()
        // Read, done, or put off elsewhere.
        (board.showing() - book.open(clock.instant())).forEach { board.remove(it) }
        ring()
        return if (book.answers.isEmpty()) Outcome.DONE else Outcome.AGAIN
    }

    /** Send every answer there is now, once. */
    private fun send(server: NoticeServer) {
        repeat(shelf.read().answers.size) {
            val unsent = shelf.read().answers.first()
            try {
                server.answer(unsent.answer)
                change(NoticeBook::afterSending)
            } catch (error: RefusedException) {
                if (error.status == NOT_FOUND) {
                    change(NoticeBook::afterMiss)
                } else {
                    change(NoticeBook::afterSending)
                    board.show(unsent.notice, error.message)
                }
            }
        }
    }

    /** Make a change to the book, with nothing else at it, and set the alarm that goes with it. */
    private fun change(make: (NoticeBook) -> NoticeBook) {
        synchronized(shelf) {
            val book = make(shelf.read())
            shelf.write(book)
            alarm.set(book.next(clock.instant()))
        }
    }

    private companion object {
        const val HOURS_AHEAD = 72
        const val NOT_FOUND = 404
    }
}
