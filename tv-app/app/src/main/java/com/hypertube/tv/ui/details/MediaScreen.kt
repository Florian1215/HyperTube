@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalComposeUiApi::class)

package com.hypertube.tv.ui.details

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.Episode
import com.hypertube.tv.data.MediaDetails
import com.hypertube.tv.data.PERM_DEFAULT_SOURCE
import com.hypertube.tv.data.People
import com.hypertube.tv.data.SERIES
import com.hypertube.tv.data.WatchedBy
import com.hypertube.tv.data.genresOf
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.Navigator
import com.hypertube.tv.ui.TopBar
import com.hypertube.tv.ui.TopBarItem
import com.hypertube.tv.ui.components.AvatarStack
import com.hypertube.tv.ui.components.BigTitle
import com.hypertube.tv.ui.components.ButtonVariant
import com.hypertube.tv.ui.components.CardBorder
import com.hypertube.tv.ui.components.CenteredMessage
import com.hypertube.tv.ui.components.ColorsBar
import com.hypertube.tv.ui.components.CompleteColor
import com.hypertube.tv.ui.components.FocusRow
import com.hypertube.tv.ui.components.FocusSurface
import com.hypertube.tv.ui.components.GenreTag
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.HtChip
import com.hypertube.tv.ui.components.HtIcon
import com.hypertube.tv.ui.components.HtIcons
import com.hypertube.tv.ui.components.MediaMenu
import com.hypertube.tv.ui.components.MenuTarget
import com.hypertube.tv.ui.components.NetworkImage
import com.hypertube.tv.ui.components.Placeholder
import com.hypertube.tv.ui.components.ProgressLine
import com.hypertube.tv.ui.components.Rating
import com.hypertube.tv.ui.components.SectionTitle
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.components.Spinner
import com.hypertube.tv.ui.components.Stage
import com.hypertube.tv.ui.components.focusEntry
import com.hypertube.tv.ui.components.menuTarget
import com.hypertube.tv.ui.components.rememberFocusEntry
import com.hypertube.tv.ui.components.stageTitle
import com.hypertube.tv.ui.components.tabRow
import com.hypertube.tv.ui.currentUser
import com.hypertube.tv.ui.home.SCREEN_PADDING
import com.hypertube.tv.ui.player.VideoPlayer
import com.hypertube.tv.ui.theme.DarkMode
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent
import com.hypertube.tv.util.formatDate
import com.hypertube.tv.util.formatRuntime
import com.hypertube.tv.util.formatTime
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class MediaDialog { WatchedBy, Sources }

@Composable
fun MediaScreen(nav: Navigator, type: String, id: String, play: Boolean = false, playEpisode: Pair<Int, Int>? = null) {
    val container = LocalAppContainer.current
    val viewModel: MediaViewModel = viewModel { MediaViewModel(container, type, id, play, playEpisode) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val user by currentUser()
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val playFocus = remember { FocusRequester() }
    var dialog by remember { mutableStateOf<MediaDialog?>(null) }
    var menu by remember { mutableStateOf<MenuTarget?>(null) }
    var seasonTab by rememberSaveable { mutableIntStateOf(-1) }
    val media = state.media
    val streamUrl = state.streamUrl
    val lifecycle = LocalLifecycleOwner.current.lifecycle

    LaunchedEffect(lifecycle, user?.id) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            viewModel.show()
            try {
                awaitCancellation()
            } finally {
                viewModel.hide()
            }
        }
    }

    if (media != null && streamUrl != null) {
        DarkMode {
            Box(Modifier.fillMaxSize()) {
                key(streamUrl, state.playerKey) {
                    VideoPlayer(
                        url = streamUrl,
                        startAt = state.resumeAt,
                        fromStart = state.fromStart,
                        runtimeMinutes = state.runtime ?: 0,
                        title = media.title,
                        seasonNumber = if (media.isSeries) state.watched.season else null,
                        episodeNumber = if (media.isSeries) state.watched.episode else null,
                        episodeName = state.episodeDetails?.name,
                        preferredAudio = user?.let { if (it.preferredLanguage == "vf") "fr" else media.originalLanguage },
                        trackProgress = user != null,
                        hasNext = state.following != null,
                        onProgress = viewModel::reportProgress,
                        onNextShown = viewModel::preloadFollowing,
                        onNext = viewModel::playFollowing,
                        onEnded = { if (media.isSeries) viewModel.playFollowing() else viewModel.closePlayer() },
                        onError = viewModel::onPlayerError,
                        onClose = { viewModel.closePlayer() },
                    )
                }
                state.playerError?.let { error -> PlayerError(media, error, onReload = viewModel::reloadPlayer, onClose = { viewModel.closePlayer() }) }
            }
        }
        return
    }

    LazyColumn(Modifier.fillMaxSize(), state = listState, verticalArrangement = Arrangement.spacedBy(24.dp)) {
        if (media == null && (state.notFound || state.error))
            item { TopBar(nav, TopBarItem.None) }
        when {
            state.notFound -> item { CenteredMessage(stringResource(if (type == SERIES) R.string.error_not_found_series else R.string.error_not_found_movie)) }
            state.error -> item {
                CenteredMessage(stringResource(R.string.error_network)) { HtButton(stringResource(R.string.retry), onClick = viewModel::load) }
            }
            media == null -> item { StageLoading(nav) }
            else -> {
                item {
                    MediaStage(
                        nav = nav,
                        media = media,
                        state = state,
                        signedIn = user != null,
                        playFocus = playFocus,
                        onPlay = { viewModel.play() },
                        onWatchlist = viewModel::toggleWatchlist,
                        onMore = { menu = stageTarget(media, state) },
                        onSources = { dialog = MediaDialog.Sources },
                        onRetry = viewModel::loadEpisodeData,
                        onStartFromBeginning = viewModel::startFromBeginning,
                        onRequest = viewModel::toggleTorrentRequest,
                        onCancel = { viewModel.closePlayer() },
                    )
                }
                item { InfoSection(media) }
                item {
                    Row(Modifier.padding(horizontal = SCREEN_PADDING), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        HtButton(stringResource(R.string.media_more_info), icon = Icons.Default.Info, variant = ButtonVariant.Outline, onClick = { nav.credits(media.type, media.id) })
                        HtButton(stringResource(R.string.comments_title), icon = HtIcons.Comment, variant = ButtonVariant.Outline, onClick = { nav.comments(media.type, media.id) })
                    }
                }
                val watchedBy = if (media.isSeries) state.episodeDetails?.watchedBy.orEmpty() else media.watchedBy
                if (watchedBy.isNotEmpty())
                    item { WatchedByRow(watchedBy, onClick = { dialog = MediaDialog.WatchedBy }) }
                if (media.cast.isNotEmpty())
                    item { CastRow(media.cast, onOpen = { nav.person(it.id) }) }
                if (media.isSeries) {
                    val tab = if (seasonTab == -1) state.watched.season else seasonTab
                    seasonsSection(media, tab, state, onTab = {
                        seasonTab = it
                        viewModel.loadSeason(it)
                    }, onEpisode = { episode ->
                        viewModel.selectEpisode(episode)
                        scope.launch {
                            listState.animateScrollToItem(0)
                            delay(150)
                            runCatching { playFocus.requestFocus() }
                        }
                    }, onMenu = { menu = it })
                } else
                    collectionSection(media, state, onOpen = { part -> nav.media(part.type, part.id) }, onMenu = { menu = it })
                item { ColorsBar(Modifier.padding(top = 16.dp)) }
            }
        }
    }

    LaunchedEffect(media != null) {
        if (media != null) {
            delay(150)
            runCatching { playFocus.requestFocus() }
        }
    }
    if (media != null && state.isSeries)
        LaunchedEffect(seasonTab, state.watched.season) { viewModel.loadSeason(if (seasonTab == -1) state.watched.season else seasonTab) }

    menu?.let { MediaMenu(it, onDismiss = { menu = null }) }
    if (media != null)
        when (dialog) {
            MediaDialog.WatchedBy -> WatchedByDialog(if (media.isSeries) state.episodeDetails?.watchedBy.orEmpty() else media.watchedBy, onOpen = { nav.user(it) }, onDismiss = { dialog = null })
            MediaDialog.Sources -> SourcesDialog(
                state.torrents,
                canSetDefault = user?.hasPerm(PERM_DEFAULT_SOURCE) == true,
                onPlay = { viewModel.play(it.id) },
                onDefault = viewModel::setDefaultSource,
                onDismiss = { dialog = null },
            )
            null -> Unit
        }
}

private fun stageTarget(media: MediaDetails, state: MediaState): MenuTarget {
    val episode = state.episodeDetails ?: return MenuTarget(media.toMedia())
    return episodeTarget(media, state.watched.season, episode)
}

private fun episodeTarget(serie: MediaDetails, season: Int, episode: Episode) = MenuTarget(
    serie.toMedia(), season, episode.episodeNumber, episode.complete, episode.pourcent, episode.progress,
    title = "S$season · E${episode.episodeNumber} ${episode.name}", watchedAt = episode.watchedAt,
)

@Composable
private fun StageLoading(nav: Navigator) {
    Stage(null) {
        TopBar(nav, TopBarItem.None)
        Column(Modifier.align(Alignment.BottomStart).padding(horizontal = SCREEN_PADDING, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Placeholder(Modifier.width(400.dp).height(60.dp))
            Placeholder(Modifier.width(260.dp).height(20.dp))
            Placeholder(Modifier.width(520.dp).height(44.dp))
            Placeholder(Modifier.width(150.dp).height(42.dp), HtShapes.Button)
        }
    }
}

@Composable
private fun MediaStage(
    nav: Navigator,
    media: MediaDetails,
    state: MediaState,
    signedIn: Boolean,
    playFocus: FocusRequester,
    onPlay: () -> Unit,
    onWatchlist: () -> Unit,
    onMore: () -> Unit,
    onSources: () -> Unit,
    onRetry: () -> Unit,
    onStartFromBeginning: () -> Unit,
    onRequest: () -> Unit,
    onCancel: () -> Unit,
) {
    Stage(state.backdrop) {
        TopBar(nav, TopBarItem.None)
        Column(Modifier.align(Alignment.BottomStart).padding(start = SCREEN_PADDING, end = SCREEN_PADDING, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            BigTitle(media.title, exponent = media.year, style = stageTitle(media.title), maxLines = 2, modifier = Modifier.widthIn(max = STAGE_TEXT_WIDTH))
            Facts(media)
            if (media.isSeries)
                Text(
                    listOfNotNull(stringResource(R.string.serie_season_episode, state.watched.season, state.watched.episode), state.episodeDetails?.name?.ifBlank { null }).joinToString(" · "),
                    style = HtText.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = STAGE_TEXT_WIDTH),
                )
            val summary = if (media.isSeries) state.episodeDetails?.overview?.ifBlank { null } ?: media.summary else media.summary
            if (summary.isNotBlank() && state.startError == null && !state.waitingResume)
                Text(summary, style = HtText.Body, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = STAGE_TEXT_WIDTH))
            state.startError?.let { StartErrorBanner(it) }
            StageStatus(state, media.isSeries)
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                val available = !state.torrentsLoading && state.best != null
                HtButton(
                    stringResource(if (state.resumeAt > 0) R.string.media_resume else R.string.media_watch),
                    icon = HtIcons.Play,
                    onClick = { if (!state.starting && !state.torrentsLoading) onPlay() },
                    modifier = Modifier.focusRequester(playFocus).graphicsLayer {
                        alpha = if (available && !state.starting) 1f else 0.6f
                        compositingStrategy = CompositingStrategy.ModulateAlpha
                    },
                )
                if (state.waitingResume)
                    HtButton(stringResource(R.string.resume_start), variant = ButtonVariant.Outline, onClick = onStartFromBeginning)
                if (state.starting)
                    HtButton(stringResource(R.string.cancel), variant = ButtonVariant.Outline, onClick = onCancel)
                if (state.sourcesFailure != null)
                    HtButton(stringResource(R.string.retry), variant = ButtonVariant.Outline, onClick = onRetry)
                if (available && !state.starting)
                    HtButton(stringResource(R.string.source_button), icon = Icons.AutoMirrored.Filled.List, variant = ButtonVariant.Outline, onClick = onSources)
                if (state.unavailable && state.torrentRequest != null)
                    HtButton(
                        stringResource(when {
                            state.torrentRequest.requested -> R.string.torrent_cancel_request
                            media.isSeries -> R.string.torrent_request_series
                            else -> R.string.torrent_request
                        }),
                        variant = ButtonVariant.Outline,
                        onClick = onRequest,
                    )
                if (signedIn)
                    HtButton(
                        stringResource(R.string.media_watchlist),
                        icon = if (media.inWatchlist == true) HtIcons.BookmarkFilled else HtIcons.Bookmark,
                        variant = ButtonVariant.Outline,
                        onClick = onWatchlist,
                    )
                if (signedIn)
                    HtButton(null, icon = Icons.Default.MoreVert, variant = ButtonVariant.Outline, onClick = onMore)
            }
        }
    }
}

private val STAGE_TEXT_WIDTH = 580.dp

@Composable
private fun Facts(media: MediaDetails) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        if (media.rating > 0)
            Rating(media.rating)
        val length = media.runtime?.takeIf { it > 0 && !media.isSeries }?.let(::formatRuntime)
        listOfNotNull(length, statusName(media)).forEach { Text(it, style = HtText.Body) }
        genresOf(media.genres).take(3).forEach { GenreTag(it.name) }
    }
}

@Composable
private fun StartErrorBanner(error: StartError) {
    Column(Modifier.widthIn(max = STAGE_TEXT_WIDTH).background(HtColors.Red, HtShapes.Image).padding(horizontal = 16.dp, vertical = 10.dp)) {
        val known = when (error.failure) {
            StartFailure.TranscodeDown -> R.string.media_transcode_down
            StartFailure.DownloadLimit -> R.string.media_download_limit
            else -> null
        }
        if (known != null)
            Text(stringResource(known), style = HtText.Bold, color = HtColors.Black)
        else {
            val message = error.message.ifBlank { stringResource(R.string.media_start_error_unknown) }
            Text(stringResource(R.string.media_start_error, message), style = HtText.Bold, color = HtColors.Black, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val advice = when (error.failure) {
                StartFailure.Offline -> R.string.media_retry_launch
                StartFailure.Busy -> R.string.retry
                else -> R.string.media_retry_other
            }
            Text(stringResource(advice), style = HtText.Small, color = HtColors.Black)
        }
    }
}

@Composable
private fun StageStatus(state: MediaState, isSeries: Boolean) {
    if (state.waitingResume) {
        Column(Modifier.widthIn(max = STAGE_TEXT_WIDTH), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(stringResource(R.string.resume_at, formatTime(state.resumeAt.toLong())), style = HtText.Bold)
            Text(stringResource(if (isSeries) R.string.resume_waiting_series else R.string.resume_waiting_movie), style = HtText.Body)
        }
        return
    }
    val text = when {
        state.starting -> if (isSeries) R.string.media_downloading_series else R.string.media_downloading_movie
        state.sourcesFailure == SourcesFailure.C411 -> R.string.media_c411_down
        state.sourcesFailure != null -> R.string.media_sources_down
        !state.unavailable -> return
        state.torrentRequest?.requested == true -> if (isSeries) R.string.torrent_requested_series else R.string.torrent_requested_movie
        else -> if (isSeries) R.string.torrent_unavailable_series else R.string.torrent_unavailable_movie
    }
    Row(Modifier.widthIn(max = STAGE_TEXT_WIDTH), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (state.starting)
            Spinner(size = 22.dp, color = LocalAccent.current)
        Text(stringResource(text), style = HtText.Bold)
    }
}

@Composable
private fun PlayerError(media: MediaDetails, error: String, onReload: () -> Unit, onClose: () -> Unit) {
    val focus = remember { FocusRequester() }

    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.8f)), contentAlignment = Alignment.Center) {
        Column(
            Modifier.widthIn(max = 560.dp).background(HtColors.Black, HtShapes.Panel)
                .border(1.dp, HtColors.Red, HtShapes.Panel).padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(stringResource(if (media.isSeries) R.string.media_error_series else R.string.media_error_movie), style = HtText.Bold, color = HtColors.Red, textAlign = TextAlign.Center)
            Text(error, style = HtText.Small, color = HtColors.WhiteLight, textAlign = TextAlign.Center)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                HtButton(stringResource(R.string.media_reload_player), onClick = onReload, modifier = Modifier.focusRequester(focus))
                HtButton(stringResource(R.string.cancel), onClick = onClose, variant = ButtonVariant.Outline)
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
}

@Composable
private fun InfoSection(media: MediaDetails) {
    val facts = listOfNotNull(
        formatDate(media.releaseDate)?.let { stringResource(R.string.media_release) to it },
        media.crew.filter { it.job == "Director" }.names()?.let { stringResource(R.string.media_directors) to it },
        media.crew.filter { it.job == "Creator" }.names()?.let { stringResource(R.string.media_creators) to it },
    )
    if (media.summary.isBlank() && facts.isEmpty())
        return
    var focused by remember { mutableStateOf(false) }

    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = SCREEN_PADDING - 16.dp)
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .background(if (focused) HtColors.DWhiteLight else Color.Transparent, HtShapes.Panel)
            .padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(48.dp),
    ) {
        if (media.summary.isNotBlank())
            Column(Modifier.weight(3f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(stringResource(R.string.media_synopsis), style = HtText.Label)
                Text(media.summary, style = HtText.Body)
            }
        if (facts.isNotEmpty())
            Column(Modifier.weight(2f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                facts.forEach { (name, value) ->
                    Column {
                        Text(name.replaceFirstChar { it.uppercase() }, style = HtText.Label)
                        Text(value, style = HtText.Body)
                    }
                }
            }
    }
}

private fun List<People>.names() = distinctBy { it.id }.joinToString(", ") { it.name }.ifBlank { null }

@Composable
private fun WatchedByRow(watchedBy: List<WatchedBy>, onClick: () -> Unit) {
    FocusRow(onClick = onClick, focusedScale = 1f, modifier = Modifier.padding(horizontal = SCREEN_PADDING - 16.dp)) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Text(stringResource(R.string.media_watched_by), style = HtText.Label)
            AvatarStack(watchedBy.map { it.toUser() }, size = 36.dp, max = 10)
        }
    }
}

@Composable
private fun CastRow(cast: List<People>, onOpen: (People) -> Unit) {
    Column {
        SectionTitle(stringResource(R.string.media_stars), Modifier.padding(horizontal = SCREEN_PADDING))
        LazyRow(Modifier.focusRestorer(), contentPadding = PaddingValues(horizontal = SCREEN_PADDING, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            items(cast.distinctBy { it.id }.take(15), key = { it.id }) { person ->
                var focused by remember { mutableStateOf(false) }
                Column(Modifier.width(112.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FocusSurface(
                        onClick = { onOpen(person) },
                        border = CardBorder,
                        focusedBorder = BorderStroke(3.dp, LocalAccent.current),
                        modifier = Modifier.fillMaxWidth().aspectRatio(4f / 5f).onFocusChanged { focused = it.isFocused },
                    ) {
                        NetworkImage(person.picture, Modifier.fillMaxSize(), contentDescription = person.name)
                        if (person.picture.isNullOrBlank())
                            Text(person.name.take(1).uppercase(), style = HtText.Title, color = HtColors.Gray, modifier = Modifier.align(Alignment.Center))
                    }
                    Column {
                        Text(person.name, style = HtText.Bold.copy(fontSize = 14.sp, lineHeight = 18.sp), maxLines = if (focused) 2 else 1, overflow = TextOverflow.Ellipsis)
                        person.character?.takeIf { it.isNotBlank() }?.let { Text(it, style = HtText.Small.copy(fontSize = 12.sp, lineHeight = 16.sp), color = HtColors.Gray, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    }
                }
            }
        }
    }
}

@Composable
private fun statusName(media: MediaDetails): String? = when (media.status) {
    null, "Released" -> null
    "Rumored" -> stringResource(R.string.status_rumored)
    "Planned" -> stringResource(R.string.status_planned)
    "In Production" -> stringResource(R.string.status_in_production)
    "Post Production" -> stringResource(R.string.status_post_production)
    "Canceled" -> stringResource(R.string.status_canceled)
    "Returning Series" -> stringResource(R.string.status_returning)
    "Ended" -> stringResource(R.string.status_ended)
    "Pilot" -> stringResource(R.string.status_pilot)
    else -> media.status
}

private fun LazyListScope.seasonsSection(
    serie: MediaDetails,
    tab: Int,
    state: MediaState,
    onTab: (Int) -> Unit,
    onEpisode: (WatchEpisode) -> Unit,
    onMenu: (MenuTarget) -> Unit,
) {
    val season = state.seasons[tab]
    val count = serie.numberOfSeasons ?: 0

    item {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            BigTitle(stringResource(R.string.serie_seasons), Modifier.padding(horizontal = SCREEN_PADDING), exponent = count.toString())
            val active = rememberFocusEntry()
            LazyRow(
                Modifier.tabRow(active),
                state = rememberLazyListState(initialFirstVisibleItemIndex = (tab - 1).coerceAtLeast(0)),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(horizontal = SCREEN_PADDING, vertical = 8.dp),
            ) {
                items((1..count).toList()) { number ->
                    HtChip(
                        stringResource(R.string.serie_season_number, number),
                        selected = number == tab,
                        onClick = { onTab(number) },
                        modifier = if (number == tab) Modifier.focusEntry(active) else Modifier,
                    )
                }
            }
        }
    }
    if (season == null) {
        item { SeasonColumn { Placeholder(Modifier.fillMaxWidth().height(SEASON_HEIGHT), HtShapes.Panel) } }
        items(3) { SeasonColumn { EpisodeLoading() } }
        return
    }
    item {
        SeasonColumn {
            Box(Modifier.fillMaxWidth().height(SEASON_HEIGHT).clip(HtShapes.Panel).border(CardBorder, HtShapes.Panel)) {
                NetworkImage(season.posterUrl, Modifier.fillMaxSize())
                Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(listOf(HtColors.Black.copy(alpha = 0.92f), HtColors.Black.copy(alpha = 0.25f)))))
                Column(Modifier.align(Alignment.CenterStart).padding(horizontal = 24.dp, vertical = 12.dp).widthIn(max = 520.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    CompositionLocalProvider(LocalContentColor provides HtColors.White) {
                        BigTitle(
                            pluralStringResource(R.plurals.serie_episodes_count, season.episodes.size, season.episodes.size),
                            exponent = season.releaseDate?.take(4), style = HtText.Subtitle,
                        )
                        if (season.overview.isNotBlank())
                            Text(season.overview, style = HtText.Small, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (season.complete)
                    HtIcon(HtIcons.Eye, size = 22.dp, tint = HtColors.White, modifier = Modifier.align(Alignment.TopEnd).padding(14.dp))
                else if (season.pourcent > 0)
                    ProgressLine((season.pourcent / 100).toFloat(), Modifier.align(Alignment.BottomCenter))
            }
        }
    }
    val sameDate = season.episodes.size > 1 && season.episodes.first().releaseDate == season.episodes.last().releaseDate
    items(season.episodes, key = { "episode-${it.id}" }) { episode ->
        SeasonColumn {
            EpisodeRow(
                episode = episode,
                selected = season.seasonNumber == state.watched.season && episode.episodeNumber == state.watched.episode,
                showDate = !sameDate,
                onClick = { onEpisode(WatchEpisode(season.seasonNumber, episode.episodeNumber, if (episode.complete) 0.0 else episode.progress)) },
                onLongClick = {
                    onMenu(episodeTarget(serie, season.seasonNumber, episode))
                },
            )
        }
    }
}

@Composable
private fun EpisodeRow(episode: Episode, selected: Boolean, showDate: Boolean, onClick: () -> Unit, onLongClick: () -> Unit) {
    val minutes = episode.runtime?.let { stringResource(R.string.serie_minutes, it) }
    val subtitle = listOfNotNull(minutes, if (showDate) formatDate(episode.releaseDate) else null).joinToString(" - ")

    MediaRowItem(
        number = episode.episodeNumber,
        title = episode.name,
        subtitle = subtitle,
        overview = episode.overview,
        image = episode.posterUrl,
        selected = selected,
        complete = episode.complete,
        pourcent = episode.pourcent,
        onClick = onClick,
        onLongClick = onLongClick,
    )
}

@Composable
private fun MediaRowItem(
    number: Int,
    title: String,
    subtitle: String,
    overview: String?,
    image: String?,
    selected: Boolean,
    complete: Boolean,
    pourcent: Double,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
) {
    FocusRow(onClick = onClick, onLongClick = onLongClick, modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.height(IntrinsicSize.Min).padding(vertical = 12.dp).padding(end = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.padding(start = 8.dp).width(4.dp).fillMaxHeight().background(if (selected) LocalAccent.current else Color.Transparent, CircleShape))
            Text(number.toString(), style = HtText.Section.copy(fontSize = 22.sp, lineHeight = 26.sp), modifier = Modifier.width(56.dp), textAlign = TextAlign.Center)
            Box(Modifier.width(170.dp).aspectRatio(10f / 6f).clip(HtShapes.Image).border(CardBorder, HtShapes.Image)) {
                NetworkImage(image, Modifier.fillMaxSize(), contentDescription = title)
                if (complete)
                    Box(Modifier.fillMaxSize().background(CompleteColor)) {
                        HtIcon(HtIcons.Eye, size = 18.dp, tint = HtColors.White, modifier = Modifier.align(Alignment.TopEnd).padding(8.dp))
                    }
                else if (pourcent > 0)
                    ProgressLine((pourcent / 100).toFloat(), Modifier.align(Alignment.BottomCenter))
            }
            Column(Modifier.padding(start = 20.dp).weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title.uppercase(), style = HtText.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (subtitle.isNotBlank())
                    SmallText(subtitle)
                if (!overview.isNullOrBlank())
                    Text(overview, style = HtText.Small, color = HtColors.DBlackLight, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun EpisodeLoading() {
    Row(Modifier.padding(vertical = 12.dp).padding(start = 68.dp, end = 20.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
        Placeholder(Modifier.width(170.dp).aspectRatio(10f / 6f))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Placeholder(Modifier.fillMaxWidth(0.5f).height(18.dp), HtShapes.Tag)
            Placeholder(Modifier.fillMaxWidth(0.25f).height(14.dp), HtShapes.Tag)
            Placeholder(Modifier.fillMaxWidth().height(14.dp), HtShapes.Tag)
        }
    }
}

private val SEASON_HEIGHT = 150.dp

private fun LazyListScope.collectionSection(media: MediaDetails, state: MediaState, onOpen: (com.hypertube.tv.data.Media) -> Unit, onMenu: (MenuTarget) -> Unit) {
    val collection = state.collection ?: return
    val name = collection.name ?: return
    if (collection.parts.size < 2)
        return

    item { SeasonColumn { BigTitle(name, exponent = collection.parts.size.toString()) } }
    itemsIndexed(collection.parts, key = { _, part -> "part-${part.id}" }) { index, part ->
        val current = part.id == media.id
        SeasonColumn {
            MediaRowItem(
                number = index + 1,
                title = part.title,
                subtitle = part.year,
                overview = part.summary,
                image = part.backdropUrl ?: part.posterUrl,
                selected = current,
                complete = part.complete,
                pourcent = part.pourcent,
                onClick = { if (!current) onOpen(part) },
                onLongClick = { onMenu(part.menuTarget()) },
            )
        }
    }
}

@Composable
private fun SeasonColumn(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = SCREEN_PADDING), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
}
