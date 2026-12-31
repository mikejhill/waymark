package io.github.mikejhill.waymark.app

import android.app.job.JobParameters
import android.app.job.JobService
import io.github.mikejhill.waymark.core.ReminderDesk

/** Does a round with the server when Android says there is a connection for it. */
internal class RoundService : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        container.reminders.sync { outcome -> jobFinished(params, outcome == ReminderDesk.Outcome.AGAIN) }
        return true
    }

    // The round goes on by itself; whether it went well is not known, so there is to be another.
    override fun onStopJob(params: JobParameters): Boolean = true
}
