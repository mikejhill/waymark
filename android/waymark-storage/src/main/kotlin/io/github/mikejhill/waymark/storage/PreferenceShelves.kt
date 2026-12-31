package io.github.mikejhill.waymark.storage

import android.content.SharedPreferences
import androidx.core.content.edit
import io.github.mikejhill.waymark.core.BookShelf
import io.github.mikejhill.waymark.core.Connection
import io.github.mikejhill.waymark.core.ConnectionShelf
import io.github.mikejhill.waymark.core.NoticeBook

/** Keeps the book of notifications in the app's preferences. */
public class PreferenceBookShelf(
    private val preferences: SharedPreferences,
) : BookShelf {
    override fun read(): NoticeBook = NoticeBook.of(preferences.getString(BOOK, null).orEmpty())

    override fun write(book: NoticeBook) {
        preferences.edit { putString(BOOK, book.toText()) }
    }

    private companion object {
        const val BOOK = "book"
    }
}

/** Keeps the connection in the app's preferences. */
public class PreferenceConnectionShelf(
    private val preferences: SharedPreferences,
) : ConnectionShelf {
    override fun read(): Connection? =
        preferences.getString(PAGE, null)?.let { Connection.kept(it, preferences.getString(START, null)) }

    override fun write(connection: Connection?) {
        preferences.edit {
            putString(PAGE, connection?.server?.page)
            putString(START, connection?.start)
        }
    }

    private companion object {
        const val PAGE = "page"
        const val START = "start"
    }
}
