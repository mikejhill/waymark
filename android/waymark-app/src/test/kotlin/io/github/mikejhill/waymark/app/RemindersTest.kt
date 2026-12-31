package io.github.mikejhill.waymark.app

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationManager
import android.app.RemoteInput
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.os.Looper
import android.view.View
import androidx.test.core.app.ApplicationProvider
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.notifications.PhoneNoticeBoard
import io.github.mikejhill.waymark.page.WaymarkPage
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowAlarmManager
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** What reminders do in the whole app, from what Android says to what the server hears. */
@RunWith(RobolectricTestRunner::class)
internal class RemindersTest {
    private val waymark = FakeWaymark()
    private val web = MockWebServer().apply { dispatcher = waymark }

    @get:Rule
    val running =
        object : ExternalResource() {
            override fun before() = web.start()

            override fun after() = web.close()
        }

    private val app = ApplicationProvider.getApplicationContext<TestApp>()
    private val manager = app.getSystemService(NotificationManager::class.java)
    private val alarms = shadowOf(app.getSystemService(AlarmManager::class.java))
    private val jobs = app.getSystemService(JobScheduler::class.java)

    @Test
    fun setsTheAlarmForWhatTheServerSaysIsToCome() {
        connect()
        waymark.coming = notice("a", "2026-12-17T15:00:00Z")
        startJob()
        assertEquals("2026-12-17T15:00:00Z", nextAlarm())
        assertEquals(0, manager.activeNotifications.size)
    }

    @Test
    fun showsWhatIsDueWhenTheAlarmGoesOff() {
        connect()
        waymark.waiting = notice("old", "2026-12-17T09:00:00Z")
        startJob()
        assertEquals(0, manager.activeNotifications.size)
        waymark.waiting = notice("a", "2026-12-17T14:00:00Z")
        receive(Intent(app, AlarmReceiver::class.java))
        assertEquals("Call mom", shown().extras.getString(Notification.EXTRA_TITLE))
    }

    @Test
    fun saysNothingWhileWaymarkIsOnTheScreen() {
        connect()
        startJob()
        app.container.watch.isOn = true
        waymark.waiting = notice("a", "2026-12-17T14:00:00Z")
        receive(Intent(app, AlarmReceiver::class.java))
        assertEquals(0, manager.activeNotifications.size)
    }

    @Test
    fun completesTheTask() {
        showOne()
        press("Complete")
        startJob()
        assertEquals("""{"action":"complete","completions":0}""", waymark.answers.single())
        assertEquals(0, manager.activeNotifications.size)
    }

    @Test
    fun comesBackInTenMinutes() {
        showOne()
        press("Snooze 10 Min")
        assertEquals("2026-12-17T14:10:00Z", nextAlarm())
        startJob()
        assertEquals("""{"action":"snooze","until":"2026-12-17T14:10:00Z"}""", waymark.answers.single())
    }

    @Test
    fun comesBackWhenTheWordsSay() {
        showOne()
        press("Snooze…", " tomorrow 9am ")
        startJob()
        assertEquals(
            """{"action":"snooze","phrase":"tomorrow 9am","at":"2026-12-17T14:00:00Z"}""",
            waymark.answers.single(),
        )
    }

    @Test
    fun makesNothingOfAnAnswerWithoutWords() {
        showOne()
        press("Snooze…", " ")
        press("Snooze…")
        assertEquals(1, manager.activeNotifications.size)
        startJob()
        assertEquals(emptyList(), waymark.answers)
    }

    @Test
    fun setsTheAlarmAgainAfterARestart() {
        connect()
        waymark.coming = notice("a", "2026-12-17T15:00:00Z")
        startJob()
        app.getSystemService(AlarmManager::class.java).cancel(AppLinks(app).ring())
        receive(Intent("com.example.ANYTHING", null, app, RestartReceiver::class.java))
        assertEquals(0, alarms.scheduledAlarms.size)
        receive(Intent(Intent.ACTION_BOOT_COMPLETED, null, app, RestartReceiver::class.java))
        assertEquals("2026-12-17T15:00:00Z", nextAlarm())
        assertTrue(jobs.allPendingJobs.any { !it.isPeriodic })
    }

    @Test
    fun tellsWhoeverLooksAtWaymarkWhenTheClockIsSetWithoutAConnection() {
        connect()
        waymark.coming = notice("a", "2026-12-17T15:00:00Z")
        startJob()
        app.container.watch.isOn = true
        web.close()
        app.now = Instant.parse("2026-12-17T15:30:00Z")
        receive(Intent(Intent.ACTION_TIME_CHANGED, null, app, RestartReceiver::class.java))
        assertEquals("Call mom", shown().extras.getString(Notification.EXTRA_TITLE))
    }

    @Test
    fun triesAgainWhenTheServerIsOutOfReach() {
        connect()
        web.close()
        val service = startJob()
        assertTrue(shadowOf(service).isRescheduleNeeded)
        assertTrue(service.onStopJob(ANY_ROUND))
    }

    @Test
    fun forgetsAllWhenItIsDisconnected() {
        showOne()
        waymark.coming = notice("b", "2026-12-17T15:00:00Z")
        startJob()
        app.container.disconnect()
        assertEquals(0, manager.activeNotifications.size)
        assertEquals(0, alarms.scheduledAlarms.size)
        assertEquals(0, jobs.allPendingJobs.size)
    }

    @Test
    fun hearsOfRemindersInWhatWasJustAdded() {
        connect()
        val activity =
            Robolectric
                .buildActivity(
                    QuickAddActivity::class.java,
                    AppLinks.quickAdd(app),
                ).setup()
                .get()
        val page =
            WaymarkPage(
                activity,
                checkNotNull(app.container.connections.read()).server,
                activity,
            )
        app.container.farewell.keep(page)
        page.host.hear(PageNews.Added)
        assertTrue(jobs.allPendingJobs.all { it.isPeriodic })
        page.host.hear(PageNews.Sent)
        assertFalse(jobs.allPendingJobs.all { it.isPeriodic })
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(shadowOf(page.view).wasDestroyCalled())
    }

    @Test
    fun theWidgetOpensTheSmallWindow() {
        val widgets = shadowOf(AppWidgetManager.getInstance(app))
        val id = widgets.createWidget(QuickAddWidget::class.java, R.layout.widget)
        widgets.getViewFor(id).findViewById<android.view.View>(R.id.widget).performClick()
        assertEquals(
            QuickAddActivity::class.java.name,
            shadowOf(app).nextStartedActivity.component?.className,
        )
    }

    // Later versions hand it to a part of Android that is not here; the emulator has it.
    @Test
    @Config(sdk = [33])
    fun theTileOpensTheSmallWindow() {
        Robolectric.setupService(QuickAddTile::class.java).onClick()
        assertEquals(
            QuickAddActivity::class.java.name,
            shadowOf(app).nextStartedActivity.component?.className,
        )
    }

    private fun connect() {
        ShadowAlarmManager.setCanScheduleExactAlarms(true)
        app.connectTo("http://localhost:${web.port}")
    }

    /** Have one reminder on the screen. */
    private fun showOne() {
        connect()
        startJob()
        waymark.waiting = notice("a", "2026-12-17T14:00:00Z")
        startJob()
        waymark.waiting = ""
    }

    /** Android sees fit to have a round with the server. */
    private fun startJob(): RoundService =
        Robolectric.setupService(RoundService::class.java).also {
            it.onStartJob(
                org.robolectric.shadow.api.Shadow
                    .newInstanceOf(JobParameters::class.java),
            )
        }

    private fun shown(): Notification = manager.activeNotifications.single().notification

    private fun nextAlarm(): String? =
        alarms.scheduledAlarms
            .singleOrNull()
            ?.triggerAtMs
            ?.let(Instant::ofEpochMilli)
            ?.toString()

    private fun press(
        label: String,
        words: String? = null,
    ) {
        val action = shown().actions.single { it.title == label }
        val intent = Intent(shadowOf(action.actionIntent).savedIntent)
        if (words != null) {
            val said = Bundle().apply { putCharSequence(PhoneNoticeBoard.WORDS, words) }
            RemoteInput.addResultsToIntent(action.remoteInputs, intent, said)
        }
        receive(intent)
    }

    private fun receive(intent: Intent) {
        app.sendBroadcast(intent)
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun notice(
        id: String,
        at: String,
    ) =
        """{"id":"$id","at":"$at","title":"Call mom","body":"Reminder","taskId":"t","completions":0,"snoozable":true}"""

    /** Waymark, as far as a phone's reminders go. */
    private class FakeWaymark : Dispatcher() {
        @Volatile
        var waiting = ""

        @Volatile
        var coming = ""
        val answers = mutableListOf<String>()

        override fun dispatch(request: RecordedRequest): MockResponse {
            if (request.method == "POST") {
                answers += request.body?.utf8().orEmpty()
            }
            return MockResponse
                .Builder()
                .addHeader("content-type", "application/json")
                .body("""{"waiting":[$waiting],"coming":[$coming]}""")
                .build()
        }
    }

    private companion object {
        val ANY_ROUND: JobParameters get() = Shadow.newInstanceOf(JobParameters::class.java)
    }
}
