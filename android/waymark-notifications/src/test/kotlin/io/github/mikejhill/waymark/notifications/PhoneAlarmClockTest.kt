package io.github.mikejhill.waymark.notifications

import android.app.AlarmManager
import android.app.Application
import android.app.PendingIntent
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlarmManager
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNull

@RunWith(RobolectricTestRunner::class)
internal class PhoneAlarmClockTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()
    private val alarms = shadowOf(context.getSystemService(AlarmManager::class.java))
    private val ring =
        PendingIntent.getBroadcast(
            context,
            0,
            Intent("ring").setPackage(context.packageName),
            PendingIntent.FLAG_IMMUTABLE,
        )
    private val clock = PhoneAlarmClock(context, ring)
    private val nine = Instant.parse("2026-12-17T14:00:00Z")

    @Test
    fun wakesThePhoneOnTheMinute() {
        ShadowAlarmManager.setCanScheduleExactAlarms(true)
        clock.set(nine)
        val alarm = alarms.scheduledAlarms.single()
        assertEquals(nine.toEpochMilli(), alarm.triggerAtMs)
        assertEquals(AlarmManager.RTC_WAKEUP, alarm.getType())
        assertEquals(true, alarm.isAllowWhileIdle)
        assertEquals(EXACT, alarm.windowLengthMs)
        alarms.fireAlarm(alarm)
        assertEquals("ring", shadowOf(context).broadcastIntents.single().action)
    }

    @Test
    @Config(sdk = [29])
    fun needsNoLeaveForThatOnOlderPhones() {
        clock.set(nine)
        assertEquals(EXACT, alarms.scheduledAlarms.single().windowLengthMs)
    }

    @Test
    fun comesCloseWithoutThePermission() {
        ShadowAlarmManager.setCanScheduleExactAlarms(false)
        clock.set(nine)
        val alarm = alarms.scheduledAlarms.single()
        assertEquals(nine.toEpochMilli(), alarm.triggerAtMs)
        assertEquals(true, alarm.isAllowWhileIdle)
    }

    @Test
    fun hasOneAlarmAtATimeOrNone() {
        clock.set(nine)
        clock.set(nine.plusSeconds(60))
        assertEquals(nine.plusSeconds(60).toEpochMilli(), alarms.scheduledAlarms.single().triggerAtMs)
        clock.set(null)
        assertNull(alarms.peekNextScheduledAlarm())
    }

    private companion object {
        /** No window at all. */
        const val EXACT = 0L
    }
}
