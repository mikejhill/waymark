package io.github.mikejhill.waymark.core

/** Decides where a link in the page leads. */
public class LinkRules(
    private val server: ServerAddress,
) {
    /** Where a link leads. */
    public enum class Way {
        /** Opens in the app, in place of the page. */
        HERE,

        /** Is saved, and opens in what shows such files. */
        FILE,

        /** Opens in the phone's browser. */
        BROWSER,
    }

    /**
     * The way of one link.
     * @param from the page it is on, or null for none.
     * @param isRedirect whether the server sent the page there, and nobody pressed anything.
     */
    public fun of(
        address: String,
        from: String?,
        isRedirect: Boolean,
    ): Way =
        when {
            server.handsOut(address) -> Way.FILE

            isAtHome(address) -> Way.HERE

            // Something in front of the server has its own page to sign in on, and leads back from there.
            isRedirect || (from != null && !isAtHome(from)) -> Way.HERE

            else -> Way.BROWSER
        }

    private fun isAtHome(address: String): Boolean =
        address == server.origin || address.startsWith("${server.origin}/")
}
