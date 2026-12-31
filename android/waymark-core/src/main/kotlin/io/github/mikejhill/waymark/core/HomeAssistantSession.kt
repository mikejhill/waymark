package io.github.mikejhill.waymark.core

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * Renews the session that Home Assistant's proxy asks for, as Waymark's page does in a browser. A
 * session ends 15 minutes after its last use.
 */
public class HomeAssistantSession(
    http: OkHttpClient,
    private val server: ServerAddress,
) {
    // The sign-in is for Home Assistant, and for nobody it points to.
    private val http = http.newBuilder().followRedirects(false).build()

    /**
     * Get a new session.
     * @return the cookie to send from now on.
     * @throws SignedOutException when Home Assistant ended the sign-in.
     * @throws RefusedException when it refuses for another reason, such as where the phone is.
     * @throws OfflineException when it is out of reach.
     */
    @Throws(WaymarkException::class)
    public fun renew(signIn: HomeAssistantSignIn): String {
        val session = ask(access(signIn), signIn.app)
        if (!SESSION.matches(session)) {
            throw RefusedException(BAD_GATEWAY, "Home Assistant gave no session")
        }
        val secure = if (server.origin.startsWith("https:")) "; Secure" else ""
        return "ingress_session=$session; Path=/api/hassio_ingress/; SameSite=Strict$secure"
    }

    /** Get what opens a connection, for a short while. */
    private fun access(signIn: HomeAssistantSignIn): String {
        val form =
            FormBody
                .Builder()
                .add("grant_type", "refresh_token")
                .add("refresh_token", signIn.refreshToken)
                .add("client_id", signIn.clientId)
                .build()
        val request =
            Request
                .Builder()
                .url("${server.origin}/auth/token")
                .post(form)
                .build()
        try {
            http.newCall(request).execute().use { response ->
                val access = JsonTexts.at(response.body.string(), "access_token")
                return access.takeIf { response.isSuccessful } ?: throw reason(response.code)
            }
        } catch (error: IOException) {
            throw OfflineException(error)
        }
    }

    /** Why Home Assistant gave nothing. */
    private fun reason(status: Int): WaymarkException =
        when (status) {
            BAD_REQUEST -> SignedOutException()
            in REFUSALS -> RefusedException(status, "Home Assistant refused")
            else -> OfflineException()
        }

    /** Ask for the session over a connection of its own. */
    private fun ask(
        access: String,
        app: String,
    ): String {
        val answer = CompletableFuture<String>()
        val request = Request.Builder().url("${server.origin}/api/websocket").build()
        val socket = http.newWebSocket(request, Conversation(access, app, answer))
        try {
            return answer.get(PATIENCE_SECONDS, TimeUnit.SECONDS)
        } catch (error: ExecutionException) {
            throw error.cause as? WaymarkException ?: OfflineException(error)
        } catch (error: TimeoutException) {
            throw OfflineException(error)
        } finally {
            socket.cancel()
        }
    }

    /** What is said over the connection. */
    private class Conversation(
        private val access: String,
        private val app: String,
        private val answer: CompletableFuture<String>,
    ) : WebSocketListener() {
        override fun onMessage(
            webSocket: WebSocket,
            text: String,
        ) {
            when (JsonTexts.at(text, "type")) {
                "auth_required" -> {
                    webSocket.send(
                        buildJsonObject {
                            put("type", "auth")
                            put("access_token", access)
                        }.toString(),
                    )
                }

                "auth_ok" -> {
                    webSocket.send(
                        buildJsonObject {
                            put("id", 1)
                            put("type", "supervisor/ingress/session")
                            put("slug", app)
                        }.toString(),
                    )
                }

                else -> {
                    answer.complete(JsonTexts.at(text, "result", "session").orEmpty())
                }
            }
        }

        override fun onClosing(
            webSocket: WebSocket,
            code: Int,
            reason: String,
        ) {
            answer.completeExceptionally(OfflineException())
        }

        override fun onFailure(
            webSocket: WebSocket,
            t: Throwable,
            response: Response?,
        ) {
            answer.completeExceptionally(OfflineException(t))
        }
    }

    private companion object {
        const val PATIENCE_SECONDS = 10L
        const val BAD_REQUEST = 400
        const val BAD_GATEWAY = 502
        val REFUSALS = 401..499
        val SESSION = Regex("[\\w-]+")
    }
}
