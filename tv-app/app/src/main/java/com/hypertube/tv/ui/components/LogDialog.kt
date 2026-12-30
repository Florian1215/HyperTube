@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Check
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
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

private const val LOG_HOUR = 12

private fun LocalDate.moved(unit: ChronoUnit, step: Long): LocalDate {
    val today = LocalDate.now()
    val moved = plus(step, unit)
    return if (moved.isAfter(today)) today else moved
}

private fun LocalDate.toLogDate(): String {
    val date = if (this == LocalDate.now()) OffsetDateTime.now() else atTime(LOG_HOUR, 0).atZone(ZoneId.systemDefault()).toOffsetDateTime()
    return date.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
}

@Composable
fun LogDialog(title: String, watchedBefore: Boolean, onDismiss: () -> Unit, onSave: (watchedAt: String, rewatch: Boolean) -> Unit) {
    val first = remember { FocusRequester() }
    var date by remember { mutableStateOf(LocalDate.now()) }
    var rewatch by remember { mutableStateOf(watchedBefore) }

    HtDialog(onDismiss = onDismiss, title = stringResource(R.string.log_title), maxWidth = 520.dp) {
        Text(title, style = HtText.Bold)
        Text("${stringResource(R.string.log_date)} · ${date.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL))}", style = HtText.Body)
        DateStep(stringResource(R.string.log_day), date.dayOfMonth.toString(), Modifier.focusRequester(first)) { date = date.moved(ChronoUnit.DAYS, it) }
        DateStep(stringResource(R.string.log_month), date.month.getDisplayName(TextStyle.FULL_STANDALONE, Locale.getDefault())) { date = date.moved(ChronoUnit.MONTHS, it) }
        DateStep(stringResource(R.string.filter_year), date.year.toString()) { date = date.moved(ChronoUnit.YEARS, it) }
        DialogRow(onClick = { rewatch = !rewatch }) {
            Text(stringResource(R.string.log_rewatch), style = HtText.Body, modifier = Modifier.weight(1f))
            if (rewatch)
                HtIcon(Icons.Default.Check)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            HtButton(stringResource(R.string.save), onClick = {
                onSave(date.toLogDate(), rewatch)
                onDismiss()
            })
            HtButton(stringResource(R.string.cancel), onClick = onDismiss, variant = ButtonVariant.Outline)
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

@Composable
private fun DateStep(name: String, value: String, modifier: Modifier = Modifier, onStep: (Long) -> Unit) {
    DialogRow(
        onClick = {},
        modifier = modifier.onPreviewKeyEvent { event ->
            val step = when (event.key) {
                Key.DirectionLeft -> -1L
                Key.DirectionRight -> 1L
                else -> return@onPreviewKeyEvent false
            }
            if (event.type == KeyEventType.KeyDown)
                onStep(step)
            true
        },
    ) {
        Text(name, style = HtText.Body, modifier = Modifier.weight(1f))
        HtIcon(Icons.AutoMirrored.Filled.KeyboardArrowLeft)
        Text(value, style = HtText.Bold, textAlign = TextAlign.Center, modifier = Modifier.width(130.dp))
        HtIcon(Icons.AutoMirrored.Filled.KeyboardArrowRight)
    }
}

@Composable
fun DialogRow(onClick: () -> Unit, modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {
    FocusSurface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = HtShapes.Button,
        focusedScale = 1.02f,
        focusedContainerColor = LocalAccent.current,
        focusedContentColor = HtColors.Black,
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, content = content)
    }
}
