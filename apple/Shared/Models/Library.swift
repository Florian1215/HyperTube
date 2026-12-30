import Foundation

private let NOT_RATED = "none"
private let MIN_RATINGS = ["9", "8", "7", "6", "5"]
private let USER_RATINGS = ["5", "4.5", "4", "3.5", "3", "2.5", "2", "1.5", "1", "0.5"]

enum LibrarySort: String {
    case listed, title, year, grade
    case userRating = "user_rating"
    case ownerRating = "owner_rating"
}

struct LibraryFilters: Equatable {
    var type: String?
    var genres: Set<Int> = []
    var year: String?
    var rating: String?
    var userRating: String?
    var language: String?
    var viewed: String?
    var liked = false

    var isActive: Bool { self != LibraryFilters() }
}

struct FilterChoice: Identifiable {
    let id: WritableKeyPath<LibraryFilters, String?>
    let title: String
    let options: [(value: String?, name: String)]

    func label(_ filters: LibraryFilters) -> String {
        guard let value = filters[keyPath: id] else { return title }
        return options.first { $0.value == value }?.name ?? value
    }
}

extension UserModel {
    func query(page: Int, tab: UserTab, plain: Bool = false) -> [String: Any?] {
        let filters = plain ? LibraryFilters() : filters
        let sort = plain ? .listed : sort
        let reversed = !plain && reversed
        let text = plain ? "" : search.trimmingCharacters(in: .whitespaces)
        let order: String? = sort == .listed ? (reversed ? "asc" : nil) : ((sort == .title) == reversed ? "desc" : "asc")

        return [
            "search": text.isEmpty ? nil : text,
            "type": tab.type ?? filters.type,
            "genres": filters.genres.isEmpty ? nil : filters.genres.sorted().map(String.init).joined(separator: ","),
            "year": filters.year,
            "rating": filters.rating,
            "user_rating": filters.userRating,
            "language": filters.language,
            "viewed": filters.viewed,
            "liked": filters.liked ? "1" : nil,
            "sort": sort == .listed ? nil : sort.rawValue,
            "order": order,
            "page": page,
        ]
    }

    var sorts: [(value: LibrarySort, name: String)] {
        var sorts: [(value: LibrarySort, name: String)] = [
            (.listed, L(tab == .watchlist ? "sort_added_date" : "sort_watched_date")),
            (.title, L("sort_title")),
            (.year, L("sort_year")),
            (.grade, L("sort_general_rating")),
        ]
        if options.hasUserRatings {
            sorts.append((.userRating, L("filter_your_rating")))
        }
        if options.hasOwnerRatings && !isSelf {
            sorts.append((.ownerRating, L("filter_owner_rating", user?.username ?? "")))
        }
        return sorts
    }

    var choices: [FilterChoice] {
        let inHistory = tab != .watchlist
        var choices: [FilterChoice] = []

        if tab.type == nil {
            let movies = L("search_type_movies"), series = L("search_type_series")
            choices.append(FilterChoice(id: \.type, title: "\(movies) / \(series)", options: [(nil, L("filter_all")), (MOVIES, movies), (SERIES, series)]))
        }
        choices.append(FilterChoice(id: \.year, title: L("filter_year"), options: [(nil, L("filter_any_year"))] + yearOptions))
        choices.append(FilterChoice(id: \.rating, title: L("filter_rating"), options: [(nil, L("filter_any_rating"))]
            + MIN_RATINGS.map { ($0, L("filter_min_rating", starText(Double($0)! / 2))) }))
        if isSelf && inHistory && options.hasLetterboxd {
            choices.append(FilterChoice(id: \.userRating, title: L("filter_your_rating"), options: [(nil, L("filter_any_your_rating"))]
                + USER_RATINGS.map { ($0, starText(Double($0)!)) } + [(NOT_RATED, L("filter_not_rated"))]))
        }
        let languages = options.languages.map { (value: Optional($0), name: displayLanguage($0) ?? $0) }
        choices.append(FilterChoice(id: \.language, title: L("filter_language"), options: [(nil, L("filter_any_language"))]
            + languages.sorted { $0.name.localizedCompare($1.name) == .orderedAscending }))
        if inHistory {
            choices.append(FilterChoice(id: \.viewed, title: L("filter_viewed_year"), options: [(nil, L("filter_any_viewed_year"))]
                + options.viewedYears.map { (String($0), L("filter_viewed_in", String($0))) }))
        }
        return choices
    }

    private var yearOptions: [(value: String?, name: String)] {
        var decade = ""
        return options.years.flatMap { year -> [(value: String?, name: String)] in
            let current = year.prefix(3) + "0"
            guard current != decade else { return [(year, year)] }
            decade = String(current)
            return [("\(current)s", L("filter_decade", decade)), (year, year)]
        }
    }
}
