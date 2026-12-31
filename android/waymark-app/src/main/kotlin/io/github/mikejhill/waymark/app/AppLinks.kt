package io.github.mikejhill.waymark.app

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import io.github.mikejhill.waymark.core.Notice
import io.github.mikejhill.waymark.core.Shared
import io.github.mikejhill.waymark.notifications.NoticeLinks

/** Ways into the app's own screens and receivers. */
internal class AppLinks(
    private val context: Context,
) : NoticeLinks {
    override fun open(taskId: String?): PendingIntent = screen(page(context, taskId = taskId))

    override fun complete(notice: Notice): PendingIntent = answer(AnswerReceiver.COMPLETE, notice)

    override fun snooze(notice: Notice): PendingIntent = answer(AnswerReceiver.SNOOZE, notice)

    // Android writes what was typed into it.
    override fun snoozeUntil(notice: Notice): PendingIntent =
        answer(AnswerReceiver.SNOOZE_UNTIL, notice, PendingIntent.FLAG_MUTABLE)

    /** Rings the bell. */
    fun ring(): PendingIntent =
        broadcast(Intent(context, AlarmReceiver::class.java), PendingIntent.FLAG_IMMUTABLE)

    /** Opens the small window. */
    fun quickAdd(): PendingIntent = screen(quickAdd(context))

    private fun answer(
        action: String,
        notice: Notice,
        flag: Int = PendingIntent.FLAG_IMMUTABLE,
    ): PendingIntent =
        broadcast(
            // The address tells the notifications apart; extras would not.
            Intent(action, Uri.fromParts(SCHEME, notice.id, null), context, AnswerReceiver::class.java),
            flag,
        )

    private fun broadcast(
        intent: Intent,
        flag: Int,
    ): PendingIntent {
        intent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or flag)
    }

    private fun screen(intent: Intent): PendingIntent =
        PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    /** Ways to screens, for whoever is on another one. */
    companion object {
        private const val SCHEME = "waymark"
        private const val TASK = "task"
        private const val ADD = "add"

        /** Opens Waymark's page, on a task if there is one. */
        fun page(
            context: Context,
            taskId: String? = null,
        ): Intent = main(context).setData(taskId?.let { Uri.fromParts(SCHEME, it, TASK) })

        /** Opens Waymark's page with quick add over it. */
        fun pageToAdd(
            context: Context,
            shared: Shared,
        ): Intent = main(context).setData(Uri.fromParts(SCHEME, ADD, ADD)).put(shared)

        /** Opens the small window. */
        fun quickAdd(context: Context): Intent = to(context, QuickAddActivity::class.java)

        /** Opens the app's settings, on the address if that is to change. */
        fun setup(
            context: Context,
            isToChange: Boolean = false,
        ): Intent = Intent(context, SetupActivity::class.java).putExtra(SetupActivity.CHANGE, isToChange)

        /** The task an intent opens, or null for none. */
        fun taskOf(intent: Intent): String? =
            intent.data?.takeIf { it.scheme == SCHEME && it.fragment == TASK }?.schemeSpecificPart

        /** What an intent wants to add, or null when it does not. */
        fun toAddOf(intent: Intent): Shared? = sharedOf(intent).takeIf { intent.data?.fragment == ADD }

        /** What another app shares. */
        fun sharedOf(intent: Intent): Shared =
            Shared(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TEXT))

        /** The notification an answer is for. */
        fun noticeOf(intent: Intent): String? = intent.data?.schemeSpecificPart

        private fun main(context: Context) = to(context, MainActivity::class.java)

        private fun to(
            context: Context,
            screen: Class<out Activity>,
        ) = Intent(context, screen).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

        private fun Intent.put(shared: Shared): Intent =
            putExtra(Intent.EXTRA_SUBJECT, shared.title).putExtra(Intent.EXTRA_TEXT, shared.text)
    }
}

/** Have Android wait for something that a receiver started. */
internal fun BroadcastReceiver.wait(begin: (done: () -> Unit) -> Unit) {
    val pending = goAsync()
    begin(pending::finish)
}
