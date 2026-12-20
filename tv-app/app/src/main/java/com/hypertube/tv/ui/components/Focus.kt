@file:OptIn(ExperimentalComposeUiApi::class, ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent

// The TV equivalent of the website hover effect: the focused element grows and takes the accent color
@Composable
fun FocusSurface(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    onLongClick: (() -> Unit)? = null,
    enabled: Boolean = true,
    shape: Shape = HtShapes.Image,
    focusedScale: Float = 1.05f,
    containerColor: Color = Color.Transparent,
    contentColor: Color = HtColors.DBlack,
    focusedContainerColor: Color = containerColor,
    focusedContentColor: Color = contentColor,
    border: BorderStroke? = null,
    focusedBorder: BorderStroke? = border,
    // Liquid glass behind the container
    glass: Boolean = false,
    content: @Composable BoxScope.() -> Unit,
) {
    val interactions = remember { MutableInteractionSource() }
    val focused by interactions.collectIsFocusedAsState()
    val focus by animateFloatAsState(if (focused) 1f else 0f, tween(180), label = "focus")

    Surface(
        onClick = onClick,
        onLongClick = onLongClick,
        enabled = enabled,
        interactionSource = interactions,
        modifier = modifier
            .zIndex(if (focused) 1f else 0f)
            // Read while drawing only, the animation does not recompose
            .graphicsLayer {
                val scale = 1f + (focusedScale - 1f) * focus
                scaleX = scale
                scaleY = scale
            }
            .then(if (glass) Modifier.glass(shape) else Modifier),
        shape = ClickableSurfaceDefaults.shape(shape = shape),
        scale = ClickableSurfaceDefaults.scale(scale = 1f, focusedScale = 1f, pressedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = containerColor,
            contentColor = contentColor,
            focusedContainerColor = focusedContainerColor,
            focusedContentColor = focusedContentColor,
            pressedContainerColor = focusedContainerColor,
            pressedContentColor = focusedContentColor,
            disabledContainerColor = containerColor,
            disabledContentColor = HtColors.Gray,
        ),
        border = ClickableSurfaceDefaults.border(
            border = border.toBorder(shape),
            focusedBorder = focusedBorder.toBorder(shape),
            pressedBorder = focusedBorder.toBorder(shape),
        ),
        content = content,
    )
}

private fun BorderStroke?.toBorder(shape: Shape): Border = if (this == null) Border.None else Border(this, shape = shape)

enum class ButtonVariant { Primary, Outline, Ghost }

// Every focused button is filled with the accent color: the same signal everywhere, readable from the couch in both modes
@Composable
fun HtButton(
    text: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    variant: ButtonVariant = ButtonVariant.Primary,
    enabled: Boolean = true,
    onLongClick: (() -> Unit)? = null,
) {
    val accent = LocalAccent.current
    val primary = variant == ButtonVariant.Primary
    val color = if (enabled) HtColors.DBlack else HtColors.Gray

    FocusSurface(
        onClick = onClick,
        onLongClick = onLongClick,
        enabled = enabled,
        modifier = modifier,
        shape = HtShapes.Button,
        containerColor = if (primary) color else Color.Transparent,
        contentColor = if (primary) HtColors.DWhite else HtColors.DBlack,
        focusedContainerColor = accent,
        focusedContentColor = HtColors.Black,
        glass = variant == ButtonVariant.Outline,
    ) {
        Row(
            modifier = Modifier.height(BUTTON_HEIGHT).padding(horizontal = if (text == null) 11.dp else 18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (icon != null)
                HtIcon(icon, size = if (icon == HtIcons.Play || icon == HtIcons.Pause) 14.dp else 18.dp)
            if (text != null)
                Text(text.uppercase(), style = HtText.Button, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

private val BUTTON_HEIGHT = 42.dp

// RadioButton of the website: the selected one is filled. Focused, the others keep a tinted background to tell them apart
@Composable
fun HtChip(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, onLongClick: (() -> Unit)? = null) {
    val accent = LocalAccent.current

    FocusSurface(
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = modifier,
        shape = HtShapes.Button,
        containerColor = if (selected) HtColors.DBlack else Color.Transparent,
        contentColor = if (selected) HtColors.DWhite else HtColors.DBlack,
        focusedContainerColor = if (selected) accent else accent.copy(alpha = 0.25f),
        focusedContentColor = if (selected) HtColors.Black else HtColors.DBlack,
        glass = !selected,
        focusedBorder = BorderStroke(2.dp, accent),
    ) {
        Text(text.uppercase(), style = HtText.Button.copy(fontSize = 14.sp), maxLines = 1, modifier = Modifier.padding(horizontal = 16.dp, vertical = 9.dp))
    }
}

// Rows of the lists (episodes, people, users, menus): light background and accent outline while focused
@Composable
fun FocusRow(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    onLongClick: (() -> Unit)? = null,
    focusedScale: Float = 1.02f,
    content: @Composable BoxScope.() -> Unit,
) {
    FocusSurface(
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = modifier,
        shape = HtShapes.Panel,
        focusedScale = focusedScale,
        focusedContainerColor = HtColors.DWhiteLight,
        focusedBorder = BorderStroke(2.dp, LocalAccent.current),
        content = content,
    )
}

// Requester of a custom focus target (focusProperties enter, focusRestorer fallback) that knows whether its element is shown.
// The focus search crashes on a requester of an element not composed (still loading, scrolled out of a lazy row),
// orDefault then lets the focus go to the default element
class FocusEntry {
    val requester = FocusRequester()
    internal var attached = 0

    val orDefault: FocusRequester get() = if (attached > 0) requester else FocusRequester.Default
}

@Composable
fun rememberFocusEntry() = remember { FocusEntry() }

fun Modifier.focusEntry(target: FocusEntry): Modifier = focusRequester(target.requester).then(FocusEntryElement(target))

// Row of tabs: the focus enters on the active one, and left/right stay in the row instead of jumping to the top bar at its ends
fun Modifier.tabRow(active: FocusEntry): Modifier = focusProperties {
    enter = { active.orDefault }
    exit = { if (it == FocusDirection.Left || it == FocusDirection.Right) FocusRequester.Cancel else FocusRequester.Default }
}

private data class FocusEntryElement(val target: FocusEntry) : ModifierNodeElement<FocusEntryNode>() {
    override fun create() = FocusEntryNode(target)

    override fun update(node: FocusEntryNode) {
        if (node.target !== target) {
            node.onDetach()
            node.target = target
            node.onAttach()
        }
    }
}

private class FocusEntryNode(var target: FocusEntry) : Modifier.Node() {
    override fun onAttach() {
        target.attached++
    }

    override fun onDetach() {
        target.attached--
    }
}
