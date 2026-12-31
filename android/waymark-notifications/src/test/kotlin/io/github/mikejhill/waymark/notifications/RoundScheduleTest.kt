package io.github.mikejhill.waymark.notifications

import android.app.Application
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import androidx.test.core.app.ApplicationProvider
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
internal class RoundScheduleTest {
    private val context =
        ApplicationProvider.getApplicationContext<Application>().also {
            // What the app has in its manifest.
            shadowOf(it).grantPermissions(android.Manifest.permission.RECEIVE_BOOT_COMPLETED)
        }
    private val jobs = context.getSystemService(JobScheduler::class.java)
    private val service = ComponentName(context, "Rounds")
    private val schedule = RoundSchedule(context, service)

    @Test
    fun comesEveryQuarterOfAnHourOnceThereIsAConnection() {
        schedule.everyQuarter()
        val job = jobs.allPendingJobs.single()
        assertEquals(service, job.service)
        assertTrue(job.isPeriodic)
        assertEquals(Duration.ofMinutes(15).toMillis(), job.intervalMillis)
        assertTrue(job.isPersisted)
        assertNotNull(job.requiredNetwork)
    }

    @Test
    fun doesNotBeginTheQuarterAnew() {
        schedule.everyQuarter()
        val first = jobs.allPendingJobs.single()
        schedule.everyQuarter()
        assertSame(first, jobs.allPendingJobs.single())
    }

    @Test
    fun comesSoonAndAgainUntilItWentWell() {
        schedule.everyQuarter()
        schedule.soon()
        schedule.soon()
        val job = jobs.allPendingJobs.single { !it.isPeriodic }
        assertEquals(JobInfo.BACKOFF_POLICY_EXPONENTIAL, job.backoffPolicy)
        assertNotNull(job.requiredNetwork)
        assertTrue(job.isPersisted)
        assertFalse(jobs.allPendingJobs.none { it.isPeriodic })
    }

    @Test
    fun stops() {
        schedule.everyQuarter()
        schedule.soon()
        schedule.stop()
        assertEquals(emptyList(), jobs.allPendingJobs)
    }
}
