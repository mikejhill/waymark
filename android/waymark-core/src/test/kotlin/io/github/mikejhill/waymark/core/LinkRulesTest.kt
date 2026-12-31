package io.github.mikejhill.waymark.core

import io.github.mikejhill.waymark.core.LinkRules.Way
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import kotlin.test.assertEquals

internal class LinkRulesTest {
    private val rules = LinkRules(ServerAddress.kept("https://ha.test/api/hassio_ingress/a/")!!)

    @ParameterizedTest
    @CsvSource(
        // address, page it is on, whether nobody pressed it, way
        "https://ha.test/api/hassio_ingress/a/#/inbox, https://ha.test/x, false, HERE",
        "https://ha.test/auth/authorize, , false, HERE",
        "https://ha.test, , false, HERE",
        "https://ha.test/api/hassio_ingress/a/api/files/1, https://ha.test/x, false, FILE",
        "https://example.com/, https://ha.test/x, false, BROWSER",
        "https://ha.test.example.com/, https://ha.test/x, false, BROWSER",
        "https://ha.test:8443/, https://ha.test/x, false, BROWSER",
        "http://ha.test/, https://ha.test/x, false, BROWSER",
        "mailto:mika@example.com, https://ha.test/x, false, BROWSER",
        // A proxy's page to sign in on, and what is pressed there.
        "https://login.example.com/, https://ha.test/x, true, HERE",
        "https://login.example.com/2, https://login.example.com/, false, HERE",
    )
    fun `a link leads the right way`(
        address: String,
        from: String?,
        isRedirect: Boolean,
        way: Way,
    ) {
        assertEquals(way, rules.of(address, from, isRedirect))
    }
}
