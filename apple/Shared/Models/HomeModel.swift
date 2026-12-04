import Foundation
import Observation

/// Same sections as the home page of the website (src/app/page.tsx)
@MainActor
@Observable
final class HomeModel {
    /// nil while loading
    var featured: [Media]?
    var popular: [Media]?
    var mostRated: [Media]?
    var continueWatching: [Media] = []
    var comingSoon: [Media] = []
    var directStream: [Media] = []
    var friends: [[Media]] = []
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
        async let friends = user != nil ? ((try? await repository.followingActivity()) ?? []) : []

        let (fm, fs, mv, sr, tr, sm, ss) = await (featuredMovies, featuredSeries, movies, series, topRated, streamMovies, streamSeries)
        let (cw, cs, fr) = await (continueWatching, comingSoon, friends)
        guard !Task.isCancelled else { return }

        var random = SeededRandom(seed: seed)
        featured = (notWatched(fm) + notWatched(fs)).sorted { ($0.featureAt ?? "") > ($1.featureAt ?? "") }
        popular = (notWatched(mv) + notWatched(sr)).shuffled(using: &random)
        mostRated = notWatched(tr).shuffled(using: &random)
        self.continueWatching = cw
        self.comingSoon = cs
        directStream = (notWatched(sm) + notWatched(ss)).sorted { ($0.lastWatchedAt ?? "") > ($1.lastWatchedAt ?? "") }
        self.friends = groupActivities(fr.filter { $0.backdropUrl?.isEmpty == false })
        error = fm == nil && mv == nil
    }

    private func notWatched(_ medias: [Media]?) -> [Media] {
        (medias ?? []).filter { !$0.complete && $0.backdropUrl?.isEmpty == false }
    }
}

/// The same shuffle between two loads, so the rows do not change under the user after a change of progress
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

/// The medias without the ones coming back with the same key (a key used twice breaks the lists)
func unique(_ medias: [Media]) -> [Media] {
    var seen = Set<String>()
    return medias.filter { seen.insert($0.listKey).inserted }
}
