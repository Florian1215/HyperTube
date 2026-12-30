package com.hypertube.tv.ui.user

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.hypertube.tv.R
import com.hypertube.tv.data.User
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.Navigator
import com.hypertube.tv.ui.TopBar
import com.hypertube.tv.ui.TopBarItem
import com.hypertube.tv.ui.components.BigTitle
import com.hypertube.tv.ui.components.CenteredMessage
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.LoadMoreEffect
import com.hypertube.tv.ui.components.PagedViewModel
import com.hypertube.tv.ui.components.Placeholder
import com.hypertube.tv.ui.components.fullLine
import com.hypertube.tv.ui.home.SCREEN_PADDING
import com.hypertube.tv.ui.theme.HtShapes
import kotlinx.coroutines.launch

const val FOLLOWING = "following"
const val FOLLOWERS = "followers"

@Composable
fun UsersScreen(nav: Navigator, userId: Int, list: String) {
    val container = LocalAppContainer.current
    val repository = container.repository
    val viewModel: PagedViewModel<User> = viewModel {
        PagedViewModel({ page -> repository.relatedUsers(userId, list, page) }, User::id)
    }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val grid = rememberLazyGridState()
    var menu by remember { mutableStateOf<User?>(null) }
    val title = stringResource(if (list == FOLLOWING) R.string.profile_following else R.string.profile_followers)
    val empty = stringResource(if (list == FOLLOWING) R.string.profile_no_following else R.string.profile_no_followers)

    fun toggleFollow(user: User) {
        container.scope.launch {
            runCatching { repository.setFollow(user.id, user.isFollowing != true) }
                .onSuccess {
                    viewModel.replace(user.copy(isFollowing = it.isFollowing ?: (user.isFollowing != true)))
                    repository.notifyChanged()
                }
                .onFailure { container.notify(container.errorText(it)) }
        }
    }

    LoadMoreEffect(grid, state.hasMore, state.loading, viewModel::loadMore)

    LazyVerticalGrid(
        columns = GridCells.Fixed(1),
        state = grid,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = SCREEN_PADDING, end = SCREEN_PADDING, bottom = SCREEN_PADDING),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        fullLine("top") { TopBar(nav, TopBarItem.None, horizontalPadding = 0.dp) }
        fullLine("title") { BigTitle(title) }
        when {
            state.items.isEmpty() && state.loading -> items(3) { Placeholder(Modifier.fillMaxWidth().height(72.dp), HtShapes.Panel) }
            state.error -> fullLine("error") {
                CenteredMessage(stringResource(R.string.error_network)) { HtButton(stringResource(R.string.retry), onClick = viewModel::reload) }
            }
            state.items.isEmpty() -> fullLine("empty") { CenteredMessage(empty) }
            else -> items(state.items, key = { it.id }) { user ->
                UserRow(user, onOpen = { nav.user(user.id) }, onMenu = { menu = user }, onFollow = { toggleFollow(user) })
            }
        }
    }

    menu?.let { UserMenu(it, onDismiss = { menu = null }, onChanged = viewModel::replace) }
}
