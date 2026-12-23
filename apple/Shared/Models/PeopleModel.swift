import Foundation
import Observation

/// DEPARTMENT_ROLES of the website: the tab opened first
private let DEPARTMENT_ROLES = ["Acting": "cast", "Directing": "directing", "Writing": "writing", "Creator": "writing"]

@MainActor
@Observable
final class PeopleModel {
    let id: String
    var person: Person?
    var notFound = false
    var error = false
    var role: String?
    /// Number of medias by role, the tabs without medias are hidden
    var counts: [String: Int]?
    var medias: [Media] = []
    var page = 0
    var hasMore = false
    var loading = true

    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private var task: Task<Void, Never>?

    init(app: AppModel, id: String) {
        self.app = app
        self.id = id
    }

    var roles: [String] { PERSON_ROLES.filter { counts == nil || (counts?[$0] ?? 0) > 0 } }

    func load() {
        task?.cancel()
        person = nil
        notFound = false
        error = false
        loading = true
        task = Task {
            guard let repository = app?.repository else { return }
            do {
                let person = try await repository.person(id)
                self.person = person
                let main = DEPARTMENT_ROLES[person.department ?? ""] ?? "crew"
                await loadPage(main, 1)
                // Like the website, the main role only when it has medias
                if !roles.contains(main), let first = roles.first {
                    await loadPage(first, 1)
                }
            } catch {
                guard !error.isCancellation else { return }
                loading = false
                notFound = error.isNotFound
                self.error = !error.isNotFound
            }
        }
    }

    func setRole(_ role: String) {
        if role != self.role {
            reloadMedias(role)
        }
    }

    func reloadMedias(_ role: String) {
        task?.cancel()
        if role != self.role {
            medias = []
        }
        self.role = role
        task = Task { await loadPage(role, 1) }
    }

    func loadMore() {
        guard let role, !loading, hasMore else { return }
        task = Task { await loadPage(role, page + 1) }
    }

    private func loadPage(_ role: String, _ page: Int) async {
        guard let repository = app?.repository else { return }
        self.role = role
        loading = true
        do {
            let result = try await repository.personMedias(id, role: role, page: page)
            guard !Task.isCancelled else { return }
            medias = unique((page == 1 ? [] : medias) + result.results)
            counts = result.counts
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
}
