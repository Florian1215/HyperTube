import Foundation
import Observation

/// The episode to play: iWatchEpisode on the website
struct WatchEpisode: Equatable {
    let season: Int
    let episode: Int
    let runtime: Double
}

/// The media page: details, the source to play, the seasons or the collection, and the playback
@MainActor
@Observable
final class MediaModel {
    let type: String
    let id: String
    var media: MediaDetails?
    var notFound = false
    var error = false
    var selected: WatchEpisode?
    /// Season of the episode to play
    var season: Season?
    var torrents: [Torrent] = []
    var torrentsLoading = true
    var torrentRequest: TorrentRequestState?
    var collection: MediaCollection?
    /// Seasons displayed in the seasons section, by number
    var seasons: [Int: Season] = [:]
    var starting = false
    var streamURL: URL?
    /// Increased to play the same stream again in a new player
    var playerKey = 0
    var playerError: String?

    @ObservationIgnored private weak var app: AppModel?
    private var repository: Repository? { app?.repository }
    @ObservationIgnored private var streamTask: Task<Void, Never>?
    @ObservationIgnored private var episodeTask: Task<Void, Never>?
    @ObservationIgnored private var preloaded: String?
    /// Torrents that failed to start, by movie / episode: the API selects another one while there is one left
    @ObservationIgnored private var failed: [String: Set<String>] = [:]
    @ObservationIgnored private var autoPlay: Bool
    @ObservationIgnored private var playEpisode: (Int, Int)?

    /// play starts the playback once loaded (media cast from the website), of playEpisode (season, episode) for a series
    init(app: AppModel, type: String, id: String, play: Bool, playEpisode: (Int, Int)?) {
        self.app = app
        self.type = type
        self.id = id
        autoPlay = play
        self.playEpisode = playEpisode
    }

    var isSeries: Bool { media?.isSeries == true }

    /// Without a selected episode, the next episode to watch given by the API
    var watched: WatchEpisode {
        selected ?? WatchEpisode(season: media?.nextEpisode?.seasonNumber ?? 1, episode: media?.nextEpisode?.episodeNumber ?? 1,
                                 runtime: media?.nextEpisode?.progress ?? 0)
    }

    var episodeDetails: Episode? { season?.episodes.first { $0.episodeNumber == watched.episode } }

    var best: Torrent? { torrents.first { $0.isSelected } }

    private var episodeKey: String { isSeries ? "\(watched.season)-\(watched.episode)" : "movie" }

    var unavailable: Bool { media != nil && !torrentsLoading && best == nil }

    var resumeAt: Double {
        if isSeries { return watched.runtime }
        if let media, !media.complete { return media.progress }
        return 0
    }

    var runtime: Int? { isSeries ? episodeDetails?.runtime : media?.runtime }

    /// getFollowingEpisode of the website
    var following: WatchEpisode? {
        guard let current = media, current.isSeries, let currentSeason = season else { return nil }
        let watched = watched
        if let next = currentSeason.episodes.filter({ $0.episodeNumber > watched.episode }).min(by: { $0.episodeNumber < $1.episodeNumber }) {
            return isFuture(next.releaseDate) ? nil : WatchEpisode(season: watched.season, episode: next.episodeNumber, runtime: next.complete ? 0 : next.progress)
        }
        if watched.season < (current.numberOfSeasons ?? 0) {
            return WatchEpisode(season: watched.season + 1, episode: 1, runtime: 0)
        }
        return nil
    }

    /* ------------------------------------------------- LOADING ------------------------------------------------ */
    func load() async {
        guard let repository else { return }
        error = false
        notFound = false
        do {
            let media = try await repository.media(type, id)
            self.media = media
            if media.isSeries, let (season, episode) = playEpisode {
                let next = media.nextEpisode.flatMap { $0.seasonNumber == season && $0.episodeNumber == episode ? $0 : nil }
                selected = WatchEpisode(season: season, episode: episode, runtime: next?.progress ?? 0)
            }
            playEpisode = nil
            loadEpisodeData()
            if !media.isSeries {
                collection = try? await repository.collection(media.id)
            }
        } catch {
            guard !error.isCancellation else { return }
            notFound = error.isNotFound
            self.error = !error.isNotFound
        }
    }

    /// After a change made elsewhere (context menu, progress): reloads the details and the loaded seasons
    func refresh() async {
        guard let repository, streamURL == nil else { return }
        if let media = try? await repository.media(type, id) {
            self.media = media
        }
        for number in seasons.keys {
            await loadSeason(number, force: true)
        }
        let watchedSeason = watched.season
        if isSeries, let season = try? await repository.season(id, watchedSeason), watched.season == watchedSeason {
            self.season = season
        }
    }

    /// Season, torrents and torrent request of the episode to play
    private func loadEpisodeData() {
        guard let media, let repository else { return }
        let watched = watched
        episodeTask?.cancel()
        torrentsLoading = true
        torrentRequest = nil

        episodeTask = Task {
            if media.isSeries {
                var season = seasons[watched.season]
                if season == nil {
                    season = try? await repository.season(id, watched.season)
                }
                guard !Task.isCancelled else { return }
                self.season = season
                if let season {
                    seasons[watched.season] = season
                }
            }
            let torrents = (try? await repository.torrents(media, season: watched.season, episode: watched.episode)) ?? []
            guard !Task.isCancelled else { return }
            self.torrents = torrents
            torrentsLoading = false

            if autoPlay {
                autoPlay = false
                if let best {
                    play(best.id)
                }
            }
            if unavailable && app?.user != nil, let request = try? await repository.torrentRequest(media, season: watched.season) {
                torrentRequest = request
            }
        }
    }

    func loadSeason(_ number: Int, force: Bool = false) async {
        guard let repository, force || seasons[number] == nil else { return }
        if let season = try? await repository.season(id, number) {
            seasons[number] = season
        }
    }

    func selectEpisode(_ episode: WatchEpisode, play: Bool = false) {
        closePlayer(refresh: false)
        autoPlay = play
        selected = episode
        loadEpisodeData()
    }

    /* ------------------------------------------------- PLAYBACK ----------------------------------------------- */
    func play(_ torrentId: String? = nil) {
        guard let app, let repository else { return }
        guard let torrentId = torrentId ?? best?.id else {
            app.notify(L("error_torrent_not_found"))
            return
        }
        if isSeries {
            selected = watched
        }
        let episode = isSeries ? watched : nil
        let key = episodeKey
        streamTask?.cancel()
        starting = true
        playerError = nil

        streamTask = Task {
            do {
                let url = try await repository.startStream(torrentId: torrentId, season: episode?.season, episode: episode?.episode)
                streamURL = url
                starting = false
            } catch {
                guard !error.isCancellation else { return }
                app.notify(app.errorText(error))
                starting = false
                // Nothing wrong with the torrent when the transcode server is down, or when nothing can be downloaded for now
                if (error as? StreamError)?.transcodeDown != true && (error as? HTTPError)?.status != 503 {
                    failed[key, default: []].insert(torrentId)
                }
                // The torrent may have been replaced by the API (removed from the tracker)
                loadEpisodeData()
            }
        }
    }

    func closePlayer(refresh: Bool = true) {
        streamTask?.cancel()
        preloaded = nil
        let wasPlaying = streamURL != nil
        starting = false
        streamURL = nil
        playerError = nil
        if refresh && wasPlaying {
            app?.notifyChanged()
        }
    }

    /// Connects the playback to the page: progress, next episode, end and errors
    func bind(_ session: PlaybackSession) {
        session.hasNext = { [weak self] in self?.following != nil }
        session.onProgress = { [weak self] progress, pourcent, minutes, duration in
            await self?.reportProgress(progress, pourcent: pourcent, minutes: minutes, duration: duration) ?? false
        }
        session.onNextShown = { [weak self] in self?.preloadFollowing() }
        session.onEnded = { [weak self] in
            if self?.isSeries == true { self?.playFollowing() } else { self?.closePlayer() }
        }
        session.onError = { [weak self] message in self?.onPlayerError(message) }
    }

    /// The config of the player for the stream to play
    func playbackConfig(url: URL, user: User?) -> PlaybackSession.Config? {
        guard let media else { return nil }
        let episode = media.isSeries ? watched : nil
        let subtitle = episode.map { episode in
            [L("serie_season_episode", episode.season, episode.episode), episodeDetails?.name].compactMap { $0 }.joined(separator: " · ")
        }
        return PlaybackSession.Config(
            url: url,
            startAt: resumeAt,
            runtimeMinutes: runtime ?? 0,
            title: media.title,
            subtitle: subtitle,
            artwork: media.backdropUrl,
            isEpisode: media.isSeries,
            preferredAudio: user.map { $0.preferredLanguage == "vf" ? "fr" : media.originalLanguage } ?? nil,
            trackProgress: user != nil
        )
    }

    func onPlayerError(_ message: String) {
        playerError = message
    }

    func reloadPlayer() {
        playerError = nil
        playerKey += 1
    }

    /// Whether this save finished the video
    func reportProgress(_ progress: Double, pourcent: Double, minutes: [Int], duration: Double) async -> Bool {
        guard let media, let repository, app?.user != nil else { return false }
        let saved = try? await repository.savePlayback(media.type, media.id, progress: progress, pourcent: pourcent, minutes: minutes, duration: duration,
                                                       season: media.isSeries ? watched.season : nil, episode: media.isSeries ? watched.episode : nil)
        return saved?.finished ?? false
    }

    /// Starts the download of the next episode when the "next episode" button shows up
    func preloadFollowing() {
        guard let following, let media, let repository else { return }
        let key = "\(following.season)-\(following.episode)"
        guard preloaded != key else { return }
        preloaded = key

        Task {
            let torrents = try? await repository.torrents(media, season: following.season, episode: following.episode)
            if let best = torrents?.first(where: { $0.isSelected }) {
                await repository.preloadStream(torrentId: best.id, season: following.season, episode: following.episode)
            }
        }
    }

    func playFollowing() {
        if let following {
            selectEpisode(following, play: true)
        } else {
            closePlayer()
        }
    }

    /* ------------------------------------------------- ACTIONS ------------------------------------------------ */
    func toggleWatchlist() {
        guard let media, let app, let repository else { return }
        Task {
            do {
                let inWatchlist = try await repository.setWatchlist(media.type, media.id, inWatchlist: media.inWatchlist != true)
                self.media?.inWatchlist = inWatchlist
                app.notifyChanged()
            } catch {
                app.notify(L("error_watchlist", app.errorText(error)))
            }
        }
    }

    func toggleTorrentRequest() {
        guard let media, let request = torrentRequest, let app, let repository else { return }
        let watched = watched
        Task {
            do {
                torrentRequest = try await repository.setTorrentRequest(media, requested: !request.requested, season: watched.season)
            } catch {
                app.notify(app.errorText(error))
            }
        }
    }
}
