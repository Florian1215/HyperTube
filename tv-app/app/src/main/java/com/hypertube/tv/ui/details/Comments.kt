@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.details

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.Comment
import com.hypertube.tv.data.User
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.Navigator
import com.hypertube.tv.ui.TopBar
import com.hypertube.tv.ui.TopBarItem
import com.hypertube.tv.ui.components.BigTitle
import com.hypertube.tv.ui.components.CardBorder
import com.hypertube.tv.ui.components.CenteredMessage
import com.hypertube.tv.ui.components.FocusRow
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.LoadMoreEffect
import com.hypertube.tv.ui.components.NetworkImage
import com.hypertube.tv.ui.components.PagedState
import com.hypertube.tv.ui.components.PagedViewModel
import com.hypertube.tv.ui.components.Placeholder
import com.hypertube.tv.ui.components.ProfilePicture
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.components.fullLine
import com.hypertube.tv.ui.home.SCREEN_PADDING
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.user.UserMenu
import com.hypertube.tv.util.formatDate

@Composable
fun CommentsScreen(nav: Navigator, type: String, id: String) {
    val repository = LocalAppContainer.current.repository
    val viewModel: PagedViewModel<Comment> = viewModel { PagedViewModel({ repository.comments(type, id, it) }, Comment::id) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val grid = rememberLazyGridState()
    var menu by remember { mutableStateOf<User?>(null) }

    LoadMoreEffect(grid, state.hasMore, state.loading, viewModel::loadMore)

    LazyVerticalGrid(
        columns = GridCells.Fixed(1),
        state = grid,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = SCREEN_PADDING, end = SCREEN_PADDING, bottom = SCREEN_PADDING),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        fullLine("top") { TopBar(nav, TopBarItem.None, horizontalPadding = 0.dp) }
        fullLine("title") { BigTitle(stringResource(R.string.comments_title)) }
        commentItems(state, onRetry = viewModel::reload, onOpen = { nav.user(it.user.id) }, onMenu = { menu = it.user })
    }

    menu?.let { UserMenu(it, onDismiss = { menu = null }, onChanged = { viewModel.reload() }) }
}

fun LazyGridScope.commentItems(state: PagedState<Comment>, onRetry: () -> Unit, onOpen: (Comment) -> Unit, onMenu: (Comment) -> Unit) = when {
    state.items.isEmpty() && state.loading -> fullLine("comments-loading") { Placeholder(Modifier.fillMaxWidth().height(96.dp), HtShapes.Panel) }
    state.error -> fullLine("comments-error") {
        CenteredMessage(stringResource(R.string.error_network)) { HtButton(stringResource(R.string.retry), onClick = onRetry) }
    }
    state.items.isEmpty() -> fullLine("comments-empty") { CenteredMessage(stringResource(R.string.comments_none)) }
    else -> items(state.items, key = { "comment-${it.id}" }, span = { GridItemSpan(maxLineSpan) }) { comment ->
        CommentRow(comment, onClick = { onOpen(comment) }, onLongClick = { onMenu(comment) })
    }
}

@Composable
private fun CommentRow(comment: Comment, onClick: () -> Unit, onLongClick: () -> Unit) {
    val media = comment.media
    val edited = if (comment.edited) stringResource(R.string.comments_edited) else null

    FocusRow(onClick = onClick, onLongClick = onLongClick, focusedScale = 1f, modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
            if (media == null)
                ProfilePicture(comment.user, size = 44.dp)
            else
                NetworkImage(media.backdropUrl ?: media.posterUrl, Modifier.width(140.dp).aspectRatio(10f / 6f).clip(HtShapes.Image).border(CardBorder, HtShapes.Image), contentDescription = media.title)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(media?.title ?: comment.user.username, style = HtText.Bold)
                SmallText(listOfNotNull(formatDate(comment.updatedAt), edited).joinToString(" · "))
                Text(comment.content, style = HtText.Body)
            }
        }
    }
}
