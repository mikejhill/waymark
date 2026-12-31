package io.github.mikejhill.waymark.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.widget.EditText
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
import java.time.LocalTime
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
            ) = phone.keepPicture("failed-${description.methodName}")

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
            phone.find(By.text("Sign In to Waymark"))
            phone.type(server.name, server.password)
            phone.press(By.text("Sign In"))
        }
        phone.find(Phone.WAYMARK)
    }

    @Test
    fun showsWaymarkInLightAndDark() {
        phone.keepPicture("app-light")
        assertTrue(luminanceUnderTheClock() > MIDDLE)
        phone.run("cmd uimode night yes")
        phone.until("a dark page, clock and all") { luminanceUnderTheClock() < MIDDLE }
        phone.find(Phone.WAYMARK)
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
        phone.until("the notification gone") { !phone.shows(By.text("Call the dentist"), Duration.ZERO) }
        assertTrue(phone.shows(By.text("Call the dentist"), Duration.ofSeconds(75)))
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
        phone.find(LINE)
    }

    @Test
    fun addsFromTheQuickSettings() {
        val tile = ComponentName(phone.context, QuickAddTile::class.java).flattenToString()
        phone.goHome()
        phone.run("cmd statusbar add-tile $tile")
        phone.run("cmd statusbar click-tile $tile")
        phone.find(LINE)
    }

    /** Have a reminder come within the next minute or so, and open it. */
    private fun remind(title: String) {
        val now = LocalTime.now()
        val at = now.plusSeconds(ENOUGH).truncatedTo(ChronoUnit.MINUTES).plusMinutes(1)
        server.add("$title today at ${at.format(DateTimeFormatter.ofPattern("HH:mm"))} !0m")
        // Opening the app has the phone hear of it.
        openApp()
        phone.goHome()
        phone.openNotifications()
        val wait = Duration.between(now, at)
        assertTrue(!phone.shows(By.text(title), wait.minusSeconds(EARLY)), "The reminder came early")
        assertTrue(phone.shows(By.text(title), Duration.ofSeconds(EARLY + LATE)), "The reminder is late")
        if (!phone.shows(By.desc("Complete"), Duration.ofSeconds(1))) {
            phone.press(By.desc("Expand"))
        }
    }

    private fun openApp() {
        phone.open(Intent(phone.context, MainActivity::class.java))
    }

    private fun share(text: String): Intent =
        Intent(Intent.ACTION_SEND)
            .setClass(phone.context, QuickAddActivity::class.java)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, text)

    private fun luminanceUnderTheClock(): Float =
        phone.picture().let { Color.luminance(it.getPixel(it.width / 2, 2)) }

    private companion object {
        val LINE: BySelector = By.clazz(EditText::class.java).pkg("io.github.mikejhill.waymark")
        const val MIDDLE = 0.5f

        /** Seconds the phone may need to hear of a reminder. */
        const val ENOUGH = 15L
        const val EARLY = 2L
        const val LATE = 10L
    }
}
