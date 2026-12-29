import SwiftUI
import Observation

enum SidebarItem: Hashable {
    case home
    case search(String)
    case list(String)
    case watchlist
    case history

    var title: String {
        switch self {
        case .home: L("mac_home")
        case .search(MOVIES): L("nav_movies")
        case .search(SERIES): L("nav_series")
        case .search(PEOPLE): L("mac_people")
        case .search: L("mac_users")
        case .list(SEARCH_CONTINUE): L("home_continue_watching")
        case .list(SEARCH_UPCOMING): L("home_coming_soon")
        case .list(SEARCH_FRIENDS): L("mac_followers_activity")
        case .list(SEARCH_DIRECTSTREAM): L("home_direct_stream")
        case .list(SEARCH_TOP_RATED): L("home_most_rated")
        case .list(SEARCH_FEATURED): L("home_featured")
        case .list: L("home_popular")
        case .watchlist: L("media_watchlist")
        case .history: L("mac_history")
        }
    }

    var icon: String {
        switch self {
        case .home: "house"
        case .search(MOVIES): "film"
        case .search(SERIES): "tv"
        case .search(PEOPLE): "person.2"
        case .search: "person.crop.circle"
        case .list(SEARCH_CONTINUE): "play.circle"
        case .list(SEARCH_UPCOMING): "calendar"
        case .list(SEARCH_FRIENDS): "person.2.wave.2"
        case .list(SEARCH_DIRECTSTREAM): "bolt"
        case .list(SEARCH_TOP_RATED): "star"
        case .list: "sparkles"
        case .watchlist: "bookmark"
        case .history: "clock.arrow.circlepath"
        }
    }

    var needsAccount: Bool {
        switch self {
        case .list(SEARCH_CONTINUE), .list(SEARCH_UPCOMING), .list(SEARCH_FRIENDS), .watchlist, .history: true
        default: false
        }
    }

    static let browse: [SidebarItem] = [.home, .search(MOVIES), .search(SERIES), .search(PEOPLE), .search(USERS)]
    static let library: [SidebarItem] = [.list(SEARCH_CONTINUE), .list(SEARCH_UPCOMING), .list(SEARCH_FRIENDS), .watchlist, .history]
}

struct Playing: Identifiable {
    let id = UUID()
    let session: PlaybackSession
    let model: MediaModel
}

@MainActor
@Observable
final class Navigation {
    var sidebar: SidebarItem? = .home {
        didSet { if sidebar != oldValue { searchText = "" } }
    }
    var searchText = ""
    var focusSearch = false
    var showLogin = false
    var playing: Playing?
    var fullScreen = false

    func select(_ item: SidebarItem, app: AppModel) {
        sidebar = item
        app.home()
    }
}
