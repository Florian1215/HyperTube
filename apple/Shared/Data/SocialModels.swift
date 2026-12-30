import Foundation

struct Comment: Decodable, Hashable, Identifiable {
    var id: Int
    var user: User
    var content = ""
    var edited = false
    var updatedAt: String?
    var media: Media?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        user = try c.decode(User.self, forKey: .user)
        content = c.value(.content, "")
        edited = c.value(.edited, false)
        updatedAt = c.optional(.updatedAt)
        media = c.optional(.media)
    }

    enum CodingKeys: String, CodingKey { case id, user, content, edited, updatedAt, media }
}

struct LibraryPage: Decodable {
    var results: [Media] = []
    var next: String?
    var count = 0
    var years: [String] = []
    var languages: [String] = []
    var viewedYears: [Int] = []
    var hasLetterboxd = false
    var hasUserRatings = false
    var hasOwnerRatings = false

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        results = (try? c.decode([Failable<Media>].self, forKey: .results))?.compactMap(\.value) ?? []
        next = c.optional(.next)
        count = c.value(.count, 0)
        years = c.optional(.years) ?? c.value(.years, [Int]()).map(String.init)
        languages = c.value(.languages, [])
        viewedYears = c.value(.viewedYears, [])
        hasLetterboxd = c.value(.hasLetterboxd, false)
        hasUserRatings = c.value(.hasUserRatings, false)
        hasOwnerRatings = c.value(.hasOwnerRatings, false)
    }

    enum CodingKeys: String, CodingKey {
        case results, next, count, years, languages, viewedYears, hasLetterboxd, hasUserRatings, hasOwnerRatings
    }
}

struct SiteUpdate: Decodable, Hashable {
    var version: String
    var publishedAt: String?
    var content: String
}

struct CurrentUpdate: Decodable {
    var update: SiteUpdate?
}

struct PreviewState: Decodable {
    var status = ""
    var isPreview = false

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        status = c.value(.status, "")
        isPreview = c.value(.isPreview, false)
    }

    var isDownloading: Bool { !isPreview && status != "not-downloaded" }

    enum CodingKeys: String, CodingKey { case status, isPreview }
}

struct Viewing: Identifiable {
    let id: String
    let viewer: WatchedBy
    let date: String?
    let isRewatch: Bool
}

extension [WatchedBy] {
    var viewings: [Viewing] {
        flatMap { viewer in
            let dates = viewer.views.isEmpty ? [nil] : viewer.views
            return dates.enumerated().map { index, date in
                Viewing(id: "\(viewer.id)-\(index)", viewer: viewer, date: date, isRewatch: index < dates.count - 1)
            }
        }
        .sorted { ($0.date ?? "") > ($1.date ?? "") }
    }
}
