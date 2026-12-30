import Foundation
import Observation

@MainActor
@Observable
final class PagedModel<Item: Decodable & Identifiable> {
    private(set) var items: [Item] = []
    private(set) var loading = true
    private(set) var error = false
    private(set) var hasMore = false

    @ObservationIgnored private let fetch: (Int) async throws -> Page<Item>
    @ObservationIgnored private var page = 0
    @ObservationIgnored private var task: Task<Void, Never>?

    init(_ fetch: @escaping (Int) async throws -> Page<Item>) {
        self.fetch = fetch
        reload()
    }

    func reload() {
        task?.cancel()
        task = Task { await load(1) }
    }

    func loadMore() {
        guard !loading, hasMore else { return }
        task = Task { await load(page + 1) }
    }

    func replace(_ item: Item) {
        if let index = items.firstIndex(where: { $0.id == item.id }) {
            items[index] = item
        }
    }

    private func load(_ page: Int) async {
        loading = true
        error = false
        do {
            let result = try await fetch(page)
            guard !Task.isCancelled else { return }
            items = uniqued((page == 1 ? [] : items) + result.results, by: \.id)
            hasMore = result.next != nil
            self.page = page
            loading = false
        } catch {
            guard !error.isCancellation, !Task.isCancelled else { return }
            loading = false
            hasMore = false
            self.error = page == 1
        }
    }
}
