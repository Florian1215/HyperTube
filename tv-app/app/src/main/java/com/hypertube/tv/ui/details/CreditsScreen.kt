@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.details

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.R
import com.hypertube.tv.data.MediaDetails
import com.hypertube.tv.data.People
import com.hypertube.tv.ui.LocalAppContainer
import com.hypertube.tv.ui.Navigator
import com.hypertube.tv.ui.TopBar
import com.hypertube.tv.ui.TopBarItem
import com.hypertube.tv.ui.components.BigTitle
import com.hypertube.tv.ui.components.CenteredMessage
import com.hypertube.tv.ui.components.FocusRow
import com.hypertube.tv.ui.components.HtButton
import com.hypertube.tv.ui.components.HtTabs
import com.hypertube.tv.ui.components.Placeholder
import com.hypertube.tv.ui.components.Tab
import com.hypertube.tv.ui.components.fullLine
import com.hypertube.tv.ui.home.SCREEN_PADDING
import com.hypertube.tv.ui.people.PersonCard
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.util.displayCountry
import com.hypertube.tv.util.displayLanguage
import com.hypertube.tv.util.formatDate
import com.hypertube.tv.util.formatMoney
import kotlinx.coroutines.CancellationException

private const val INFO_TAB = 0
private const val CAST_TAB = 1
private val FINISHED_STATUSES = setOf("Ended", "Canceled")

private fun List<People>.uniqueByJob() = distinctBy { it.id to it.job }

@Composable
fun CreditsScreen(nav: Navigator, type: String, id: String) {
    val repository = LocalAppContainer.current.repository
    var media by remember { mutableStateOf<MediaDetails?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var failed by remember { mutableStateOf(false) }
    var tab by rememberSaveable { mutableIntStateOf(INFO_TAB) }

    LaunchedEffect(attempt) {
        failed = false
        try {
            media = repository.media(type, id)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Throwable) {
            failed = true
        }
    }

    val current = media
    val cast = remember(current) { current?.cast.orEmpty().uniqueByJob() }
    val crew = remember(current) { current?.crew.orEmpty().uniqueByJob() }
    val facts = current?.let { mediaFacts(it) }.orEmpty()

    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = SCREEN_PADDING, end = SCREEN_PADDING, bottom = SCREEN_PADDING),
        horizontalArrangement = Arrangement.spacedBy(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        fullLine("top") { TopBar(nav, TopBarItem.None, horizontalPadding = 0.dp) }
        if (failed)
            fullLine("error") {
                CenteredMessage(stringResource(R.string.error_network)) { HtButton(stringResource(R.string.retry), onClick = { attempt++ }) }
            }
        else if (current == null)
            fullLine("loading") { Placeholder(Modifier.fillMaxWidth().height(200.dp)) }
        else {
            fullLine("title") { BigTitle(current.title, exponent = current.year) }
            fullLine("tabs") {
                HtTabs(
                    listOf(Tab(stringResource(R.string.credits_info)), Tab(stringResource(R.string.credits_cast), cast.size), Tab(stringResource(R.string.credits_crew), crew.size)),
                    active = tab,
                    onChange = { tab = it },
                )
            }
            if (tab == INFO_TAB) {
                if (current.summary.isNotBlank())
                    fullLine("summary") { Fact(stringResource(R.string.media_synopsis), current.summary) }
                items(facts) { (name, value) -> Fact(name, value) }
            } else
                items(if (tab == CAST_TAB) cast else crew) { person -> PersonCard(person, onClick = { nav.person(person.id) }) }
        }
    }
}

@Composable
private fun Fact(name: String, value: String) {
    FocusRow(onClick = {}, focusedScale = 1f, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(name, style = HtText.Label)
            Text(value, style = HtText.Body)
        }
    }
}

@Composable
private fun mediaFacts(media: MediaDetails): List<Pair<String, String>> {
    val series = media.isSeries
    val endDate = if (series && media.status in FINISHED_STATUSES) formatDate(media.endDate) else null

    return listOf(
        R.string.info_original_title to media.originalTitle,
        R.string.info_original_language to displayLanguage(media.originalLanguage),
        (if (series) R.string.info_start else R.string.media_release) to formatDate(media.releaseDate),
        R.string.info_end to endDate,
        R.string.serie_seasons to media.numberOfSeasons?.takeIf { series }?.toString(),
        R.string.info_episodes to media.numberOfEpisodes?.takeIf { series }?.toString(),
        R.string.info_countries to media.productionCountries.joinToString(", ") { displayCountry(it) },
        R.string.info_companies to media.productionCompanies.joinToString(", "),
        R.string.info_budget to media.budget?.let(::formatMoney),
        R.string.info_revenue to media.revenue?.let(::formatMoney),
    ).mapNotNull { (name, value) -> value?.takeIf { it.isNotBlank() }?.let { stringResource(name) to it } }
}
