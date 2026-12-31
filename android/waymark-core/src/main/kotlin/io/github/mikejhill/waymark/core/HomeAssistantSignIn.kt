package io.github.mikejhill.waymark.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException

/** Someone signed in to Home Assistant with "keep me logged in", and what it calls Waymark. */
@Serializable
public data class HomeAssistantSignIn(
    val refreshToken: String,
    val clientId: String,
    val app: String,
) {
    /** As text, to be kept. */
    public fun toText(): String = JsonTexts.lenient.encodeToString(this)

    /** Reads what Home Assistant's page keeps. */
    public companion object {
        private val APP = Regex("(?:^|; )waymark_full_page=(\\w+)")

        /** What `toText` gave, or null for anything else. */
        public fun kept(text: String): HomeAssistantSignIn? =
            try {
                JsonTexts.lenient.decodeFromString(text)
            } catch (_: SerializationException) {
                null
            }

        /**
         * The sign-in that a page of Home Assistant's keeps, or null when it keeps none for this address.
         * @param tokens what is under `hassTokens` in the page's storage.
         * @param cookies the page's cookies, one of which says what the app is called.
         */
        public fun read(
            tokens: String?,
            cookies: String?,
            server: ServerAddress,
        ): HomeAssistantSignIn? {
            val json = tokens?.takeIf { JsonTexts.at(it, "hassUrl") == server.origin } ?: return null
            val refreshToken = JsonTexts.at(json, "refresh_token")
            val clientId = JsonTexts.at(json, "clientId")
            val app = APP.find(cookies.orEmpty())?.groupValues?.get(1)
            return if (refreshToken == null || clientId == null || app == null) {
                null
            } else {
                HomeAssistantSignIn(refreshToken, clientId, app)
            }
        }
    }
}
