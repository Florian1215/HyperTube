import Foundation
import Observation

private let HERO_COUNT = 5

@MainActor
@Observable
final class HomeModel {
    var heroes: [Media]?
    var featured: [Media]?
    var popular: [Media]?
    var mostRated: [Media]?
    var continueWatching: [Media] = []
    var comingSoon: [Media] = []
    var directStream: [Media] = []
    var friends: [[Media]] = []
    var update: SiteUpdate?
    var error = false
    @ObservationIgnored private var seed = UInt64.random(in: 1...UInt64.max)

    func load(_ app: AppModel) async {
        let repository = app.repository
        let user = app.user

        @Sendable func list(_ type: String, _ query: String?) async -> [Media]? {
            try? await repository.medias(type, query: query).results
        }

        async let featuredMovies = list(MOVIES, SEARCH_FEATURED)
        async let featuredSeries = list(SERIES, SEARCH_FEATURED)
        async let movies = list(MOVIES, nil)
        async let series = list(SERIES, nil)
        async let topRated = list(MOVIES, SEARCH_TOP_RATED)
        async let streamMovies = list(MOVIES, SEARCH_DIRECTSTREAM)
        async let streamSeries = list(SERIES, SEARCH_DIRECTSTREAM)
        async let continueWatching = user != nil ? ((try? await repository.continueWatching(user!.id)) ?? []) : []
        async let comingSoon = user != nil ? ((try? await repository.comingSoon(user!.id)) ?? []) : []
        async let update = try? await repository.currentUpdate()
        async let friends = user != nil ? ((try? await repository.followingActivity()) ?? []) : []

        let (fm, fs, mv, sr, tr, sm, ss) = await (featuredMovies, featuredSeries, movies, series, topRated, streamMovies, streamSeries)
        let (cw, cs, fr) = await (continueWatching, comingSoon, friends)
        let news = await update
        guard !Task.isCancelled else { return }

        var random = SeededRandom(seed: seed)
        let allFeatured = (withBackdrop(fm) + withBackdrop(fs)).sorted { ($0.featureAt ?? "") > ($1.featureAt ?? "") }
        heroes = Array(allFeatured.prefix(HERO_COUNT))
        featured = notWatched(Array(allFeatured.dropFirst(HERO_COUNT)))
        popular = (notWatched(mv) + notWatched(sr)).shuffled(using: &random)
        mostRated = notWatched(tr).shuffled(using: &random)
        self.continueWatching = cw
        self.comingSoon = cs
        self.update = news ?? nil
        directStream = (notWatched(sm) + notWatched(ss)).sorted { ($0.lastWatchedAt ?? "") > ($1.lastWatchedAt ?? "") }
        self.friends = groupActivities(withBackdrop(fr))
        error = fm == nil && mv == nil
    }

    private func notWatched(_ medias: [Media]?) -> [Media] {
        withBackdrop(medias).filter { !$0.complete }
    }

    private func withBackdrop(_ medias: [Media]?) -> [Media] {
        (medias ?? []).filter { $0.backdropUrl?.isEmpty == false }
    }
}

struct SeededRandom: RandomNumberGenerator {
    private var state: UInt64

    init(seed: UInt64) {
        state = seed
    }

    mutating func next() -> UInt64 {
        state &+= 0x9E3779B97F4A7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
        z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
        return z ^ (z >> 31)
    }
}

func unique(_ medias: [Media]) -> [Media] {
    var seen = Set<String>()
    return medias.filter { seen.insert($0.listKey).inserted }
}
