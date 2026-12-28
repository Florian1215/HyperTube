import Foundation

// Special search queries, same values as the website (medias.service.ts)
let SEARCH_UPCOMING = "upcoming"
let SEARCH_CONTINUE = "continue to watch"
let SEARCH_FRIENDS = "friends activity"
let SEARCH_DIRECTSTREAM = "directstream"
let SEARCH_FEATURED = "featured"
let SEARCH_TOP_RATED = "top-rated"
let SEARCH_POPULAR = "popular"
let SPECIAL_SEARCHES: Set<String> = [SEARCH_UPCOMING, SEARCH_CONTINUE, SEARCH_FRIENDS, SEARCH_DIRECTSTREAM, SEARCH_FEATURED, SEARCH_TOP_RATED, SEARCH_POPULAR]

/// The download or the transcode failed (StreamError of the website)
struct StreamError: Error {
    let message: String?
    let code: String?

    /// The transcode server is down: not the fault of the torrent
    var transcodeDown: Bool { code == "transcode_unreachable" }
}

/// Endpoints used by the website services (src/services/*.service.ts)
final class Repository: @unchecked Sendable {
    let api: APIClient

    init(api: APIClient) {
        self.api = api
    }

    /* ------------------------------------------------ MEDIAS -------------------------------------------------- */
    func medias(_ type: String, query: String?, page: Int = 1) async throws -> Page<Media> {
        let lists = [SEARCH_DIRECTSTREAM: "directstream", SEARCH_FEATURED: "featured", SEARCH_UPCOMING: "upcoming",
                     SEARCH_CONTINUE: "continue-watching", SEARCH_FRIENDS: "friends-activity", SEARCH_TOP_RATED: "top-rated"]
        if let query, let list = lists[query] {
            return try await api.get("\(type)/\(list)/", query: ["page": page])
        }
        let search = (query == nil || query == "" || query == SEARCH_POPULAR) ? nil : query
        return try await api.get("\(type)/", query: ["page": page, "search": search])
    }

    func media(_ type: String, _ id: String) async throws -> MediaDetails {
        try await api.get("\(type)/\(id)/")
    }

    func collection(_ movieId: String) async throws -> MediaCollection {
        try await api.get("movies/\(movieId)/collection/")
    }

    func season(_ seriesId: String, _ season: Int) async throws -> Season {
        try await api.get("series/\(seriesId)/season/\(season)/")
    }

    func continueWatching(_ userId: Int) async throws -> [Media] {
        (try await api.get("users/\(userId)/continue-watching/") as Page<Media>).results
    }

    func comingSoon(_ userId: Int) async throws -> [Media] {
        (try await api.get("users/\(userId)/coming-soon/") as Page<Media>).results
    }

    func followingActivity() async throws -> [Media] {
        (try await api.get("users/following/activity/") as Page<Media>).results
    }

    /* ------------------------------------------------ PROGRESS ------------------------------------------------ */
    /// Without an episode, a series (or one of its seasons) is marked as watched entirely
    func updateProgress(_ type: String, _ id: String, progress: Double, pourcent: Double, complete: Bool, addWatchedAt: Bool = true,
                        season: Int? = nil, episode: Int? = nil) async throws {
        if type == SERIES && episode == nil {
            try await api.send("POST", "series/\(id)/watched/", body: season.map { ["season_number": $0] } ?? [:])
            return
        }
        var body: [String: Any] = ["progress": Int(progress), "pourcent": Int(pourcent), "complete": complete]
        if !addWatchedAt {
            body["watched_at"] = NSNull()
        }
        if let season { body["season_number"] = season }
        if let episode { body["episode_number"] = episode }
        try await api.send("PATCH", "\(type)/\(id)/progress/", body: body)
    }

    /// The API decides whether the video is watched, with the minutes played. duration: in seconds
    func savePlayback(_ type: String, _ id: String, progress: Double, pourcent: Double, minutes: [Int], duration: Double,
                      season: Int?, episode: Int?) async throws -> PlaybackSaved {
        var body: [String: Any] = ["progress": Int(progress), "pourcent": Int(pourcent), "watched_minutes": minutes, "duration": Int(duration)]
        if let season { body["season_number"] = season }
        if let episode { body["episode_number"] = episode }
        return try await api.send("PATCH", "\(type)/\(id)/progress/", body: body)
    }

    func deleteProgress(_ type: String, _ id: String, season: Int? = nil, episode: Int? = nil) async throws {
        if type == SERIES && episode == nil {
            try await api.send("DELETE", "series/\(id)/watched/", body: season.map { ["season_number": $0] } ?? [:])
            return
        }
        var body: [String: Any] = [:]
        if type == SERIES {
            if let season { body["season_number"] = season }
            body["episode_number"] = episode ?? NSNull()
        }
        try await api.send("DELETE", "\(type)/\(id)/progress/", body: body)
    }

    func setWatchlist(_ type: String, _ id: String, inWatchlist: Bool) async throws -> Bool {
        let data = try await api.send(inWatchlist ? "POST" : "DELETE", "\(type)/\(id)/watchlist/")
        return (try? api.decode(data) as WatchlistState)?.inWatchlist ?? inWatchlist
    }

    func setFeature(_ type: String, _ id: String, feature: Bool, backdropUrl: String?) async throws {
        try await api.send("PATCH", "\(type)/\(id)/feature/", body: ["feature": feature, "backdrop_url": backdropUrl ?? NSNull()])
    }

    /* ------------------------------------------------ TORRENTS ------------------------------------------------ */
    private func episodeQuery(_ media: MediaDetails, _ season: Int, _ episode: Int) -> [String: Any?] {
        media.isSeries ? ["season_number": season, "episode_number": episode] : [:]
    }

    /// excluded: the torrents that failed to start, not selected by the API while another one is left
    func torrents(_ media: MediaDetails, season: Int, episode: Int, excluded: Set<String> = []) async throws -> [Torrent] {
        var query = episodeQuery(media, season, episode)
        if !excluded.isEmpty {
            query["exclude"] = excluded.joined(separator: ",")
        }
        return (try await api.get("\(media.type)/\(media.id)/torrents/", query: query) as Page<Torrent>).results
    }

    /// A series is requested by season, never by episode
    private func requestQuery(_ media: MediaDetails, _ season: Int) -> [String: Any?] {
        media.isSeries ? ["season_number": season] : [:]
    }

    func torrentRequest(_ media: MediaDetails, season: Int) async throws -> TorrentRequestState {
        try await api.get("\(media.type)/\(media.id)/torrents/request/", query: requestQuery(media, season))
    }

    func setTorrentRequest(_ media: MediaDetails, requested: Bool, season: Int) async throws -> TorrentRequestState {
        let path = "\(media.type)/\(media.id)/torrents/request/"
        if requested {
            return try await api.send("POST", path, query: requestQuery(media, season))
        }
        let data = try await api.send("DELETE", path, query: requestQuery(media, season))
        return (try? api.decode(data) as TorrentRequestState) ?? TorrentRequestState(requested: false)
    }

    /// An episode needs its season too: a torrent can hold the whole series
    private func episodeBody(_ season: Int?, _ episode: Int?) -> [String: Any] {
        guard let season, let episode else { return [:] }
        return ["season_number": season, "episode_number": episode]
    }

    /// Starts the download and waits until the video can be played, returns the full URL of its HLS playlist.
    /// The API ends by itself the downloads that don't advance anymore, with an error
    func startStream(torrentId: String, season: Int?, episode: Int?) async throws -> URL {
        var stream: TorrentStream = try await api.send("POST", "torrents/\(torrentId)/", body: episodeBody(season, episode))
        while true {
            try Task.checkCancellation()
            if stream.ready, let url = URL(string: ServerConfig.apiURL + stream.stream) {
                return url
            }
            // not-downloaded: it was deleted meanwhile
            if stream.status == "error" || stream.status == "not-downloaded" {
                throw StreamError(message: stream.error, code: stream.errorCode)
            }
            try await Task.sleep(for: .seconds(2))
            stream = try await api.get("torrents/\(torrentId)/", query: ["season_number": season, "episode_number": episode])
        }
    }

    /// Fire and forget: prepares the next episode while the current one is playing
    func preloadStream(torrentId: String, season: Int, episode: Int) async {
        _ = try? await api.send("POST", "torrents/\(torrentId)/", body: episodeBody(season, episode))
    }

    func streamTracks(_ streamDir: URL) async -> StreamTracks? {
        guard let data = try? await api.file(streamDir.appendingPathComponent("tracks.json")) else { return nil }
        return try? api.decode(data)
    }

    /* --------------------------------------------- PEOPLE & USERS --------------------------------------------- */
    func people(_ search: String, page: Int) async throws -> Page<People> {
        try await api.get("people/", query: ["search": search, "page": page])
    }

    func person(_ id: String) async throws -> Person {
        try await api.get("people/\(id)/")
    }

    func personMedias(_ id: String, role: String, page: Int) async throws -> PersonMedias {
        try await api.get("people/\(id)/medias/", query: ["role": role, "page": page])
    }

    func users(_ search: String, page: Int) async throws -> Page<User> {
        try await api.get("users/", query: ["search": search, "page": page])
    }

    func user(_ id: String) async throws -> User {
        try await api.get("users/\(id)/")
    }

    func me() async throws -> User {
        try await user("me")
    }

    func history(_ userId: Int, type: String, page: Int) async throws -> Page<Media> {
        try await api.get("users/\(userId)/history/", query: ["type": type, "page": page])
    }

    func watchlist(_ userId: Int, page: Int) async throws -> Page<Media> {
        try await api.get("users/\(userId)/watchlist/", query: ["page": page])
    }

    func setFollow(_ userId: Int, follow: Bool) async throws -> User {
        try await api.send(follow ? "POST" : "DELETE", "users/\(userId)/follow/")
    }

    /* ------------------------------------------------ SIGN-IN ------------------------------------------------ */
    /// Sign in of the website (auth.service.ts)
    func login(username: String, password: String) async throws -> Token {
        try await api.send("POST", "auth/login/", body: ["username": username.trimmingCharacters(in: .whitespaces), "password": password])
    }

    /// Closes the session on the server: its tokens would still work otherwise
    func logout(refresh: String) async {
        _ = try? await api.send("POST", "auth/logout/", body: ["refresh": refresh])
    }

    /* --------------------------------------------- TV SIGN-IN & CAST ------------------------------------------ */
    func startTvLogin() async throws -> TvLoginSession {
        try await api.send("POST", "auth/tv/")
    }

    func tvLoginStatus(_ code: String) async throws -> TvLoginStatus {
        try await api.get("auth/tv/\(code)/")
    }

    func tvPoll(device: String) async throws -> TvPoll {
        try await api.get("tv/poll/", query: ["device": device])
    }
}
