package io.github.mikejhill.waymark.notifications

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import io.github.mikejhill.waymark.core.AlarmClock
import java.time.Instant

/** Sets the phone's alarm, which goes off on time even while the phone sleeps. */
public class PhoneAlarmClock(
    context: Context,
    private val ring: PendingIntent,
) : AlarmClock {
    private val alarms = context.getSystemService(AlarmManager::class.java)

    override fun set(at: Instant?) {
        val millis = at?.toEpochMilli()
        when {
            millis == null -> alarms.cancel(ring)

            isExact() -> alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, ring)

            // Someone took the permission away: a few minutes late is better than never.
            else -> alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, ring)
        }
    }

    private fun isExact(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
}
