@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.player

import android.content.Context
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.res.ResourcesCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.StreamTracks
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.components.ActionMenu
import com.hypertube.tv.ui.components.ButtonVariant
import com.hypertube.tv.ui.components.EpisodeLabel
import com.hypertube.tv.ui.components.FocusSurface
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.HtIcon
import com.hypertube.tv.ui.components.HtIcons
import com.hypertube.tv.ui.components.MenuAction
import com.hypertube.tv.ui.components.Spinner
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent
import com.hypertube.tv.util.displayLanguage
import com.hypertube.tv.util.formatTime
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

private const val SEEK_STEP_MS = 15_000L
private const val BAR_SEEK_STEP_MS = 60_000L
private const val MAX_PLAYBACK_THRESHOLD = 5 * 60.0
private const val PLAYBACK_THRESHOLD_SHARE = 0.2
private const val RESUME_MARGIN = 5
private const val RESUME_ANNOUNCE_MS = 15_000L
private const val SUBTITLE_PREFIX = "hypertube-sub-"
private const val PREFS = "player"
private const val SUBTITLE_LANG_KEY = "subtitleLang"
private const val SUBTITLE_OFF = "off"

private fun playbackThreshold(duration: Double) = min(MAX_PLAYBACK_THRESHOLD, duration * PLAYBACK_THRESHOLD_SHARE)

private data class TrackOption(val group: Tracks.Group, val index: Int, val label: String, val language: String?, val forced: Boolean, val selected: Boolean)

private enum class PlayerMenu { Audio, Subtitles }

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
fun VideoPlayer(
    url: String,
    startAt: Double,
    fromStart: Boolean,
    runtimeMinutes: Int,
    title: String,
    seasonNumber: Int?,
    episodeNumber: Int?,
    episodeName: String?,
    preferredAudio: String?,
    trackProgress: Boolean,
    hasNext: Boolean,
    onProgress: suspend (progress: Double, pourcent: Double, minutes: List<Int>, duration: Double) -> Boolean,
    onNextShown: () -> Unit,
    onNext: () -> Unit,
    onEnded: () -> Unit,
    onError: (String) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val repository = LocalAppContainer.current.repository
    val player = remember {
        val trackSelector = DefaultTrackSelector(context).apply { setParameters(buildUponParameters().setTunnelingEnabled(true)) }
        ExoPlayer.Builder(context).setTrackSelector(trackSelector).build()
    }
    val streamDir = url.substringBeforeLast("/") + "/"
    var streamTracks by remember { mutableStateOf<StreamTracks?>(null) }
    var audioOptions by remember { mutableStateOf<List<TrackOption>>(emptyList()) }
    var subtitleOptions by remember { mutableStateOf<List<TrackOption>>(emptyList()) }
    var subtitleRestored by remember { mutableStateOf(false) }

    var position by remember { mutableDoubleStateOf(0.0) }
    var available by remember { mutableDoubleStateOf(0.0) }
    var fullDuration by remember { mutableDoubleStateOf(runtimeMinutes * 60.0) }
    var isPlaying by remember { mutableStateOf(false) }
    var buffering by remember { mutableStateOf(true) }
    var controlsVisible by remember { mutableStateOf(true) }
    var interaction by remember { mutableIntStateOf(0) }
    var menu by remember { mutableStateOf<PlayerMenu?>(null) }
    var resumeTarget by remember { mutableStateOf<Double?>(null) }
    var waiting by remember { mutableStateOf(false) }
    var seekFeedback by remember { mutableStateOf<Long?>(null) }

    val rootFocus = remember { FocusRequester() }
    val playFocus = remember { FocusRequester() }
    val onEndedState by rememberUpdatedState(onEnded)
    val onErrorState by rememberUpdatedState(onError)

    LaunchedEffect(url) {
        val tracks = withTimeoutOrNull(4000) { repository.streamTracks(streamDir) }
        streamTracks = tracks
        val subtitles = tracks?.subtitles.orEmpty().mapIndexed { index, track ->
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(streamDir + track.file))
                .setMimeType(MimeTypes.TEXT_VTT)
                .setLanguage(track.language)
                .setLabel(SUBTITLE_PREFIX + index)
                .setId(SUBTITLE_PREFIX + index)
                .build()
        }
        val item = MediaItem.Builder()
            .setUri(url)
            .setMimeType(MimeTypes.APPLICATION_M3U8)
            .setSubtitleConfigurations(subtitles)
            .setLiveConfiguration(MediaItem.LiveConfiguration.Builder().setMinPlaybackSpeed(1f).setMaxPlaybackSpeed(1f).build())
            .build()

        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguage(preferredAudio)
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            .build()
        player.setMediaItem(item, 0)
        player.prepare()
        if (startAt > 0 && fromStart)
            resumeTarget = startAt
        else if (startAt > 0) {
            while (player.duration == C.TIME_UNSET)
                delay(50)
            if (startAt * 1000 < player.duration)
                player.seekTo((startAt * 1000).toLong())
            else {
                resumeTarget = startAt
                waiting = true
            }
        }
        player.playWhenReady = !waiting
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
            }

            override fun onPlaybackStateChanged(state: Int) {
                buffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_ENDED)
                    onEndedState()
            }

            override fun onPlayerError(error: PlaybackException) {
                onErrorState(error.message ?: error.errorCodeName)
            }

            override fun onTracksChanged(tracks: Tracks) {
                audioOptions = audioOptions(context, tracks, streamTracks)
                subtitleOptions = subtitleOptions(context, tracks, streamTracks)
            }
        }
        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            player.release()
        }
    }

    LaunchedEffect(subtitleOptions) {
        if (subtitleRestored || subtitleOptions.isEmpty())
            return@LaunchedEffect
        subtitleRestored = true
        val saved = prefs(context).getString(SUBTITLE_LANG_KEY, null) ?: return@LaunchedEffect
        if (saved == SUBTITLE_OFF)
            return@LaunchedEffect
        val sameLanguage = subtitleOptions.filter { it.language == saved }
        (sameLanguage.firstOrNull { !it.forced } ?: sameLanguage.firstOrNull())?.let { select(player, it) }
    }

    fun startPlaying() {
        waiting = false
        player.play()
    }

    fun goToResume(target: Double) {
        player.seekTo((target * 1000).toLong())
        player.play()
        resumeTarget = null
        controlsVisible = false
    }

    var finished by remember { mutableStateOf(false) }
    val watchedMinutes = remember { WatchedMinutes() }
    var lastSent by remember { mutableDoubleStateOf(0.0) }

    LaunchedEffect(player) {
        while (true) {
            position = player.currentPosition / 1000.0
            if (player.duration != C.TIME_UNSET)
                available = player.duration / 1000.0
            if (!player.isCurrentMediaItemLive && player.duration != C.TIME_UNSET && player.duration > 0)
                fullDuration = player.duration / 1000.0

            watchedMinutes.track(position)
            resumeTarget?.let { target ->
                if (waiting) {
                    val complete = !player.isCurrentMediaItemLive && player.duration != C.TIME_UNSET
                    val reached = available >= target + RESUME_MARGIN || (complete && available > target)
                    if (reached)
                        goToResume(target)
                    if (reached || complete)
                        startPlaying()
                }
                if (position >= target || (!player.isCurrentMediaItemLive && player.duration != C.TIME_UNSET && available < target + RESUME_MARGIN))
                    resumeTarget = null
            }

            val seconds = floor(position)
            if (trackProgress && !finished && fullDuration > 0 && seconds > playbackThreshold(fullDuration) && abs(seconds - lastSent) >= 15) {
                val minutes = watchedMinutes.minutes
                if (minutes.isNotEmpty()) {
                    lastSent = seconds
                    val saved = max(seconds, floor(resumeTarget ?: 0.0))
                    val pourcent = min(100.0, ceil(max(position, saved) / fullDuration * 100))
                    val duration = fullDuration
                    launch { if (onProgress(saved, pourcent, minutes, duration)) finished = true }
                }
            }
            delay(500)
        }
    }

    val showNext = hasNext && fullDuration > 0 && position + playbackThreshold(fullDuration) > fullDuration
    LaunchedEffect(showNext) {
        if (showNext)
            onNextShown()
    }

    val resumePoint = resumeTarget?.takeIf { !waiting && available >= it + RESUME_MARGIN && !showNext }

    var resumeAnnounced by remember { mutableStateOf(false) }
    LaunchedEffect(resumePoint != null) {
        resumeAnnounced = resumePoint != null
        if (resumePoint != null) {
            controlsVisible = true
            delay(RESUME_ANNOUNCE_MS)
            resumeAnnounced = false
        }
    }

    fun togglePlay() {
        if (player.isPlaying) player.pause() else player.play()
        controlsVisible = true
        interaction++
    }

    fun seekBy(deltaMs: Long) {
        val limit = if (player.duration != C.TIME_UNSET) player.duration else Long.MAX_VALUE
        player.seekTo((player.currentPosition + deltaMs).coerceIn(0, max(0, limit - 1000)))
        val previous = seekFeedback
        seekFeedback = if (previous != null && (previous > 0) == (deltaMs > 0)) previous + deltaMs else deltaMs
        interaction++
    }

    LaunchedEffect(seekFeedback, interaction) {
        if (seekFeedback != null) {
            delay(800)
            seekFeedback = null
        }
    }
    LaunchedEffect(controlsVisible, interaction, isPlaying, menu, resumeAnnounced) {
        if (controlsVisible && isPlaying && menu == null && !resumeAnnounced) {
            delay(4000)
            controlsVisible = false
        }
    }
    LaunchedEffect(controlsVisible, waiting) {
        delay(50)
        if (waiting)
            return@LaunchedEffect
        runCatching { if (controlsVisible) playFocus.requestFocus() else rootFocus.requestFocus() }
    }

    BackHandler { onClose() }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onPreviewKeyEvent { event ->
                if (event.key == Key.Back && controlsVisible && !waiting) {
                    if (event.type == KeyEventType.KeyUp) {
                        controlsVisible = false
                        if (!player.isPlaying)
                            player.play()
                    }
                    return@onPreviewKeyEvent true
                }
                if (waiting || event.type != KeyEventType.KeyDown)
                    return@onPreviewKeyEvent false
                when (event.key) {
                    Key.MediaPlayPause, Key.MediaPlay, Key.MediaPause -> {
                        togglePlay()
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaFastForward -> {
                        seekBy(BAR_SEEK_STEP_MS)
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaRewind -> {
                        seekBy(-BAR_SEEK_STEP_MS)
                        return@onPreviewKeyEvent true
                    }
                }
                if (controlsVisible) {
                    interaction++
                    return@onPreviewKeyEvent false
                }
                when (event.key) {
                    Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> controlsVisible = true
                    Key.DirectionLeft -> seekBy(-SEEK_STEP_MS)
                    Key.DirectionRight -> seekBy(SEEK_STEP_MS)
                    Key.DirectionUp, Key.DirectionDown -> controlsVisible = true
                    else -> return@onPreviewKeyEvent false
                }
                true
            }
            .focusRequester(rootFocus)
            .focusable(),
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { viewContext ->
                PlayerView(viewContext).apply {
                    useController = false
                    isFocusable = false
                    isFocusableInTouchMode = false
                    setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                    this.player = player
                    subtitleView?.apply {
                        setApplyEmbeddedStyles(false)
                        setFractionalTextSize(0.055f)
                        setStyle(CaptionStyleCompat(
                            android.graphics.Color.WHITE, android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT,
                            CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, android.graphics.Color.BLACK, ResourcesCompat.getFont(viewContext, R.font.calhern_bold),
                        ))
                    }
                }
            },
        )

        if (waiting)
            ResumeWaiting(startAt, isSeries = episodeNumber != null, onStart = ::startPlaying)
        if (!isPlaying && !buffering && !waiting)
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.35f)))
        if (buffering && !waiting)
            Spinner(Modifier.align(Alignment.Center), size = 56.dp)
        seekFeedback?.let { total ->
            val forward = total > 0
            Text(
                if (forward) "+${seekLabel(total)} »" else "« -${seekLabel(total)}",
                style = HtText.Title,
                color = HtColors.White,
                modifier = Modifier
                    .align(if (forward) Alignment.CenterEnd else Alignment.CenterStart)
                    .padding(horizontal = 160.dp),
            )
        }

        AnimatedVisibility(visible = controlsVisible && !waiting, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.75f), Color.Transparent, Color.Transparent, Color.Black.copy(alpha = 0.9f))))) {
                var titleFocused by remember { mutableStateOf(false) }
                FocusSurface(
                    onClick = onClose,
                    focusedScale = 1f,
                    focusedContentColor = LocalAccent.current,
                    modifier = Modifier.align(Alignment.TopStart).padding(horizontal = 36.dp, vertical = 20.dp).onFocusChanged { titleFocused = it.isFocused },
                ) {
                    Row(Modifier.padding(12.dp)) {
                        AnimatedVisibility(visible = titleFocused, enter = fadeIn() + expandHorizontally(), exit = fadeOut() + shrinkHorizontally()) {
                            Box(Modifier.height(with(LocalDensity.current) { HtText.Title.lineHeight.toDp() }), contentAlignment = Alignment.Center) {
                                HtIcon(Icons.AutoMirrored.Filled.ArrowBack, size = 28.dp, modifier = Modifier.padding(end = 12.dp))
                            }
                        }
                        Column {
                            Text(title.uppercase(), style = HtText.Title)
                            if (seasonNumber != null && episodeNumber != null)
                                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    EpisodeLabel(seasonNumber, episodeNumber)
                                    episodeName?.let { Text(it, style = HtText.Small, color = HtColors.WhiteLight) }
                                }
                        }
                    }
                }
                FocusSurface(
                    onClick = ::togglePlay,
                    shape = CircleShape,
                    focusedScale = 1.08f,
                    containerColor = if (buffering) Color.Transparent else HtColors.Black.copy(alpha = 0.5f),
                    focusedContainerColor = if (buffering) Color.Transparent else LocalAccent.current,
                    focusedContentColor = HtColors.Black,
                    modifier = Modifier.align(Alignment.Center).focusRequester(playFocus),
                ) {
                    if (!buffering)
                        HtIcon(if (isPlaying) HtIcons.Pause else HtIcons.Play, size = 34.dp, modifier = Modifier.padding(27.dp))
                    else
                        Spacer(Modifier.size(88.dp))
                }
                if (showNext)
                    HtButton(stringResource(R.string.media_next_episode), onClick = onNext, icon = HtIcons.Next, modifier = Modifier.align(Alignment.TopEnd).padding(horizontal = 48.dp, vertical = 32.dp))

                resumePoint?.let { point ->
                    HtButton(stringResource(R.string.player_go_to, formatTime(point.toLong())), onClick = { goToResume(point) }, icon = HtIcons.Next, modifier = Modifier.align(Alignment.TopEnd).padding(horizontal = 48.dp, vertical = 32.dp))
                }

                Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 48.dp, vertical = 28.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    SeekBar(
                        position = position,
                        available = available,
                        total = max(fullDuration, available),
                        marker = resumeTarget,
                        onSeek = ::seekBy,
                        onToggle = ::togglePlay,
                    )
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("${formatTime(position.toLong())} / ${formatTime(fullDuration.toLong())}", style = HtText.Bold, color = HtColors.White)
                        Spacer(Modifier.weight(1f))
                        if (audioOptions.size > 1)
                            HtButton(stringResource(R.string.player_audio), icon = HtIcons.Audio, variant = ButtonVariant.Outline, onClick = { menu = PlayerMenu.Audio })
                        if (subtitleOptions.isNotEmpty())
                            HtButton(stringResource(R.string.player_subtitles), icon = HtIcons.Subtitles, variant = ButtonVariant.Outline, onClick = { menu = PlayerMenu.Subtitles })
                        if (hasNext)
                            HtButton(stringResource(R.string.media_next_episode), icon = HtIcons.Next, variant = ButtonVariant.Outline, onClick = onNext)
                    }
                }
            }
        }
    }

    when (menu) {
        PlayerMenu.Audio -> ActionMenu(
            title = stringResource(R.string.player_audio),
            actions = audioOptions.map { option -> MenuAction(option.label, if (option.selected) Icons.Default.Check else null) { select(player, option) } },
            onDismiss = { menu = null },
        )
        PlayerMenu.Subtitles -> ActionMenu(
            title = stringResource(R.string.player_subtitles),
            actions = listOf(MenuAction(stringResource(R.string.player_subtitles_off), if (subtitleOptions.none { it.selected }) Icons.Default.Check else null) {
                player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
                prefs(context).edit().putString(SUBTITLE_LANG_KEY, SUBTITLE_OFF).apply()
            }) + subtitleOptions.map { option ->
                MenuAction(option.label, if (option.selected) Icons.Default.Check else null) {
                    select(player, option)
                    prefs(context).edit().putString(SUBTITLE_LANG_KEY, option.language ?: SUBTITLE_OFF).apply()
                }
            },
            onDismiss = { menu = null },
        )
        null -> Unit
    }
}

@Composable
private fun ResumeWaiting(resumeAt: Double, isSeries: Boolean, onStart: () -> Unit) {
    val focus = remember { FocusRequester() }

    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 620.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp)) {
            Spinner(size = 48.dp)
            Text(stringResource(R.string.resume_at, formatTime(resumeAt.toLong())), style = HtText.Title, color = HtColors.White)
            Text(stringResource(if (isSeries) R.string.resume_waiting_series else R.string.resume_waiting_movie), style = HtText.Body, color = HtColors.White, textAlign = TextAlign.Center)
            HtButton(stringResource(R.string.resume_start), onClick = onStart, modifier = Modifier.focusRequester(focus))
        }
    }
    LaunchedEffect(Unit) {
        delay(100)
        runCatching { focus.requestFocus() }
    }
}

@Composable
private fun SeekBar(position: Double, available: Double, total: Double, marker: Double?, onSeek: (Long) -> Unit, onToggle: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val accent = LocalAccent.current
    val fraction = if (total > 0) (position / total).toFloat().coerceIn(0f, 1f) else 0f
    val availableFraction = if (total > 0) (available / total).toFloat().coerceIn(0f, 1f) else 0f

    val line by animateDpAsState(if (focused) 10.dp else 5.dp, label = "line")

    Box(
        Modifier
            .fillMaxWidth()
            .height(22.dp)
            .onFocusChanged { focused = it.isFocused }
            .onKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown)
                    return@onKeyEvent false
                when (event.key) {
                    Key.DirectionLeft -> onSeek(-BAR_SEEK_STEP_MS)
                    Key.DirectionRight -> onSeek(BAR_SEEK_STEP_MS)
                    Key.DirectionCenter, Key.Enter -> onToggle()
                    else -> return@onKeyEvent false
                }
                true
            }
            .focusable(),
        contentAlignment = Alignment.CenterStart,
    ) {
        Box(Modifier.fillMaxWidth().height(line).clip(CircleShape).background(HtColors.White.copy(alpha = 0.25f))) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(availableFraction).background(HtColors.White.copy(alpha = 0.35f)))
            Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).background(accent))
        }
        if (marker != null && total > 0)
            Box(Modifier.fillMaxWidth(), contentAlignment = BiasAlignment((marker / total).toFloat().coerceIn(0f, 1f) * 2 - 1, 0f)) {
                Box(Modifier.width(4.dp).height(18.dp).background(HtColors.White, CircleShape))
            }
        if (focused)
            Box(Modifier.fillMaxWidth(), contentAlignment = BiasAlignment(fraction * 2 - 1, 0f)) {
                Box(Modifier.size(22.dp).background(HtColors.White, CircleShape).border(5.dp, accent, CircleShape))
            }
    }
}

private fun seekLabel(totalMs: Long): String {
    val seconds = abs(totalMs) / 1000
    if (seconds < 60)
        return "${seconds}s"
    val rest = seconds % 60
    return if (rest == 0L) "${seconds / 60}min" else "${seconds / 60}min ${rest}s"
}

private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

private fun select(player: Player, option: TrackOption) {
    player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
        .setTrackTypeDisabled(option.group.type, false)
        .setOverrideForType(TrackSelectionOverride(option.group.mediaTrackGroup, option.index))
        .build()
}

private fun trackLabel(context: Context, language: String?, details: List<String>, index: Int): String {
    val name = displayLanguage(language?.takeIf { it.isNotBlank() && it != "und" })
        ?: context.getString(R.string.player_track, index + 1)
    val extra = details.filter { it.isNotBlank() && !it.equals(name, ignoreCase = true) }
    return if (extra.isEmpty()) name else "$name (${extra.joinToString(", ")})"
}

private fun audioOptions(context: Context, tracks: Tracks, streamTracks: StreamTracks?): List<TrackOption> {
    val groups = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
    return groups.flatMap { group -> (0 until group.length).filter { group.isTrackSupported(it) }.map { group to it } }
        .mapIndexed { index, (group, track) ->
            val format = group.getTrackFormat(track)
            val title = streamTracks?.audio?.getOrNull(index)?.title.orEmpty()
            TrackOption(group, track, trackLabel(context, format.language, listOfNotNull(title, format.label), index), format.language, false, group.isTrackSelected(track))
        }
}

private fun subtitleOptions(context: Context, tracks: Tracks, streamTracks: StreamTracks?): List<TrackOption> =
    tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }.flatMap { group ->
        (0 until group.length).mapNotNull { track ->
            val format = group.getTrackFormat(track)
            val index = (format.label ?: format.id)?.substringAfter(SUBTITLE_PREFIX, "")?.toIntOrNull() ?: return@mapNotNull null
            val info = streamTracks?.subtitles?.getOrNull(index)
            val details = listOfNotNull(info?.title, if (info?.forced == true) context.getString(R.string.player_forced) else null)
            TrackOption(group, track, trackLabel(context, info?.language ?: format.language, details, index), info?.language ?: format.language, info?.forced == true, group.isTrackSelected(track))
        }
    }.sortedBy { it.label }
