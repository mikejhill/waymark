package io.github.mikejhill.waymark.app

import android.os.Bundle
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** The server the app is tested with, as any other program sees it. */
internal class Server(
    told: Bundle,
) {
    /** Where it is. */
    val address: String = said(told, "waymarkAddress")

    /** Who has the account. */
    val name: String = said(told, "waymarkName")

    /** How they sign in. */
    val password: String = said(told, "waymarkPassword").replace('+', ' ')

    private val token = said(told, "waymarkToken")

    /** Add a task from a line. */
    fun add(line: String) {
        ask("POST", "tasks", JSONObject().put("line", line))
    }

    /** Whether there is a task with a title and a status, either `open` or `completed`. */
    fun has(
        title: String,
        status: String,
    ): Boolean {
        val query = URLEncoder.encode("search: $title", Charsets.UTF_8.name())
        val found = ask("GET", "tasks?status=$status&query=$query").getJSONArray("items")
        return (0 until found.length()).any { found.getJSONObject(it).getString("title") == title }
    }

    private fun ask(
        method: String,
        path: String,
        body: JSONObject? = null,
    ): JSONObject {
        val line = URL("$address/api/v1/$path").openConnection() as HttpURLConnection
        line.requestMethod = method
        line.setRequestProperty("authorization", "Bearer $token")
        if (body != null) {
            line.doOutput = true
            line.setRequestProperty("content-type", "application/json")
            line.outputStream.use { it.write(body.toString().toByteArray()) }
        }
        check(line.responseCode in OK) { "$method $path answered ${line.responseCode}" }
        return JSONObject(line.inputStream.bufferedReader().use { it.readText() })
    }

    private fun said(
        told: Bundle,
        name: String,
    ): String =
        checkNotNull(told.getString(name)) { "Run these with pnpm e2e:android, which tells the $name" }

    private companion object {
        val OK = 200..299
    }
}
