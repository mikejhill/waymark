package io.github.mikejhill.waymark.core

import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/** A phone and a server, of which only the desk between them is real. */
internal class FakePhone :
    BookShelf,
    NoticeBoard,
    AlarmClock,
    NoticeServer {
    var now: Instant = Instant.parse("2026-12-17T09:00:00Z")
    var alarm: Instant? = null
    var isSignedOutShown = false
    override var isWatched = false
    val up = linkedMapOf<String, String?>()
    val timesShown = mutableListOf<String>()

    var heard = Notices()
    val answered = mutableListOf<Answer>()

    /** What the server does instead of answering. */
    var failure: WaymarkException? = null

    /** What it does about answers alone. */
    var refusal: WaymarkException? = null

    /** What happens while the server is thinking. */
    var meanwhile: () -> Unit = {}

    /** What happens before the server takes an answer. */
    var beforeAnswer: () -> Unit = {}
    private var text = ""

    val desk: ReminderDesk =
        ReminderDesk(
            this,
            this,
            this,
            object : Clock() {
                override fun getZone(): ZoneId = ZoneOffset.UTC

                override fun withZone(zone: ZoneId): Clock = this

                override fun instant(): Instant = now
            },
        )

    /** Let time go by; the alarm rings when it comes to that. */
    fun wait(duration: Duration) {
        now += duration
        while (alarm?.let { it <= now } == true) {
            desk.ring()
        }
    }

    fun sync(): ReminderDesk.Outcome = desk.sync(this)

    override fun read(): NoticeBook = NoticeBook.of(text)

    override fun write(book: NoticeBook) {
        text = book.toText()
    }

    override fun show(
        notice: Notice,
        problem: String?,
    ) {
        up[notice.id] = problem
        timesShown += notice.id
    }

    override fun showing(): Set<String> = up.keys.toSet()

    /** The ones that went after something was typed into them. */
    val typedInto = mutableListOf<String>()

    override fun remove(
        id: String,
        wasTypedInto: Boolean,
    ) {
        up.remove(id)
        if (wasTypedInto) {
            typedInto += id
        }
    }

    override fun sayIsSignedOut(isSignedOut: Boolean) {
        isSignedOutShown = isSignedOut
    }

    override fun set(at: Instant?) {
        alarm = at
    }

    override fun notices(hours: Int): Notices {
        failure?.let { throw it }
        val answer = heard
        meanwhile()
        return answer
    }

    override fun answer(answer: Answer) {
        beforeAnswer()
        (failure ?: refusal)?.let { throw it }
        answered += answer
    }

    companion object {
        fun notice(
            id: String,
            at: String,
        ): Notice = Notice(id, "2026-12-17T$at:00Z", "Task $id", "Reminder", "t-$id", 0, true)
    }
}
