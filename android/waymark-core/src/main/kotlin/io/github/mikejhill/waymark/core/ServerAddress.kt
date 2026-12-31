package io.github.mikejhill.waymark.core

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** What another app shared, to begin a task with. */
public data class Shared(
    val title: String? = null,
    val text: String? = null,
)

/** Where Waymark is: at the root of a host, or under the path Home Assistant gives it. */
public class ServerAddress private constructor(
    private val root: HttpUrl,
) {
    /** The scheme, host, and port, without a slash at the end. */
    public val origin: String =
        root
            .newBuilder()
            .encodedPath("/")
            .build()
            .toString()
            .trimEnd('/')

    /** The path before everything of Waymark's, without a slash at the end; empty at the root. */
    public val path: String = root.encodedPath.trimEnd('/')

    /** Whether Home Assistant is in front of it, and signs people in. */
    public val isInHomeAssistant: Boolean = INGRESS.matches(path)

    /** The address of the page, with a slash at the end. */
    public val page: String = "$origin$path/"

    /** Whether another address is one of Waymark's own pages or files. */
    public fun holds(address: String): Boolean = address.startsWith(page)

    /** The address of something of Waymark's, from its path, which begins with a slash. */
    public fun of(below: String): String = "$origin$path$below"

    /** Whether an address is something that Waymark's server hands out, such as an attachment, and no page. */
    public fun handsOut(address: String): Boolean =
        address.startsWith("${page}api/") &&
            // Home Assistant has whole pages there too, Waymark's among them.
            (isInHomeAssistant || ofIngressPage(address) == null)

    /** Quick add with what was shared: alone, or over the page. */
    public fun quickAdd(
        shared: Shared,
        isAlone: Boolean,
    ): String =
        root
            .newBuilder()
            .addQueryParameter("quick-add", if (isAlone) "alone" else "")
            .apply {
                shared.title?.let { addQueryParameter("shared-title", it) }
                shared.text?.let { addQueryParameter("shared-text", it) }
            }.build()
            .toString()

    /** The page with a task open. */
    public fun task(id: String): String =
        root
            .newBuilder()
            .addQueryParameter("task", id)
            .build()
            .toString()

    /** Reads addresses. */
    public companion object {
        private val INGRESS = Regex("/api/hassio_ingress/[\\w-]+")
        private val INGRESS_START = Regex("^/api/hassio_ingress/[\\w-]+/")
        private val SCHEME = Regex("^[a-z][a-z0-9+.-]*://.*", RegexOption.IGNORE_CASE)

        /** What someone typed, or null when it is no web address. Without a scheme, HTTPS is meant. */
        public fun typed(text: String): ServerAddress? {
            val trimmed = text.trim()
            val whole = if (SCHEME.matches(trimmed)) trimmed else "https://$trimmed"
            return whole.toHttpUrlOrNull()?.let { url ->
                ServerAddress(
                    url
                        .newBuilder()
                        .encodedPath("/")
                        .query(null)
                        .fragment(null)
                        .username("")
                        .password("")
                        .build(),
                )
            }
        }

        /** The address of Waymark in Home Assistant, from that of one of its pages; null for any other page. */
        public fun ofIngressPage(address: String): ServerAddress? {
            val url = address.toHttpUrlOrNull() ?: return null
            val path = INGRESS_START.find(url.encodedPath)?.value ?: return null
            return ServerAddress(
                url
                    .newBuilder()
                    .encodedPath(path)
                    .query(null)
                    .fragment(null)
                    .build(),
            )
        }

        /** What `page` gave before. */
        public fun kept(page: String): ServerAddress? = ofIngressPage(page) ?: typed(page)
    }
}
