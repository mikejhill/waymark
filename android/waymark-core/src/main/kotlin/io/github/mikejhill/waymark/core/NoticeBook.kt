package io.github.mikejhill.waymark.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import java.time.Instant

/** What the phone knows of notifications, kept between runs. It never changes; each step makes another. */
@Serializable
public data class NoticeBook(
    internal val notices: Notices = Notices(),
    /** The ones that were on the screen, by id and time. */
    internal val shown: Set<String> = emptySet(),
    /** Answers the server has not heard yet, oldest first. */
    internal val answers: List<Unsent> = emptyList(),
    /** Whether the server was ever heard. */
    internal val isBegun: Boolean = false,
) {
    /** An answer, and how often the server did not know what it was for. */
    @Serializable
    public data class Unsent(
        val answer: Answer,
        val notice: Notice,
        val misses: Int = 0,
    )

    private val all: List<Notice> get() = notices.waiting + notices.coming

    /** What should be on the screen by now and was not yet. */
    internal fun due(now: Instant): List<Notice> =
        (notices.waiting + notices.coming.filter { it.instant <= now }).filter { it.key !in shown }

    /** When the next one goes off, or null for none. */
    internal fun next(now: Instant): Instant? =
        notices.coming
            .map { it.instant }
            .filter { it > now }
            .minOrNull()

    /** The ids of those that went off and still have something to say. */
    internal fun open(now: Instant): Set<String> =
        (notices.waiting + notices.coming.filter { it.instant <= now }).map { it.id }.toSet()

    /** One that is known, by its id. */
    internal fun find(id: String): Notice? = all.find { it.id == id }

    /** After some were put on the screen. */
    internal fun afterShowing(them: List<Notice>): NoticeBook = copy(shown = shown + them.map { it.key })

    /** After hearing from the server. What was answered since is as the answer leaves it. */
    internal fun afterHearing(heard: Notices): NoticeBook {
        val open = answers.map { it.answer.id }.toSet()
        val next =
            Notices(
                heard.waiting.filter { it.id !in open } + notices.waiting.filter { it.id in open },
                heard.coming.filter { it.id !in open } + notices.coming.filter { it.id in open },
            )
        // What waited before this phone was set up is in Waymark's own list, and is not news.
        val seen = if (isBegun) shown else next.waiting.map { it.key }.toSet()
        val keys = (next.waiting + next.coming).map { it.key }.toSet()
        return copy(notices = next, shown = seen intersect keys, isBegun = true)
    }

    /** After someone answered: it is gone, or comes back later. */
    internal fun afterAnswer(answer: Answer): NoticeBook {
        val notice = find(answer.id) ?: return this
        val later = answer.until?.let { listOf(notice.copy(at = it)) }.orEmpty()
        return copy(
            notices =
                Notices(
                    notices.waiting.filter { it.id != answer.id },
                    notices.coming.filter { it.id != answer.id } + later,
                ),
            answers = answers + Unsent(answer, notice),
        )
    }

    /** After the server heard the oldest answer, or will not. */
    internal fun afterSending(): NoticeBook = copy(answers = answers.drop(1))

    /** After the server did not know what the oldest answer was for: it may be a moment behind the phone. */
    internal fun afterMiss(): NoticeBook {
        val first = answers.first()
        val rest = answers.drop(1)
        return copy(
            answers =
                if (first.misses + 1 >=
                    MAX_MISSES
                ) {
                    rest
                } else {
                    rest + first.copy(misses = first.misses + 1)
                },
        )
    }

    /** As text, to be kept. */
    public fun toText(): String = JsonTexts.lenient.encodeToString(this)

    /** Reads books. */
    public companion object {
        private const val MAX_MISSES = 5

        /** What `toText` gave; an empty book for anything else. */
        public fun of(text: String): NoticeBook =
            try {
                JsonTexts.lenient.decodeFromString(text)
            } catch (_: SerializationException) {
                NoticeBook()
            }
    }
}
