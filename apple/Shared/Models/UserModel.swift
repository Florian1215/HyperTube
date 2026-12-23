import Foundation
import Observation

/// Tabs of the profile on the website, without the comments
enum UserTab: CaseIterable {
    case movies, series, watchlist

    var title: String {
        switch self {
        case .movies: L("profile_tab_movies")
        case .series: L("profile_tab_series")
        case .watchlist: L("profile_tab_watchlist")
        }
    }
}

@MainActor
@Observable
final class UserModel {
    let id: String
    var user: User?
    var notFound = false
    var error = false
    var tab = UserTab.movies
    var counts: [UserTab: Int] = [:]
    var medias: [Media] = []
    var page = 0
    var hasMore = false
    var loading = true
    var following = false

    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private var task: Task<Void, Never>?

    init(app: AppModel, id: String, tab: UserTab = .movies) {
        self.app = app
        self.id = id
        self.tab = tab
    }

    func load() {
        task?.cancel()
        user = nil
        notFound = false
        error = false
        loading = true
        task = Task {
            guard let repository = app?.repository else { return }
            do {
                user = try await repository.user(id)
                await loadTabs()
            } catch {
                guard !error.isCancellation else { return }
                loading = false
                notFound = error.isNotFound
                self.error = !error.isNotFound
            }
        }
    }

    /// The first page of each tab gives the counts shown next to the tab names
    func loadTabs() async {
        guard let user else { return }
        do {
            async let movies = fetch(user.id, .movies, 1)
            async let series = fetch(user.id, .series, 1)
            async let watchlist = fetch(user.id, .watchlist, 1)
            let pages: [UserTab: Page<Media>] = [.movies: try await movies, .series: try await series, .watchlist: try await watchlist]
            counts = pages.mapValues(\.count)
            let page = pages[tab]!
            medias = unique(page.results)
            self.page = 1
            hasMore = page.next != nil
            loading = false
        } catch {
            guard !error.isCancellation else { return }
            loading = false
            self.error = true
        }
    }

    func setTab(_ tab: UserTab) {
        guard tab != self.tab else { return }
        task?.cancel()
        self.tab = tab
        medias = []
        page = 0
        hasMore = false
        task = Task { await loadPage(1) }
    }

    func loadMore() {
        guard !loading, hasMore else { return }
        task = Task { await loadPage(page + 1) }
    }

    private func loadPage(_ page: Int) async {
        guard let user else { return }
        let tab = tab
        loading = true
        do {
            let result = try await fetch(user.id, tab, page)
            guard !Task.isCancelled else { return }
            medias = unique((page == 1 ? [] : medias) + result.results)
            self.page = page
            hasMore = result.next != nil
            loading = false
        } catch {
            guard !error.isCancellation else { return }
            loading = false
            hasMore = false
            self.error = page == 1
        }
    }

    private func fetch(_ userId: Int, _ tab: UserTab, _ page: Int) async throws -> Page<Media> {
        guard let repository = app?.repository else { throw CancellationError() }
        switch tab {
        case .movies: return try await repository.history(userId, type: MOVIES, page: page)
        case .series: return try await repository.history(userId, type: SERIES, page: page)
        case .watchlist: return try await repository.watchlist(userId, page: page)
        }
    }

    func toggleFollow() {
        guard let user, let app, !following else { return }
        following = true
        Task {
            do {
                let updated = try await app.repository.setFollow(user.id, follow: user.isFollowing != true)
                self.user?.isFollowing = updated.isFollowing ?? (user.isFollowing != true)
                app.notifyChanged()
            } catch {
                app.notify(app.errorText(error))
            }
            following = false
        }
    }
}
