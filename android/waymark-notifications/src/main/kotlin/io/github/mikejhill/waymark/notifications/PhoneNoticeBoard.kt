package io.github.mikejhill.waymark.notifications

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.graphics.drawable.Icon
import io.github.mikejhill.waymark.core.Notice
import io.github.mikejhill.waymark.core.NoticeBoard

/** Where a notification leads, which only the app knows. */
public interface NoticeLinks {
    /** Opens Waymark, with a task if there is one. */
    public fun open(taskId: String?): PendingIntent

    /** Completes the task. */
    public fun complete(notice: Notice): PendingIntent

    /** Puts the notification off for the usual while. */
    public fun snooze(notice: Notice): PendingIntent

    /** Puts it off until what was typed or picked, which comes along under a name. */
    public fun snoozeUntil(notice: Notice): PendingIntent
}

/** Shows reminders as the phone's own notifications. */
public class PhoneNoticeBoard(
    private val context: Context,
    private val links: NoticeLinks,
    /** Whether Waymark is on the screen. */
    private val watch: () -> Boolean,
) : NoticeBoard {
    private val manager = context.getSystemService(NotificationManager::class.java)

    init {
        manager.createNotificationChannels(
            listOf(
                channel(REMINDERS, R.string.channel_reminders, NotificationManager.IMPORTANCE_HIGH),
                channel(SIGN_IN, R.string.channel_sign_in, NotificationManager.IMPORTANCE_LOW),
            ),
        )
    }

    override val isWatched: Boolean get() = watch()

    /** Whether the phone lets reminders show and make a sound. */
    public val isHeard: Boolean
        get() =
            manager.areNotificationsEnabled() &&
                manager.getNotificationChannel(REMINDERS).importance >= NotificationManager.IMPORTANCE_DEFAULT

    override fun show(
        notice: Notice,
        problem: String?,
    ) {
        val text = listOfNotNull(problem, notice.body.ifEmpty { null }).joinToString("\n")
        val notification =
            begin(REMINDERS, links.open(notice.taskId))
                .setContentTitle(notice.title)
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setCategory(Notification.CATEGORY_REMINDER)
                .setWhen(notice.instant.toEpochMilli())
                .setShowWhen(true)
        actions(notice).forEach(notification::addAction)
        manager.notify(notice.id, NUMBER, notification.build())
    }

    override fun showing(): Set<String> =
        manager.activeNotifications
            .filter { it.id == NUMBER }
            .mapNotNull { it.tag }
            .toSet()

    override fun remove(
        id: String,
        wasTypedInto: Boolean,
    ) {
        val shown = manager.activeNotifications.find { it.id == NUMBER && it.tag == id }
        if (shown?.notification?.timeoutAfter == TYPED_MILLIS) {
            // It is on its way out, and taking it down sooner would keep it, see below. Android gives
            // every other one an end as well, days away.
            return
        }
        if (wasTypedInto && shown != null) {
            // Android keeps one that something was just typed into, for good if it is taken down at once.
            val again =
                Notification.Builder
                    .recoverBuilder(context, shown.notification)
                    .setOnlyAlertOnce(true)
                    .setTimeoutAfter(TYPED_MILLIS)
            manager.notify(id, NUMBER, again.build())
        } else {
            manager.cancel(id, NUMBER)
        }
    }

    override fun sayIsSignedOut(isSignedOut: Boolean) {
        if (!isSignedOut) {
            manager.cancel(SIGN_IN_NUMBER)
            return
        }
        val text = context.getString(R.string.signed_out_text)
        val notification =
            begin(SIGN_IN, links.open(null))
                .setContentTitle(context.getString(R.string.signed_out_title))
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setOnlyAlertOnce(true)
        manager.notify(SIGN_IN_NUMBER, notification.build())
    }

    /** Take all of them down. */
    public fun clear() {
        manager.cancelAll()
    }

    private fun begin(
        channel: String,
        press: PendingIntent,
    ): Notification.Builder =
        Notification
            .Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notice)
            .setColor(context.getColor(R.color.notice))
            .setContentIntent(press)
            .setAutoCancel(true)

    /** What can be done from the notification itself. */
    private fun actions(notice: Notice): List<Notification.Action> =
        buildList {
            if (notice.completions != null) {
                add(action(R.string.complete, links.complete(notice)).build())
            }
            if (notice.snoozable) {
                add(action(R.string.snooze, links.snooze(notice)).build())
                val words =
                    RemoteInput
                        .Builder(WORDS)
                        .setLabel(context.getString(R.string.snooze_until_hint))
                        .setChoices(context.resources.getStringArray(R.array.snooze_choices))
                        .build()
                add(action(R.string.snooze_until, links.snoozeUntil(notice)).addRemoteInput(words).build())
            }
        }

    private fun action(
        label: Int,
        press: PendingIntent,
    ): Notification.Action.Builder =
        Notification.Action.Builder(
            Icon.createWithResource(context, R.drawable.ic_notice),
            context.getString(label),
            press,
        )

    private fun channel(
        id: String,
        name: Int,
        importance: Int,
    ) = NotificationChannel(id, context.getString(name), importance)

    /** Names that the app and the phone share. */
    public companion object {
        /** What the words to snooze until come along under. */
        public const val WORDS: String = "words"

        /** The channel of reminders, for the phone's settings. */
        public const val REMINDERS: String = "reminders"
        private const val SIGN_IN = "sign-in"

        /** Longer than Android holds on to it. */
        private const val TYPED_MILLIS = 1_000L

        // Reminders are told apart by their tags.
        private const val NUMBER = 1
        private const val SIGN_IN_NUMBER = 2
    }
}
