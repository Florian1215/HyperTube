package com.hypertube.tv.ui.user

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.hypertube.tv.R
import com.hypertube.tv.data.MOVIES
import com.hypertube.tv.data.SERIES
import com.hypertube.tv.ui.components.ActionMenu
import com.hypertube.tv.ui.components.GenreMenu
import com.hypertube.tv.ui.components.HtChip
import com.hypertube.tv.ui.components.HtTextField
import com.hypertube.tv.ui.components.MenuAction
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.components.SortMenu
import com.hypertube.tv.ui.components.genresLabel
import com.hypertube.tv.ui.components.sortLabel
import com.hypertube.tv.ui.components.starText
import com.hypertube.tv.util.displayLanguage

private const val NOT_RATED = "none"
private val MIN_RATINGS = listOf("9", "8", "7", "6", "5")
private val USER_RATINGS = listOf("5", "4.5", "4", "3.5", "3", "2.5", "2", "1.5", "1", "0.5")

private enum class LibraryMenu { Filters, Genres, Type, Year, Rating, UserRating, Language, Viewed, Sort }

private class FilterChoice(val menu: LibraryMenu, val title: String, val value: String?, val options: List<Pair<String?, String>>, val change: (String?) -> LibraryFilters) {
    val label get() = options.find { it.first == value }?.second ?: value.orEmpty()
}

@Composable
fun LibraryTools(state: UserState, isSelf: Boolean, onSearch: (String) -> Unit, onFilters: (LibraryFilters) -> Unit, onSort: (LibrarySort) -> Unit) {
    var menu by remember { mutableStateOf<LibraryMenu?>(null) }
    val filters = state.filters
    val filtersName = stringResource(R.string.filter_title)
    val sorts = librarySorts(state, isSelf)

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        HtTextField(state.search, onSearch, stringResource(R.string.filter_search), Modifier.fillMaxWidth(), underline = true, imeAction = ImeAction.Search)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            HtChip(if (filters.active > 0) "$filtersName ${filters.active}" else filtersName, selected = filters.active > 0, onClick = { menu = LibraryMenu.Filters })
            HtChip(sortLabel(sorts.find { it.first == state.sort }?.second.orEmpty(), state.reversed), selected = state.sort != LibrarySort.Listed || state.reversed, onClick = { menu = LibraryMenu.Sort })
            if (state.page > 0)
                SmallText(pluralStringResource(R.plurals.library_count, state.options.count, state.options.count))
        }
    }

    val current = menu ?: return
    val close = { menu = null }
    val choices = filterChoices(state, isSelf)

    key(current) {
        when (current) {
            LibraryMenu.Filters -> ActionMenu(filtersName, filterActions(state, choices, onFilters) { menu = it }, close)
            LibraryMenu.Genres -> GenreMenu(filters.genres, onChange = { onFilters(filters.copy(genres = it)) }, onDismiss = close)
            LibraryMenu.Sort -> SortMenu(sorts, state.sort, state.reversed, onSort, close)
            else -> choices.find { it.menu == current }?.let { choice ->
                ActionMenu(
                    title = choice.title,
                    actions = choice.options.map { (value, name) ->
                        val selected = value == choice.value
                        MenuAction(name, if (selected) Icons.Default.Check else null, selected = selected) { onFilters(choice.change(value)) }
                    },
                    onDismiss = close,
                )
            }
        }
    }
}

@Composable
private fun filterActions(state: UserState, choices: List<FilterChoice>, onFilters: (LibraryFilters) -> Unit, onOpen: (LibraryMenu) -> Unit): List<MenuAction> {
    val filters = state.filters

    return buildList {
        add(MenuAction(stringResource(R.string.filter_genre), value = genresLabel(filters.genres), keepOpen = true) { onOpen(LibraryMenu.Genres) })
        choices.forEach { choice -> add(MenuAction(choice.title, value = choice.label, keepOpen = true) { onOpen(choice.menu) }) }
        if (state.options.hasLetterboxd)
            add(MenuAction(stringResource(R.string.filter_liked), if (filters.liked) Icons.Default.Check else Icons.Default.Favorite) { onFilters(filters.copy(liked = !filters.liked)) })
        add(MenuAction(stringResource(R.string.filter_reset), Icons.Default.Close) { onFilters(LibraryFilters()) })
    }
}

@Composable
private fun librarySorts(state: UserState, isSelf: Boolean): List<Pair<LibrarySort, String>> = buildList {
    add(LibrarySort.Listed to stringResource(if (state.tab == UserTab.Watchlist) R.string.sort_added_date else R.string.sort_watched_date))
    add(LibrarySort.Title to stringResource(R.string.sort_title))
    add(LibrarySort.Year to stringResource(R.string.sort_year))
    add(LibrarySort.Rating to stringResource(R.string.sort_general_rating))
    if (state.options.hasUserRatings)
        add(LibrarySort.UserRating to stringResource(R.string.filter_your_rating))
    if (state.options.hasOwnerRatings && !isSelf)
        add(LibrarySort.OwnerRating to stringResource(R.string.filter_owner_rating, state.user?.username.orEmpty()))
}

@Composable
private fun filterChoices(state: UserState, isSelf: Boolean): List<FilterChoice> {
    val filters = state.filters
    val options = state.options
    val inHistory = state.tab != UserTab.Watchlist

    return buildList {
        if (state.tab.type == null) {
            val movies = stringResource(R.string.search_type_movies)
            val series = stringResource(R.string.search_type_series)
            add(FilterChoice(LibraryMenu.Type, "$movies / $series", filters.type, listOf(null to stringResource(R.string.filter_all), MOVIES to movies, SERIES to series)) { filters.copy(type = it) })
        }
        add(FilterChoice(LibraryMenu.Year, stringResource(R.string.filter_year), filters.year, yearOptions(options.years)) { filters.copy(year = it) })
        add(FilterChoice(
            LibraryMenu.Rating, stringResource(R.string.filter_rating), filters.rating,
            listOf<Pair<String?, String>>(null to stringResource(R.string.filter_any_rating)) + MIN_RATINGS.map { it to stringResource(R.string.filter_min_rating, starText(it.toDouble() / 2)) },
        ) { filters.copy(rating = it) })
        if (isSelf && inHistory && options.hasLetterboxd)
            add(FilterChoice(
                LibraryMenu.UserRating, stringResource(R.string.filter_your_rating), filters.userRating,
                listOf<Pair<String?, String>>(null to stringResource(R.string.filter_any_your_rating)) + USER_RATINGS.map { it to starText(it.toDouble()) } + (NOT_RATED to stringResource(R.string.filter_not_rated)),
            ) { filters.copy(userRating = it) })
        add(FilterChoice(
            LibraryMenu.Language, stringResource(R.string.filter_language), filters.language,
            listOf<Pair<String?, String>>(null to stringResource(R.string.filter_any_language)) + options.languages.map { it to displayLanguage(it).orEmpty() }.sortedBy { it.second },
        ) { filters.copy(language = it) })
        if (inHistory)
            add(FilterChoice(
                LibraryMenu.Viewed, stringResource(R.string.filter_viewed_year), filters.viewed,
                listOf<Pair<String?, String>>(null to stringResource(R.string.filter_any_viewed_year)) + options.viewedYears.map { it.toString() to stringResource(R.string.filter_viewed_in, it.toString()) },
            ) { filters.copy(viewed = it) })
    }
}

@Composable
private fun yearOptions(years: List<String>): List<Pair<String?, String>> =
    listOf<Pair<String?, String>>(null to stringResource(R.string.filter_any_year)) + years.groupBy { it.take(3) + "0" }.flatMap { (decade, all) ->
        listOf("${decade}s" to stringResource(R.string.filter_decade, decade)) + all.map { it to it }
    }
