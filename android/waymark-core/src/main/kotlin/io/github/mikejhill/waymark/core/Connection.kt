package io.github.mikejhill.waymark.core

/** Where the app is connected to, and how to get in. It never changes; each step makes another. */
public class Connection private constructor(
    /** Where Waymark is; under Home Assistant, only the host until its page was reached once. */
    public val server: ServerAddress,
    /** The page of Home Assistant's that leads to Waymark; null where Waymark is on its own. */
    public val start: String?,
) {
    /** Whether Waymark's own address is known. */
    public val isReached: Boolean = start == null || server.isInHomeAssistant

    /** The page to open the app with. */
    public val opening: String = if (isReached) server.page else checkNotNull(start)

    /** After a page was opened: Home Assistant tells Waymark's address by leading there. */
    public fun after(address: String): Connection {
        val found = ServerAddress.ofIngressPage(address)?.takeIf { it.origin == server.origin }
        return if (start == null || found == null ||
            found.page == server.page
        ) {
            this
        } else {
            Connection(found, start)
        }
    }

    /**
     * After Waymark's page was refused: where to begin again, or null when there is no other way in. Home
     * Assistant gives Waymark a new address when it is installed again.
     */
    public fun afterRefusal(): Connection? =
        start
            ?.takeIf {
                server.isInHomeAssistant
            }?.let { Connection(checkNotNull(ServerAddress.typed(server.origin)), it) }

    /** Makes connections. */
    public companion object {
        /** To what was found at an address; null when that was nothing. */
        public fun to(
            server: ServerAddress,
            found: ServerSearch.Found,
        ): Connection? =
            when (found) {
                is ServerSearch.Found.Waymark -> Connection(found.server, null)
                is ServerSearch.Found.HomeAssistant -> Connection(server, found.start)
                ServerSearch.Found.Nothing -> null
            }

        /** What was kept of one: the server's page, and the start. */
        public fun kept(
            page: String,
            start: String?,
        ): Connection? = ServerAddress.kept(page)?.let { Connection(it, start) }
    }
}

/** Keeps the connection on the phone. */
public interface ConnectionShelf {
    /** The connection, or null before there is one. */
    public fun read(): Connection?

    /** Keep another, or none. */
    public fun write(connection: Connection?)
}

/** Keeps the sign-in to Home Assistant, where nothing else can read it. */
public interface SignInShelf {
    /** The sign-in, or null for none. */
    public fun read(): HomeAssistantSignIn?

    /** Keep another, or none. */
    public fun write(signIn: HomeAssistantSignIn?)
}
