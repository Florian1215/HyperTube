@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.SiteUpdate
import com.hypertube.tv.ui.components.ButtonVariant
import com.hypertube.tv.ui.components.FocusRow
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.HtDialog
import com.hypertube.tv.ui.components.NetworkImage
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.util.formatDate

private sealed interface Note {
    data class Heading(val text: String) : Note
    data class Paragraph(val text: String) : Note
    data class Picture(val url: String) : Note
}

private val PICTURE = Regex("""^!\[[^\]]*\]\(([^)\s]+)[^)]*\).*""")
private val HEADING = Regex("""^#+\s+(.*)""")
private val BULLET = Regex("""^\s*[-*]\s+""")
private val LINK = Regex("""\[([^\]]*)\]\([^)]*\)""")

private fun parseNotes(content: String): List<Note> = content.lines().filter { it.isNotBlank() }.map { line ->
    val picture = PICTURE.matchEntire(line)
    val heading = HEADING.matchEntire(line)
    when {
        picture != null -> Note.Picture(picture.groupValues[1])
        heading != null -> Note.Heading(heading.groupValues[1])
        else -> Note.Paragraph(line.replace(BULLET, "• "))
    }
}

private fun styled(text: String): AnnotatedString = buildAnnotatedString {
    text.replace(LINK, "$1").split("**").forEachIndexed { index, part ->
        if (index % 2 == 1)
            withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(part) }
        else
            append(part)
    }
}

@Composable
fun UpdateDialog(update: SiteUpdate, onHide: () -> Unit, onDismiss: () -> Unit) {
    val first = remember { FocusRequester() }
    val notes = remember(update) { parseNotes(update.content) }

    HtDialog(onDismiss = onDismiss, title = stringResource(R.string.update_title, update.version), maxWidth = 780.dp) {
        formatDate(update.publishedAt)?.let { SmallText(it) }
        LazyColumn(Modifier.heightIn(max = 300.dp), contentPadding = PaddingValues(4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            itemsIndexed(notes) { index, note ->
                FocusRow(onClick = {}, focusedScale = 1f, modifier = Modifier.fillMaxWidth().then(if (index == 0) Modifier.focusRequester(first) else Modifier)) {
                    when (note) {
                        is Note.Heading -> Text(styled(note.text), style = HtText.Section, modifier = Modifier.padding(12.dp))
                        is Note.Paragraph -> Text(styled(note.text), style = HtText.Body, modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp))
                        is Note.Picture -> NetworkImage(note.url, Modifier.fillMaxWidth().height(260.dp).padding(8.dp), contentScale = ContentScale.Fit, noise = false)
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            HtButton(stringResource(R.string.close), onClick = onDismiss)
            HtButton(stringResource(R.string.update_hide), variant = ButtonVariant.Outline, onClick = {
                onHide()
                onDismiss()
            })
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}
