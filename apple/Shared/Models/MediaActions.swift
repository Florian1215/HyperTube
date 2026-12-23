import Foundation

/// What a context menu acts on: a media, one of its seasons or one of its episodes
struct MenuTarget {
    var media: Media
    var season: Int?
    var episode: Int?
    var complete: Bool
    var pourcent: Double
    var progress: Double

    init(_ media: Media, showEpisode: Bool = false) {
        self.media = media
        if showEpisode, let episode = media.episode {
            season = episode.seasonNumber
            self.episode = episode.episodeNumber
        }
        complete = media.complete
        pourcent = media.pourcent
        progress = media.progress
    }

    init(_ media: Media, season: Int, episode: Int?, complete: Bool, pourcent: Double, progress: Double) {
        self.media = media
        self.season = season
        self.episode = episode
        self.complete = complete
        self.pourcent = pourcent
        self.progress = progress
    }
}

/// Actions of the right click menu of the website
extension AppModel {
    func setWatchlist(_ media: Media, _ inWatchlist: Bool) {
        Task {
            do {
                _ = try await repository.setWatchlist(media.type, media.id, inWatchlist: inWatchlist)
                notifyChanged()
            } catch {
                notify(L("error_watchlist", errorText(error)))
            }
        }
    }

    func setWatched(_ target: MenuTarget) {
        progressAction {
            try await self.repository.updateProgress(target.media.type, target.media.id, progress: 0, pourcent: 100, complete: true,
                                                     addWatchedAt: target.progress > 0, season: target.season, episode: target.episode)
        }
    }

    func clearProgress(_ target: MenuTarget) {
        progressAction {
            try await self.repository.deleteProgress(target.media.type, target.media.id, season: target.season, episode: target.episode)
        }
    }

    private func progressAction(_ action: @escaping () async throws -> Void) {
        Task {
            do {
                try await action()
                notifyChanged()
            } catch {
                notify(L("error_progress", errorText(error)))
            }
        }
    }
}
