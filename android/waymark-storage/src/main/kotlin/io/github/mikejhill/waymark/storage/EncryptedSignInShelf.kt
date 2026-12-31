package io.github.mikejhill.waymark.storage

import android.content.SharedPreferences
import android.util.Base64
import androidx.core.content.edit
import io.github.mikejhill.waymark.core.HomeAssistantSignIn
import io.github.mikejhill.waymark.core.SignInShelf
import java.security.GeneralSecurityException
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Gives the key that the sign-in is kept with. */
public fun interface SecretKeys {
    /** The key; made when there is none yet. */
    @Throws(GeneralSecurityException::class)
    public fun key(): SecretKey
}

/** Keeps the sign-in to Home Assistant encrypted: it opens a whole house. */
public class EncryptedSignInShelf(
    private val preferences: SharedPreferences,
    private val keys: SecretKeys,
) : SignInShelf {
    override fun read(): HomeAssistantSignIn? {
        val kept = preferences.getString(SIGN_IN, null) ?: return null
        return try {
            HomeAssistantSignIn.kept(decrypt(Base64.decode(kept, Base64.NO_WRAP)))
        } catch (_: GeneralSecurityException) {
            // The key is gone, as after the phone was set up from another one: sign in again.
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    override fun write(signIn: HomeAssistantSignIn?) {
        val kept = signIn?.let { Base64.encodeToString(encrypt(it.toText()), Base64.NO_WRAP) }
        preferences.edit { putString(SIGN_IN, kept) }
    }

    private fun encrypt(text: String): ByteArray {
        val cipher = Cipher.getInstance(METHOD).apply { init(Cipher.ENCRYPT_MODE, keys.key()) }
        return cipher.iv + cipher.doFinal(text.toByteArray())
    }

    private fun decrypt(bytes: ByteArray): String {
        require(bytes.size > IV_BYTES) { "Too short to have been encrypted here" }
        val start = GCMParameterSpec(TAG_BITS, bytes, 0, IV_BYTES)
        val cipher = Cipher.getInstance(METHOD).apply { init(Cipher.DECRYPT_MODE, keys.key(), start) }
        return String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES), Charsets.UTF_8)
    }

    private companion object {
        const val SIGN_IN = "sign-in"
        const val METHOD = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
        const val TAG_BITS = 128
    }
}
