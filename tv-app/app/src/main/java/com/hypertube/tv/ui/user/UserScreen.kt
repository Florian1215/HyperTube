@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.user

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
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.Comment
import com.hypertube.tv.data.Media
import com.hypertube.tv.data.User
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.Navigator
import com.hypertube.tv.ui.TopBar
import com.hypertube.tv.ui.TopBarItem
import com.hypertube.tv.ui.components.ButtonVariant
import com.hypertube.tv.ui.components.CenteredMessage
import com.hypertube.tv.ui.components.FolderTabs
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.LoadMoreEffect
import com.hypertube.tv.ui.components.MediaCard
import com.hypertube.tv.ui.components.MediaMenu
import com.hypertube.tv.ui.components.MenuTarget
import com.hypertube.tv.ui.components.PagedViewModel
import com.hypertube.tv.ui.components.Placeholder
import com.hypertube.tv.ui.components.ProfilePicture
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.components.Tab
import com.hypertube.tv.ui.components.fullLine
import com.hypertube.tv.ui.components.menuTarget
import com.hypertube.tv.ui.currentUser
import com.hypertube.tv.ui.details.commentItems
import com.hypertube.tv.ui.home.SCREEN_PADDING
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.util.formatDate

@Composable
fun UserScreen(nav: Navigator, id: String) {
    val container = LocalAppContainer.current
    val viewModel: UserViewModel = viewModel { UserViewModel(container, id) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val me by currentUser()
    var menu by remember { mutableStateOf<MenuTarget?>(null) }
    var userMenu by remember { mutableStateOf<User?>(null) }
    val gridState = rememberLazyGridState()
    val user = state.user
    val tabs = UserTab.entries

    val isSelf = user != null && me?.id == user.id
    val visible = isSelf || user?.canSeeHistory != false
    val comments = if (user != null && visible && state.tab == UserTab.Comments) userComments(user.id) else null
    val commentsState = comments?.state?.collectAsStateWithLifecycle()?.value

    LoadMoreEffect(
        gridState,
        hasMore = commentsState?.hasMore ?: state.hasMore,
        loading = commentsState?.loading ?: state.loading,
        onLoadMore = { if (comments != null) comments.loadMore() else viewModel.loadMore() },
    )

    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        state = gridState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = SCREEN_PADDING, end = SCREEN_PADDING, bottom = SCREEN_PADDING),
        horizontalArrangement = Arrangement.spacedBy(20.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        fullLine("top") { TopBar(nav, TopBarItem.None, horizontalPadding = 0.dp) }
        when {
            state.notFound -> fullLine("error") { CenteredMessage(stringResource(R.string.error_not_found_user)) }
            state.error && user == null -> fullLine("error") {
                CenteredMessage(stringResource(R.string.error_network)) { HtButton(stringResource(R.string.retry), onClick = viewModel::load) }
            }
            user == null -> fullLine("header") { Placeholder(Modifier.fillMaxWidth().height(200.dp)) }
            else -> {
                fullLine("header") {
                    UserInfo(nav, user, isSelf, signedIn = me != null, pending = state.following, onFollow = viewModel::toggleFollow, onBlock = { userMenu = user })
                }
                fullLine("tabs") {
                    FolderTabs(
                        tabs = tabs.map { Tab(tabName(it), state.counts[it]) },
                        active = tabs.indexOf(state.tab),
                        onChange = { viewModel.setTab(tabs[it]) },
                    )
                }
                if (visible && state.tab.library != null)
                    fullLine("tools") { LibraryTools(state, isSelf, onSearch = viewModel::setSearch, onFilters = viewModel::setFilters, onSort = viewModel::setSort) }
                when {
                    !visible -> fullLine("private") {
                        CenteredMessage(stringResource(when (state.tab) {
                            UserTab.Watchlist -> R.string.profile_private_watchlist
                            UserTab.Comments -> R.string.profile_private_comments
                            else -> R.string.profile_private_history
                        }))
                    }
                    comments != null && commentsState != null -> commentItems(
                        commentsState,
                        onRetry = comments::reload,
                        onOpen = { comment -> comment.media?.let { nav.media(it.type, it.id) } },
                        onMenu = { comment -> menu = comment.media?.menuTarget() },
                    )
                    state.medias.isEmpty() && state.loading -> items(3) { Placeholder(Modifier.aspectRatio(10f / 7f)) }
                    state.medias.isEmpty() && state.error -> fullLine("medias-error") {
                        CenteredMessage(stringResource(R.string.error_network)) { HtButton(stringResource(R.string.retry), onClick = viewModel::load) }
                    }
                    state.medias.isEmpty() -> fullLine("empty") {
                        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            SmallText(stringResource(if (state.tab == UserTab.Watchlist) R.string.profile_no_watchlist else R.string.profile_no_medias))
                        }
                    }
                    else -> items(state.medias) { media ->
                        MediaCard(
                            media,
                            onClick = { nav.media(media.type, media.id) },
                            onLongClick = { menu = media.menuTarget() },
                            inHistory = state.tab != UserTab.Watchlist,
                            label = libraryLabel(media, state.tab),
                            stars = if (isSelf) media.userRating else media.ownerRating,
                            liked = isSelf && media.liked,
                        )
                    }
                }
            }
        }
    }

    menu?.let { MediaMenu(it, onDismiss = { menu = null }) }
    userMenu?.let { UserMenu(it, onDismiss = { userMenu = null }, onChanged = viewModel::setUser) }
}

@Composable
private fun userComments(userId: Int): PagedViewModel<Comment> {
    val repository = LocalAppContainer.current.repository
    return viewModel(key = "comments-$userId") { PagedViewModel({ repository.userComments(userId, it) }, Comment::id) }
}

@Composable
private fun libraryLabel(media: Media, tab: UserTab): String? = when (tab) {
    UserTab.Series -> stringResource(R.string.library_episodes, "${media.watchedEpisodes}/${media.numberOfEpisodes ?: "?"}")
    UserTab.Watchlist -> formatDate(media.listedAt)
    else -> formatDate(media.views.firstNotNullOfOrNull { it })
}

@Composable
private fun UserInfo(nav: Navigator, user: User, isSelf: Boolean, signedIn: Boolean, pending: Boolean, onFollow: () -> Unit, onBlock: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            ProfilePicture(user, size = 104.dp)
            Column {
                Text(user.username.uppercase(), style = HtText.Hero.copy(fontSize = 56.sp, lineHeight = 54.sp))
                formatDate(user.createdAt)?.let { Text(stringResource(R.string.profile_member_since, it).uppercase(), style = HtText.Body) }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            val blocked = user.isBlocked == true
            if (signedIn && !isSelf && !blocked)
                FollowButton(user, onFollow, enabled = !pending)
            HtButton(pluralStringResource(R.plurals.profile_following_count, user.followingCount, user.followingCount), variant = ButtonVariant.Outline, onClick = { nav.users(user.id, FOLLOWING) })
            HtButton(pluralStringResource(R.plurals.profile_followers_count, user.followersCount, user.followersCount), variant = ButtonVariant.Outline, onClick = { nav.users(user.id, FOLLOWERS) })
            if (signedIn && !isSelf)
                HtButton(stringResource(if (blocked) R.string.profile_unblock else R.string.profile_block, user.username), variant = ButtonVariant.Outline, onClick = onBlock)
        }
    }
}

@Composable
private fun tabName(tab: UserTab): String = stringResource(when (tab) {
    UserTab.Movies -> R.string.profile_tab_movies
    UserTab.Series -> R.string.profile_tab_series
    UserTab.Watchlist -> R.string.profile_tab_watchlist
    UserTab.Comments -> R.string.profile_tab_comments
})
