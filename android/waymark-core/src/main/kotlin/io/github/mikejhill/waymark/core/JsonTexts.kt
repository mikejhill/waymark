package io.github.mikejhill.waymark.core

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Reads JSON that something else wrote. */
internal object JsonTexts {
    /** Takes what it knows, so that a newer server can say more. */
    val lenient: Json = Json { ignoreUnknownKeys = true }

    /** The text under some names, one inside the other, or null when it is not there. */
    fun at(
        json: String,
        vararg names: String,
    ): String? {
        val whole: JsonElement? =
            try {
                Json.parseToJsonElement(json)
            } catch (_: SerializationException) {
                null
            }
        val found = names.fold(whole) { value, name -> (value as? JsonObject)?.get(name) }
        return (found as? JsonPrimitive)?.takeIf { it.isString }?.content
    }
}
