package io.github.mikejhill.waymark.app

/** Knows whether someone is looking at Waymark. */
internal class Watch {
    @Volatile
    var isOn: Boolean = false
}
