package io.github.mikejhill.waymark.core

import kotlinx.serialization.Serializable
import java.time.Instant

/** One notification, as the server describes it. */
@Serializable
public data class Notice(
    val id: String,
    /** When it goes off, or did. */
    val at: String,
    val title: String,
    val body: String,
    /** The task to open when it is pressed. */
    val taskId: String? = null,
    /** How often the task was completed so far; null when it cannot be completed from here. */
    val completions: Int? = null,
    /** Whether it can be put off. */
    val snoozable: Boolean = false,
) {
    /** When it goes off, or did. */
    public val instant: Instant get() = Instant.parse(at)

    /** Tells this time from the next one, when it is put off. */
    internal val key: String get() = "$id@${instant.toEpochMilli()}"
}

/** What the server says to notify of. */
@Serializable
public data class Notices(
    /** Went off already, and nobody has read it. */
    val waiting: List<Notice> = emptyList(),
    /** To go off in the time asked for. */
    val coming: List<Notice> = emptyList(),
)

/** What someone chose on a notification. */
@Serializable
public data class Answer(
    val id: String,
    val action: Action,
    val completions: Int? = null,
    val until: String? = null,
    val phrase: String? = null,
    /** When the phrase was written, which it counts from however late it arrives. */
    val at: String? = null,
) {
    /** What there is to choose. */
    @Serializable
    public enum class Action { COMPLETE, SNOOZE }

    /** Makes answers. */
    public companion object {
        /** The task is done. */
        public fun complete(notice: Notice): Answer =
            Answer(notice.id, Action.COMPLETE, completions = notice.completions)

        /** Come back at a moment. */
        public fun snooze(
            notice: Notice,
            until: Instant,
        ): Answer = Answer(notice.id, Action.SNOOZE, until = until.toString())

        /** Come back when the words say, such as `tomorrow 9am`. */
        public fun snooze(
            notice: Notice,
            phrase: String,
            now: Instant,
        ): Answer = Answer(notice.id, Action.SNOOZE, phrase = phrase, at = now.toString())
    }
}
