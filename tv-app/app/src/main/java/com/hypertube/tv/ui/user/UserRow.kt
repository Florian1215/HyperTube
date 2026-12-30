@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.user

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.User
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.components.ActionMenu
import com.hypertube.tv.ui.components.ButtonVariant
import com.hypertube.tv.ui.components.FocusRow
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.MenuAction
import com.hypertube.tv.ui.components.ProfilePicture
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.currentUser
import com.hypertube.tv.ui.theme.HtText
import kotlinx.coroutines.launch

@Composable
fun UserRow(user: User, onOpen: () -> Unit, onMenu: () -> Unit, onFollow: () -> Unit) {
    val me by currentUser()

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        FocusRow(onClick = onOpen, onLongClick = onMenu, modifier = Modifier.weight(1f), focusedScale = 1.01f) {
            Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                ProfilePicture(user, size = 52.dp)
                Column(Modifier.weight(1f)) {
                    Text(user.username, style = HtText.Bold.copy(fontSize = 18.sp, lineHeight = 23.sp))
                    if (user.isBlocked == true)
                        SmallText(stringResource(R.string.profile_blocked, user.username))
                }
            }
        }
        if (me != null && me?.id != user.id && user.isBlocked != true)
            FollowButton(user, onFollow)
    }
}

@Composable
fun FollowButton(user: User, onFollow: () -> Unit, enabled: Boolean = true) {
    val following = user.isFollowing == true

    HtButton(
        stringResource(if (following) R.string.unfollow else R.string.follow),
        variant = if (following) ButtonVariant.Outline else ButtonVariant.Primary,
        enabled = enabled,
        onClick = onFollow,
    )
}

@Composable
fun UserMenu(user: User, onDismiss: () -> Unit, onChanged: (User) -> Unit) {
    val container = LocalAppContainer.current
    val repository = container.repository
    val context = LocalContext.current
    val me by currentUser()

    if (me == null || me?.id == user.id) {
        LaunchedEffect(Unit) { onDismiss() }
        return
    }

    val blocked = user.isBlocked == true
    val following = user.isFollowing == true

    fun perform(notice: String? = null, action: suspend () -> User) {
        container.scope.launch {
            runCatching { action() }
                .onSuccess {
                    onChanged(it)
                    repository.notifyChanged()
                    notice?.let { text -> container.notify(text, error = false) }
                }
                .onFailure { container.notify(container.errorText(it)) }
        }
    }

    val actions = buildList {
        if (!blocked)
            add(MenuAction(stringResource(if (following) R.string.unfollow else R.string.follow), if (following) Icons.Default.Check else Icons.Default.Add) {
                perform { user.copy(isFollowing = repository.setFollow(user.id, !following).isFollowing ?: !following) }
            })
        add(MenuAction(stringResource(if (blocked) R.string.profile_unblock else R.string.profile_block, user.username), Icons.Default.Close) {
            perform(context.getString(if (blocked) R.string.profile_unblocked else R.string.profile_blocked, user.username)) {
                val updated = repository.setBlock(user.id, !blocked)
                user.copy(isBlocked = updated.isBlocked ?: !blocked, isFollowing = updated.isFollowing ?: false)
            }
        })
    }

    ActionMenu(title = user.username, actions = actions, onDismiss = onDismiss)
}
