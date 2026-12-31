package io.github.mikejhill.waymark.app

import android.Manifest.permission.POST_NOTIFICATIONS
import android.app.AlertDialog
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import io.github.mikejhill.waymark.core.Connection
import io.github.mikejhill.waymark.core.OfflineException
import io.github.mikejhill.waymark.core.ServerAddress
import io.github.mikejhill.waymark.core.WaymarkException

/** Connects the app to a server, and has its few settings once it is. */
internal class SetupActivity : ComponentActivity() {
    private val address: EditText by lazy { findViewById(R.id.address) }
    private val status: TextView by lazy { findViewById(R.id.status) }
    private val connect: Button by lazy { findViewById(R.id.connect) }

    // Whichever the answer, Waymark opens; without them, it says so in its settings.
    private val permission = registerForActivityResult(RequestPermission()) { openPage() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContentView(R.layout.setup)
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.setup)) { view, insets ->
            val edges = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            val taken = insets.getInsets(edges or WindowInsetsCompat.Type.ime())
            view.setPadding(taken.left, taken.top, taken.right, taken.bottom)
            WindowInsetsCompat.CONSUMED
        }
        connect.setOnClickListener { look() }
        address.setOnEditorActionListener { _, action, _ ->
            (action == EditorInfo.IME_ACTION_GO).also { if (it) look() }
        }
        onPress(R.id.open, ::openPage)
        onPress(R.id.change_address) { show(Part.ADDRESS) }
        onPress(R.id.notification_settings, ::openNotificationSettings)
        onPress(R.id.disconnect, ::askToDisconnect)
        val connection = container.connections.read()
        address.setText(connection?.server?.origin.orEmpty())
        show(if (connection == null || intent.getBooleanExtra(CHANGE, false)) Part.ADDRESS else Part.SETTINGS)
    }

    override fun onResume() {
        super.onResume()
        // It can have changed in the phone's settings.
        val state = if (container.board.isHeard) R.string.reminders_on else R.string.reminders_off
        findViewById<TextView>(R.id.reminders).setText(state)
    }

    /** What is on the screen, one at a time. */
    private enum class Part(
        val view: Int,
    ) {
        ADDRESS(R.id.address_part),
        HOME_ASSISTANT(R.id.home_assistant_part),
        SETTINGS(R.id.settings_part),
    }

    private fun show(part: Part) {
        Part.entries.forEach { findViewById<View>(it.view).isVisible = it == part }
        val origin =
            container.connections
                .read()
                ?.server
                ?.origin
        findViewById<TextView>(R.id.connected_to).text = getString(R.string.connected_to, origin)
    }

    /** Find out what is at the address. */
    private fun look() {
        // The keyboard can ask twice, with its own key and with Enter.
        if (!connect.isEnabled) {
            return
        }
        val server = ServerAddress.typed(address.text.toString())
        if (server == null) {
            status.setText(R.string.no_address)
            return
        }
        connect.isEnabled = false
        status.setText(R.string.looking)
        container.background.execute {
            val answer =
                try {
                    Connection.to(server, container.search.lookAt(server)) to R.string.not_waymark
                } catch (error: WaymarkException) {
                    null to reasonFor(error, server)
                }
            runOnUiThread { found(answer.first, answer.second) }
        }
    }

    private fun reasonFor(
        error: WaymarkException,
        server: ServerAddress,
    ): Int =
        when {
            error is OfflineException && error.isUntrusted -> R.string.not_trusted
            server.origin.startsWith("http:") -> R.string.no_answer_http
            else -> R.string.no_answer
        }

    private fun found(
        connection: Connection?,
        otherwise: Int,
    ) {
        status.text = null
        connect.isEnabled = connection == null
        when {
            connection == null -> {
                status.setText(otherwise)
            }

            connection.start == null -> {
                finishWith(connection)
            }

            else -> {
                onPress(R.id.go_on) { finishWith(connection) }
                show(Part.HOME_ASSISTANT)
            }
        }
    }

    private fun finishWith(connection: Connection) {
        container.connect(connection)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            permission.launch(POST_NOTIFICATIONS)
        } else {
            openPage()
        }
    }

    private fun openPage() {
        startActivity(AppLinks.page(this).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))
        finish()
    }

    private fun openNotificationSettings() {
        startActivity(
            Intent(
                Settings.ACTION_APP_NOTIFICATION_SETTINGS,
            ).putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
        )
    }

    private fun askToDisconnect() {
        AlertDialog
            .Builder(this)
            .setTitle(R.string.disconnect_title)
            .setMessage(R.string.disconnect_text)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.disconnect) { _, _ ->
                container.disconnect()
                // Waymark's page behind this one goes too.
                startActivity(
                    AppLinks
                        .setup(
                            this,
                        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK),
                )
            }.show()
    }

    private fun onPress(
        view: Int,
        act: () -> Unit,
    ) {
        findViewById<View>(view).setOnClickListener { act() }
    }

    /** What the screen can be opened with. */
    companion object {
        /** Whether the address is to change. */
        const val CHANGE = "change"
    }
}
