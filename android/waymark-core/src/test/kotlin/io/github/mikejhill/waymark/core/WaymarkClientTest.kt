package io.github.mikejhill.waymark.core

import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

internal class WaymarkClientTest {
    private val web = MockWebServer()
    private val cookies = FakeCookies()
    private val signIn = HomeAssistantSignIn("refresh", "client", "1a_waymark")

    /** What the server answers, by path. */
    private val answers = mutableMapOf<String, (RecordedRequest) -> MockResponse>()
    private val asked = mutableListOf<RecordedRequest>()

    @BeforeEach
    fun start() {
        web.dispatcher =
            object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    asked += request
                    return answers[request.url.encodedPath]?.invoke(request) ?: MockResponse(404)
                }
            }
        web.start()
    }

    @AfterEach
    fun stop() {
        web.close()
    }

    private val origin get() = web.url("/").toString().trimEnd('/')

    private fun json(
        text: String,
        status: Int = 200,
    ) = MockResponse
        .Builder()
        .code(status)
        .setHeader("content-type", "application/json")
        .body(text)
        .build()

    private fun client(
        path: String = "",
        signedIn: HomeAssistantSignIn? = signIn,
    ) = WaymarkClient(OkHttpClient(), ServerAddress.kept("$origin$path/")!!, cookies) { signedIn }

    /** Have Home Assistant be in front, with a session that ended. */
    private fun homeAssistant(session: String = """{"id":1,"type":"result","result":{"session":"new"}}""") {
        answers["$INGRESS/api/notifications"] = { request ->
            if (request.headers["cookie"].orEmpty().contains("ingress_session=new")) {
                json("""{"waiting":[],"coming":[]}""")
            } else {
                MockResponse(401, body = "401: Unauthorized")
            }
        }
        answers["/auth/token"] = { json("""{"access_token":"access"}""") }
        answers["/api/websocket"] = {
            MockResponse.Builder().webSocketUpgrade(FakeHomeAssistant(session)).build()
        }
    }

    @Test
    fun `reads what to notify of, signed in as the page is`() {
        cookies.sent = "waymark_session=s"
        answers["/api/notifications"] = {
            json(
                """{"waiting":[{"id":"a","at":"2026-12-17T10:00:00.000Z","title":"T","body":"B",
                "taskId":null,"completions":null,"snoozable":true,"later":1}],"coming":[]}""",
            )
        }
        val notices = client().notices(72)
        assertEquals(
            listOf(Notice("a", "2026-12-17T10:00:00.000Z", "T", "B", snoozable = true)),
            notices.waiting,
        )
        assertEquals("72", asked.single().url.queryParameter("hours"))
        assertEquals("waymark_session=s", asked.single().headers["cookie"])
        assertEquals("android", asked.single().headers["x-waymark-client"])
    }

    @Test
    fun `sends an answer`() {
        answers["/api/notifications/a/answer"] = { json("""{"answered":true}""") }
        val notice = Notice("a", "2026-12-17T10:00:00Z", "T", "B", completions = 3)
        client().answer(Answer.complete(notice))
        client().answer(Answer.snooze(notice, "2h", notice.instant))
        client().answer(Answer.snooze(notice, notice.instant))
        assertEquals(
            listOf(
                """{"action":"complete","completions":3}""",
                """{"action":"snooze","phrase":"2h","at":"2026-12-17T10:00:00Z"}""",
                """{"action":"snooze","until":"2026-12-17T10:00:00Z"}""",
            ),
            asked.map { it.body?.utf8() },
        )
    }

    @Test
    fun `tells the reasons apart`() {
        answers["/api/notifications"] = { json("""{"error":{"code":"x","message":"Sign in"}}""", 401) }
        assertFailsWith<SignedOutException> { client().notices(1) }
        answers["/api/notifications"] = { json("""{"error":{"code":"x","message":"Not a number"}}""", 400) }
        assertEquals("Not a number", assertFailsWith<RefusedException> { client().notices(1) }.message)
        answers["/api/notifications"] = { MockResponse(502) }
        assertFailsWith<OfflineException> { client().notices(1) }
        answers["/api/notifications"] = { json("[]") }
        assertFailsWith<OfflineException> { client().notices(1) }
        web.close()
        assertFailsWith<OfflineException> { client().notices(1) }
    }

    @Test
    fun `has Home Assistant renew its session, and asks again`() {
        homeAssistant()
        assertEquals(Notices(), client(INGRESS).notices(1))
        assertEquals("ingress_session=new; Path=/api/hassio_ingress/; SameSite=Strict", cookies.kept)
        val form = asked.single { it.url.encodedPath == "/auth/token" }.body?.utf8()
        assertEquals("grant_type=refresh_token&refresh_token=refresh&client_id=client", form)
    }

    @Test
    fun `is signed out once Home Assistant ends the sign-in, or has none`() {
        homeAssistant()
        assertFailsWith<SignedOutException> { client(INGRESS, null).notices(1) }
        answers["/auth/token"] = { json("""{"error":"invalid_grant"}""", 400) }
        assertFailsWith<SignedOutException> { client(INGRESS).notices(1) }
        answers["/auth/token"] = { json("{}", 403) }
        assertEquals(403, assertFailsWith<RefusedException> { client(INGRESS).notices(1) }.status)
        answers["/auth/token"] = { MockResponse(503) }
        assertFailsWith<OfflineException> { client(INGRESS).notices(1) }
    }

    @Test
    fun `gives up when Home Assistant gives no session`() {
        homeAssistant("""{"id":1,"type":"result","error":{"code":"unknown"}}""")
        assertFailsWith<RefusedException> { client(INGRESS).notices(1) }
        answers["/api/websocket"] = { MockResponse(500) }
        assertFailsWith<OfflineException> { client(INGRESS).notices(1) }
    }

    @Test
    fun `finds out what is at an address`() {
        val search = ServerSearch(OkHttpClient())
        val server = ServerAddress.typed(origin)!!
        assertEquals(ServerSearch.Found.Nothing, search.lookAt(server))
        answers["/manifest.json"] = { json("""{"name":"Home Assistant"}""") }
        assertEquals(
            "$origin/app/5c701e3b_waymark?waymark-full-page",
            assertIs<ServerSearch.Found.HomeAssistant>(search.lookAt(server)).start,
        )
        answers["/api/health"] = { json("""{"status":"ok","version":"1.0.0"}""") }
        assertEquals(ServerSearch.Found.Waymark(server), search.lookAt(server))
        web.close()
        assertFailsWith<OfflineException> { search.lookAt(server) }
    }

    @Test
    fun `reads the sign-in that Home Assistant's page keeps`() {
        val server = ServerAddress.kept("https://ha.test$INGRESS/")!!
        val tokens = """{"refresh_token":"refresh","clientId":"client","hassUrl":"https://ha.test"}"""
        val page = "x=1; waymark_full_page=1a_waymark"
        assertEquals(signIn, HomeAssistantSignIn.read(tokens, page, server))
        assertNull(HomeAssistantSignIn.read(null, page, server))
        assertNull(HomeAssistantSignIn.read(tokens, null, server))
        assertNull(HomeAssistantSignIn.read("null", page, server))
        assertNull(HomeAssistantSignIn.read(tokens.replace("ha.test", "other.test"), page, server))
        assertTrue(server.isInHomeAssistant)
        assertEquals(signIn, HomeAssistantSignIn.kept(signIn.toText()))
        assertNull(HomeAssistantSignIn.kept("anything else"))
    }

    /** Cookies of a page. */
    private class FakeCookies : PageCookies {
        var sent: String? = null
        var kept: String? = null

        override fun of(address: String): String? = kept ?: sent

        override fun keep(
            address: String,
            cookie: String,
        ) {
            kept = cookie
        }
    }

    /** Home Assistant's side of its connection. */
    private class FakeHomeAssistant(
        private val session: String,
    ) : WebSocketListener() {
        override fun onOpen(
            webSocket: WebSocket,
            response: okhttp3.Response,
        ) {
            webSocket.send("""{"type":"auth_required"}""")
        }

        override fun onMessage(
            webSocket: WebSocket,
            text: String,
        ) {
            val isKnown = JsonTexts.at(text, "access_token") == "access"
            webSocket.send(if (isKnown) """{"type":"auth_ok"}""" else session)
        }
    }

    private companion object {
        const val INGRESS = "/api/hassio_ingress/a-B_9"
    }
}
