import Foundation
import Observation

enum UserTab: CaseIterable {
    case movies, series, watchlist, comments

    var title: String {
        switch self {
        case .movies: L("profile_tab_movies")
        case .series: L("profile_tab_series")
        case .watchlist: L("profile_tab_watchlist")
        case .comments: L("profile_tab_comments")
        }
    }

    var library: String? {
        switch self {
        case .movies, .series: "history"
        case .watchlist: "watchlist"
        case .comments: nil
        }
    }

    var type: String? {
        switch self {
        case .movies: MOVIES
        case .series: SERIES
        case .watchlist, .comments: nil
        }
    }

    var privateText: String {
        switch self {
        case .movies, .series: L("profile_private_history")
        case .watchlist: L("profile_private_watchlist")
        case .comments: L("profile_private_comments")
        }
    }

    var emptyText: String { L(self == .watchlist ? "profile_no_watchlist" : "profile_no_medias") }

    func label(_ media: Media) -> String? {
        switch self {
        case .series: L("library_episodes", "\(media.watchedEpisodes)/\(media.numberOfEpisodes.map(String.init) ?? "?")")
        case .watchlist: formatDate(media.listedAt)
        default: formatDate(media.views.compactMap(\.self).first)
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
    var comments: PagedModel<Comment>?
    var options = LibraryPage()
    private(set) var search = ""
    private(set) var filters = LibraryFilters()
    private(set) var sort = LibrarySort.listed
    private(set) var reversed = false

    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var countsTask: Task<Void, Never>?

    init(app: AppModel, id: String, tab: UserTab = .movies) {
        self.app = app
        self.id = id
        self.tab = tab
    }

    var isSelf: Bool { user != nil && user?.id == app?.user?.id }
    var isVisible: Bool { isSelf || user?.canSeeHistory != false }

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
                loadCounts()
                loadComments()
                await loadPage(1)
            } catch {
                guard !error.isCancellation else { return }
                loading = false
                notFound = error.isNotFound
                self.error = !error.isNotFound
            }
        }
    }

    func refresh() async {
        guard user != nil, let updated = try? await app?.repository.user(id) else { return }
        user = updated
        loadCounts()
        loadComments()
        reload()
    }

    func reload(debounce: Bool = false) {
        task?.cancel()
        task = Task {
            if debounce {
                try? await Task.sleep(for: .milliseconds(400))
                guard !Task.isCancelled else { return }
            }
            await loadPage(1)
        }
    }

    func setTab(_ tab: UserTab) {
        guard tab != self.tab else { return }
        self.tab = tab
        medias = []
        page = 0
        hasMore = false
        search = ""
        filters = LibraryFilters()
        sort = .listed
        reversed = false
        options = LibraryPage()
        loadComments()
        reload()
    }

    func setSearch(_ search: String) {
        guard search != self.search else { return }
        self.search = search
        reload(debounce: true)
    }

    func setFilters(_ filters: LibraryFilters) {
        self.filters = filters
        reload()
    }

    func setSort(_ sort: LibrarySort) {
        reversed = sort == self.sort && !reversed
        self.sort = sort
        reload()
    }

    func loadMore() {
        guard !loading, hasMore else { return }
        task = Task { await loadPage(page + 1) }
    }

    func setUser(_ user: User) {
        self.user = user
    }

    private func loadCounts() {
        countsTask?.cancel()
        guard let user, isVisible, let repository = app?.repository else { return }
        countsTask = Task {
            for tab in UserTab.allCases {
                guard let library = tab.library,
                      let page = try? await repository.library(user.id, library, query: query(page: 1, tab: tab, plain: true)) else { continue }
                counts[tab] = page.count
            }
        }
    }

    private func loadComments() {
        guard tab == .comments, isVisible, let user, let repository = app?.repository else {
            comments = nil
            return
        }
        comments = PagedModel { try await repository.userComments(user.id, page: $0) }
    }

    private func loadPage(_ page: Int) async {
        guard let user, let library = tab.library, isVisible, let repository = app?.repository else {
            medias = []
            hasMore = false
            loading = false
            return
        }
        loading = true
        error = false
        do {
            let result = try await repository.library(user.id, library, query: query(page: page, tab: tab))
            guard !Task.isCancelled else { return }
            medias = unique((page == 1 ? [] : medias) + result.results)
            options = result
            options.results = []
            self.page = page
            hasMore = result.next != nil
            loading = false
        } catch {
            guard !error.isCancellation, !Task.isCancelled else { return }
            loading = false
            hasMore = false
            self.error = page == 1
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
