package io.github.mikejhill.waymark.app

import android.content.ComponentName
import android.content.Context
import io.github.mikejhill.waymark.core.Connection
import io.github.mikejhill.waymark.core.ConnectionShelf
import io.github.mikejhill.waymark.core.FileDesk
import io.github.mikejhill.waymark.core.HomeAssistantSignIn
import io.github.mikejhill.waymark.core.NoticeBook
import io.github.mikejhill.waymark.core.ReminderDesk
import io.github.mikejhill.waymark.core.ReminderRounds
import io.github.mikejhill.waymark.core.ServerSearch
import io.github.mikejhill.waymark.core.WaymarkClient
import io.github.mikejhill.waymark.notifications.PhoneAlarmClock
import io.github.mikejhill.waymark.notifications.PhoneNoticeBoard
import io.github.mikejhill.waymark.notifications.RoundSchedule
import io.github.mikejhill.waymark.page.WebViewCookies
import io.github.mikejhill.waymark.storage.DownloadsFolder
import io.github.mikejhill.waymark.storage.EncryptedSignInShelf
import io.github.mikejhill.waymark.storage.KeystoreKeys
import io.github.mikejhill.waymark.storage.PreferenceBookShelf
import io.github.mikejhill.waymark.storage.PreferenceConnectionShelf
import io.github.mikejhill.waymark.storage.SecretKeys
import okhttp3.OkHttpClient
import java.time.Clock
import java.time.Duration
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/** Puts the parts together: the only place that knows which class does what. */
internal class AppContainer(
    context: Context,
    keys: SecretKeys = KeystoreKeys(),
    clock: Clock = Clock.systemUTC(),
    /** What must not be done while someone waits for the screen. */
    val background: ExecutorService = Executors.newCachedThreadPool(),
) {
    private val preferences = context.getSharedPreferences("waymark", Context.MODE_PRIVATE)

    // Nothing the phone asks the server takes long, and a slow answer is no use to a reminder.
    private val http = OkHttpClient.Builder().callTimeout(PATIENCE).build()
    private val links = AppLinks(context)
    private val cookies = WebViewCookies()
    private val book = PreferenceBookShelf(preferences)
    private val signIns = EncryptedSignInShelf(preferences, keys)
    private val alarm = PhoneAlarmClock(context, links.ring())
    private val schedule = RoundSchedule(context, ComponentName(context, RoundService::class.java))
    private val desk by lazy { ReminderDesk(book, board, alarm, clock) }

    /** Whether Waymark is on the screen. */
    val watch = Watch()

    /** The notifications. */
    val board = PhoneNoticeBoard(context, links, watch::isOn)

    /** Where the app is connected to. */
    val connections: ConnectionShelf = PreferenceConnectionShelf(preferences)

    /** Finds out what is at an address. */
    val search = ServerSearch(http)

    /** Saves files. A large one takes as long as it takes. */
    val files =
        FileDesk(
            http.newBuilder().callTimeout(Duration.ZERO).build(),
            cookies,
            DownloadsFolder(context.contentResolver),
        )

    /** Has reminders come, and answers arrive. */
    val reminders = Reminders(desk, ReminderRounds(desk, background, ::server), schedule, background, clock)

    /** Pages that are off the screen and have something left to do. */
    val farewell = Farewell(reminders::syncSoon)

    /** Go by whoever is signed in to Home Assistant now, from what its page keeps. */
    fun signIn(tokens: String?) {
        val server = connections.read()?.server ?: return
        val signIn = HomeAssistantSignIn.read(tokens, cookies.of(server.page), server)
        if (signIn != signIns.read()) {
            signIns.write(signIn)
        }
    }

    /** Connect to a server; whatever is kept of another one goes. */
    fun connect(connection: Connection) {
        if (connections.read()?.server?.origin != connection.server.origin) {
            disconnect()
        }
        connections.write(connection)
        schedule.everyQuarter()
    }

    /** Keep nothing of the server on the phone. */
    fun disconnect() {
        connections.write(null)
        signIns.write(null)
        schedule.stop()
        alarm.set(null)
        book.write(NoticeBook())
        board.clear()
        cookies.clear()
    }

    /** The server to ask, once its own address is known. */
    private fun server(): WaymarkClient? =
        connections.read()?.takeIf { it.isReached }?.let {
            WaymarkClient(
                http,
                it.server,
                cookies,
                signIns::read,
            )
        }

    private companion object {
        val PATIENCE: Duration = Duration.ofSeconds(20)
    }
}
