package com.hypertube.tv.ui.components

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import com.hypertube.tv.R
import com.hypertube.tv.data.genres
import com.hypertube.tv.data.genresOf

fun sortLabel(name: String, reversed: Boolean) = name + if (reversed) " ↑" else " ↓"

@Composable
fun genresLabel(ids: List<Int>): String = genresOf(ids).joinToString(", ") { it.name }.ifEmpty { stringResource(R.string.filter_all_genres) }

@Composable
fun GenreMenu(initial: List<Int>, onChange: (List<Int>) -> Unit, onDismiss: () -> Unit) {
    var chosen by remember { mutableStateOf(initial) }

    fun choose(genres: List<Int>) {
        chosen = genres
        onChange(genres)
    }

    val all = MenuAction(stringResource(R.string.filter_all_genres), if (chosen.isEmpty()) Icons.Default.Check else null, keepOpen = true) { choose(emptyList()) }
    val each = genres().sortedBy { it.name }.map { genre ->
        val selected = genre.id in chosen
        MenuAction(genre.name, if (selected) Icons.Default.Check else null, selected = selected, keepOpen = true) {
            choose(if (selected) chosen - genre.id else chosen + genre.id)
        }
    }
    ActionMenu(title = stringResource(R.string.filter_genre), actions = listOf(all) + each, onDismiss = onDismiss)
}

@Composable
fun <T> SortMenu(options: List<Pair<T, String>>, selected: T, reversed: Boolean, onSelect: (T) -> Unit, onDismiss: () -> Unit) {
    ActionMenu(
        title = stringResource(R.string.filter_sort),
        actions = options.map { (value, name) ->
            val current = value == selected
            MenuAction(name, if (current) Icons.Default.Check else null, value = if (current) sortLabel("", reversed).trim() else null, selected = current) { onSelect(value) }
        },
        onDismiss = onDismiss,
    )
}
