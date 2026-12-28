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

// Left/right on the video seeks a little, on the progress bar and with the fast forward/rewind keys a lot
private const val SEEK_STEP_MS = 15_000L
private const val BAR_SEEK_STEP_MS = 60_000L
private const val MIN_5 = 5 * 60
// The seconds of video ready after the position to resume before going there is offered
private const val RESUME_MARGIN = 5
// How long the controls stay shown with the button to resume once it's ready
private const val RESUME_ANNOUNCE_MS = 15_000L
private const val SUBTITLE_PREFIX = "hypertube-sub-"
private const val PREFS = "player"
private const val SUBTITLE_LANG_KEY = "subtitleLang"
private const val SUBTITLE_OFF = "off"

private data class TrackOption(val group: Tracks.Group, val index: Int, val label: String, val language: String?, val forced: Boolean, val selected: Boolean)

private enum class PlayerMenu { Audio, Subtitles }

// Port of the website VideoPlayer, driven by the remote: OK plays/pauses, left/right seeks 15 seconds, 1 minute on the progress bar
@androidx.annotation.OptIn(UnstableApi::class)
@Composable
fun VideoPlayer(
    url: String,
    startAt: Double,
    runtimeMinutes: Int,
    title: String,
    seasonNumber: Int?,
    episodeNumber: Int?,
    episodeName: String?,
    preferredAudio: String?,
    trackProgress: Boolean,
    hasNext: Boolean,
    // Returns whether this save finished the video
    onProgress: suspend (progress: Double, pourcent: Double, minutes: List<Int>, duration: Double) -> Boolean,
    onNextShown: () -> Unit,
    onNext: () -> Unit,
    onEnded: () -> Unit,
    onError: (String) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val repository = LocalAppContainer.current.repository
    // Tunneled playback: the device keeps the audio and the video in sync, the clock of the player drifts with some audio outputs (HDMI ARC)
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
    // Where the user stopped, while it's not transcoded yet: the video starts from its beginning meanwhile
    var resumeTarget by remember { mutableStateOf<Double?>(null) }
    // Total of the seeks in the same direction while the indicator is shown (+15s, +30s...)
    var seekFeedback by remember { mutableStateOf<Long?>(null) }

    val rootFocus = remember { FocusRequester() }
    val playFocus = remember { FocusRequester() }
    val onEndedState by rememberUpdatedState(onEnded)
    val onErrorState by rememberUpdatedState(onError)

    /* ------------------------------------------------ INIT -------------------------------------------------- */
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
        // The stream is a growing HLS playlist while transcoding, it must not be played faster to catch up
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
        if (startAt > 0) {
            // The length is known once the playlist is loaded: the position may not be transcoded yet
            while (player.duration == C.TIME_UNSET)
                delay(50)
            if (startAt * 1000 < player.duration)
                player.seekTo((startAt * 1000).toLong())
            else
                resumeTarget = startAt
        }
        player.playWhenReady = true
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

    // Restores the subtitle language chosen last time, like the website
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

    /* ---------------------------------------------- PROGRESS ------------------------------------------------ */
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
            // Reached with the button or by itself, or the whole video is shorter (another version of it)
            resumeTarget?.let { target ->
                if (position >= target || (!player.isCurrentMediaItemLive && player.duration != C.TIME_UNSET && available < target + RESUME_MARGIN))
                    resumeTarget = null
            }

            val seconds = floor(position)
            if (trackProgress && !finished && fullDuration > 0 && seconds > MIN_5 && abs(seconds - lastSent) >= 15) {
                val minutes = watchedMinutes.minutes
                // A few seconds after a move in the video are not a playback
                if (minutes.isNotEmpty()) {
                    lastSent = seconds
                    // The position to resume isn't lost while the video plays before it
                    val saved = max(seconds, floor(resumeTarget ?: 0.0))
                    val pourcent = min(100.0, ceil(max(position, saved) / fullDuration * 100))
                    val duration = fullDuration
                    launch { if (onProgress(saved, pourcent, minutes, duration)) finished = true }
                }
            }
            delay(500)
        }
    }

    val showNext = hasNext && fullDuration > 0 && position + MIN_5 > fullDuration
    LaunchedEffect(showNext) {
        if (showNext)
            onNextShown()
    }

    val resumePoint = resumeTarget?.takeIf { available >= it + RESUME_MARGIN && !showNext }

    /* ---------------------------------------------- CONTROLS ------------------------------------------------ */
    var resumeAnnounced by remember { mutableStateOf(false) }
    LaunchedEffect(resumePoint != null) {
        resumeAnnounced = resumePoint != null
        if (resumePoint != null) {
            controlsVisible = true
            delay(RESUME_ANNOUNCE_MS)
            resumeAnnounced = false
        }
    }

    fun goToResume(target: Double) {
        player.seekTo((target * 1000).toLong())
        player.play()
        resumeTarget = null
        controlsVisible = false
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
    LaunchedEffect(controlsVisible) {
        delay(50)
        runCatching { if (controlsVisible) playFocus.requestFocus() else rootFocus.requestFocus() }
    }

    // Back from the controls goes back to the video (handled with the keys below), back again closes the player
    BackHandler { onClose() }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onPreviewKeyEvent { event ->
                // Before Compose uses the back key to clear the focus of the controls, so one press goes back to the video
                if (event.key == Key.Back && controlsVisible) {
                    if (event.type == KeyEventType.KeyUp) {
                        controlsVisible = false
                        if (!player.isPlaying)
                            player.play()
                    }
                    return@onPreviewKeyEvent true
                }
                if (event.type != KeyEventType.KeyDown)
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
                    // OK only shows the controls, the play/pause button in the middle then has the focus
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

        if (!isPlaying && !buffering)
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.35f)))
        if (buffering)
            Spinner(Modifier.align(Alignment.Center), size = 56.dp)
        // Vertically centered, on the left for a backward seek and on the right for a forward one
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

        AnimatedVisibility(visible = controlsVisible, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.75f), Color.Transparent, Color.Transparent, Color.Black.copy(alpha = 0.9f))))) {
                // The title is only shown with the controls, the video stays full screen.
                // Reached going up from the progress bar, OK goes back to the page of the media: an arrow shows it while focused
                var titleFocused by remember { mutableStateOf(false) }
                FocusSurface(
                    onClick = onClose,
                    focusedScale = 1f,
                    focusedContentColor = LocalAccent.current,
                    modifier = Modifier.align(Alignment.TopStart).padding(horizontal = 36.dp, vertical = 20.dp).onFocusChanged { titleFocused = it.isFocused },
                ) {
                    Row(Modifier.padding(12.dp)) {
                        AnimatedVisibility(visible = titleFocused, enter = fadeIn() + expandHorizontally(), exit = fadeOut() + shrinkHorizontally()) {
                            // Centered on the first line of the title so the arrow extends it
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
                // Play/pause in the middle of the screen (filled with the accent when focused), hidden behind the spinner while buffering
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
private fun SeekBar(position: Double, available: Double, total: Double, onSeek: (Long) -> Unit, onToggle: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val accent = LocalAccent.current
    val fraction = if (total > 0) (position / total).toFloat().coerceIn(0f, 1f) else 0f
    val availableFraction = if (total > 0) (available / total).toFloat().coerceIn(0f, 1f) else 0f

    // The height is fixed, only the line grows: the time and the buttons under it do not move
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
            // Downloaded part, then watched part
            Box(Modifier.fillMaxHeight().fillMaxWidth(availableFraction).background(HtColors.White.copy(alpha = 0.35f)))
            Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).background(accent))
        }
        // Handle at the current position, only while the bar has the focus
        if (focused)
            Box(Modifier.fillMaxWidth(), contentAlignment = BiasAlignment(fraction * 2 - 1, 0f)) {
                Box(Modifier.size(22.dp).background(HtColors.White, CircleShape).border(5.dp, accent, CircleShape))
            }
    }
}

// 30s, 1min, 1min 30s...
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

// getTrackLabel of the website: language name, then the details that are not already in it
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
