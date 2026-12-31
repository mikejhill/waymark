package io.github.mikejhill.waymark.app

import io.github.mikejhill.waymark.core.Connection
import io.github.mikejhill.waymark.core.ServerAddress
import io.github.mikejhill.waymark.core.ServerSearch
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.concurrent.AbstractExecutorService
import java.util.concurrent.TimeUnit
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec

/** The app as it is, but with a clock that stands still, a key without a key store, and nothing done later. */
internal class TestApp : WaymarkApp() {
    override fun assemble(): AppContainer {
        val key: SecretKey = SecretKeySpec(ByteArray(KEY_BYTES) { it.toByte() }, "AES")
        return AppContainer(this, { key }, Clock.fixed(NOW, ZoneOffset.UTC), AtOnce())
    }

    /** Connect to a server that is not asked. */
    fun connectTo(address: String) {
        val server = checkNotNull(ServerAddress.typed(address))
        container.connect(checkNotNull(Connection.to(server, ServerSearch.Found.Waymark(server))))
    }

    /** Connect to Waymark in Home Assistant, which was not opened yet. */
    fun connectToHomeAssistant() {
        val server = checkNotNull(ServerAddress.typed(HOUSE))
        container.connect(checkNotNull(Connection.to(server, ServerSearch.Found.HomeAssistant(START))))
    }

    /** Does everything where it is asked to. */
    private class AtOnce : AbstractExecutorService() {
        override fun execute(command: Runnable) {
            command.run()
        }

        override fun shutdown() = Unit

        override fun shutdownNow(): List<Runnable> = emptyList()

        override fun isShutdown(): Boolean = false

        override fun isTerminated(): Boolean = false

        override fun awaitTermination(
            timeout: Long,
            unit: TimeUnit,
        ): Boolean = true
    }

    companion object {
        const val HOME = "https://tasks.example.com"
        const val HOUSE = "https://home.example.com"
        const val START = "$HOUSE/app/waymark"
        const val INGRESS = "$HOUSE/api/hassio_ingress/abc/"
        val NOW: Instant = Instant.parse("2026-12-17T14:00:00Z")
        private const val KEY_BYTES = 32
    }
}
