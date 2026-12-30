import Foundation
import Observation

let PEOPLE = "people"
let USERS = "users"
let SEARCH_TYPES = [MOVIES, SERIES, PEOPLE, USERS]

private let MAX_EMPTY_PAGES = 5
private let MIN_VOTES = 10

enum SearchSort: CaseIterable {
    case title, year, rating

    var name: String {
        switch self {
        case .title: L("sort_title")
        case .year: L("sort_year")
        case .rating: L("filter_rating")
        }
    }

    func areInOrder(_ first: Media, _ second: Media) -> Bool {
        switch self {
        case .title: first.title.localizedCompare(second.title) == .orderedAscending
        case .year: (Int(first.year) ?? 0) > (Int(second.year) ?? 0)
        case .rating: first.rating > second.rating
        }
    }
}

@MainActor
@Observable
final class SearchModel {
    var type: String
    var text: String
    var special: String?
    var medias: [Media] = []
    var people: [People] = []
    var users: [User] = []
    var page = 0
    var hasMore = false
    var loading = true
    var error = false
    private(set) var genres: Set<Int> = []
    private(set) var sort: SearchSort?
    private(set) var reversed = false
    private(set) var emptyPages = 0

    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private var task: Task<Void, Never>?

    init(app: AppModel, type: String?, query: String?) {
        self.app = app
        self.type = type.flatMap { SEARCH_TYPES.contains($0) ? $0 : nil } ?? MOVIES
        text = query.flatMap { SPECIAL_SEARCHES.contains($0) ? nil : $0 } ?? ""
        special = query.flatMap { SPECIAL_SEARCHES.contains($0) ? $0 : nil }
    }

    var isMedia: Bool { type == MOVIES || type == SERIES }

    var canArrange: Bool { isMedia && special != SEARCH_FRIENDS }

    var shownMedias: [Media] {
        guard canArrange else { return medias }
        let filtered = genres.isEmpty ? medias : medias.filter { genres.isSubset(of: $0.genres) }
        let sorted = sort.map { filtered.sorted(by: $0.areInOrder) } ?? filtered
        return reversed ? sorted.reversed() : sorted
    }

    var searchesFurther: Bool { hasMore && !loading && emptyPages < MAX_EMPTY_PAGES }

    func setGenres(_ genres: Set<Int>) {
        self.genres = genres
        emptyPages = 0
    }

    func setSort(_ sort: SearchSort?) {
        reversed = sort != nil && sort == self.sort && !reversed
        self.sort = sort
        emptyPages = 0
    }

    func updateUser(_ user: User) {
        if let index = users.firstIndex(where: { $0.id == user.id }) {
            users[index] = user
        }
    }

    func setText(_ text: String) {
        guard text != self.text else { return }
        self.text = text
        if !text.isEmpty {
            special = nil
        }
        reload(debounce: true)
    }

    func setType(_ type: String) {
        guard type != self.type else { return }
        self.type = type
        medias = []
        people = []
        users = []
        reload()
    }

    func clear() {
        if !text.isEmpty {
            setText("")
        } else {
            special = nil
            reload()
        }
    }

    func reload(debounce: Bool = false) {
        task?.cancel()
        loading = true
        error = false
        task = Task {
            if debounce {
                try? await Task.sleep(for: .milliseconds(400))
                guard !Task.isCancelled else { return }
            }
            await load(1)
        }
    }

    func loadMore() {
        guard !loading, hasMore else { return }
        task = Task { await load(page + 1) }
    }

    private func load(_ page: Int) async {
        guard let repository = app?.repository else { return }
        let search = special ?? text.trimmingCharacters(in: .whitespaces).lowercased()
        let type = type
        loading = true
        do {
            switch type {
            case PEOPLE:
                let result = try await repository.people(search, page: page)
                guard !Task.isCancelled else { return }
                people = uniqued((page == 1 ? [] : people) + result.results, by: \.id)
                hasMore = result.next != nil
            case USERS:
                let result = try await repository.users(search, page: page)
                guard !Task.isCancelled else { return }
                users = uniqued((page == 1 ? [] : users) + result.results, by: \.id)
                hasMore = result.next != nil
            default:
                let result = try await repository.medias(type, query: search, page: page)
                guard !Task.isCancelled else { return }
                let results = special == nil ? result.results.filter(isRelevant) : result.results
                let shown = shownMedias.count
                medias = unique((page == 1 ? [] : medias) + results)
                hasMore = result.next != nil
                emptyPages = page == 1 || shownMedias.count > shown ? 0 : emptyPages + 1
            }
            self.page = page
            loading = false
        } catch {
            guard !error.isCancellation, !Task.isCancelled else { return }
            loading = false
            self.error = true
            hasMore = false
        }
    }

    func toggleFollow(_ user: User) {
        app?.setFollow(user, user.isFollowing != true, onChanged: updateUser)
    }

    private func isRelevant(_ media: Media) -> Bool {
        media.posterUrl?.isEmpty == false && media.backdropUrl?.isEmpty == false &&
            (media.type == MOVIES || media.voteCount > MIN_VOTES || media.releaseDate?.isEmpty != false || isFuture(media.releaseDate))
    }
}

func uniqued<T, K: Hashable>(_ items: [T], by key: KeyPath<T, K>) -> [T] {
    var seen = Set<K>()
    return items.filter { seen.insert($0[keyPath: key]).inserted }
}

func departmentName(_ department: String?) -> String? {
    switch department {
    case nil, "": nil
    case "Acting": L("dept_Acting")
    case "Directing": L("dept_Directing")
    case "Writing": L("dept_Writing")
    case "Production": L("dept_Production")
    case "Editing": L("dept_Editing")
    case "Camera": L("dept_Camera")
    case "Sound": L("dept_Sound")
    case "Art": L("dept_Art")
    case "Costume & Make-Up": L("dept_Costume")
    case "Visual Effects": L("dept_Visual_Effects")
    case "Lighting": L("dept_Lighting")
    case "Crew": L("dept_Crew")
    case "Creator": L("dept_Creator")
    default: department
    }
}
