package io.github.mikejhill.waymark.core

import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

/** What can go wrong between the phone and the server. */
public sealed class WaymarkException(
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

/** The server is out of reach for now. */
public class OfflineException(
    cause: Throwable? = null,
) : WaymarkException("Can't reach the server", cause) {
    /** Whether something answered with a certificate that the phone does not trust. */
    public val isUntrusted: Boolean = cause is SSLHandshakeException || cause is SSLPeerUnverifiedException
}

/** Nobody is signed in any more, so the page has to be opened. */
public class SignedOutException : WaymarkException("Signed out")

/** The server answered, and said no. */
public class RefusedException(
    public val status: Int,
    message: String,
) : WaymarkException(message)
