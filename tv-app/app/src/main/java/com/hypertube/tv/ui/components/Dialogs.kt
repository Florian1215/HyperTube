@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent

@Composable
fun HtDialog(onDismiss: () -> Unit, title: String?, maxWidth: Dp = 720.dp, content: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            modifier = Modifier
                .widthIn(max = maxWidth)
                .padding(32.dp)
                .glass(HtShapes.Panel, LocalScreenGlass.current, dense = true)
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            if (title != null)
                Text(title.uppercase(), style = HtText.Section.copy(fontSize = 20.sp, lineHeight = 26.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
            content()
        }
    }
}

data class MenuAction(
    val label: String,
    val icon: ImageVector? = null,
    val value: String? = null,
    val selected: Boolean = false,
    val keepOpen: Boolean = false,
    val onClick: () -> Unit,
)

private val MENU_HEIGHT = 400.dp

@Composable
fun ActionMenu(title: String?, actions: List<MenuAction>, onDismiss: () -> Unit) {
    val first = remember { FocusRequester() }
    val initial = remember { actions.indexOfFirst { it.selected }.coerceAtLeast(0) }
    var okPressed by remember { mutableStateOf(false) }

    HtDialog(onDismiss = onDismiss, title = title, maxWidth = 480.dp) {
        Column(
            Modifier.onPreviewKeyEvent { event ->
                if (event.key != Key.DirectionCenter && event.key != Key.Enter && event.key != Key.NumPadEnter)
                    return@onPreviewKeyEvent false
                if (event.type == KeyEventType.KeyDown && event.nativeKeyEvent.repeatCount == 0)
                    okPressed = true
                !okPressed
            }.heightIn(max = MENU_HEIGHT).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            actions.forEachIndexed { index, action ->
                FocusSurface(
                    onClick = {
                        action.onClick()
                        if (!action.keepOpen)
                            onDismiss()
                    },
                    modifier = Modifier.fillMaxWidth().then(if (index == initial) Modifier.focusRequester(first) else Modifier),
                    shape = HtShapes.Button,
                    focusedScale = 1.02f,
                    focusedContainerColor = LocalAccent.current,
                    focusedContentColor = HtColors.Black,
                ) {
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (action.icon != null) {
                            HtIcon(action.icon)
                            Spacer(Modifier.width(14.dp))
                        }
                        Text(action.label, style = if (action.selected) HtText.Bold else HtText.Body, modifier = Modifier.weight(1f))
                        if (action.value != null)
                            Text(action.value, style = HtText.Small, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 14.dp).widthIn(max = 200.dp))
                    }
                }
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

@Composable
fun CenteredMessage(text: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Box(modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(text, style = HtText.Body, color = HtColors.Gray)
            action?.invoke()
        }
    }
}
