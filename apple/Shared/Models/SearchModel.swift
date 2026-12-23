import Foundation
import Observation

let PEOPLE = "people"
let USERS = "users"
let SEARCH_TYPES = [MOVIES, SERIES, PEOPLE, USERS]

@MainActor
@Observable
final class SearchModel {
    var type: String
    var text: String
    /// A list of the home page ("continue to watch", "upcoming"...) instead of a text search
    var special: String?
    var medias: [Media] = []
    var people: [People] = []
    var users: [User] = []
    var page = 0
    var hasMore = false
    var loading = true
    var error = false

    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private var task: Task<Void, Never>?

    init(app: AppModel, type: String?, query: String?) {
        self.app = app
        self.type = type.flatMap { SEARCH_TYPES.contains($0) ? $0 : nil } ?? MOVIES
        text = query.flatMap { SPECIAL_SEARCHES.contains($0) ? nil : $0 } ?? ""
        special = query.flatMap { SPECIAL_SEARCHES.contains($0) ? $0 : nil }
    }

    var isMedia: Bool { type == MOVIES || type == SERIES }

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

    /// Infinite scroll instead of the pagination of the website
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
                medias = unique((page == 1 ? [] : medias) + results)
                hasMore = result.next != nil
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
        guard let app else { return }
        Task {
            do {
                let updated = try await app.repository.setFollow(user.id, follow: user.isFollowing != true)
                if let index = users.firstIndex(where: { $0.id == user.id }) {
                    users[index].isFollowing = updated.isFollowing ?? (user.isFollowing != true)
                }
                app.notifyChanged()
            } catch {
                app.notify(app.errorText(error))
            }
        }
    }

    /// Same filter as the website search: hides the medias without images or with too few votes
    private func isRelevant(_ media: Media) -> Bool {
        media.posterUrl?.isEmpty == false && media.backdropUrl?.isEmpty == false &&
            (media.voteCount > 50 || media.releaseDate?.isEmpty != false || isFuture(media.releaseDate))
    }
}

func uniqued<T, K: Hashable>(_ items: [T], by key: KeyPath<T, K>) -> [T] {
    var seen = Set<K>()
    return items.filter { seen.insert($0[keyPath: key]).inserted }
}

/// The job of a person in the language of the app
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
