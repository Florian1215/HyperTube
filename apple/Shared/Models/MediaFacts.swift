import Foundation

private let FINISHED_STATUSES = ["Ended", "Canceled"]

struct Fact: Identifiable {
    let name: String
    let value: String

    var id: String { name }
}

extension MediaDetails {
    var facts: [Fact] {
        let finished = isSeries && FINISHED_STATUSES.contains(status ?? "")
        let values: [(String, String?)] = [
            ("info_original_title", originalTitle),
            ("info_original_language", displayLanguage(originalLanguage)),
            (isSeries ? "info_start" : "media_release", formatDate(releaseDate)),
            ("info_end", finished ? formatDate(endDate) : nil),
            ("serie_seasons", isSeries ? numberOfSeasons.map(String.init) : nil),
            ("info_episodes", isSeries ? numberOfEpisodes.map(String.init) : nil),
            ("info_countries", productionCountries.map(displayCountry).joined(separator: ", ")),
            ("info_companies", productionCompanies.joined(separator: ", ")),
            ("info_budget", formatMoney(budget)),
            ("info_revenue", formatMoney(revenue)),
        ]
        return values.compactMap { key, value in
            guard let value, !value.isEmpty else { return nil }
            return Fact(name: L(key), value: value)
        }
    }

    var fullCast: [Credit] { credits(cast) }
    var fullCrew: [Credit] { credits(crew) }

    private func credits(_ people: [People]) -> [Credit] {
        uniqued(people.map(Credit.init), by: \.id)
    }
}

struct Credit: Identifiable {
    let person: People

    var id: String { "\(person.id)-\(person.job ?? "")" }
    var role: String? { person.character ?? person.job }
}

extension Torrent {
    func details(automatic: Bool) -> String {
        let gigabytes = Int(size.rounded())
        let parts: [String?] = [
            quality,
            gigabytes > 0 ? L("source_size", gigabytes) : nil,
            language,
            L("source_seeds", seeders),
            status,
            isDefault ? L("source_default") : automatic ? L("source_auto") : nil,
        ]
        return parts.compactMap(\.self).filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

extension MediaModel {
    var sources: [Torrent] { torrents.sorted { $0.seeders > $1.seeders } }

    func sourceDetails(_ torrent: Torrent) -> String {
        torrent.details(automatic: torrent.id == best?.id && !torrents.contains(where: \.isDefault))
    }
}
