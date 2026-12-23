import Foundation

struct Genre: Hashable {
    let id: Int
    let name: String
}

// Same lists as the website (src/types/genre.ts)
private let GENRES: [String: [(Int, String)]] = [
    "fr": [
        (28, "Action"), (12, "Aventure"), (16, "Animation"), (35, "Comédie"), (80, "Crime"), (99, "Documentaire"),
        (18, "Drame"), (10751, "Familial"), (14, "Fantastique"), (36, "Histoire"), (27, "Horreur"), (10402, "Musique"),
        (9648, "Mystère"), (10749, "Romance"), (878, "Science-Fiction"), (10770, "Téléfilm"), (53, "Thriller"),
        (10752, "Guerre"), (37, "Western"),
    ],
    "en": [
        (28, "Action"), (12, "Adventure"), (16, "Animation"), (35, "Comedy"), (80, "Crime"), (99, "Documentary"),
        (18, "Drama"), (10751, "Family"), (14, "Fantasy"), (36, "History"), (27, "Horror"), (10402, "Music"),
        (9648, "Mystery"), (10749, "Romance"), (878, "Science Fiction"), (10770, "TV Movie"), (53, "Thriller"),
        (10752, "War"), (37, "Western"),
    ],
    "de": [
        (28, "Action"), (12, "Abenteuer"), (16, "Animation"), (35, "Komödie"), (80, "Krimi"), (99, "Dokumentarfilm"),
        (18, "Drama"), (10751, "Familie"), (14, "Fantasy"), (36, "Historie"), (27, "Horror"), (10402, "Musik"),
        (9648, "Mystery"), (10749, "Liebesfilm"), (878, "Science Fiction"), (10770, "TV-Film"), (53, "Thriller"),
        (10752, "Kriegsfilm"), (37, "Western"),
    ],
]

func genres() -> [Genre] {
    (GENRES[currentLanguage()] ?? GENRES["en"]!).map { Genre(id: $0.0, name: $0.1) }
}

func genres(of ids: [Int]) -> [Genre] {
    genres().filter { ids.contains($0.id) }
}
