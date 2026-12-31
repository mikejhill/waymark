package io.github.mikejhill.waymark.storage

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import androidx.test.core.app.ApplicationProvider
import io.github.mikejhill.waymark.core.Connection
import io.github.mikejhill.waymark.core.HomeAssistantSignIn
import io.github.mikejhill.waymark.core.NoticeBook
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull

@RunWith(RobolectricTestRunner::class)
internal class PreferenceShelvesTest {
    private val preferences: SharedPreferences =
        ApplicationProvider.getApplicationContext<Context>().getSharedPreferences(
            "test",
            Context.MODE_PRIVATE,
        )
    private val signIn = HomeAssistantSignIn("a-secret", "https://ha.test/", "1_waymark")
    private var key = newKey()
    private val signIns = EncryptedSignInShelf(preferences) { key }

    @Test
    fun keepsTheBook() {
        val shelf = PreferenceBookShelf(preferences)
        assertEquals(NoticeBook(), shelf.read())
        val book = NoticeBook.of("""{"shown":["a@1"],"isBegun":true}""")
        shelf.write(book)
        assertEquals(book, PreferenceBookShelf(preferences).read())
    }

    @Test
    fun keepsTheConnectionUntilThereIsNone() {
        val shelf = PreferenceConnectionShelf(preferences)
        assertNull(shelf.read())
        shelf.write(Connection.kept("https://ha.test/api/hassio_ingress/a/", "https://ha.test/app/1"))
        assertEquals("https://ha.test/api/hassio_ingress/a/", shelf.read()?.opening)
        assertEquals("https://ha.test/app/1", shelf.read()?.start)
        shelf.write(null)
        assertNull(shelf.read())
    }

    @Test
    fun keepsTheSignInWhereItCannotBeRead() {
        assertNull(signIns.read())
        signIns.write(signIn)
        assertEquals(signIn, signIns.read())
        assertFalse(preferences.all.toString().contains("a-secret"))
        signIns.write(null)
        assertNull(signIns.read())
    }

    @Test
    fun hasNoSignInOnceTheKeyIsGone() {
        signIns.write(signIn)
        key = newKey()
        assertNull(signIns.read())
    }

    @Test
    fun hasNoSignInWhenWhatWasKeptIsDamaged() {
        listOf("", "AAAA", "not base64!").forEach { kept ->
            preferences.edit { putString("sign-in", kept) }
            assertNull(signIns.read(), kept)
        }
    }

    private fun newKey(): SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
}
