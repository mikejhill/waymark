package io.github.mikejhill.waymark.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.widget.Button
import android.widget.EditText
import androidx.core.graphics.get
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TestWatcher
import org.junit.runner.Description
import org.junit.runner.RunWith
import java.io.File
import java.time.Duration
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.regex.Pattern
import kotlin.test.assertTrue

/** What people do with the app on a phone, with a real server at the other end. */
@RunWith(AndroidJUnit4::class)
internal class PhoneTest {
    private val told = InstrumentationRegistry.getArguments()
    private val server = Server(told)
    private val phone =
        Phone(
            InstrumentationRegistry.getInstrumentation(),
            told.getString("additionalTestOutputDir")?.let(::File),
        )

    /** Keeps a picture of what went wrong, and leaves the phone as it was. */
    @get:Rule
    val end =
        object : TestWatcher() {
            override fun failed(
                e: Throwable,
                description: Description,
            ) = phone.keepFailure(description.methodName)

            override fun finished(description: Description) {
                phone.run("cmd uimode night no")
                phone.run("cmd statusbar collapse")
                phone.goHome()
            }
        }

    /** Connect and sign in, as whichever test is first has to. */
    @Before
    fun connect() {
        phone.prepare()
        phone.goHome()
        openApp()
        if (phone.context.container.connections
                .read() == null
        ) {
            phone.find(By.text("Connect to Your Server"))
            phone.find(By.clazz(EditText::class.java)).text = server.address
            phone.keepPicture("setup")
            phone.press(By.text("Connect"))
        }
        // By what is there, not by whether it is connected: a test that failed in between is not to take
        // the others with it.
        phone.until("Waymark's page, or the way in") { isPageThere() || phone.shows(SIGN_IN, Duration.ZERO) }
        if (!isPageThere()) {
            phone.type(server.name, server.password)
            phone.press(By.text("Sign In"))
            phone.until("Waymark's page", isSo = ::isPageThere)
        }
    }

    @Test
    fun staysSignedInWhenClosed() {
        phone.goHome()
        phone.closeApp()
        phone.until("the page gone") { !isPageThere() }
        openApp()
        phone.until("Waymark's page, with nobody signing in", isSo = ::isPageThere)
    }

    @Test
    fun showsWaymarkInLightAndDark() {
        phone.keepPicture("app-light")
        phone.until("a light page with words on it") { luminanceUnderTheClock() > MIDDLE && hasWords() }
        phone.run("cmd uimode night yes")
        phone.until("a dark page with words on it, clock and all") {
            luminanceUnderTheClock() < MIDDLE && hasWords()
        }
        phone.keepPicture("app-dark")
    }

    @Test
    fun addsWhatIsSharedWithoutLeavingTheScreen() {
        phone.goHome()
        phone.open(share("Buy oat milk"))
        phone.find(LINE)
        phone.until("the keyboard") { phone.hasKeyboard() }
        phone.keepPicture("quick-add")
        phone.press(By.text("Add Task"))
        phone.until("the task on the server") { server.has("Buy oat milk", "open") }
        phone.until("the small window gone") { !phone.shows(LINE, Duration.ZERO) }
    }

    @Test
    fun remindsOnTimeAndCompletesTheTask() {
        remind("Water the plants")
        phone.keepPicture("notification")
        phone.press(By.desc("Complete"))
        phone.until("the task completed on the server") { server.has("Water the plants", "completed") }
        phone.until("the notification gone") { !phone.shows(By.text("Water the plants"), Duration.ZERO) }
    }

    @Test
    fun comesBackAfterASnooze() {
        remind("Call the dentist")
        phone.press(By.desc("Snooze…"))
        phone.find(By.clazz(EditText::class.java)).text = "1m"
        phone.press(By.desc("Send"))
        val back = LocalDateTime.now().plusMinutes(1)
        phone.until("the notification gone") { !phone.shows(By.text("Call the dentist"), Duration.ZERO) }
        assertComesAt(back, "Call the dentist")
        phone.press(By.desc("Complete"))
        phone.until("the task completed on the server") { server.has("Call the dentist", "completed") }
    }

    @Test
    fun addsFromTheHomeScreen() {
        val widget = ComponentName(phone.context, QuickAddWidget::class.java)
        AppWidgetManager.getInstance(phone.context).requestPinAppWidget(widget, null, null)
        phone.press(By.text(Pattern.compile("add to home screen", Pattern.CASE_INSENSITIVE)))
        phone.goHome()
        phone.find(By.text("Add Task"))
        phone.keepPicture("widget")
        phone.press(By.text("Add Task"))
        add("Sweep the porch")
    }

    @Test
    fun addsFromTheQuickSettings() {
        val tile = ComponentName(phone.context, QuickAddTile::class.java).flattenToString()
        phone.goHome()
        phone.run("cmd statusbar add-tile $tile")
        phone.openQuickSettings()
        phone.press(By.descContains("Add Task"))
        add("Oil the hinges")
    }

    /** Add a task in the small window that is about to open. */
    private fun add(title: String) {
        phone.find(LINE).text = title
        phone.until("the keyboard") { phone.hasKeyboard() }
        phone.press(By.text("Add Task").clazz(Button::class.java))
        phone.until("the task on the server") { server.has(title, "open") }
        phone.until("the small window gone") { !phone.shows(LINE, Duration.ZERO) }
    }

    /** Have a reminder come within the next minute or so, and open it. */
    private fun remind(title: String) {
        val now = LocalDateTime.now()
        val at = now.plusSeconds(ENOUGH).truncatedTo(ChronoUnit.MINUTES).plusMinutes(1)
        val day = if (at.toLocalDate() == now.toLocalDate()) "today" else "tomorrow"
        server.add("$title $day at ${at.format(DateTimeFormatter.ofPattern("HH:mm"))} !0m")
        // Opening the app has the phone hear of it.
        openApp()
        phone.goHome()
        phone.openNotifications()
        assertComesAt(at, title)
        if (!phone.shows(By.desc("Complete"), Duration.ofSeconds(1))) {
            phone.press(By.desc("Expand"))
        }
    }

    /**
     * Whether the signed-in page says that it is there. Looking for something on it would not do: when
     * the screen was closed and is opened again in the same process, Android's WebView (133 at least) often
     * keeps the page from whoever reads the screen. See "Known Limits" in android/README.md.
     */
    private fun isPageThere(): Boolean = phone.context.container.watch.isOn

    private fun openApp() {
        phone.open(Intent(phone.context, MainActivity::class.java))
    }

    private fun share(text: String): Intent =
        Intent(Intent.ACTION_SEND)
            .setClass(phone.context, QuickAddActivity::class.java)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, text)

    /** A reminder comes when it should, neither before nor much after. */
    private fun assertComesAt(
        at: LocalDateTime,
        title: String,
    ) {
        val until = { moment: LocalDateTime ->
            maxOf(Duration.between(LocalDateTime.now(), moment), Duration.ZERO)
        }
        assertTrue(!phone.shows(By.text(title), until(at.minusSeconds(EARLY))), "The reminder came early")
        assertTrue(phone.shows(By.text(title), until(at.plusSeconds(LATE))), "The reminder is late")
    }

    /** Whether the upper half of the page, below the clock, has both light and dark on it. */
    private fun hasWords(): Boolean {
        val picture = phone.picture()
        val seen =
            (picture.height / 16 until picture.height / 2 step 2).flatMap { y ->
                (0 until picture.width / 2 step 2).map { x -> Color.luminance(picture[x, y]) }
            }
        return seen.max() - seen.min() > MIDDLE
    }

    private fun luminanceUnderTheClock(): Float = phone.picture().let { Color.luminance(it[it.width / 2, 2]) }

    private companion object {
        val SIGN_IN: BySelector = By.text("Sign In to Waymark")
        val LINE: BySelector = By.clazz(EditText::class.java).pkg("io.github.mikejhill.waymark")
        const val MIDDLE = 0.5f

        /** Seconds the phone may need to hear of a reminder. */
        const val ENOUGH = 15L
        const val EARLY = 2L
        const val LATE = 10L
    }
}
