@file:OptIn(ExperimentalFoundationApi::class)

package com.hypertube.tv.ui.components

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.relocation.BringIntoViewResponder
import androidx.compose.foundation.relocation.bringIntoViewResponder
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtText

// The top of the next section stays visible under the stage
val STAGE_HEIGHT = 456.dp

// Top of the home and of the media page: the backdrop covers the whole width and melts into the page on the left, where the texts are,
// and at the bottom. The shades take the color of the page (a transparent black would turn gray in the light mode), so the texts follow the mode like everywhere else
@Composable
fun Stage(backdrop: String?, modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    val page = HtColors.DWhite
    val side = remember(page) { Brush.horizontalGradient(0f to page.copy(alpha = 0.94f), 0.35f to page.copy(alpha = 0.72f), 0.72f to page.copy(alpha = 0f), 1f to page.copy(alpha = 0f)) }
    val bottom = remember(page) { Brush.verticalGradient(0f to page.copy(alpha = 0.75f), 0.25f to page.copy(alpha = 0f), 0.55f to page.copy(alpha = 0f), 1f to page) }
    val glass = rememberGlassSource()

    Box(modifier.fillMaxWidth().height(STAGE_HEIGHT).bringIntoViewResponder(remember { WholeStage() })) {
        Box(Modifier.fillMaxSize().glassSource(glass)) {
            Crossfade(backdrop, animationSpec = tween(600), label = "backdrop") { url ->
                NetworkImage(url, Modifier.fillMaxSize())
            }
            Box(Modifier.fillMaxSize().background(side).background(bottom))
        }
        CompositionLocalProvider(LocalStageGlass provides glass) { content() }
    }
}


// Whatever gets the focus in the stage, the list scrolls to show all of it instead of centering a button
private class WholeStage : BringIntoViewResponder {
    // Larger than any stage, the list stops at its top
    override fun calculateRectForParent(localRect: Rect) = Rect(0f, -TOP, localRect.right, 1f - TOP)

    override suspend fun bringChildIntoView(localRect: () -> Rect?) = Unit

    private companion object {
        const val TOP = 4000f
    }
}

// The longer the title, the smaller: it takes two lines at most
fun stageTitle(title: String): TextStyle = when {
    title.length <= 18 -> HtText.Hero
    title.length <= 34 -> HtText.Hero.copy(fontSize = 54.sp, lineHeight = 52.sp)
    else -> HtText.Hero.copy(fontSize = 42.sp, lineHeight = 42.sp)
}
