import Foundation

enum HistoryVisibility: String, CaseIterable {
    case `public`, friends, `private`

    init(_ user: User) {
        self = user.historyVisibility.flatMap(Self.init(rawValue:)) ?? .public
    }

    var title: String { L("settings_visibility_\(rawValue)") }
    var text: String { L("settings_visibility_\(rawValue)_text") }
}

extension UserList {
    var title: String {
        switch self {
        case .following: L("profile_following")
        case .followers: L("profile_followers")
        case .blocked: L("profile_blocked_title")
        }
    }

    var emptyText: String {
        switch self {
        case .following: L("profile_no_following")
        case .followers: L("profile_no_followers")
        case .blocked: L("profile_no_blocked")
        }
    }
}
