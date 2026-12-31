package io.github.mikejhill.waymark.core

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException

/** The cookies of the page, which the phone's own requests are signed in with too. */
public interface PageCookies {
    /** What the page sends with a request to an address, or null for none. */
    public fun of(address: String): String?

    /** Keep a cookie, as if the server at the address had set it. */
    public fun keep(
        address: String,
        cookie: String,
    )
}

/** The part of the server that a phone's notifications work with. */
public interface NoticeServer {
    /** What to notify of, now and in the hours to come. */
    @Throws(WaymarkException::class)
    public fun notices(hours: Int): Notices

    /** Pass on what someone chose. */
    @Throws(WaymarkException::class)
    public fun answer(answer: Answer)
}

/** Asks a Waymark server, as whoever is signed in on its page in this app. */
public class WaymarkClient(
    private val http: OkHttpClient,
    private val server: ServerAddress,
    private val cookies: PageCookies,
    /** Who is signed in to Home Assistant, where that is in front; read anew each time. */
    private val signIn: () -> HomeAssistantSignIn?,
) : NoticeServer {
    override fun notices(hours: Int): Notices {
        val text = ask(Request.Builder().url(server.of("/api/notifications?hours=$hours")))
        try {
            return JsonTexts.lenient.decodeFromString(text)
        } catch (error: SerializationException) {
            throw OfflineException(error)
        }
    }

    override fun answer(answer: Answer) {
        val body =
            buildJsonObject {
                put("action", answer.action.name.lowercase())
                answer.completions?.let { put("completions", it) }
                answer.until?.let { put("until", it) }
                answer.phrase?.let { put("phrase", it) }
                answer.at?.let { put("at", it) }
            }
        ask(
            Request
                .Builder()
                .url(server.of("/api/notifications/${answer.id}/answer"))
                .post(body.toString().toRequestBody(JSON)),
        )
    }

    /** Send a request, once more if Home Assistant's session had ended; the answer's text. */
    private fun ask(request: Request.Builder): String {
        val first = send(request)
        val answer = if (server.isInHomeAssistant && first.isTurnedAway) renewed(request) else first
        return if (answer.isSuccessful) answer.text else throw reason(answer)
    }

    /** Why there is no answer. A page in place of one comes from something in front of Waymark. */
    private fun reason(answer: Reply): WaymarkException =
        when {
            answer.status == UNAUTHORIZED -> SignedOutException()
            answer.status in REFUSALS -> RefusedException(answer.status, answer.problem)
            else -> OfflineException()
        }

    /** Have requests let through again, and send this one. */
    private fun renewed(request: Request.Builder): Reply {
        val session = HomeAssistantSession(http, server).renew(signIn() ?: throw SignedOutException())
        cookies.keep(server.page, session)
        return send(request)
    }

    private fun send(request: Request.Builder): Reply {
        val whole =
            request
                .header("x-waymark-client", "android")
                .apply { cookies.of(server.page)?.let { header("cookie", it) } }
                .build()
        try {
            return http.newCall(whole).execute().use(Reply::of)
        } catch (error: IOException) {
            throw OfflineException(error)
        }
    }

    /** What came back. */
    private class Reply(
        val status: Int,
        val text: String,
        val isJson: Boolean,
    ) {
        // A page in place of an answer is a proxy's, as when someone has to sign in to it.
        val isSuccessful = status in OK && isJson

        /** Whether something in front of Waymark refused; Waymark itself answers in JSON. */
        val isTurnedAway = status == UNAUTHORIZED && !isJson

        /** What went wrong, in the server's words. */
        val problem = JsonTexts.at(text, "error", "message") ?: "The server answered $status"

        companion object {
            private val OK = 200..299

            fun of(response: Response) =
                Reply(
                    response.code,
                    response.body.string(),
                    response.header("content-type").orEmpty().startsWith("application/json"),
                )
        }
    }

    private companion object {
        const val UNAUTHORIZED = 401
        val REFUSALS = 400..499
        val JSON = "application/json".toMediaType()
    }
}
