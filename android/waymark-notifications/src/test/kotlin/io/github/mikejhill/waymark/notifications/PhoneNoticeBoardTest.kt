package io.github.mikejhill.waymark.notifications

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import io.github.mikejhill.waymark.core.Notice
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
internal class PhoneNoticeBoardTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()
    private val manager = context.getSystemService(NotificationManager::class.java)
    private var isWatched = false
    private val board = PhoneNoticeBoard(context, FakeLinks(context)) { isWatched }
    private val reminder =
        Notice(
            id = "a",
            at = "2026-12-17T14:00:00Z",
            title = "Call mom",
            body = "Reminder",
            taskId = "t",
            completions = 2,
            snoozable = true,
        )

    @Test
    fun showsAReminderWithWhatCanBeDone() {
        board.show(reminder)
        val shown = only()
        assertEquals("Call mom", shown.text(Notification.EXTRA_TITLE))
        assertEquals("Reminder", shown.text(Notification.EXTRA_TEXT))
        assertEquals(reminder.instant.toEpochMilli(), shown.`when`)
        assertEquals("open t", purposeOf(shown.contentIntent))
        assertEquals(listOf("Complete", "Snooze 10 Min", "Snooze…"), shown.actions.map { it.title })
        assertEquals(
            listOf("complete a", "snooze a", "until a"),
            shown.actions.map { purposeOf(it.actionIntent) },
        )
    }

    @Test
    fun takesWordsForWhenToComeBack() {
        board.show(reminder)
        val words =
            only()
                .actions
                .last()
                .remoteInputs
                .single()
        assertEquals(PhoneNoticeBoard.WORDS, words.resultKey)
        assertEquals("Such as 2h or friday 8am", words.label)
        assertEquals("1h", words.choices.first())
        assertTrue(words.allowFreeFormInput)
    }

    @Test
    fun offersOnlyWhatIsPossible() {
        board.show(reminder.copy(completions = null, snoozable = false))
        assertNull(only().actions)
    }

    @Test
    fun saysWhatWasWrongWithAnAnswer() {
        board.show(reminder, "Write a time to come")
        assertEquals("Write a time to come\nReminder", only().text(Notification.EXTRA_TEXT))
    }

    @Test
    fun showsOneOfEachAndTakesItDown() {
        board.show(reminder)
        board.show(reminder.copy(title = "Call mom now"))
        board.show(reminder.copy(id = "b"))
        board.sayIsSignedOut(true)
        assertEquals(setOf("a", "b"), board.showing())
        board.remove("a")
        assertEquals(setOf("b"), board.showing())
    }

    @Test
    fun givesOneThatWasTypedIntoAMomentToGo() {
        board.show(reminder)
        board.remove("a", wasTypedInto = true)
        assertEquals(1_000, only().timeoutAfter)
        assertEquals("Call mom", only().text(Notification.EXTRA_TITLE))
        board.remove("a")
        assertEquals(setOf("a"), board.showing())
        board.remove("b", wasTypedInto = true)
        assertEquals(setOf("a"), board.showing())
    }

    @Test
    fun saysQuietlyThatNobodyIsSignedInUntilSomeoneIs() {
        board.sayIsSignedOut(true)
        val shown = only()
        assertEquals("Open Waymark to sign in", shown.text(Notification.EXTRA_TITLE))
        assertEquals("open null", purposeOf(shown.contentIntent))
        assertEquals(
            NotificationManager.IMPORTANCE_LOW,
            manager.getNotificationChannel(shown.channelId).importance,
        )
        board.sayIsSignedOut(false)
        assertEquals(0, manager.activeNotifications.size)
    }

    @Test
    fun clearsAll() {
        board.show(reminder)
        board.sayIsSignedOut(true)
        board.clear()
        assertEquals(0, manager.activeNotifications.size)
    }

    @Test
    fun isWatchedWhileWaymarkIsOnTheScreen() {
        assertFalse(board.isWatched)
        isWatched = true
        assertTrue(board.isWatched)
    }

    @Test
    fun isHeardUnlessThePhoneSaysOtherwise() {
        assertTrue(board.isHeard)
        val channel = assertNotNull(manager.getNotificationChannel(PhoneNoticeBoard.REMINDERS))
        assertEquals(NotificationManager.IMPORTANCE_HIGH, channel.importance)
        channel.importance = NotificationManager.IMPORTANCE_LOW
        assertFalse(board.isHeard)
        channel.importance = NotificationManager.IMPORTANCE_HIGH
        shadowOf(manager).setNotificationsEnabled(false)
        assertFalse(board.isHeard)
    }

    private fun only(): Notification = manager.activeNotifications.single().notification

    private fun Notification.text(name: String): String? = extras.getCharSequence(name)?.toString()

    private fun purposeOf(link: PendingIntent): String? = shadowOf(link).savedIntent.action

    /** Links that say what they are for. */
    private class FakeLinks(
        private val context: Context,
    ) : NoticeLinks {
        override fun open(taskId: String?): PendingIntent = link("open $taskId")

        override fun complete(notice: Notice): PendingIntent = link("complete ${notice.id}")

        override fun snooze(notice: Notice): PendingIntent = link("snooze ${notice.id}")

        override fun snoozeUntil(notice: Notice): PendingIntent = link("until ${notice.id}")

        private fun link(purpose: String) =
            PendingIntent.getBroadcast(
                context,
                0,
                Intent(purpose).setPackage(context.packageName),
                PendingIntent.FLAG_IMMUTABLE,
            )
    }
}
