@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.details

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Star
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.Torrent
import com.hypertube.tv.data.WatchedBy
import com.hypertube.tv.data.best
import com.hypertube.tv.ui.components.ButtonVariant
import com.hypertube.tv.ui.components.FocusRow
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.HtDialog
import com.hypertube.tv.ui.components.HtIcon
import com.hypertube.tv.ui.components.HtIcons
import com.hypertube.tv.ui.components.OpinionBadges
import com.hypertube.tv.ui.components.ProfilePicture
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.components.Stars
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.util.formatDate
import kotlin.math.roundToInt

private class View(val viewer: WatchedBy, val date: String?, val isRewatch: Boolean)

private fun List<WatchedBy>.views(): List<View> = flatMap { viewer ->
    viewer.views.ifEmpty { listOf(null) }.let { dates -> dates.mapIndexed { index, date -> View(viewer, date, index < dates.lastIndex) } }
}.sortedByDescending { it.date.orEmpty() }

@Composable
fun WatchedByDialog(watchedBy: List<WatchedBy>, onOpen: (Int) -> Unit, onDismiss: () -> Unit) {
    val first = remember { FocusRequester() }
    val views = remember(watchedBy) { watchedBy.views() }

    HtDialog(onDismiss = onDismiss, title = stringResource(R.string.media_watched_by), maxWidth = 680.dp) {
        LazyColumn(Modifier.heightIn(max = 340.dp), verticalArrangement = Arrangement.spacedBy(4.dp), contentPadding = PaddingValues(6.dp)) {
            itemsIndexed(views) { index, view ->
                val viewer = view.viewer
                FocusRow(
                    onClick = {
                        onDismiss()
                        onOpen(viewer.id)
                    },
                    modifier = Modifier.fillMaxWidth().then(if (index == 0) Modifier.focusRequester(first) else Modifier),
                    focusedScale = 1f,
                ) {
                    Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        ProfilePicture(viewer.toUser(), size = 40.dp)
                        Text(viewer.username, style = HtText.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        OpinionBadges(viewer.hasLike, viewer.hasComment)
                        viewer.stars?.let { Stars(it, size = 14.dp) }
                        if (view.isRewatch)
                            HtIcon(HtIcons.Rewatch, size = 16.dp, contentDescription = stringResource(R.string.media_rewatch))
                        formatDate(view.date)?.let { SmallText(it) }
                    }
                }
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

@Composable
fun SourcesDialog(torrents: List<Torrent>, canSetDefault: Boolean, onPlay: (Torrent) -> Unit, onDefault: (Torrent) -> Unit, onDismiss: () -> Unit) {
    val first = remember { FocusRequester() }
    val sorted = remember(torrents) { torrents.sortedByDescending { it.seeders } }
    val best = torrents.best
    val hasDefault = torrents.any { it.isDefault }

    HtDialog(onDismiss = onDismiss, title = stringResource(R.string.source_title), maxWidth = 820.dp) {
        LazyColumn(Modifier.heightIn(max = 380.dp), verticalArrangement = Arrangement.spacedBy(6.dp), contentPadding = PaddingValues(6.dp)) {
            itemsIndexed(sorted, key = { _, torrent -> torrent.id }) { index, torrent ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FocusRow(
                        onClick = {
                            onDismiss()
                            onPlay(torrent)
                        },
                        modifier = Modifier.weight(1f).then(if (index == 0) Modifier.focusRequester(first) else Modifier),
                        focusedScale = 1f,
                    ) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(torrent.title, style = HtText.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                SmallText(sourceDetails(torrent, isAutomatic = !hasDefault && torrent == best))
                            }
                            if (torrent == best)
                                HtIcon(Icons.Default.Check)
                        }
                    }
                    if (canSetDefault) {
                        val name = stringResource(if (torrent.isDefault) R.string.source_remove_default else R.string.source_set_default)
                        HtButton(null, icon = Icons.Default.Star, variant = if (torrent.isDefault) ButtonVariant.Primary else ButtonVariant.Outline, onClick = {
                            onDismiss()
                            onDefault(torrent)
                        }, modifier = Modifier.semantics { contentDescription = name })
                    }
                }
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

@Composable
private fun sourceDetails(torrent: Torrent, isAutomatic: Boolean): String = listOfNotNull(
    torrent.quality,
    torrent.size.roundToInt().takeIf { it > 0 }?.let { stringResource(R.string.source_size, it) },
    torrent.language,
    stringResource(R.string.source_seeds, torrent.seeders),
    torrent.status,
    when {
        torrent.isDefault -> stringResource(R.string.source_default)
        isAutomatic -> stringResource(R.string.source_auto)
        else -> null
    },
).filter { it.isNotBlank() }.joinToString(" · ")
