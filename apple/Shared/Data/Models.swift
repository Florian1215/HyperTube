import Foundation

let MOVIES = "movies"
let SERIES = "series"
let PERM_RECOMMEND = "medias.can_recommend_medias"
let PERM_DEFAULT_SOURCE = "torrents.can_set_default_torrent"
let WATCH_PAUSED = "paused"

extension KeyedDecodingContainer {
    func value<T: Decodable>(_ key: Key, _ fallback: T) -> T {
        ((try? decodeIfPresent(T.self, forKey: key)) ?? nil) ?? fallback
    }

    func optional<T: Decodable>(_ key: Key) -> T? {
        (try? decodeIfPresent(T.self, forKey: key)) ?? nil
    }

    func lenient(_ key: Key) -> String? {
        if let string = optional(key) as String? { return string }
        if let int = optional(key) as Int? { return String(int) }
        if let double = optional(key) as Double? { return String(double) }
        if let bool = optional(key) as Bool? { return String(bool) }
        return nil
    }
}

struct Page<T: Decodable>: Decodable {
    var results: [T] = []
    var next: String?
    var count = 0

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        results = (try? c.decode([Failable<T>].self, forKey: .results))?.compactMap(\.value) ?? []
        next = c.optional(.next)
        count = c.value(.count, 0)
    }

    enum CodingKeys: String, CodingKey { case results, next, count }
}

struct Failable<T: Decodable>: Decodable {
    let value: T?

    init(from decoder: Decoder) throws {
        value = try? T(from: decoder)
    }
}

struct Token: Codable {
    var access: String
    var refresh: String?
}

struct User: Codable, Hashable, Identifiable {
    var id: Int
    var username = ""
    var color = "purple"
    var profilePicture: String?
    var createdAt: String?
    var perm: String?
    var isFollowing: Bool?
    var preferredLanguage: String?
    var canSeeHistory: Bool?
    var isBlocked: Bool?
    var followingCount = 0
    var followersCount = 0
    var historyVisibility: String?
    var showOwnActivity: Bool?

    init(id: Int, username: String = "", color: String = "purple", profilePicture: String? = nil) {
        self.id = id
        self.username = username
        self.color = color
        self.profilePicture = profilePicture
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        username = c.value(.username, "")
        color = c.value(.color, "purple")
        profilePicture = c.optional(.profilePicture)
        createdAt = c.optional(.createdAt)
        perm = c.optional(.perm)
        isFollowing = c.optional(.isFollowing)
        preferredLanguage = c.optional(.preferredLanguage)
        canSeeHistory = c.optional(.canSeeHistory)
        isBlocked = c.optional(.isBlocked)
        followingCount = c.value(.followingCount, 0)
        followersCount = c.value(.followersCount, 0)
        historyVisibility = c.optional(.historyVisibility)
        showOwnActivity = c.optional(.showOwnActivity)
    }

    func hasPerm(_ name: String) -> Bool {
        let perms = (perm ?? "").split(separator: ",").map(String.init)
        return perms.contains("admin") || perms.contains(name)
    }
}

struct SmallEpisode: Codable, Hashable {
    var id = 0
    var posterUrl: String?
    var episodeNumber = 1
    var seasonNumber = 1
    var name: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.value(.id, 0)
        posterUrl = c.optional(.posterUrl)
        episodeNumber = c.value(.episodeNumber, 1)
        seasonNumber = c.value(.seasonNumber, 1)
        name = c.optional(.name)
    }
}

struct Media: Codable, Hashable, Identifiable {
    var id: String
    var title = ""
    var year = ""
    var posterUrl: String?
    var backdropUrl: String?
    var genres: [Int] = []
    var rating = 0.0
    var voteCount = 0
    var releaseDate: String?
    var complete = false
    var pourcent = 0.0
    var type = MOVIES
    var progress = 0.0
    var watchedAt: String?
    var inWatchlist: Bool?
    var episode: SmallEpisode?
    var rewatch: Bool?
    var lastWatchedAt: String?
    var featureAt: String?
    var summary: String?
    var user: User?
    var roles: [String] = []
    var requested = false
    var watchState: String?
    var hasLike = false
    var stars: Double?
    var liked = false
    var userRating: Double?
    var ownerRating: Double?
    var views: [String?] = []
    var listedAt: String?
    var watchedEpisodes = 0
    var numberOfEpisodes: Int?

    init(id: String, title: String, type: String) {
        self.id = id
        self.title = title
        self.type = type
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.lenient(.id) else { throw DecodingError.keyNotFound(CodingKeys.id, .init(codingPath: c.codingPath, debugDescription: "id")) }
        self.id = id
        title = c.value(.title, "")
        year = c.lenient(.year) ?? ""
        posterUrl = c.optional(.posterUrl)
        backdropUrl = c.optional(.backdropUrl)
        genres = c.value(.genres, [])
        rating = c.value(.rating, 0)
        voteCount = c.value(.voteCount, 0)
        releaseDate = c.optional(.releaseDate)
        complete = c.value(.complete, false)
        pourcent = c.value(.pourcent, 0)
        type = c.value(.type, MOVIES)
        progress = c.value(.progress, 0)
        watchedAt = c.optional(.watchedAt)
        inWatchlist = c.optional(.inWatchlist)
        episode = c.optional(.episode)
        rewatch = c.optional(.rewatch)
        lastWatchedAt = c.optional(.lastWatchedAt)
        featureAt = c.optional(.featureAt)
        summary = c.optional(.summary)
        user = c.optional(.user)
        roles = c.value(.roles, [])
        requested = c.value(.requested, false)
        watchState = c.optional(.watchState)
        hasLike = c.value(.hasLike, false)
        stars = c.optional(.stars)
        liked = c.value(.liked, false)
        userRating = c.optional(.userRating)
        ownerRating = c.optional(.ownerRating)
        views = c.value(.views, [])
        listedAt = c.optional(.listedAt)
        watchedEpisodes = c.value(.watchedEpisodes, 0)
        numberOfEpisodes = c.optional(.numberOfEpisodes)
    }

    var listKey: String { "\(type)-\(id)-\(episode.map { String($0.id) } ?? "")-\(watchedAt ?? "")-\(user.map { String($0.id) } ?? "")" }
}

struct KnownFor: Codable, Hashable {
    var id: String
    var type = MOVIES
    var title = ""

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.lenient(.id) ?? ""
        type = c.value(.type, MOVIES)
        title = c.value(.title, "")
    }
}

struct People: Codable, Hashable, Identifiable {
    var id: String
    var name = ""
    var job: String?
    var character: String?
    var picture: String?
    var department: String?
    var knownFor: [KnownFor] = []

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.lenient(.id) ?? ""
        name = c.value(.name, "")
        job = c.optional(.job)
        character = c.optional(.character)
        picture = c.optional(.picture)
        department = c.optional(.department)
        knownFor = c.value(.knownFor, [])
    }
}

struct Person: Codable, Hashable {
    var id: String
    var name = ""
    var picture: String?
    var department: String?
    var biography = ""
    var birthday: String?
    var deathday: String?
    var placeOfBirth: String?
    var watchedCount = 0
    var mediasCount = 0

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.lenient(.id) ?? ""
        name = c.value(.name, "")
        picture = c.optional(.picture)
        department = c.optional(.department)
        biography = c.value(.biography, "")
        birthday = c.optional(.birthday)
        deathday = c.optional(.deathday)
        placeOfBirth = c.optional(.placeOfBirth)
        watchedCount = c.value(.watchedCount, 0)
        mediasCount = c.value(.mediasCount, 0)
    }
}

let PERSON_ROLES = ["cast", "directing", "writing", "crew"]

struct PersonMedias: Decodable {
    var results: [Media] = []
    var next: String?
    var count = 0
    var counts: [String: Int] = [:]

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        results = (try? c.decode([Failable<Media>].self, forKey: .results))?.compactMap(\.value) ?? []
        next = c.optional(.next)
        count = c.value(.count, 0)
        counts = c.value(.counts, [:])
    }

    enum CodingKeys: String, CodingKey { case results, next, count, counts }
}

struct WatchedBy: Codable, Hashable, Identifiable {
    var id: Int
    var username = ""
    var color = "purple"
    var profilePicture: String?
    var watchCount = 1
    var views: [String?] = []
    var hasComment = false
    var hasLike = false
    var stars: Double?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        username = c.value(.username, "")
        color = c.value(.color, "purple")
        profilePicture = c.optional(.profilePicture)
        watchCount = c.value(.watchCount, 1)
        views = c.value(.views, [])
        hasComment = c.value(.hasComment, false)
        hasLike = c.value(.hasLike, false)
        stars = c.optional(.stars)
    }

    var user: User { User(id: id, username: username, color: color, profilePicture: profilePicture) }
}

struct NextEpisode: Codable, Hashable {
    var seasonNumber = 1
    var episodeNumber = 1
    var progress = 0.0

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        seasonNumber = c.value(.seasonNumber, 1)
        episodeNumber = c.value(.episodeNumber, 1)
        progress = c.value(.progress, 0)
    }
}

struct MediaDetails: Codable, Hashable {
    var id: String
    var title = ""
    var year = ""
    var posterUrl: String?
    var backdropUrl: String?
    var genres: [Int] = []
    var rating = 0.0
    var voteCount = 0
    var releaseDate: String?
    var complete = false
    var pourcent = 0.0
    var type = MOVIES
    var progress = 0.0
    var watchedAt: String?
    var inWatchlist: Bool?
    var originalTitle: String?
    var originalLanguage: String?
    var summary = ""
    var crew: [People] = []
    var cast: [People] = []
    var backdropsUrl: [String] = []
    var feature = false
    var featureAt: String?
    var watchedBy: [WatchedBy] = []
    var runtime: Int?
    var status: String?
    var numberOfSeasons: Int?
    var numberOfEpisodes: Int?
    var nextEpisode: NextEpisode?
    var endDate: String?
    var productionCountries: [String] = []
    var productionCompanies: [String] = []
    var budget: Int?
    var revenue: Int?
    var requested = false
    var watchState: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.lenient(.id) ?? ""
        title = c.value(.title, "")
        year = c.lenient(.year) ?? ""
        posterUrl = c.optional(.posterUrl)
        backdropUrl = c.optional(.backdropUrl)
        genres = c.value(.genres, [])
        rating = c.value(.rating, 0)
        voteCount = c.value(.voteCount, 0)
        releaseDate = c.optional(.releaseDate)
        complete = c.value(.complete, false)
        pourcent = c.value(.pourcent, 0)
        type = c.value(.type, MOVIES)
        progress = c.value(.progress, 0)
        watchedAt = c.optional(.watchedAt)
        inWatchlist = c.optional(.inWatchlist)
        originalTitle = c.optional(.originalTitle)
        originalLanguage = c.optional(.originalLanguage)
        summary = c.value(.summary, "")
        crew = (try? c.decode([Failable<People>].self, forKey: .crew))?.compactMap(\.value) ?? []
        cast = (try? c.decode([Failable<People>].self, forKey: .cast))?.compactMap(\.value) ?? []
        backdropsUrl = c.value(.backdropsUrl, [])
        feature = c.value(.feature, false)
        featureAt = c.optional(.featureAt)
        watchedBy = (try? c.decode([Failable<WatchedBy>].self, forKey: .watchedBy))?.compactMap(\.value) ?? []
        runtime = c.optional(.runtime)
        status = c.optional(.status)
        numberOfSeasons = c.optional(.numberOfSeasons)
        numberOfEpisodes = c.optional(.numberOfEpisodes)
        nextEpisode = c.optional(.nextEpisode)
        endDate = c.optional(.endDate)
        productionCountries = c.value(.productionCountries, [])
        productionCompanies = c.value(.productionCompanies, [])
        budget = c.optional(.budget)
        revenue = c.optional(.revenue)
        requested = c.value(.requested, false)
        watchState = c.optional(.watchState)
    }

    var isSeries: Bool { type == SERIES }

    var asMedia: Media {
        var media = Media(id: id, title: title, type: type)
        media.year = year
        media.posterUrl = posterUrl
        media.backdropUrl = backdropUrl
        media.genres = genres
        media.rating = rating
        media.releaseDate = releaseDate
        media.complete = complete
        media.pourcent = pourcent
        media.progress = progress
        media.watchedAt = watchedAt
        media.inWatchlist = inWatchlist
        media.requested = requested
        media.watchState = watchState
        return media
    }
}

struct Episode: Codable, Hashable, Identifiable {
    var id: Int
    var name = ""
    var overview = ""
    var episodeNumber: Int
    var runtime: Int?
    var rating = 0.0
    var releaseDate: String?
    var posterUrl: String?
    var watchedBy: [WatchedBy] = []
    var progress = 0.0
    var complete = false
    var pourcent = 0.0
    var watchedAt: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        name = c.value(.name, "")
        overview = c.value(.overview, "")
        episodeNumber = try c.decode(Int.self, forKey: .episodeNumber)
        runtime = c.optional(.runtime)
        rating = c.value(.rating, 0)
        releaseDate = c.optional(.releaseDate)
        posterUrl = c.optional(.posterUrl)
        watchedBy = (try? c.decode([Failable<WatchedBy>].self, forKey: .watchedBy))?.compactMap(\.value) ?? []
        progress = c.value(.progress, 0)
        complete = c.value(.complete, false)
        pourcent = c.value(.pourcent, 0)
        watchedAt = c.optional(.watchedAt)
    }
}

struct Season: Codable, Hashable {
    var id: Int
    var name = ""
    var overview = ""
    var seasonNumber: Int
    var releaseDate: String?
    var posterUrl: String?
    var complete = false
    var pourcent = 0.0
    var episodes: [Episode] = []

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.value(.id, 0)
        name = c.value(.name, "")
        overview = c.value(.overview, "")
        seasonNumber = try c.decode(Int.self, forKey: .seasonNumber)
        releaseDate = c.optional(.releaseDate)
        posterUrl = c.optional(.posterUrl)
        complete = c.value(.complete, false)
        pourcent = c.value(.pourcent, 0)
        episodes = (try? c.decode([Failable<Episode>].self, forKey: .episodes))?.compactMap(\.value) ?? []
    }
}

struct MediaCollection: Decodable {
    var name: String?
    var parts: [Media] = []

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = c.optional(.name)
        parts = (try? c.decode([Failable<Media>].self, forKey: .parts))?.compactMap(\.value) ?? []
    }

    enum CodingKeys: String, CodingKey { case name, parts }
}

struct Torrent: Codable, Hashable, Identifiable {
    var id: String
    var title = ""
    var status = "not-downloaded"
    var quality: String?
    var size = 0.0
    var language: String?
    var seeders = 0
    var isSeasonPack = false
    var isSelected = false
    var isDefault = false

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.lenient(.id) ?? ""
        title = c.value(.title, "")
        status = c.value(.status, "not-downloaded")
        quality = c.optional(.quality)
        size = c.value(.size, 0)
        language = c.optional(.language)
        seeders = c.value(.seeders, 0)
        isSeasonPack = c.value(.isSeasonPack, false)
        isSelected = c.value(.isSelected, false)
        isDefault = c.value(.isDefault, false)
    }
}

extension [Torrent] {
    var best: Torrent? { first { $0.isSelected } ?? first }
}

struct TorrentStream: Decodable {
    var status = ""
    var stream = ""
    var ready = false
    var error: String?
    var errorCode: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        status = c.value(.status, "")
        stream = c.value(.stream, "")
        ready = c.value(.ready, false)
        error = c.optional(.error)
        errorCode = c.optional(.errorCode)
    }

    enum CodingKeys: String, CodingKey { case status, stream, ready, error, errorCode }
}

struct TorrentRequestState: Decodable, Equatable {
    var requested = false

    init(requested: Bool) {
        self.requested = requested
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        requested = c.value(.requested, false)
    }

    enum CodingKeys: String, CodingKey { case requested }
}

struct PlaybackSaved: Decodable {
    let finished: Bool
}

struct WatchlistState: Decodable {
    var inWatchlist = false

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        inWatchlist = c.value(.inWatchlist, false)
    }

    enum CodingKeys: String, CodingKey { case inWatchlist }
}

struct StreamTracks: Decodable {
    var subtitles: [SubtitleTrack] = []

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        subtitles = (try? c.decode([Failable<SubtitleTrack>].self, forKey: .subtitles))?.compactMap(\.value) ?? []
    }

    enum CodingKeys: String, CodingKey { case subtitles }
}

struct SubtitleTrack: Decodable, Hashable {
    var language = ""
    var title = ""
    var forced = false
    var file = ""

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        language = c.value(.language, "")
        title = c.value(.title, "")
        forced = c.value(.forced, false)
        file = c.value(.file, "")
    }

    enum CodingKeys: String, CodingKey { case language, title, forced, file }
}

struct TvLoginSession: Decodable {
    var code: String
    var url: String
}

struct TvLoginStatus: Decodable {
    var status = "pending"
    var access: String?
    var refresh: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        status = c.value(.status, "pending")
        access = c.optional(.access)
        refresh = c.optional(.refresh)
    }

    enum CodingKeys: String, CodingKey { case status, access, refresh }
}

struct TvCast: Decodable, Hashable {
    var type: String
    var id: String
    var season: Int?
    var episode: Int?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        type = c.value(.type, MOVIES)
        id = c.lenient(.id) ?? ""
        season = c.optional(.season)
        episode = c.optional(.episode)
    }

    enum CodingKeys: String, CodingKey { case type, id, season, episode }
}

struct TvPoll: Decodable {
    var cast: TvCast?
}
