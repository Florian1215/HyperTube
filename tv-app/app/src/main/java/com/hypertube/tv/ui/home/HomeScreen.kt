@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalComposeUiApi::class)

package com.hypertube.tv.ui.home

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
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
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.MOVIES
import com.hypertube.tv.data.Media
import com.hypertube.tv.data.SEARCH_CONTINUE
import com.hypertube.tv.data.SEARCH_DIRECTSTREAM
import com.hypertube.tv.data.SEARCH_FEATURED
import com.hypertube.tv.data.SEARCH_FRIENDS
import com.hypertube.tv.data.SEARCH_POPULAR
import com.hypertube.tv.data.SEARCH_TOP_RATED
import com.hypertube.tv.data.SEARCH_UPCOMING
import com.hypertube.tv.data.User
import com.hypertube.tv.data.activityKey
import com.hypertube.tv.data.genresOf
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.Navigator
import com.hypertube.tv.ui.TopBar
import com.hypertube.tv.ui.TopBarItem
import com.hypertube.tv.ui.components.AvatarStack
import com.hypertube.tv.ui.components.BigTitle
import com.hypertube.tv.ui.components.BottomGradient
import com.hypertube.tv.ui.components.CARD_WIDTH
import com.hypertube.tv.ui.components.CardBorder
import com.hypertube.tv.ui.components.CenteredMessage
import com.hypertube.tv.ui.components.ColorsBar
import com.hypertube.tv.ui.components.FocusSurface
import com.hypertube.tv.ui.components.GenreTag
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.HtIcon
import com.hypertube.tv.ui.components.HtIcons
import com.hypertube.tv.ui.components.MediaCard
import com.hypertube.tv.ui.components.MediaMenu
import com.hypertube.tv.ui.components.MenuTarget
import com.hypertube.tv.ui.components.NetworkImage
import com.hypertube.tv.ui.components.Placeholder
import com.hypertube.tv.ui.components.Rating
import com.hypertube.tv.ui.components.SectionTitle
import com.hypertube.tv.ui.components.Stage
import com.hypertube.tv.ui.components.focusEntry
import com.hypertube.tv.ui.components.glass
import com.hypertube.tv.ui.components.menuTarget
import com.hypertube.tv.ui.components.rememberFocusEntry
import com.hypertube.tv.ui.components.stageTitle
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent
import com.hypertube.tv.util.formatDate
import com.hypertube.tv.util.relativeDate
import kotlinx.coroutines.delay

val SCREEN_PADDING: Dp = 48.dp
private const val SLIDE_MS = 6000
// Same stacks as the website: closed the episodes only peek out behind the series, open each one can be read
private val STACK_OFFSET = 8.dp
private val STACK_OFFSET_OPEN = 46.dp
private val STACK_OFFSET_Y = 3.dp
private const val MAX_STACK = 10

@Composable
fun HomeScreen(nav: Navigator) {
    val container = LocalAppContainer.current
    val viewModel: HomeViewModel = viewModel { HomeViewModel(container) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    var menu by remember { mutableStateOf<MenuTarget?>(null) }
    val heroFocus = remember { FocusRequester() }
    val open = { media: Media -> nav.media(media.type, media.id) }

    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(20.dp)) {
        item { Hero(nav, state.featured?.take(5), onPlay = { nav.media(it.type, it.id, play = true) }, focusRequester = heroFocus) }
        if (state.error)
            item {
                CenteredMessage(stringResource(R.string.error_network)) {
                    HtButton(stringResource(R.string.retry), onClick = viewModel::load)
                }
            }
        if (state.friends.isNotEmpty())
            item {
                Section(stringResource(R.string.home_friends_activity), onSeeAll = { nav.search(state.friends.first().first().type, SEARCH_FRIENDS) }) {
                    LazyRow(Modifier.focusRestorer(), contentPadding = PaddingValues(horizontal = SCREEN_PADDING, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        items(state.friends, key = { activityKey(it.first()) }) { stack ->
                            FriendStack(stack, onOpen = open, onLongClick = { menu = it.menuTarget(showEpisode = true) })
                        }
                    }
                }
            }
        if (state.continueWatching.isNotEmpty())
            item {
                MediaSection(stringResource(R.string.home_continue_watching), state.continueWatching, onSeeAll = { nav.search(state.continueWatching.first().type, SEARCH_CONTINUE) },
                    onOpen = open, onMenu = { menu = it.menuTarget(showEpisode = true) }, showEpisode = true)
            }
        val featured = state.featured
        if (featured == null || featured.size > 5)
            item {
                MediaSection(stringResource(R.string.home_featured), featured?.drop(5)?.take(5), onSeeAll = { nav.search(MOVIES, SEARCH_FEATURED) },
                    onOpen = open, onMenu = { menu = it.menuTarget() })
            }
        if (state.popular?.isEmpty() != true)
            item {
                MediaSection(stringResource(R.string.home_popular), state.popular, onSeeAll = { nav.search(state.popular?.firstOrNull()?.type ?: MOVIES, SEARCH_POPULAR) },
                    onOpen = open, onMenu = { menu = it.menuTarget() })
            }
        if (state.mostRated?.isEmpty() != true)
            item {
                MediaSection(stringResource(R.string.home_most_rated), state.mostRated, onSeeAll = { nav.search(MOVIES, SEARCH_TOP_RATED) },
                    onOpen = open, onMenu = { menu = it.menuTarget() })
            }
        if (state.comingSoon.isNotEmpty())
            item {
                MediaSection(stringResource(R.string.home_coming_soon), state.comingSoon, onSeeAll = { nav.search(state.comingSoon.first().type, SEARCH_UPCOMING) },
                    onOpen = open, onMenu = { menu = it.menuTarget(showEpisode = true) }, showEpisode = true, showProgress = false, label = { formatDate(it.releaseDate) })
            }
        if (state.directStream.isNotEmpty())
            item {
                MediaSection(stringResource(R.string.home_direct_stream), state.directStream, onSeeAll = { nav.search(state.directStream.first().type, SEARCH_DIRECTSTREAM) },
                    onOpen = open, onMenu = { menu = it.menuTarget() })
            }
        item { ColorsBar(Modifier.padding(top = 16.dp)) }
    }

    menu?.let { MediaMenu(it, onDismiss = { menu = null }) }

    // The hero gets the focus when the page opens, once its content is there
    var focused by remember { mutableStateOf(false) }
    LaunchedEffect(state.featured) {
        if (!focused && !state.featured.isNullOrEmpty()) {
            delay(100)
            focused = runCatching { heroFocus.requestFocus() }.isSuccess
        }
    }
}

@Composable
private fun Section(title: String, onSeeAll: () -> Unit, content: @Composable () -> Unit) {
    var rowFocused by remember { mutableStateOf(false) }
    var titleFocused by remember { mutableStateOf(false) }

    Column {
        // Going down skips the title to the medias, the title ("see all") is only reached going up from its medias
        SectionTitle(
            title,
            onClick = onSeeAll,
            modifier = Modifier
                .padding(horizontal = SCREEN_PADDING - 8.dp)
                .onFocusChanged { titleFocused = it.hasFocus }
                .focusProperties { canFocus = rowFocused || titleFocused },
        )
        Box(Modifier.onFocusChanged { rowFocused = it.hasFocus }) { content() }
    }
}

@Composable
fun MediaSection(
    title: String,
    medias: List<Media>?,
    onSeeAll: () -> Unit,
    onOpen: (Media) -> Unit,
    onMenu: (Media) -> Unit,
    showEpisode: Boolean = false,
    showProgress: Boolean = true,
    label: (Media) -> String? = { null },
) {
    val first = rememberFocusEntry()

    Section(title, onSeeAll) {
        // The first media the first time, then the last focused one (the default while loading or scrolled away)
        LazyRow(Modifier.focusRestorer { first.orDefault }, contentPadding = PaddingValues(horizontal = SCREEN_PADDING, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            if (medias == null)
                items(5) { Placeholder(Modifier.width(CARD_WIDTH).height(CARD_WIDTH * 0.7f)) }
            else
                // A key used twice crashes the row
                itemsIndexed(medias.distinctBy(Media::listKey), key = { _, it -> it.listKey }) { index, media ->
                    MediaCard(media, onClick = { onOpen(media) }, onLongClick = { onMenu(media) },
                        modifier = Modifier.width(CARD_WIDTH).then(if (index == 0) Modifier.focusEntry(first) else Modifier),
                        showEpisode = showEpisode, showProgress = showProgress, label = label(media))
                }
        }
    }
}

// Featured medias, they follow each other every 6 seconds. OK starts the media, left/right change the slide
@Composable
private fun Hero(nav: Navigator, medias: List<Media>?, onPlay: (Media) -> Unit, focusRequester: FocusRequester) {
    var index by remember { mutableIntStateOf(0) }
    val current = medias?.takeIf { it.isNotEmpty() }?.let { it[index % it.size] }
    val count = medias?.size ?: 0
    val progress = remember { Animatable(0f) }
    val slide = { side: Int -> index = (index + side + count) % count }

    // The timer restarts after each slide, the line of the current one fills meanwhile
    LaunchedEffect(index, count) {
        if (count < 2)
            return@LaunchedEffect
        progress.snapTo(0f)
        progress.animateTo(1f, tween(SLIDE_MS, easing = LinearEasing))
        slide(1)
    }

    Stage(current?.backdropUrl) {
        TopBar(nav, TopBarItem.None)
        if (current == null) {
            if (medias == null)
                Column(Modifier.align(Alignment.BottomStart).padding(horizontal = SCREEN_PADDING, vertical = 28.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Placeholder(Modifier.width(360.dp).height(60.dp))
                    Placeholder(Modifier.width(240.dp).height(20.dp))
                    Placeholder(Modifier.width(150.dp).height(42.dp))
                }
            return@Stage
        }
        Column(Modifier.align(Alignment.BottomStart).padding(start = SCREEN_PADDING, end = SCREEN_PADDING, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            AnimatedContent(
                current,
                transitionSpec = { fadeIn(tween(400, delayMillis = 150)) togetherWith fadeOut(tween(150)) using null },
                contentAlignment = Alignment.BottomStart,
                label = "hero",
            ) { media ->
                // The same height for every slide: the button does not move
                Column(Modifier.width(HERO_TEXT_WIDTH).height(HERO_TEXT_HEIGHT), verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.Bottom)) {
                    BigTitle(media.title, exponent = media.year, style = stageTitle(media.title), maxLines = 2)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (media.rating > 0)
                            Rating(media.rating)
                        genresOf(media.genres).take(3).forEach { GenreTag(it.name) }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                HtButton(
                    stringResource(R.string.media_watch),
                    icon = HtIcons.Play,
                    onClick = { onPlay(current) },
                    modifier = Modifier
                        .onPreviewKeyEvent { event ->
                            if (event.type != KeyEventType.KeyDown || count < 2)
                                return@onPreviewKeyEvent false
                            when (event.key) {
                                Key.DirectionLeft -> slide(-1)
                                Key.DirectionRight -> slide(1)
                                else -> return@onPreviewKeyEvent false
                            }
                            true
                        }
                        .focusRequester(focusRequester),
                )
                if (count > 1)
                    Row(Modifier.glass(HtShapes.Button).padding(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        repeat(count) { SlideLine(active = it == index % count) { progress.value } }
                    }
            }
        }
    }
}

private val HERO_TEXT_WIDTH = 560.dp
private val HERO_TEXT_HEIGHT = 180.dp

@Composable
private fun SlideLine(active: Boolean, progress: () -> Float) {
    val width by animateDpAsState(if (active) 44.dp else 16.dp, label = "line")
    val accent = LocalAccent.current

    Box(Modifier.size(width, 4.dp).clip(CircleShape).background(HtColors.DBlack.copy(alpha = 0.35f)).drawBehind {
        if (active)
            drawRect(accent, size = size.copy(width = size.width * progress()))
    })
}

// Port of FriendActivityCard: the series in front, the episodes seen by the same friends behind it.
// The stack opens while it has the focus, the focused episode comes to the front
@Composable
private fun FriendStack(stack: List<Media>, onOpen: (Media) -> Unit, onLongClick: (Media) -> Unit) {
    val media = stack.first()
    val episodes = if (media.episode != null) stack.distinctBy { activityKey(it) }.take(MAX_STACK) else emptyList()
    val users = stack.mapNotNull { it.user }.distinctBy { it.id }
    var open by remember { mutableStateOf(false) }
    val step by animateDpAsState(if (open) STACK_OFFSET_OPEN else STACK_OFFSET, tween(300), label = "stack")
    // The series then its episodes. They overlap, so the focus search would skip some of them: left/right follow this order
    val order = remember(episodes.size) { List(episodes.size + 1) { FocusRequester() } }
    fun Modifier.stacked(position: Int) = focusRequester(order[position]).focusProperties {
        order.getOrNull(position - 1)?.let { left = it }
        order.getOrNull(position + 1)?.let { right = it }
    }

    Box(Modifier.width(CARD_WIDTH + step * episodes.size).onFocusChanged { open = it.hasFocus }) {
        FriendCard(media, users, open, commented = stack.any { it.hasComment }, onClick = { onOpen(media) }, onLongClick = { onLongClick(media) },
            modifier = Modifier.width(CARD_WIDTH).zIndex(episodes.size + 1f).stacked(0))
        episodes.forEachIndexed { index, episode ->
            EpisodeLayer(
                episode, open, dim = (index * 0.12f + 0.25f).coerceAtMost(0.8f),
                onClick = { onOpen(episode) },
                onLongClick = { onLongClick(episode) },
                modifier = Modifier
                    .offset(x = step * (index + 1), y = STACK_OFFSET_Y * ((episodes.size + 1) / 2f - (index + 1)))
                    .width(CARD_WIDTH),
                depth = (episodes.size - index).toFloat(),
                focus = Modifier.stacked(index + 1),
            )
        }
    }
}

@Composable
private fun FriendCard(media: Media, users: List<User>, open: Boolean, commented: Boolean, onClick: () -> Unit, onLongClick: () -> Unit, modifier: Modifier = Modifier) {
    FocusSurface(onClick = onClick, onLongClick = onLongClick, modifier = modifier.aspectRatio(CARD_RATIO), border = CardBorder, focusedBorder = BorderStroke(3.dp, LocalAccent.current)) {
        NetworkImage(media.backdropUrl, Modifier.fillMaxSize(), contentDescription = media.title)
        Box(Modifier.fillMaxSize().background(BottomGradient))
        val watched = relativeDate(media.watchedAt)
        // "Seen 2 days ago" of the website, while the stack is open
        if (open && watched != null)
            Row(
                Modifier.align(Alignment.TopStart).background(HtColors.White, RoundedCornerShape(bottomEnd = 8.dp)).padding(horizontal = 10.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                HtIcon(if (media.rewatch == true) HtIcons.Rewatch else HtIcons.Eye, size = 14.dp, tint = HtColors.Black)
                Text(watched, style = HtText.Bold.copy(fontSize = 12.sp, lineHeight = 15.sp), color = HtColors.Black)
                if (commented)
                    HtIcon(HtIcons.Comment, size = 11.dp, tint = HtColors.Black)
            }
        AvatarStack(users, Modifier.align(Alignment.TopEnd).padding(8.dp), size = 28.dp)
        Column(Modifier.align(Alignment.BottomCenter).padding(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            media.episode?.let { Text(stringResource(R.string.serie_season_number, it.seasonNumber), style = HtText.Small.copy(fontSize = 12.sp, lineHeight = 16.sp), color = HtColors.White.copy(alpha = 0.7f)) }
            CompositionLocalProvider(LocalContentColor provides HtColors.White) {
                BigTitle(media.title, exponent = media.year, style = HtText.Title.copy(fontSize = 32.sp, lineHeight = 32.sp))
            }
        }
    }
}

// Episode behind the series: darker the further it is, its number at the top right once the stack is open
@Composable
private fun EpisodeLayer(episode: Media, open: Boolean, dim: Float, depth: Float, focus: Modifier, onClick: () -> Unit, onLongClick: () -> Unit, modifier: Modifier = Modifier) {
    val details = episode.episode ?: return
    var focused by remember { mutableStateOf(false) }
    val height by animateFloatAsState(if (focused) 1f else 0.88f, tween(180), label = "height")

    Box(modifier.zIndex(if (focused) 100f else depth).graphicsLayer { scaleY = height }.onFocusChanged { focused = it.hasFocus }) {
        FocusSurface(onClick = onClick, onLongClick = onLongClick, modifier = focus.fillMaxWidth().aspectRatio(CARD_RATIO), border = CardBorder, focusedBorder = BorderStroke(3.dp, LocalAccent.current)) {
            NetworkImage(details.posterUrl ?: episode.backdropUrl, Modifier.fillMaxSize(), contentDescription = details.name)
            if (focused)
                Box(Modifier.fillMaxSize().background(BottomGradient))
            else
                Box(Modifier.fillMaxSize().background(HtColors.Black.copy(alpha = dim)))
            if (open)
                Text(
                    "E%02d".format(details.episodeNumber), style = HtText.Bold.copy(fontSize = 12.sp, lineHeight = 15.sp), color = HtColors.Black,
                    modifier = Modifier.align(Alignment.TopEnd).background(HtColors.White, RoundedCornerShape(bottomStart = 8.dp)).padding(horizontal = 8.dp, vertical = 5.dp),
                )
            if (focused && !details.name.isNullOrBlank())
                Text(details.name, style = HtText.Bold, color = HtColors.White, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.align(Alignment.BottomCenter).padding(12.dp))
        }
    }
}

private const val CARD_RATIO = 10f / 7f
