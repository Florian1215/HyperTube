@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Star
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.Media
import com.hypertube.tv.data.MediaDetails
import com.hypertube.tv.data.PERM_RECOMMEND
import com.hypertube.tv.data.SERIES
import com.hypertube.tv.data.WATCH_PAUSED
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.currentUser
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent
import com.hypertube.tv.util.formatDate
import kotlinx.coroutines.launch

val CARD_WIDTH: Dp = 248.dp

val CardBorder: BorderStroke @Composable get() = BorderStroke(1.dp, HtColors.DBlack.copy(alpha = 0.35f))

private val CardTitle = HtText.Title.copy(fontSize = 34.sp, lineHeight = 34.sp)
private val CardSmall = HtText.Small.copy(fontSize = 12.sp, lineHeight = 16.sp)

@Composable
fun MediaCard(
    media: Media?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    onLongClick: (() -> Unit)? = null,
    showEpisode: Boolean = false,
    showProgress: Boolean = true,
    label: String? = null,
    titleStyle: TextStyle = CardTitle,
    inHistory: Boolean = false,
    stars: Double? = null,
    liked: Boolean = false,
) {
    if (media == null) {
        Placeholder(modifier.aspectRatio(10f / 7f))
        return
    }
    val episode = if (showEpisode) media.episode else null
    var focused by remember { mutableStateOf(false) }
    val watchedAt = if (inHistory && focused && label == null) formatDate(media.watchedAt) else null

    FocusSurface(
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = modifier.aspectRatio(10f / 7f).onFocusChanged { focused = it.isFocused },
        border = CardBorder,
        focusedBorder = BorderStroke(3.dp, LocalAccent.current),
    ) {
        NetworkImage(episode?.posterUrl ?: media.backdropUrl, Modifier.fillMaxSize(), contentDescription = media.title)
        if (showProgress && media.complete)
            Box(Modifier.fillMaxSize().background(CompleteColor)) {
                if (!inHistory)
                    HtIcon(HtIcons.Eye, size = 20.dp, tint = HtColors.White, modifier = Modifier.align(Alignment.TopEnd).padding(10.dp))
            }
        else
            Box(Modifier.fillMaxSize().background(BottomGradient))
        if (watchedAt != null)
            Row(
                Modifier.align(Alignment.TopEnd).padding(10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                HtIcon(if (media.rewatch == true) HtIcons.Rewatch else HtIcons.Eye, size = 20.dp, tint = HtColors.White)
                Text(watchedAt, style = HtText.Bold.copy(fontSize = 14.sp, lineHeight = 18.sp), color = HtColors.White)
            }
        Column(
            modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (label != null)
                Text(label, style = CardSmall, color = HtColors.White.copy(alpha = 0.7f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (episode != null)
                Text(stringResource(R.string.serie_season_episode, episode.seasonNumber, episode.episodeNumber), style = CardSmall, color = HtColors.White.copy(alpha = 0.7f))
            CompositionLocalProvider(LocalContentColor provides HtColors.White) {
                BigTitle(media.title, exponent = media.year, style = titleStyle)
                if (stars != null || liked)
                    Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        stars?.let { Stars(it, size = 14.dp) }
                        OpinionBadges(liked, commented = false)
                    }
            }
        }
        if (showProgress && !media.complete && media.pourcent > 0)
            ProgressLine((media.pourcent / 100).toFloat(), Modifier.align(Alignment.BottomCenter))
    }
}

data class MenuTarget(
    val media: Media,
    val season: Int? = null,
    val episode: Int? = null,
    val complete: Boolean = media.complete,
    val pourcent: Double = media.pourcent,
    val progress: Double = media.progress,
    val title: String = media.title,
    val watchedAt: String? = media.watchedAt,
) {
    val isWholeSeries get() = media.type == SERIES && episode == null
}

fun Media.menuTarget(showEpisode: Boolean = false) =
    if (showEpisode && episode != null) MenuTarget(this, episode.seasonNumber, episode.episodeNumber) else MenuTarget(this)

private enum class MenuStep { Actions, Log, Feature }

@Composable
fun MediaMenu(target: MenuTarget, onDismiss: () -> Unit, onChanged: () -> Unit = {}) {
    val container = LocalAppContainer.current
    val repository = container.repository
    val user by currentUser()
    val context = LocalContext.current
    var step by remember { mutableStateOf(MenuStep.Actions) }
    val media = target.media

    if (user == null) {
        LaunchedEffect(Unit) { onDismiss() }
        return
    }

    fun perform(error: Int? = null, action: suspend () -> Unit) {
        container.scope.launch {
            runCatching { action() }
                .onSuccess {
                    repository.notifyChanged()
                    onChanged()
                }
                .onFailure {
                    val text = container.errorText(it)
                    container.notify(if (error == null) text else context.getString(error, text))
                }
        }
    }

    when (step) {
        MenuStep.Actions -> ActionMenu(title = target.title, actions = mediaActions(target, user?.hasPerm(PERM_RECOMMEND) == true, ::perform) { step = it }, onDismiss = onDismiss)
        MenuStep.Feature -> FeatureDialog(media, onDismiss = onDismiss)
        MenuStep.Log -> LogDialog(target.title, watchedBefore = target.complete, onDismiss = onDismiss, onSave = { watchedAt, rewatch ->
            perform(R.string.error_progress) { repository.logView(media.type, media.id, watchedAt, rewatch, target.season, target.episode) }
        })
    }
}

@Composable
private fun mediaActions(target: MenuTarget, canFeature: Boolean, perform: (Int?, suspend () -> Unit) -> Unit, onStep: (MenuStep) -> Unit): List<MenuAction> {
    val repository = LocalAppContainer.current.repository
    val media = target.media
    val inWatchlist = media.inWatchlist == true
    val paused = media.watchState == WATCH_PAUSED
    val isSeries = media.type == SERIES
    val deletesLog = target.watchedAt != null && !target.isWholeSeries
    val clear = { perform(R.string.error_progress) { repository.deleteProgress(media.type, media.id, target.season, target.episode) } }

    return buildList {
        if (media.requested)
            add(MenuAction(stringResource(R.string.media_hide_continue), Icons.Default.Close) { perform(null) { repository.hideFromContinue(media.type, media.id) } })
        if (media.watchState != null)
            add(MenuAction(stringResource(if (paused) R.string.media_resume_series else R.string.media_pause_series), if (paused) HtIcons.Play else HtIcons.Pause) {
                perform(null) { repository.setPaused(media.id, !paused) }
            })
        add(MenuAction(stringResource(if (inWatchlist) R.string.media_remove_watchlist else R.string.media_add_watchlist), if (inWatchlist) HtIcons.BookmarkFilled else HtIcons.Bookmark) {
            perform(R.string.error_watchlist) { repository.setWatchlist(media.type, media.id, !inWatchlist) }
        })
        if (!target.isWholeSeries)
            add(MenuAction(stringResource(if (isSeries) R.string.media_log_episode else R.string.media_log_movie), Icons.Default.DateRange, keepOpen = true) { onStep(MenuStep.Log) })
        if (canFeature)
            add(MenuAction(stringResource(R.string.media_set_feature), Icons.Default.Star, keepOpen = true) { onStep(MenuStep.Feature) })
        if (target.complete)
            add(MenuAction(
                stringResource(when {
                    !deletesLog -> R.string.media_set_not_watched
                    isSeries -> R.string.media_delete_log_episode
                    else -> R.string.media_delete_log_movie
                }),
                if (deletesLog) Icons.Default.Delete else HtIcons.Eye,
                onClick = clear,
            ))
        else
            add(MenuAction(stringResource(R.string.media_set_watched), Icons.Default.Check) {
                perform(R.string.error_progress) { repository.updateProgress(media.type, media.id, 0.0, 100.0, true, target.progress > 0, target.season, target.episode) }
            })
        if (!target.complete && target.pourcent > 0 && target.pourcent < 100)
            add(MenuAction(stringResource(R.string.media_clear_progress), Icons.Default.Delete, onClick = clear))
    }
}

@Composable
fun FeatureDialog(media: Media, onDismiss: () -> Unit, details: MediaDetails? = null) {
    val container = LocalAppContainer.current
    val repository = container.repository
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var loaded by remember { mutableStateOf(details) }
    var feature by remember { mutableStateOf(details?.feature ?: true) }
    var backdrop by remember { mutableStateOf(details?.backdropUrl) }

    LaunchedEffect(media.id) {
        if (loaded == null)
            runCatching { repository.media(media.type, media.id) }.onSuccess {
                loaded = it
                feature = it.feature
                backdrop = it.backdropUrl
            }.onFailure { container.notify(container.errorText(it)) }
    }

    HtDialog(onDismiss = onDismiss, title = stringResource(R.string.feature_title), maxWidth = 860.dp) {
        val current = loaded
        HtChip(stringResource(R.string.feature_toggle), selected = feature, onClick = { feature = !feature })
        Text(stringResource(R.string.feature_choose_backdrop), style = HtText.Label)
        if (current == null)
            Placeholder(Modifier.fillMaxWidth().height(160.dp))
        else
            LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp), contentPadding = PaddingValues(8.dp)) {
                itemsIndexed(current.backdropsUrl.ifEmpty { listOfNotNull(current.backdropUrl) }) { _, url ->
                    FocusSurface(
                        onClick = { backdrop = url },
                        modifier = Modifier.width(240.dp).aspectRatio(16f / 9f),
                        border = if (url == backdrop) BorderStroke(3.dp, HtColors.DBlack) else CardBorder,
                        focusedBorder = BorderStroke(3.dp, LocalAccent.current),
                    ) {
                        NetworkImage(url, Modifier.fillMaxSize())
                        if (url == backdrop)
                            HtIcon(Icons.Default.Check, size = 28.dp, modifier = Modifier.align(Alignment.Center))
                    }
                }
            }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            HtButton(stringResource(R.string.feature_save), enabled = current != null, onClick = {
                scope.launch {
                    runCatching { repository.setFeature(media.type, media.id, feature, backdrop) }
                        .onSuccess {
                            repository.notifyChanged()
                            onDismiss()
                        }
                        .onFailure { container.notify(container.errorText(it)) }
                }
            })
            HtButton(stringResource(R.string.cancel), onClick = onDismiss, variant = ButtonVariant.Outline)
        }
    }
}
