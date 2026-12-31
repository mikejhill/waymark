package io.github.mikejhill.waymark.app

import android.app.Activity
import android.app.job.JobScheduler
import android.content.ClipData
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebView
import android.widget.Button
import android.widget.TextView
import androidx.core.net.toUri
import androidx.core.view.children
import androidx.test.core.app.ApplicationProvider
import io.github.mikejhill.waymark.core.PageNews
import io.github.mikejhill.waymark.core.Shared
import io.github.mikejhill.waymark.page.PageProblem
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.shadows.ShadowToast
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
internal class MainActivityTest {
    private val app = ApplicationProvider.getApplicationContext<TestApp>()

    @Test
    fun asksForTheServerFirst() {
        val activity = open().get()
        assertEquals(SetupActivity::class.java.name, nextScreen(activity)?.component?.className)
        assertTrue(activity.isFinishing)
    }

    @Test
    fun opensWaymark() {
        app.connectTo(TestApp.HOME)
        assertEquals("${TestApp.HOME}/", addressIn(open().get()))
    }

    @Test
    fun opensOnTheTaskOfANotification() {
        app.connectTo(TestApp.HOME)
        assertEquals("${TestApp.HOME}/?task=t1", addressIn(open(AppLinks.page(app, "t1")).get()))
    }

    @Test
    fun opensQuickAddWithWhatWasShared() {
        app.connectTo(TestApp.HOME)
        val activity = open(AppLinks.pageToAdd(app, Shared("Milk", "Two"))).get()
        assertEquals("${TestApp.HOME}/?quick-add=&shared-title=Milk&shared-text=Two", addressIn(activity))
    }

    @Test
    fun staysAsItWasWhenOpenedFromTheHomeScreen() {
        app.connectTo(TestApp.HOME)
        val screen = open()
        shadowOf(pageIn(screen.get())).pushEntryToHistory("${TestApp.HOME}/#/inbox")
        screen.newIntent(Intent(Intent.ACTION_MAIN))
        assertEquals("${TestApp.HOME}/", addressIn(screen.get()))
        screen.newIntent(AppLinks.page(app, "t1"))
        assertEquals("${TestApp.HOME}/?task=t1", addressIn(screen.get()))
    }

    @Test
    fun goesBackThroughThePagesAndThenOut() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        val page = shadowOf(pageIn(activity))
        page.pushEntryToHistory("${TestApp.HOME}/")
        page.pushEntryToHistory("${TestApp.HOME}/#/inbox")
        activity.moved("${TestApp.HOME}/#/inbox")
        activity.onBackPressedDispatcher.onBackPressed()
        assertEquals("${TestApp.HOME}/", pageIn(activity).url)
        activity.moved("${TestApp.HOME}/")
        // Android's own way back is next, which leaves the page alone.
        activity.onBackPressedDispatcher.onBackPressed()
        assertEquals("${TestApp.HOME}/", pageIn(activity).url)
    }

    @Test
    fun saysWhyThereIsNoPageUntilThereIsOne() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        val titles =
            mapOf(
                PageProblem.Offline to "Can't Reach Waymark",
                PageProblem.Untrusted to "Certificate Not Trusted",
                PageProblem.Refused to "Waymark Isn't There",
                PageProblem.Trouble(502) to "The Server Has a Problem",
            )
        titles.forEach { (problem, title) ->
            activity.failed(problem)
            assertEquals(title, activity.text(R.id.problem_title))
            assertTrue(TestApp.HOME in activity.text(R.id.problem_text))
            assertEquals(View.INVISIBLE, pageIn(activity).visibility)
        }
        assertTrue("502" in activity.text(R.id.problem_text))
        activity.opened("${TestApp.HOME}/")
        assertEquals(View.VISIBLE, pageIn(activity).visibility)
        assertFalse(activity.findViewById<View>(R.id.problem_title).isShown)
    }

    @Test
    fun triesAgainOnce() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        pageIn(activity).loadUrl("about:blank")
        activity.failed(PageProblem.Offline)
        val retry = activity.findViewById<Button>(R.id.retry)
        retry.performClick()
        assertEquals("${TestApp.HOME}/", addressIn(activity))
        assertFalse(retry.isEnabled)
        activity.failed(PageProblem.Offline)
        assertTrue(retry.isEnabled)
    }

    @Test
    fun letsTheAddressBeChangedWhenThereIsNoPage() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        activity.failed(PageProblem.Offline)
        activity.findViewById<Button>(R.id.change).performClick()
        val next = nextScreen(activity)
        assertEquals(SetupActivity::class.java.name, next?.component?.className)
        assertEquals(true, next?.getBooleanExtra(SetupActivity.CHANGE, false))
    }

    @Test
    fun findsWaymarkInHomeAssistantAndKeepsTheWay() {
        app.connectToHomeAssistant()
        val activity = open(AppLinks.page(app, "t1")).get()
        assertEquals(TestApp.START, addressIn(activity))
        activity.moved(TestApp.INGRESS)
        activity.opened(TestApp.INGRESS)
        assertEquals("${TestApp.INGRESS}?task=t1", addressIn(activity))
        assertEquals(
            TestApp.INGRESS,
            app.container.connections
                .read()
                ?.opening,
        )
    }

    @Test
    fun beginsAgainWhenHomeAssistantMovedWaymark() {
        app.connectToHomeAssistant()
        val activity = open().get()
        activity.moved(TestApp.INGRESS)
        activity.opened(TestApp.INGRESS)
        activity.failed(PageProblem.Refused)
        assertEquals(TestApp.START, addressIn(activity))
        activity.failed(PageProblem.Refused)
        assertEquals("Waymark Isn't There", activity.text(R.id.problem_title))
    }

    @Test
    fun takesTheSignInOfHomeAssistant() {
        app.connectToHomeAssistant()
        val activity = open().get()
        activity.moved(TestApp.INGRESS)
        activity.opened(TestApp.INGRESS)
        val page = shadowOf(pageIn(activity))
        assertEquals("localStorage.getItem('hassTokens')", page.lastEvaluatedJavascript)
        page.lastEvaluatedJavascriptCallback.onReceiveValue("null")
    }

    @Test
    fun hasThePagesColorAroundIt() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        activity.hear(PageNews.Painted(0x101820))
        val frame = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
        assertEquals(Color.rgb(0x10, 0x18, 0x20), (frame.background as ColorDrawable).color)
        activity.failed(PageProblem.Offline)
        assertEquals(activity.getColor(R.color.paper), (frame.background as ColorDrawable).color)
    }

    @Test
    fun opensItsSettingsFromThePage() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        listOf(PageNews.Added, PageNews.Closed, PageNews.Sent, PageNews.Ready).forEach(activity::hear)
        assertNull(nextScreen(activity))
        activity.hear(PageNews.Settings)
        assertEquals(SetupActivity::class.java.name, nextScreen(activity)?.component?.className)
    }

    @Test
    fun leavesOtherSitesToTheBrowser() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        activity.leave("https://example.org/".toUri())
        assertEquals("https://example.org/".toUri(), nextScreen(activity)?.data)
    }

    @Test
    fun doesNotLetAPageReachIntoThePhone() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        activity.leave("intent://scan/#Intent;scheme=zxing;end".toUri())
        assertNull(nextScreen(activity))
        assertEquals("No app on this phone opens that link", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun saysSoWhenNothingOpensALink() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        shadowOf(app).checkActivities(true)
        activity.leave("tel:5550100".toUri())
        assertEquals("No app on this phone opens that link", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun handsThePageTheFilesThatWereChosen() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        val chosen = mutableListOf<Array<Uri>?>()
        val take = ValueCallback<Array<Uri>> { chosen += it }
        assertTrue(activity.chooseFiles(AnyFile(), take))
        val file = "content://files/1".toUri()
        val request = shadowOf(activity).nextStartedActivityForResult
        shadowOf(activity).receiveResult(request.intent, Activity.RESULT_OK, Intent().setData(file))
        assertContentEquals(arrayOf(file), chosen.single())
    }

    @Test
    fun handsThePageSeveralFilesOrNone() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        val chosen = mutableListOf<Array<Uri>?>()
        val take = ValueCallback<Array<Uri>> { chosen += it }
        val files = arrayOf("content://files/1".toUri(), "content://files/2".toUri())
        val clip = ClipData.newRawUri(null, files.first()).apply { addItem(ClipData.Item(files.last())) }
        activity.chooseFiles(AnyFile(), take)
        val asked = shadowOf(activity).nextStartedActivityForResult.intent
        shadowOf(activity).receiveResult(asked, Activity.RESULT_OK, Intent().apply { clipData = clip })
        activity.chooseFiles(AnyFile(), take)
        shadowOf(activity).receiveResult(asked, Activity.RESULT_CANCELED, null)
        assertContentEquals(files, chosen.first())
        assertNull(chosen.last())
    }

    @Test
    fun answersThePageOnceAboutFiles() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        val chosen = mutableListOf<Array<Uri>?>()
        val take = ValueCallback<Array<Uri>> { chosen += it }
        activity.chooseFiles(AnyFile(), take)
        activity.chooseFiles(AnyFile(), take)
        assertEquals(listOf<Array<Uri>?>(null), chosen)
    }

    @Test
    fun knowsWhetherSomeoneLooksAtIt() {
        app.connectTo(TestApp.HOME)
        val jobs = app.getSystemService(JobScheduler::class.java)
        val screen = open()
        // Until the page is there and someone is signed in, nothing on it would remind.
        assertFalse(app.container.watch.isOn)
        screen.get().hear(PageNews.Ready)
        assertTrue(app.container.watch.isOn)
        assertTrue(jobs.allPendingJobs.none { !it.isPeriodic })
        screen.pause().stop()
        assertFalse(app.container.watch.isOn)
        assertTrue(jobs.allPendingJobs.any { !it.isPeriodic })
        screen.get().hear(PageNews.Ready)
        assertFalse(app.container.watch.isOn)
        screen.start()
        assertTrue(app.container.watch.isOn)
    }

    @Test
    fun remindsItselfWhileThePageCannot() {
        app.connectTo(TestApp.HOME)
        val activity = open().get()
        activity.hear(PageNews.Ready)
        activity.hear(PageNews.Away)
        assertFalse(app.container.watch.isOn)
        activity.hear(PageNews.Ready)
        activity.failed(PageProblem.Offline)
        assertFalse(app.container.watch.isOn)
    }

    @Test
    fun comesBackWhereItWas() {
        app.connectTo(TestApp.HOME)
        val screen = open()
        shadowOf(pageIn(screen.get())).pushEntryToHistory("${TestApp.HOME}/#/inbox")
        screen.recreate()
        assertEquals("${TestApp.HOME}/#/inbox", pageIn(screen.get()).url)
    }

    @Test
    fun outlivesWhatDrawsThePage() {
        app.connectTo(TestApp.HOME)
        val screen = open()
        val before = pageIn(screen.get())
        screen.get().died()
        shadowOf(android.os.Looper.getMainLooper()).idle()
        assertTrue(shadowOf(before).wasDestroyCalled())
    }

    private fun open(
        intent: Intent = Intent(app, MainActivity::class.java),
    ): ActivityController<MainActivity> = Robolectric.buildActivity(MainActivity::class.java, intent).setup()

    private fun nextScreen(activity: Activity): Intent? = shadowOf(activity).nextStartedActivity

    private fun pageIn(activity: Activity): WebView {
        val frame = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
        return frame.children.filterIsInstance<WebView>().single()
    }

    private fun addressIn(activity: Activity): String? = shadowOf(pageIn(activity)).lastLoadedUrl

    private fun Activity.text(view: Int): String = findViewById<TextView>(view).text.toString()
}
