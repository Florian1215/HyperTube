import Foundation
import Observation

struct WatchEpisode: Equatable {
    let season: Int
    let episode: Int
    let runtime: Double
}

enum StartFailure {
    case transcodeDown, downloadLimit, busy, offline, source
}

struct StartError: Equatable {
    let message: String
    let failure: StartFailure

    var title: String {
        switch failure {
        case .transcodeDown: L("media_transcode_down")
        case .downloadLimit: L("media_download_limit")
        default: L("media_start_error", message.isEmpty ? L("media_start_error_unknown") : message)
        }
    }

    var advice: String? {
        switch failure {
        case .transcodeDown, .downloadLimit: nil
        case .offline: L("media_retry_launch")
        case .busy: L("retry")
        case .source: L("media_retry_other")
        }
    }
}

enum SourcesFailure {
    case c411, unknown

    var text: String { L(self == .c411 ? "media_c411_down" : "media_sources_down") }
}

private let C411 = "C411"

@MainActor
@Observable
final class MediaModel {
    let type: String
    let id: String
    var media: MediaDetails?
    var notFound = false
    var error = false
    var selected: WatchEpisode?
    var season: Season?
    var torrents: [Torrent] = []
    var torrentsLoading = true
    var torrentRequest: TorrentRequestState?
    var collection: MediaCollection?
    var seasons: [Int: Season] = [:]
    var starting = false
    var streamURL: URL?
    var playerKey = 0
    var playerError: String?
    private(set) var startError: StartError?
    private(set) var sourcesFailure: SourcesFailure?
    private(set) var fromStart = false
    private var resumeMissing = false

    @ObservationIgnored private weak var app: AppModel?
    private var repository: Repository? { app?.repository }
    @ObservationIgnored private var streamTask: Task<Void, Never>?
    @ObservationIgnored private var episodeTask: Task<Void, Never>?
    @ObservationIgnored private var preloaded: String?
    @ObservationIgnored private var failed: [String: Set<String>] = [:]
    @ObservationIgnored private var autoPlay: Bool
    @ObservationIgnored private var playEpisode: (Int, Int)?
    @ObservationIgnored private var visible = false
    @ObservationIgnored private var previewKey: String?
    @ObservationIgnored private var previewTask: Task<Void, Never>?

    init(app: AppModel, type: String, id: String, play: Bool, playEpisode: (Int, Int)?) {
        self.app = app
        self.type = type
        self.id = id
        autoPlay = play
        self.playEpisode = playEpisode
    }

    var isSeries: Bool { media?.isSeries == true }

    var watched: WatchEpisode {
        selected ?? WatchEpisode(season: media?.nextEpisode?.seasonNumber ?? 1, episode: media?.nextEpisode?.episodeNumber ?? 1,
                                 runtime: media?.nextEpisode?.progress ?? 0)
    }

    var episodeDetails: Episode? { season?.episodes.first { $0.episodeNumber == watched.episode } }

    var best: Torrent? { torrents.best }

    private var episodeKey: String { isSeries ? "\(watched.season)-\(watched.episode)" : "movie" }

    var unavailable: Bool { media != nil && !torrentsLoading && best == nil && sourcesFailure == nil }

    var waitingResume: Bool { starting && resumeMissing && !fromStart }

    var watchedBy: [WatchedBy] { isSeries ? episodeDetails?.watchedBy ?? [] : media?.watchedBy ?? [] }

    var menuTarget: MenuTarget? {
        guard let media else { return nil }
        return isSeries ? MenuTarget(media.asMedia, season: watched.season, episode: watched.episode, details: episodeDetails) : MenuTarget(media.asMedia)
    }

    var resumeAt: Double {
        if isSeries { return watched.runtime }
        if let media, !media.complete { return media.progress }
        return 0
    }

    var runtime: Int? { isSeries ? episodeDetails?.runtime : media?.runtime }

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
            useFreshProgress()
        }
    }

    private func useFreshProgress() {
        guard let selected, let episode = episodeDetails else { return }
        self.selected = WatchEpisode(season: selected.season, episode: selected.episode, runtime: episode.complete ? 0 : episode.progress)
    }

    func loadEpisodeData() {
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
                useFreshProgress()
            }
            var found: [Torrent] = []
            var failure: SourcesFailure?
            do {
                found = try await repository.torrents(media, season: watched.season, episode: watched.episode, excluded: failed[episodeKey] ?? [])
            } catch {
                failure = sourcesFailure(error)
            }
            guard !Task.isCancelled else { return }
            torrents = found
            sourcesFailure = failure
            torrentsLoading = false
            preview(best)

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

    private func sourcesFailure(_ error: Error) -> SourcesFailure? {
        if error.isNotFound { return nil }
        if let http = error as? HTTPError, http.status >= 500, http.message?.hasPrefix(C411) == true { return .c411 }
        return .unknown
    }

    func show() {
        visible = true
        if !torrentsLoading {
            preview(best)
        }
    }

    func hide() {
        visible = false
        preview(nil)
    }

    private func preview(_ torrent: Torrent?) {
        let wanted = visible && app?.user != nil ? torrent : nil
        let key = wanted.map { "\($0.id)/\(episodeKey)" }
        guard key != previewKey else { return }
        previewKey = key
        previewTask?.cancel()
        previewTask = nil
        guard let wanted, let repository else { return }
        let season = isSeries ? watched.season : nil, episode = isSeries ? watched.episode : nil
        previewTask = Task { await joinPreview(repository, wanted.id, season, episode) }
    }

    private func joinPreview(_ repository: Repository, _ torrentId: String, _ season: Int?, _ episode: Int?) async {
        let viewer = UUID().uuidString.lowercased()
        var joined = false
        var delay = 1
        while (try? await Task.sleep(for: .seconds(delay))) != nil {
            delay = 30
            joined = true
            let state = try? await repository.joinPreview(torrentId: torrentId, viewer: viewer, season: season, episode: episode)
            if state?.isDownloading == true {
                while (try? await Task.sleep(for: .seconds(3600))) != nil {}
            }
        }
        if joined {
            Task.detached { try? await repository.leavePreview(torrentId: torrentId, viewer: viewer) }
        }
    }

    func setDefaultSource(_ torrent: Torrent) {
        guard let media, let app, let repository else { return }
        app.attempt {
            try await repository.setDefaultTorrent(media, torrentId: torrent.isDefault ? nil : torrent.id, season: self.watched.season, episode: self.watched.episode)
            self.loadEpisodeData()
        }
    }

    func startFromBeginning() {
        fromStart = true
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
        startError = nil
        resumeMissing = false
        fromStart = false
        preview(best?.id == torrentId ? best : nil)

        streamTask = Task {
            do {
                let url = try await repository.startStream(torrentId: torrentId, season: episode?.season, episode: episode?.episode) {
                    resumeMissing = resumeAt > 0
                }
                streamURL = url
                starting = false
                resumeMissing = false
            } catch {
                guard !error.isCancellation else { return }
                let failure = startFailure(error)
                startError = StartError(message: error is StreamError ? (error as? StreamError)?.message ?? "" : app.errorText(error), failure: failure)
                starting = false
                resumeMissing = false
                if failure == .source {
                    failed[key, default: []].insert(torrentId)
                }
                loadEpisodeData()
            }
        }
    }

    private func startFailure(_ error: Error) -> StartFailure {
        if (error as? StreamError)?.transcodeDown == true { return .transcodeDown }
        if error is URLError { return .offline }
        return switch (error as? HTTPError)?.status {
        case 429: .downloadLimit
        case 503: .busy
        default: .source
        }
    }

    func closePlayer(refresh: Bool = true) {
        streamTask?.cancel()
        preloaded = nil
        let wasPlaying = streamURL != nil
        starting = false
        streamURL = nil
        playerError = nil
        startError = nil
        resumeMissing = false
        if refresh && wasPlaying {
            app?.notifyChanged()
        }
    }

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

    func playbackConfig(url: URL, user: User?) -> PlaybackSession.Config? {
        guard let media else { return nil }
        let episode = media.isSeries ? watched : nil
        let subtitle = episode.map { episode in
            [L("serie_season_episode", episode.season, episode.episode), episodeDetails?.name].compactMap { $0 }.joined(separator: " · ")
        }
        return PlaybackSession.Config(
            url: url,
            startAt: resumeAt,
            fromStart: fromStart,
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

    func reportProgress(_ progress: Double, pourcent: Double, minutes: [Int], duration: Double) async -> Bool {
        guard let media, let repository, app?.user != nil else { return false }
        let saved = try? await repository.savePlayback(media.type, media.id, progress: progress, pourcent: pourcent, minutes: minutes, duration: duration,
                                                       season: media.isSeries ? watched.season : nil, episode: media.isSeries ? watched.episode : nil)
        return saved?.finished ?? false
    }

    func preloadFollowing() {
        guard let following, let media, let repository else { return }
        let key = "\(following.season)-\(following.episode)"
        guard preloaded != key else { return }
        preloaded = key

        Task {
            let torrents = try? await repository.torrents(media, season: following.season, episode: following.episode)
            if let best = torrents?.best {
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
