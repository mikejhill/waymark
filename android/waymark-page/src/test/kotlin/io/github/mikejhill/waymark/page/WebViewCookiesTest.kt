package io.github.mikejhill.waymark.page

import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import kotlin.test.assertEquals
import kotlin.test.assertNull

@RunWith(RobolectricTestRunner::class)
internal class WebViewCookiesTest {
    private val cookies = WebViewCookies()

    @Test
    fun sharesCookiesWithThePageUntilTheyAreCleared() {
        cookies.keep("https://tasks.example.com/", "session=a")
        assertEquals("session=a", cookies.of("https://tasks.example.com/"))
        cookies.clear()
        assertNull(cookies.of("https://tasks.example.com/"))
    }
}
