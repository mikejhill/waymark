package io.github.mikejhill.waymark.core

import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException

/** Finds out what is at an address that someone typed. */
public class ServerSearch(
    private val http: OkHttpClient,
) {
    /** What is at an address. */
    public sealed interface Found {
        /** Waymark itself. */
        public data class Waymark(
            val server: ServerAddress,
        ) : Found

        /** Home Assistant, which has a page that leads to Waymark. */
        public data class HomeAssistant(
            val start: String,
        ) : Found

        /** Something else, or nothing. */
        public data object Nothing : Found
    }

    /**
     * Look at an address.
     * @throws OfflineException when nothing answers there.
     */
    @Throws(WaymarkException::class)
    public fun lookAt(server: ServerAddress): Found {
        val health = read("${server.origin}/api/health")
        val manifest by lazy { read("${server.origin}/manifest.json") }
        return when {
            JsonTexts.at(health, "status") == "ok" && JsonTexts.at(health, "version") != null -> {
                Found.Waymark(server)
            }

            JsonTexts.at(manifest, "name") == "Home Assistant" -> {
                Found.HomeAssistant("${server.origin}/app/$APP?waymark-full-page")
            }

            else -> {
                Found.Nothing
            }
        }
    }

    private fun read(address: String): String =
        try {
            http.newCall(Request.Builder().url(address).build()).execute().use { it.body.string() }
        } catch (error: IOException) {
            throw OfflineException(error)
        }

    private companion object {
        /** What Home Assistant calls Waymark: the start comes from the address of its repository. */
        const val APP = "5c701e3b_waymark"
    }
}
