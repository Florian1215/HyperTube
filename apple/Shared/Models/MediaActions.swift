import Foundation

struct MenuTarget {
    var media: Media
    var season: Int?
    var episode: Int?
    var complete: Bool
    var pourcent: Double
    var progress: Double
    var watchedAt: String?

    init(_ media: Media, showEpisode: Bool = false) {
        self.media = media
        if showEpisode, let episode = media.episode {
            season = episode.seasonNumber
            self.episode = episode.episodeNumber
        }
        complete = media.complete
        pourcent = media.pourcent
        progress = media.progress
        watchedAt = media.watchedAt
    }

    init(_ media: Media, season: Int, episode: Int, details: Episode?) {
        self.media = media
        self.season = season
        self.episode = episode
        complete = details?.complete ?? false
        pourcent = details?.pourcent ?? 0
        progress = details?.progress ?? 0
        watchedAt = details?.watchedAt
    }

    var isWholeSeries: Bool { media.type == SERIES && episode == nil }
    var deletesLog: Bool { watchedAt != nil && !isWholeSeries }
    var hasProgress: Bool { !complete && pourcent > 0 && pourcent < 100 }

    var title: String {
        guard let season, let episode else { return media.title }
        return "\(media.title) · \(L("serie_season_episode", season, episode))"
    }
}

extension AppModel {
    func setWatchlist(_ media: Media, _ inWatchlist: Bool) {
        change("error_watchlist") {
            _ = try await self.repository.setWatchlist(media.type, media.id, inWatchlist: inWatchlist)
        }
    }

    func setWatched(_ target: MenuTarget) {
        change("error_progress") {
            try await self.repository.updateProgress(target.media.type, target.media.id, progress: 0, pourcent: 100, complete: true,
                                                     addWatchedAt: target.progress > 0, season: target.season, episode: target.episode)
        }
    }

    func clearProgress(_ target: MenuTarget) {
        change("error_progress") {
            try await self.repository.deleteProgress(target.media.type, target.media.id, season: target.season, episode: target.episode)
        }
    }

    func logView(_ target: MenuTarget, watchedAt: Date, rewatch: Bool) {
        change("error_progress") {
            try await self.repository.logView(target.media.type, target.media.id, watchedAt: watchedAt, rewatch: rewatch,
                                              season: target.season, episode: target.episode)
        }
    }

    func setPaused(_ media: Media, _ paused: Bool) {
        change { try await self.repository.setPaused(media.id, paused: paused) }
    }

    func hideFromContinue(_ media: Media) {
        change { try await self.repository.hideFromContinue(media.type, media.id) }
    }

    func setFollow(_ user: User, _ follow: Bool, onChanged: @escaping (User) -> Void) {
        change {
            var updated = user
            updated.isFollowing = try await self.repository.setFollow(user.id, follow: follow).isFollowing ?? follow
            onChanged(updated)
        }
    }

    func setBlock(_ user: User, _ block: Bool, onChanged: @escaping (User) -> Void) {
        change {
            let result = try await self.repository.setBlock(user.id, block: block)
            var updated = user
            updated.isBlocked = result.isBlocked ?? block
            updated.isFollowing = result.isFollowing ?? false
            onChanged(updated)
            self.notify(L(block ? "profile_blocked" : "profile_unblocked", user.username), error: false)
        }
    }

    private func change(_ message: String? = nil, _ action: @escaping () async throws -> Void) {
        attempt(message) {
            try await action()
            self.notifyChanged()
        }
    }
}

private let LOG_HOUR = 12

func logDate(_ day: Date) -> Date {
    let calendar = Calendar.current
    if calendar.isDateInToday(day) { return Date() }
    return calendar.date(bySettingHour: LOG_HOUR, minute: 0, second: 0, of: day) ?? day
}
