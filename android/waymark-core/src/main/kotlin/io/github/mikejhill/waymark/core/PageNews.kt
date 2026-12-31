package io.github.mikejhill.waymark.core

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What Waymark's page tells the app, and the one thing the app tells the page. */
public sealed interface PageNews {
    /** The page listens from now on; in the small window, the line can be typed in. */
    public data object Ready : PageNews

    /** The page listens no more: nobody is signed in on it now. */
    public data object Away : PageNews

    /** A task was added in the small window. */
    public data object Added : PageNews

    /** The small window is done with. */
    public data object Closed : PageNews

    /** All that was added is on the server. */
    public data object Sent : PageNews

    /** The app's own settings are wanted. */
    public data object Settings : PageNews

    /** The page has another background, as red, green, and blue in one number. */
    public data class Painted(
        val rgb: Int,
    ) : PageNews

    /** Text to save as a file. */
    public data class File(
        val name: String,
        val type: String,
        val text: String,
    ) : PageNews

    /** Reads and writes what is said. */
    public companion object {
        private val WORDS =
            mapOf(
                "ready" to Ready,
                "away" to Away,
                "added" to Added,
                "closed" to Closed,
                "sent" to Sent,
                "settings" to Settings,
            )
        private val COLOR = Regex("""rgb\((\d{1,3}), (\d{1,3}), (\d{1,3})\)""")
        private const val BYTE = 255
        private const val BYTE_BITS = 8

        /** What the page said, or null for what this version does not know. */
        public fun read(text: String): PageNews? = WORDS[text] ?: painted(text) ?: file(text)

        /** What has the page open a task. */
        public fun openTask(id: String): String = buildJsonObject { put("openTask", id) }.toString()

        private fun painted(text: String): Painted? {
            val color = JsonTexts.at(text, "background")?.let(COLOR::matchEntire) ?: return null
            val parts = color.groupValues.drop(1).map(String::toInt)
            return if (parts.all { it <= BYTE }) {
                Painted(
                    parts.reduce { all, part ->
                        (all shl BYTE_BITS) or
                            part
                    },
                )
            } else {
                null
            }
        }

        private fun file(text: String): File? {
            val name = JsonTexts.at(text, "file", "name")
            val type = JsonTexts.at(text, "file", "type")
            val content = JsonTexts.at(text, "file", "text")
            return if (name == null || type == null || content == null) null else File(name, type, content)
        }
    }
}
