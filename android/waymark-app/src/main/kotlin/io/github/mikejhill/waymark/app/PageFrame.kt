package io.github.mikejhill.waymark.app

import android.content.Context
import android.graphics.Color
import android.view.LayoutInflater
import android.view.View
import android.view.Window
import android.widget.Button
import android.widget.FrameLayout
import android.widget.FrameLayout.LayoutParams
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import io.github.mikejhill.waymark.page.PageProblem

/** Holds the page clear of the clock, the keyboard, and the edges of the screen, or says why there is none. */
internal class PageFrame(
    private val context: Context,
    private val page: View,
    private val window: Window,
) {
    /** What the activity shows. */
    val view = FrameLayout(context)

    private val problem: View by lazy {
        LayoutInflater.from(context).inflate(R.layout.problem, view, false).also(view::addView)
    }

    /** Try the page again. */
    var onRetry: () -> Unit = {}

    /** Choose another address. */
    var onChange: () -> Unit = {}

    init {
        view.addView(page, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        ViewCompat.setOnApplyWindowInsetsListener(view) { frame, insets ->
            val taken = insets.getInsets(EDGES)
            frame.setPadding(taken.left, taken.top, taken.right, taken.bottom)
            // The page would make room for them again.
            WindowInsetsCompat.CONSUMED
        }
    }

    /** Color what is around the page as the page is, with a clock that can be read on it. */
    fun paint(rgb: Int) {
        val color = OPAQUE or rgb
        view.setBackgroundColor(color)
        val isLight = Color.luminance(color) > MIDDLE
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = isLight
            isAppearanceLightNavigationBars = isLight
        }
    }

    /** Show the page. */
    fun showPage() {
        page.visibility = View.VISIBLE
        problem.visibility = View.GONE
    }

    /** Say why there is no page, and what to do. */
    fun showProblem(
        why: PageProblem,
        address: String,
    ) {
        page.visibility = View.INVISIBLE
        // The page may have been dark on a phone that is light, or the other way around.
        paint(context.getColor(R.color.paper))
        problem.visibility = View.VISIBLE
        problem.findViewById<TextView>(R.id.problem_title).setText(titleOf(why))
        problem.findViewById<TextView>(R.id.problem_text).text = textOf(why, address)
        problem.findViewById<Button>(R.id.retry).apply {
            isEnabled = true
            setOnClickListener {
                isEnabled = false
                onRetry()
            }
        }
        problem.findViewById<Button>(R.id.change).setOnClickListener { onChange() }
    }

    private fun titleOf(why: PageProblem): Int =
        when (why) {
            PageProblem.Offline -> R.string.offline_title
            PageProblem.Untrusted -> R.string.untrusted_title
            PageProblem.Refused -> R.string.refused_title
            is PageProblem.Trouble -> R.string.trouble_title
        }

    private fun textOf(
        why: PageProblem,
        address: String,
    ): String =
        when (why) {
            PageProblem.Offline -> context.getString(R.string.offline_text, address)
            PageProblem.Untrusted -> context.getString(R.string.untrusted_text, address)
            PageProblem.Refused -> context.getString(R.string.refused_text, address)
            is PageProblem.Trouble -> context.getString(R.string.trouble_text, address, why.status)
        }

    private companion object {
        val EDGES =
            WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or
                WindowInsetsCompat.Type.ime()
        const val OPAQUE = 0xFF shl 24
        const val MIDDLE = 0.5f
    }
}
