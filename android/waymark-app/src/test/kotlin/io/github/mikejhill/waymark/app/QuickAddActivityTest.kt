package io.github.mikejhill.waymark.app

import android.app.Activity
import android.app.job.JobScheduler
import android.content.Intent
import android.net.Uri
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebView
import android.widget.ProgressBar
import androidx.core.net.toUri
import androidx.core.view.children
import androidx.test.core.app.ApplicationProvider
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.core.Shared
import io.github.mikejhill.waymark.page.PageProblem
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.shadows.ShadowToast
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
internal class QuickAddActivityTest {
    private val app = ApplicationProvider.getApplicationContext<TestApp>()
    private val jobs = app.getSystemService(JobScheduler::class.java)

    @Before
    fun connect() {
        app.connectTo(TestApp.HOME)
    }

    @Test
    fun opensQuickAddAloneWithWhatIsShared() {
        assertEquals("${TestApp.HOME}/?quick-add=alone", addressIn(open().get()))
        assertEquals(
            "${TestApp.HOME}/?quick-add=alone&shared-title=Milk&shared-text=Two",
            addressIn(open(share("Milk", "Two")).get()),
        )
    }

    @Test
    fun waitsForThePageAndThenForWhatIsTyped() {
        val activity = open().get()
        assertEquals(View.VISIBLE, progressIn(activity).visibility)
        activity.hear(PageNews.Ready)
        assertEquals(View.GONE, progressIn(activity).visibility)
        pass(Duration.ofMinutes(1))
        assertFalse(activity.isFinishing)
    }

    @Test
    fun saysThatATaskWasAdded() {
        open().get().hear(PageNews.Added)
        assertEquals("Task added", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun goesAwayAtOnceButSendsWhatWasAdded() {
        val screen = open()
        val page = pageIn(screen.get())
        val host = screen.get()
        host.hear(PageNews.Ready)
        host.hear(PageNews.Closed)
        assertTrue(host.isFinishing)
        screen.pause().stop().destroy()
        pass(Duration.ofSeconds(14))
        assertFalse(shadowOf(page).wasDestroyCalled())
        pass(Duration.ofSeconds(1))
        assertTrue(shadowOf(page).wasDestroyCalled())
    }

    @Test
    fun opensThePageWhenTheSmallWindowDoesNotComeAbout() {
        val activity = open(share("Milk", "Two")).get()
        pass(Duration.ofSeconds(9))
        assertFalse(activity.isFinishing)
        pass(Duration.ofSeconds(1))
        assertTrue(activity.isFinishing)
        assertOpensPageToAdd(activity, Shared("Milk", "Two"))
    }

    @Test
    fun opensThePageWhenThereIsAProblem() {
        val broken = open(share("Milk", null)).get()
        broken.failed(PageProblem.Offline)
        assertOpensPageToAdd(broken, Shared("Milk", null))
        val dead = open(share("Milk", null)).get()
        dead.died()
        assertOpensPageToAdd(dead, Shared("Milk", null))
    }

    @Test
    fun opensThePageBeforeWaymarkWasFound() {
        app.connectToHomeAssistant()
        val activity = open(share("Milk", null)).get()
        assertOpensPageToAdd(activity, Shared("Milk", null))
    }

    @Test
    fun takesWhatIsSharedNextInPlaceOfTheOneBefore() {
        val screen = open(share("Milk", null))
        val before = pageIn(screen.get())
        screen.newIntent(Intent(app, QuickAddActivity::class.java))
        assertFalse(shadowOf(before).wasDestroyCalled())
        pass(Duration.ofSeconds(8))
        screen.newIntent(share("Bread", null))
        assertTrue(shadowOf(before).wasDestroyCalled())
        assertEquals("${TestApp.HOME}/?quick-add=alone&shared-title=Bread", addressIn(screen.get()))
        // It has as long as the first had.
        pass(Duration.ofSeconds(8))
        assertFalse(screen.get().isFinishing)
    }

    @Test
    fun leavesLinksToOthersAndHasNothingToChooseFilesFor() {
        val activity = open().get()
        activity.leave("https://example.org/".toUri())
        assertEquals("https://example.org/".toUri(), shadowOf(activity).nextStartedActivity.data)
        assertFalse(activity.chooseFiles(AnyFile(), ValueCallback<Array<Uri>> {}))
        activity.moved("${TestApp.HOME}/")
        activity.opened("${TestApp.HOME}/")
        listOf(PageNews.Settings, PageNews.Sent, PageNews.Painted(0)).forEach(activity::hear)
        assertNull(shadowOf(activity).nextStartedActivity)
        assertTrue(jobs.allPendingJobs.all { it.isPeriodic })
    }

    private fun assertOpensPageToAdd(
        activity: Activity,
        shared: Shared,
    ) {
        val next = shadowOf(activity).nextStartedActivity
        assertEquals(MainActivity::class.java.name, next.component?.className)
        assertEquals(shared, AppLinks.toAddOf(next))
        assertTrue(activity.isFinishing)
    }

    private fun open(intent: Intent = AppLinks.quickAdd(app)): ActivityController<QuickAddActivity> =
        Robolectric.buildActivity(QuickAddActivity::class.java, intent).setup()

    private fun share(
        title: String?,
        text: String?,
    ): Intent =
        Intent(app, QuickAddActivity::class.java)
            .setAction(Intent.ACTION_SEND)
            .putExtra(Intent.EXTRA_SUBJECT, title)
            .putExtra(Intent.EXTRA_TEXT, text)

    private fun pass(time: Duration) {
        shadowOf(Looper.getMainLooper()).idleFor(time)
    }

    private fun frameOf(activity: Activity) =
        activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup

    private fun pageIn(activity: Activity) = frameOf(activity).children.filterIsInstance<WebView>().single()

    private fun progressIn(activity: Activity) =
        frameOf(activity).children.filterIsInstance<ProgressBar>().single()

    private fun addressIn(activity: Activity): String? = shadowOf(pageIn(activity)).lastLoadedUrl
}
