package com.hypertube.tv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.ResponseBody
import retrofit2.HttpException
import retrofit2.Response

const val SEARCH_UPCOMING = "upcoming"
const val SEARCH_CONTINUE = "continue to watch"
const val SEARCH_FRIENDS = "friends activity"
const val SEARCH_DIRECTSTREAM = "directstream"
const val SEARCH_FEATURED = "featured"
const val SEARCH_TOP_RATED = "top-rated"
const val SEARCH_POPULAR = "popular"
val SPECIAL_SEARCHES = setOf(SEARCH_UPCOMING, SEARCH_CONTINUE, SEARCH_FRIENDS, SEARCH_DIRECTSTREAM, SEARCH_FEATURED, SEARCH_TOP_RATED, SEARCH_POPULAR)

private const val NEWEST_COMMENTS = "-updated_at"
private const val STATUS_RETRIES = 4

class StreamException(message: String, val code: String?) : Exception(message) {
    val transcodeDown get() = code == "transcode_unreachable"
}

class Repository(private val api: HyperTubeApi, private val http: OkHttpClient, private val json: Json) {
    private val _changes = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    val changes: SharedFlow<Unit> = _changes.asSharedFlow()

    fun notifyChanged() {
        _changes.tryEmit(Unit)
    }

    suspend fun medias(type: String, query: String?, page: Int = 1): Page<Media> = when (query) {
        SEARCH_DIRECTSTREAM -> api.mediaList(type, "directstream", page)
        SEARCH_FEATURED -> api.mediaList(type, "featured", page)
        SEARCH_UPCOMING -> api.mediaList(type, "upcoming", page)
        SEARCH_CONTINUE -> api.mediaList(type, "continue-watching", page)
        SEARCH_FRIENDS -> api.mediaList(type, "friends-activity", page)
        SEARCH_TOP_RATED -> api.mediaList(type, "top-rated", page)
        null, "", SEARCH_POPULAR -> api.medias(type, page)
        else -> api.medias(type, page, query)
    }

    suspend fun media(type: String, id: String) = api.media(type, id)

    suspend fun collection(movieId: String) = api.collection(movieId)

    suspend fun season(seriesId: String, season: Int) = api.season(seriesId, season)

    suspend fun continueWatching(userId: Int) = api.continueWatching(userId).results

    suspend fun comingSoon(userId: Int) = api.comingSoon(userId).results

    suspend fun followingActivity() = api.followingActivity().results

    suspend fun updateProgress(
        type: String,
        id: String,
        progress: Double,
        pourcent: Double,
        complete: Boolean,
        addWatchedAt: Boolean = true,
        season: Int? = null,
        episode: Int? = null,
    ): Progress? {
        if (type == SERIES && episode == null)
            return api.setSeriesWatched(id, buildJsonObject { season?.let { put("season_number", it) } }).decode()

        val body = buildJsonObject {
            put("progress", progress.toInt())
            put("pourcent", pourcent.toInt())
            put("complete", complete)
            if (!addWatchedAt)
                put("watched_at", JsonNull)
            season?.let { put("season_number", it) }
            episode?.let { put("episode_number", it) }
        }
        return api.updateProgress(type, id, body).decode()
    }

    suspend fun savePlayback(
        type: String,
        id: String,
        progress: Double,
        pourcent: Double,
        minutes: List<Int>,
        duration: Double,
        season: Int?,
        episode: Int?,
    ): Progress? {
        val body = buildJsonObject {
            put("progress", progress.toInt())
            put("pourcent", pourcent.toInt())
            put("watched_minutes", JsonArray(minutes.map { JsonPrimitive(it) }))
            put("duration", duration.toInt())
            season?.let { put("season_number", it) }
            episode?.let { put("episode_number", it) }
        }
        return api.updateProgress(type, id, body).decode()
    }

    suspend fun logView(type: String, id: String, watchedAt: String, rewatch: Boolean, season: Int?, episode: Int?) {
        val body = buildJsonObject {
            put("progress", 0)
            put("pourcent", 100)
            put("complete", true)
            put("watched_at", watchedAt)
            put("rewatch", rewatch)
            season?.let { put("season_number", it) }
            episode?.let { put("episode_number", it) }
        }
        api.updateProgress(type, id, body).check()
    }

    suspend fun setPaused(seriesId: String, paused: Boolean) =
        (if (paused) api.pauseSeries(seriesId) else api.resumeSeries(seriesId)).check()

    suspend fun hideFromContinue(type: String, id: String) = api.hideFromContinue(type, id).check()

    suspend fun deleteProgress(type: String, id: String, season: Int? = null, episode: Int? = null): Progress? {
        if (type == SERIES && episode == null)
            return api.deleteSeriesWatched(id, buildJsonObject { season?.let { put("season_number", it) } }).decode()

        val body = buildJsonObject {
            if (type == SERIES) {
                season?.let { put("season_number", it) }
                put("episode_number", episode)
            }
        }
        return api.deleteProgress(type, id, body).decode()
    }

    suspend fun setWatchlist(type: String, id: String, inWatchlist: Boolean): Boolean {
        val response = if (inWatchlist) api.addToWatchlist(type, id) else api.removeFromWatchlist(type, id)
        return response.decode<WatchlistState>()?.inWatchlist ?: inWatchlist
    }

    suspend fun setFeature(type: String, id: String, feature: Boolean, backdropUrl: String?) {
        api.updateFeature(type, id, buildJsonObject {
            put("feature", feature)
            put("backdrop_url", backdropUrl)
        }).decode<JsonObject>()
    }

    suspend fun torrents(media: MediaDetails, season: Int, episode: Int, excluded: Set<String> = emptySet()): List<Torrent> {
        val exclude = excluded.joinToString(",").ifEmpty { null }
        return api.torrents(media.type, media.id, season.takeIf { media.isSeries }, episode.takeIf { media.isSeries }, exclude).results
    }

    suspend fun torrentRequest(media: MediaDetails, season: Int): TorrentRequestState =
        if (media.isSeries) api.torrentRequest(media.type, media.id, season) else api.torrentRequest(media.type, media.id)

    suspend fun setTorrentRequest(media: MediaDetails, requested: Boolean, season: Int): TorrentRequestState {
        val seasonNumber = season.takeIf { media.isSeries }

        if (requested)
            return api.requestTorrent(media.type, media.id, seasonNumber)
        return api.cancelTorrentRequest(media.type, media.id, seasonNumber).decode() ?: TorrentRequestState(false)
    }

    private fun episodeBody(season: Int?, episode: Int?) = buildJsonObject {
        season?.let { put("season_number", it) }
        episode?.let { put("episode_number", it) }
    }

    suspend fun startStream(torrentId: String, season: Int?, episode: Int?, onWaiting: () -> Unit = {}): String {
        var stream = api.startTorrent(torrentId, episodeBody(season, episode))
        if (!stream.ready && stream.status != "error")
            onWaiting()

        while (!stream.ready) {
            if (stream.status == "error" || stream.status == "not-downloaded")
                throw StreamException(stream.error.orEmpty(), stream.errorCode)
            delay(2000)
            stream = torrentStatus(torrentId, season, episode)
        }
        return ServerConfig.API_URL + stream.stream
    }

    private suspend fun torrentStatus(torrentId: String, season: Int?, episode: Int?): TorrentStream {
        repeat(STATUS_RETRIES) {
            try {
                return api.torrentStatus(torrentId, season, episode)
            } catch (error: IOException) {
                delay(2000)
            }
        }
        return api.torrentStatus(torrentId, season, episode)
    }

    suspend fun setDefaultTorrent(media: MediaDetails, torrentId: String?, season: Int, episode: Int) {
        val seasonNumber = season.takeIf { media.isSeries }
        val episodeNumber = episode.takeIf { media.isSeries }

        if (torrentId == null)
            api.removeDefaultTorrent(media.type, media.id, seasonNumber, episodeNumber).check()
        else
            api.setDefaultTorrent(media.type, media.id, seasonNumber, episodeNumber, buildJsonObject { put("torrent_id", torrentId) }).check()
    }

    suspend fun joinPreview(torrentId: String, viewer: String, season: Int?, episode: Int?) = api.joinPreview(torrentId, buildJsonObject {
        put("viewer", viewer)
        season?.let { put("season_number", it) }
        episode?.let { put("episode_number", it) }
    })

    suspend fun leavePreview(torrentId: String, viewer: String) = api.leavePreview(torrentId, buildJsonObject { put("viewer", viewer) }).check()

    suspend fun comments(type: String, id: String, page: Int) = api.comments(type, id, NEWEST_COMMENTS, page)

    suspend fun userComments(userId: Int, page: Int) = api.userComments(userId, NEWEST_COMMENTS, page)

    suspend fun currentUpdate() = api.currentUpdate().update

    suspend fun preloadStream(torrentId: String, season: Int, episode: Int) {
        runCatching { api.startTorrent(torrentId, episodeBody(season, episode)) }
    }

    suspend fun streamTracks(streamDir: String): StreamTracks? = withContext(Dispatchers.IO) {
        runCatching {
            http.newCall(Request.Builder().url(streamDir + "tracks.json").build()).execute().use { res ->
                if (res.isSuccessful) json.decodeFromString(StreamTracks.serializer(), res.body?.string().orEmpty()) else null
            }
        }.getOrNull()
    }

    suspend fun people(search: String, page: Int) = api.people(search, page)

    suspend fun person(id: String) = api.person(id)

    suspend fun personMedias(id: String, role: String, page: Int) = api.personMedias(id, role, page)

    suspend fun users(search: String, page: Int) = api.users(search, page)

    suspend fun user(id: String) = api.user(id)

    suspend fun library(userId: Int, name: String, params: Map<String, String>) = api.library(userId, name, params)

    suspend fun relatedUsers(userId: Int, list: String, page: Int) = api.relatedUsers(userId, list, page)

    suspend fun me() = api.user("me")

    suspend fun setFollow(userId: Int, follow: Boolean) = if (follow) api.follow(userId) else api.unfollow(userId)

    suspend fun setBlock(userId: Int, block: Boolean) = if (block) api.block(userId) else api.unblock(userId)

    suspend fun startTvLogin() = api.startTvLogin()

    suspend fun tvLoginStatus(code: String) = api.tvLoginStatus(code)

    suspend fun logout(refresh: String) {
        runCatching { api.logout(buildJsonObject { put("refresh", refresh) }) }
    }

    suspend fun tvPoll(device: String) = api.tvPoll(device)

    fun errorMessage(error: Throwable): String? {
        val body = (error as? HttpException)?.response()?.errorBody()?.string() ?: return null
        val content = runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull() ?: return null

        listOf("detail", "message").forEach { key -> (content[key] as? JsonPrimitive)?.let { return it.content } }
        val first = content.values.firstOrNull() ?: return null
        return runCatching { (first.jsonArray.first() as JsonPrimitive).content }.getOrNull()
    }

    private fun Response<ResponseBody>.check() {
        if (!isSuccessful)
            throw HttpException(this)
    }

    private inline fun <reified T> Response<ResponseBody>.decode(): T? {
        if (!isSuccessful)
            throw HttpException(this)
        val text = body()?.string().orEmpty()
        return if (text.isBlank()) null else runCatching { json.decodeFromString<T>(text) }.getOrNull()
    }
}

fun Throwable.isNotFound() = (this as? HttpException)?.code() == 404
