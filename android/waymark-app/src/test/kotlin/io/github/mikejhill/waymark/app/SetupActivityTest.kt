package io.github.mikejhill.waymark.app

import android.app.AlertDialog
import android.app.NotificationManager
import android.content.DialogInterface
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Looper
import android.provider.Settings
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.test.core.app.ApplicationProvider
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
internal class SetupActivityTest {
    private val web = MockWebServer()

    @get:Rule
    val running =
        object : ExternalResource() {
            override fun before() = web.start()

            override fun after() = web.close()
        }

    private val app = ApplicationProvider.getApplicationContext<TestApp>()
    private val address by lazy { "http://localhost:${web.port}" }

    @Test
    fun connectsToWaymarkAndAsksForNotifications() {
        answer(WAYMARK)
        val activity = open()
        assertShows(activity, R.id.address_part)
        connect(activity, address)
        val asked = shadowOf(activity).lastRequestedPermission
        assertEquals(listOf("android.permission.POST_NOTIFICATIONS"), asked.requestedPermissions.toList())
        assertNull(shadowOf(activity).nextStartedActivityOf(MainActivity::class.java))
        refuse(activity)
        assertOpensPage(activity)
        assertEquals("$address/", opening())
    }

    @Test
    @Config(sdk = [29])
    fun needsNoLeaveToNotifyOnOlderPhones() {
        answer(WAYMARK)
        val activity = open()
        connect(activity, address)
        assertOpensPage(activity)
    }

    @Test
    fun connectsOnceWhenTheKeyboardAsksTwice() {
        answer(WAYMARK)
        val activity = open()
        activity.findViewById<EditText>(R.id.address).run {
            setText(address)
            onEditorAction(EditorInfo.IME_ACTION_NEXT)
            onEditorAction(EditorInfo.IME_ACTION_GO)
            onEditorAction(EditorInfo.IME_ACTION_GO)
        }
        assertEquals(1, web.requestCount)
    }

    @Test
    fun tellsHowToStaySignedInToHomeAssistant() {
        answer("Not found", 404)
        answer("""{"name":"Home Assistant"}""")
        val activity = open()
        connect(activity, address)
        assertShows(activity, R.id.home_assistant_part)
        assertNull(opening())
        activity.findViewById<Button>(R.id.go_on).performClick()
        assertTrue(opening().orEmpty().startsWith("$address/app/"))
    }

    @Test
    fun saysWhatIsWrongWithAnAddress() {
        val activity = open()
        connect(activity, "not an address")
        assertEquals(activity.getString(R.string.no_address), status(activity))
        answer("<html>", 200)
        answer("<html>", 200)
        connect(activity, address)
        assertEquals(activity.getString(R.string.not_waymark), status(activity))
        connect(activity, "http://localhost:1")
        assertEquals(activity.getString(R.string.no_answer_http), status(activity))
        connect(activity, "https://localhost:1")
        assertEquals(activity.getString(R.string.no_answer), status(activity))
        assertNull(opening())
        assertTrue(activity.findViewById<Button>(R.id.connect).isEnabled)
    }

    @Test
    fun hasSettingsOnceItIsConnected() {
        app.connectTo(TestApp.HOME)
        val activity = open()
        assertShows(activity, R.id.settings_part)
        assertEquals("Connected to ${TestApp.HOME}", activity.text(R.id.connected_to))
        activity.findViewById<Button>(R.id.notification_settings).performClick()
        val next = shadowOf(activity).nextStartedActivity
        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, next.action)
        assertEquals(app.packageName, next.getStringExtra(Settings.EXTRA_APP_PACKAGE))
        activity.findViewById<Button>(R.id.open).performClick()
        assertOpensPage(activity)
    }

    @Test
    fun saysWhetherRemindersShow() {
        app.connectTo(TestApp.HOME)
        assertEquals(app.getString(R.string.reminders_on), open().text(R.id.reminders))
        shadowOf(app.getSystemService(NotificationManager::class.java)).setNotificationsEnabled(false)
        assertEquals(app.getString(R.string.reminders_off), open().text(R.id.reminders))
    }

    @Test
    fun changesTheAddress() {
        app.connectTo(TestApp.HOME)
        val wanted = open(AppLinks.setup(app, isToChange = true))
        assertShows(wanted, R.id.address_part)
        assertEquals(TestApp.HOME, wanted.text(R.id.address))
        val settings = open()
        settings.findViewById<Button>(R.id.change_address).performClick()
        assertShows(settings, R.id.address_part)
    }

    @Test
    fun disconnectsOnlyWhenThatIsMeant() {
        app.connectTo(TestApp.HOME)
        val activity = open()
        val disconnect = activity.findViewById<Button>(R.id.disconnect)
        disconnect.performClick()
        press(DialogInterface.BUTTON_NEGATIVE)
        assertEquals("${TestApp.HOME}/", opening())
        disconnect.performClick()
        press(DialogInterface.BUTTON_POSITIVE)
        assertNull(opening())
        assertEquals(
            SetupActivity::class.java.name,
            shadowOf(activity).nextStartedActivity.component?.className,
        )
    }

    private fun answer(
        body: String,
        status: Int = 200,
    ) {
        web.enqueue(
            MockResponse
                .Builder()
                .code(status)
                .body(body)
                .build(),
        )
    }

    // Android itself still answers this way.
    @Suppress("DEPRECATION")
    private fun refuse(activity: SetupActivity) {
        val asked = shadowOf(activity).lastRequestedPermission
        activity.onRequestPermissionsResult(
            asked.requestCode,
            asked.requestedPermissions,
            intArrayOf(PackageManager.PERMISSION_DENIED),
        )
    }

    private fun open(intent: Intent = AppLinks.setup(app)): SetupActivity =
        Robolectric.buildActivity(SetupActivity::class.java, intent).setup().get()

    private fun connect(
        activity: SetupActivity,
        address: String,
    ) {
        activity.findViewById<EditText>(R.id.address).setText(address)
        activity.findViewById<Button>(R.id.connect).performClick()
    }

    private fun press(button: Int) {
        (ShadowDialog.getLatestDialog() as AlertDialog).getButton(button).performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun opening(): String? =
        app.container.connections
            .read()
            ?.opening

    private fun status(activity: SetupActivity): String = activity.text(R.id.status)

    private fun SetupActivity.text(view: Int): String = findViewById<TextView>(view).text.toString()

    private fun assertShows(
        activity: SetupActivity,
        part: Int,
    ) {
        listOf(R.id.address_part, R.id.home_assistant_part, R.id.settings_part).forEach {
            assertEquals(it == part, activity.findViewById<View>(it).isShown)
        }
    }

    private fun assertOpensPage(activity: SetupActivity) {
        val next = shadowOf(activity).nextStartedActivityOf(MainActivity::class.java)
        assertEquals(MainActivity::class.java.name, next?.component?.className)
        assertTrue(activity.isFinishing)
        assertFalse(activity.isDestroyed)
    }

    private fun org.robolectric.shadows.ShadowActivity.nextStartedActivityOf(screen: Class<*>): Intent? =
        generateSequence { nextStartedActivity }.firstOrNull { it.component?.className == screen.name }

    private companion object {
        const val WAYMARK = """{"status":"ok","version":"1.0.0"}"""
    }
}
