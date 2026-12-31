package io.github.mikejhill.waymark.app

import android.app.Activity
import android.app.Instrumentation
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Point
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.widget.EditText
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import java.io.File
import java.time.Duration

/** The phone, as someone holds it. */
internal class Phone(
    private val test: Instrumentation,
    private val pictures: File?,
) {
    private val device = UiDevice.getInstance(test)

    /** The app under test. */
    val context: Context = test.targetContext

    /** Have it stand still, with the keyboard on the screen though the computer has one. */
    fun prepare() {
        device.wakeUp()
        run("settings put secure show_ime_with_hard_keyboard 1")
        listOf("window_animation_scale", "transition_animation_scale", "animator_duration_scale")
            .forEach { run("settings put global $it 0") }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            run("pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS")
        }
    }

    /** Run a command of the phone's shell. */
    fun run(command: String): String =
        ParcelFileDescriptor
            .AutoCloseInputStream(test.uiAutomation.executeShellCommand(command))
            .bufferedReader()
            .use { it.readText() }

    /** Go to the home screen. */
    fun goHome() {
        device.pressHome()
    }

    /** Go back, or have the keyboard go. */
    fun goBack() {
        device.pressBack()
    }

    /** Close every screen of the app, for good. */
    fun closeApp() {
        test.runOnMainSync {
            val screens = ActivityLifecycleMonitorRegistry.getInstance()
            Stage.entries.flatMap(screens::getActivitiesInStage).forEach(Activity::finish)
        }
    }

    /** Open a screen as another app would. */
    fun open(intent: Intent) {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Open the list of notifications. */
    fun openNotifications() {
        device.openNotification()
    }

    /** Open the quick settings. */
    fun openQuickSettings() {
        device.openQuickSettings()
    }

    /** Something on the screen, as soon as it is there. */
    fun find(
        what: BySelector,
        patience: Duration = PATIENCE,
    ): UiObject2 =
        checkNotNull(device.wait(Until.findObject(what), patience.toMillis())) {
            "No $what on the screen"
        }

    /** Whether something comes on the screen in time. */
    fun shows(
        what: BySelector,
        patience: Duration = PATIENCE,
    ): Boolean = device.wait(Until.hasObject(what), patience.toMillis()) ?: false

    /**
     * Press something once it stands still: a page may just be drawing it anew, and a keyboard that opens
     * moves it away from where the touch goes.
     */
    fun press(what: BySelector) {
        repeat(TRIES) {
            try {
                val where = find(what).visibleCenter
                SystemClock.sleep(PAUSE)
                if (find(what).visibleCenter == where) {
                    tap(where)
                    return
                }
            } catch (_: StaleObjectException) {
                SystemClock.sleep(PAUSE)
            }
        }
        error("$what does not stand still")
    }

    /**
     * Touch the screen for a moment, and wait until that is taken in. The end of the touch is sent right after
     * its start: UiAutomator waits in between, and on a slow computer that becomes a long press, which
     * selects a button's words and does not press it.
     */
    private fun tap(where: Point) {
        val start = SystemClock.uptimeMillis()
        val ends = listOf(MotionEvent.ACTION_DOWN to start, MotionEvent.ACTION_UP to start + TOUCH)
        ends.forEach { (action, at) ->
            val event = MotionEvent.obtain(start, at, action, where.x.toFloat(), where.y.toFloat(), 0)
            event.source = InputDevice.SOURCE_TOUCHSCREEN
            check(test.uiAutomation.injectInputEvent(event, action == MotionEvent.ACTION_UP)) {
                "The touch did not arrive"
            }
            event.recycle()
        }
    }

    /** Type into the fields on the screen, from the top. */
    fun type(vararg texts: String) {
        val fields = By.clazz(EditText::class.java)
        until("${texts.size} fields") { device.findObjects(fields).size == texts.size }
        device.findObjects(fields).zip(texts).forEach { (field, text) -> field.text = text }
    }

    /** Wait until something is so. */
    fun until(
        what: String,
        patience: Duration = PATIENCE,
        isSo: () -> Boolean,
    ) {
        val end = SystemClock.elapsedRealtime() + patience.toMillis()
        while (!isSo()) {
            check(SystemClock.elapsedRealtime() < end) { "Not in time: $what" }
            SystemClock.sleep(PAUSE)
        }
    }

    /** Whether the keyboard is on the screen. */
    fun hasKeyboard(): Boolean = "mInputShown=true" in run("dumpsys input_method")

    /** What is on the screen. */
    fun picture(): Bitmap = test.uiAutomation.takeScreenshot()

    /** Keep a picture of the screen, for people to look at. */
    fun keepPicture(name: String) {
        SystemClock.sleep(SETTLED)
        val folder = pictures ?: return
        File(
            folder,
            "$name.png",
        ).outputStream().use { picture().compress(Bitmap.CompressFormat.PNG, BEST, it) }
    }

    /** Keep a picture, and what a test can find in it. */
    fun keepFailure(name: String) {
        keepPicture("failed-$name")
        pictures?.let { device.dumpWindowHierarchy(File(it, "failed-$name.xml")) }
    }

    companion object {
        /** An emulator can be slow. */
        val PATIENCE: Duration = Duration.ofSeconds(20)

        private const val TRIES = 20
        private const val TOUCH = 50L
        private const val PAUSE = 250L
        private const val SETTLED = 1_000L
        private const val BEST = 100
    }
}
