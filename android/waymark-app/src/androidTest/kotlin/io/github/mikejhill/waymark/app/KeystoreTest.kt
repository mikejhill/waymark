package io.github.mikejhill.waymark.app

import android.content.Context
import androidx.core.content.edit
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import io.github.mikejhill.waymark.core.HomeAssistantSignIn
import io.github.mikejhill.waymark.storage.EncryptedSignInShelf
import io.github.mikejhill.waymark.storage.KeystoreKeys
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** The phone's own key store, which only a phone has. */
@RunWith(AndroidJUnit4::class)
internal class KeystoreTest {
    private val preferences =
        InstrumentationRegistry
            .getInstrumentation()
            .targetContext
            .getSharedPreferences("keystore-test", Context.MODE_PRIVATE)

    @After
    fun clear() {
        preferences.edit { clear() }
    }

    @Test
    fun keepsASignInThatOnlyThisAppCanRead() {
        val signIn = HomeAssistantSignIn("refresh", "https://home.example.com/", "abc")
        EncryptedSignInShelf(preferences, KeystoreKeys()).write(signIn)
        assertEquals(signIn, EncryptedSignInShelf(preferences, KeystoreKeys()).read())
        assertFalse(preferences.all.values.any { "refresh" in it.toString() })
    }
}
