package com.hypertube.tv.ui.user

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hypertube.tv.AppContainer
import com.hypertube.tv.data.LibraryPage
import com.hypertube.tv.data.MOVIES
import com.hypertube.tv.data.Media
import com.hypertube.tv.data.SERIES
import com.hypertube.tv.data.User
import com.hypertube.tv.data.isNotFound
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

private const val HISTORY = "history"
private const val WATCHLIST = "watchlist"
private const val SEARCH_DELAY_MS = 400L

enum class UserTab(val library: String?, val type: String? = null) {
    Movies(HISTORY, MOVIES),
    Series(HISTORY, SERIES),
    Watchlist(WATCHLIST),
    Comments(null),
}

enum class LibrarySort(val key: String?) {
    Listed(null),
    Title("title"),
    Year("year"),
    Rating("grade"),
    UserRating("user_rating"),
    OwnerRating("owner_rating"),
}

data class LibraryFilters(
    val type: String? = null,
    val genres: List<Int> = emptyList(),
    val year: String? = null,
    val rating: String? = null,
    val userRating: String? = null,
    val language: String? = null,
    val viewed: String? = null,
    val liked: Boolean = false,
) {
    val active get() = listOfNotNull(type, year, rating, userRating, language, viewed).size + (if (genres.isEmpty()) 0 else 1) + (if (liked) 1 else 0)
}

data class UserState(
    val user: User? = null,
    val notFound: Boolean = false,
    val error: Boolean = false,
    val tab: UserTab = UserTab.Movies,
    val counts: Map<UserTab, Int> = emptyMap(),
    val medias: List<Media> = emptyList(),
    val page: Int = 0,
    val hasMore: Boolean = false,
    val loading: Boolean = true,
    val following: Boolean = false,
    val search: String = "",
    val filters: LibraryFilters = LibraryFilters(),
    val sort: LibrarySort = LibrarySort.Listed,
    val reversed: Boolean = false,
    val options: LibraryPage = LibraryPage(),
) {
    fun params(page: Int): Map<String, String> {
        val order = when {
            sort == LibrarySort.Listed -> if (reversed) "asc" else null
            (sort == LibrarySort.Title) == reversed -> "desc"
            else -> "asc"
        }
        return listOf(
            "search" to search.trim().ifEmpty { null },
            "type" to (tab.type ?: filters.type),
            "genres" to filters.genres.joinToString(",").ifEmpty { null },
            "year" to filters.year,
            "rating" to filters.rating,
            "user_rating" to filters.userRating,
            "language" to filters.language,
            "viewed" to filters.viewed,
            "liked" to if (filters.liked) "1" else null,
            "sort" to sort.key,
            "order" to order,
            "page" to page.toString(),
        ).mapNotNull { (name, value) -> value?.let { name to it } }.toMap()
    }
}

@OptIn(FlowPreview::class)
class UserViewModel(private val container: AppContainer, private val id: String) : ViewModel() {
    private val repository = container.repository
    private val _state = MutableStateFlow(UserState())
    val state: StateFlow<UserState> = _state.asStateFlow()
    private var job: Job? = null
    private var countsJob: Job? = null

    init {
        load()
        viewModelScope.launch {
            repository.changes.debounce(300).collect { if (_state.value.user != null) refresh() }
        }
    }

    private fun canSee(user: User) = user.id == container.session.user.value?.id || user.canSeeHistory != false

    fun load() {
        job?.cancel()
        _state.update { UserState(tab = it.tab) }
        job = viewModelScope.launch {
            runCatching { repository.user(id) }
                .onSuccess { user ->
                    _state.update { it.copy(user = user) }
                    loadCounts(user)
                    loadPage(1)
                }
                .onFailure { error ->
                    if (error is CancellationException)
                        throw error
                    _state.update { it.copy(loading = false, notFound = error.isNotFound(), error = !error.isNotFound()) }
                }
        }
    }

    private suspend fun refresh() {
        val user = runCatching { repository.user(id) }.getOrNull() ?: return
        _state.update { it.copy(user = user) }
        loadCounts(user)
        reload()
    }

    private fun loadCounts(user: User) {
        countsJob?.cancel()
        if (!canSee(user))
            return
        countsJob = viewModelScope.launch {
            val counts = UserTab.entries.filter { it.library != null }.map { tab ->
                async { tab to runCatching { repository.library(user.id, tab.library.orEmpty(), UserState(tab = tab).params(1)).count }.getOrNull() }
            }.awaitAll()
            _state.update { state -> state.copy(counts = counts.mapNotNull { (tab, count) -> count?.let { tab to it } }.toMap()) }
        }
    }

    private fun reload(delayMs: Long = 0) {
        job?.cancel()
        job = viewModelScope.launch {
            delay(delayMs)
            loadPage(1)
        }
    }

    fun setTab(tab: UserTab) {
        if (tab == _state.value.tab)
            return
        _state.update { UserState(user = it.user, tab = tab, counts = it.counts) }
        reload()
    }

    fun setSearch(search: String) {
        _state.update { it.copy(search = search) }
        reload(SEARCH_DELAY_MS)
    }

    fun setFilters(filters: LibraryFilters) {
        _state.update { it.copy(filters = filters) }
        reload()
    }

    fun setSort(sort: LibrarySort) {
        _state.update { it.copy(sort = sort, reversed = sort == it.sort && !it.reversed) }
        reload()
    }

    fun loadMore() {
        val current = _state.value
        if (job?.isActive == true || !current.hasMore)
            return
        job = viewModelScope.launch { loadPage(current.page + 1) }
    }

    private suspend fun loadPage(page: Int) {
        val current = _state.value
        val user = current.user ?: return
        val library = current.tab.library
        if (library == null || !canSee(user)) {
            _state.update { it.copy(medias = emptyList(), loading = false, hasMore = false) }
            return
        }
        _state.update { it.copy(loading = true, error = false) }
        runCatching { repository.library(user.id, library, current.params(page)) }
            .onSuccess { res ->
                _state.update {
                    it.copy(
                        medias = ((if (page == 1) emptyList() else it.medias) + res.results).distinctBy(Media::listKey),
                        page = page, hasMore = res.next != null, loading = false, options = res.copy(results = emptyList()),
                    )
                }
            }
            .onFailure { error ->
                if (error is CancellationException)
                    throw error
                _state.update { it.copy(loading = false, hasMore = false, error = page == 1) }
            }
    }

    fun setUser(user: User) = _state.update { it.copy(user = user) }

    fun toggleFollow() {
        val user = _state.value.user ?: return
        if (_state.value.following)
            return
        _state.update { it.copy(following = true) }
        viewModelScope.launch {
            runCatching { repository.setFollow(user.id, user.isFollowing != true) }
                .onSuccess { updated ->
                    _state.update { it.copy(user = user.copy(isFollowing = updated.isFollowing ?: (user.isFollowing != true))) }
                    repository.notifyChanged()
                }
                .onFailure { container.notify(container.errorText(it)) }
            _state.update { it.copy(following = false) }
        }
    }
}
