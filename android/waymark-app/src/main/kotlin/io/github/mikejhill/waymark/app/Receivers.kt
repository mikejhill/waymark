package io.github.mikejhill.waymark.app

import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.github.mikejhill.waymark.core.Answer
import io.github.mikejhill.waymark.core.Notice
import io.github.mikejhill.waymark.notifications.PhoneNoticeBoard

/** Hears the alarm. */
internal class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        wait(context.container.reminders::ring)
    }
}

/** Hears of what makes alarms go away, or wrong. */
internal class RestartReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        // Only Android sends these, but anyone can name this receiver.
        if (intent.action in ACTIONS) {
            wait(context.container.reminders::setAgain)
        }
    }

    private companion object {
        val ACTIONS =
            setOf(
                Intent.ACTION_BOOT_COMPLETED,
                Intent.ACTION_TIME_CHANGED,
                Intent.ACTION_TIMEZONE_CHANGED,
                Intent.ACTION_MY_PACKAGE_REPLACED,
                "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED",
            )
    }
}

/** Hears what someone chose on a notification. */
internal class AnswerReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        val reminders = context.container.reminders
        val id = AppLinks.noticeOf(intent)
        val choose = choiceOf(intent, reminders)
        if (id != null && choose != null) {
            wait { done -> reminders.answer(id, choose, done) }
        }
    }

    private fun choiceOf(
        intent: Intent,
        reminders: Reminders,
    ): ((Notice) -> Answer)? =
        when (intent.action) {
            COMPLETE -> Answer::complete
            SNOOZE -> reminders::later
            SNOOZE_UNTIL -> wordsOf(intent)?.let { words -> { reminders.later(it, words) } }
            else -> null
        }

    private fun wordsOf(intent: Intent): String? =
        RemoteInput
            .getResultsFromIntent(intent)
            ?.getCharSequence(PhoneNoticeBoard.WORDS)
            ?.toString()
            ?.trim()
            ?.ifEmpty { null }

    /** What can be chosen. */
    companion object {
        /** The task is done. */
        const val COMPLETE = "io.github.mikejhill.waymark.COMPLETE"

        /** Come back in a while. */
        const val SNOOZE = "io.github.mikejhill.waymark.SNOOZE"

        /** Come back when the words say. */
        const val SNOOZE_UNTIL = "io.github.mikejhill.waymark.SNOOZE_UNTIL"
    }
}
