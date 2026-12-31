package io.github.mikejhill.waymark.notifications

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import java.time.Duration

/** Has the phone start rounds with the server, whenever there is a connection. */
public class RoundSchedule(
    context: Context,
    private val service: ComponentName,
) {
    private val jobs = context.getSystemService(JobScheduler::class.java)

    /** Every quarter of an hour, which is as often as Android lets an app. Goes on after a restart. */
    public fun everyQuarter() {
        if (jobs.getPendingJob(REGULAR) == null) {
            jobs.schedule(job(REGULAR).setPeriodic(QUARTER.toMillis()).setPersisted(true).build())
        }
    }

    /** As soon as there is a connection, and again until it went well. */
    public fun soon() {
        jobs.schedule(
            job(SOON)
                .setBackoffCriteria(FIRST_WAIT.toMillis(), JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .setPersisted(true)
                .build(),
        )
    }

    /** No more of them. */
    public fun stop() {
        jobs.cancelAll()
    }

    private fun job(id: Int): JobInfo.Builder =
        JobInfo.Builder(id, service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)

    private companion object {
        const val REGULAR = 1
        const val SOON = 2
        val QUARTER: Duration = Duration.ofMinutes(15)
        val FIRST_WAIT: Duration = Duration.ofSeconds(30)
    }
}
