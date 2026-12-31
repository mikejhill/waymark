package io.github.mikejhill.waymark.app

import android.app.Application
import android.content.Context

/** The app, which everything Android starts finds its parts in. */
internal open class WaymarkApp : Application() {
    /** The parts, put together when the first is needed. */
    val container: AppContainer by lazy(::assemble)

    /** Put the parts together; tests put in others. */
    protected open fun assemble(): AppContainer = AppContainer(this)
}

/** The app's parts, from anything that Android started. */
internal val Context.container: AppContainer get() = (applicationContext as WaymarkApp).container
