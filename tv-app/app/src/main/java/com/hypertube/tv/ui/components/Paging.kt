package com.hypertube.tv.ui.components

import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hypertube.tv.data.Page
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class PagedState<T>(
    val items: List<T> = emptyList(),
    val page: Int = 0,
    val hasMore: Boolean = false,
    val loading: Boolean = true,
    val error: Boolean = false,
)

class PagedViewModel<T>(private val fetch: suspend (page: Int) -> Page<T>, private val keyOf: (T) -> Any) : ViewModel() {
    private val _state = MutableStateFlow(PagedState<T>())
    val state: StateFlow<PagedState<T>> = _state.asStateFlow()
    private var job: Job? = null

    init {
        load(1)
    }

    fun reload() = load(1)

    fun loadMore() {
        if (job?.isActive != true && _state.value.hasMore)
            load(_state.value.page + 1)
    }

    fun replace(item: T) = _state.update { state -> state.copy(items = state.items.map { if (keyOf(it) == keyOf(item)) item else it }) }

    private fun load(page: Int) {
        job?.cancel()
        _state.update { it.copy(loading = true, error = false) }
        job = viewModelScope.launch {
            runCatching { fetch(page) }
                .onSuccess { res ->
                    _state.update {
                        val items = (if (page == 1) emptyList() else it.items) + res.results
                        PagedState(items.distinctBy(keyOf), page, hasMore = res.next != null, loading = false)
                    }
                }
                .onFailure { error ->
                    if (error is CancellationException)
                        throw error
                    _state.update { it.copy(loading = false, hasMore = false, error = page == 1) }
                }
        }
    }
}

fun LazyGridScope.fullLine(key: String, content: @Composable () -> Unit) =
    item(key = key, span = { GridItemSpan(maxLineSpan) }) { content() }

private const val LOAD_AHEAD = 8

@Composable
fun LoadMoreEffect(grid: LazyGridState, hasMore: Boolean, loading: Boolean, onLoadMore: () -> Unit) {
    val nearEnd by remember {
        derivedStateOf {
            val info = grid.layoutInfo
            (info.visibleItemsInfo.lastOrNull()?.index ?: 0) >= info.totalItemsCount - LOAD_AHEAD
        }
    }

    LaunchedEffect(nearEnd, hasMore, loading) {
        if (nearEnd && hasMore && !loading)
            onLoadMore()
    }
}
