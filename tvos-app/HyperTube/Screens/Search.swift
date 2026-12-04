import SwiftUI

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

/// Port of src/app/search/page.tsx: movies / series / people / users, the "see all" lists of the home page, follow users
struct SearchView: View {
    let type: String?
    let query: String?
    @Environment(AppModel.self) private var app
    @State private var model: SearchModel?
    @State private var text = ""
    @FocusState private var fieldFocused: Bool

    var body: some View {
        ScrollView(.vertical) {
            LazyVStack(alignment: .leading, spacing: 50) {
                TopBar(selected: type == MOVIES ? .movies : type == SERIES ? .series : .search)
                if let model {
                    header(model)
                    results(model)
                }
            }
        }
        .scrollClipDisabled()
        .background(AppBackground())
        .task {
            if model == nil {
                let model = SearchModel(app: app, type: type, query: query)
                self.model = model
                text = model.text
                model.reload()
                // A search opened from the top bar starts with the keyboard, a list of the home page with its results
                if query == nil {
                    try? await Task.sleep(for: .milliseconds(150))
                    fieldFocused = true
                }
            }
        }
        .onChange(of: text) { _, text in model?.setText(text) }
        .onChange(of: app.changes) { model?.reload() }
    }

    @ViewBuilder
    private func header(_ model: SearchModel) -> some View {
        HStack(spacing: 24) {
            TextField(model.special.map(specialTitle) ?? placeholder(model.type), text: $text)
                .font(HTFont.condensed(64))
                .focused($fieldFocused)
                .submitLabel(.search)
            if !text.isEmpty || model.special != nil {
                GlassButton(title: nil, icon: "xmark") {
                    text = ""
                    model.clear()
                }
                .accessibilityLabel(L("search_clear"))
            }
        }
        .focusSection()
        HStack(spacing: 20) {
            ForEach(SEARCH_TYPES, id: \.self) { searchType in
                GlassChip(title: typeName(searchType), selected: model.type == searchType) { model.setType(searchType) }
            }
        }
        .focusSection()
    }

    @ViewBuilder
    private func results(_ model: SearchModel) -> some View {
        let columns = Array(repeating: GridItem(.flexible(), spacing: 50), count: 3)

        if model.error {
            ErrorMessage { model.reload() }
        } else if model.loading && model.page == 0 && model.isMedia {
            LazyVGrid(columns: columns, spacing: 50) {
                ForEach(0..<6, id: \.self) { _ in Placeholder().aspectRatio(10 / 7, contentMode: .fit) }
            }
        } else if !model.loading && model.isMedia && model.medias.isEmpty {
            CenteredMessage(text: L("search_no_results"))
        } else if !model.loading && model.type == PEOPLE && model.people.isEmpty {
            CenteredMessage(text: L("search_no_people"))
        } else if !model.loading && model.type == USERS && model.users.isEmpty {
            CenteredMessage(text: L("search_no_users"))
        } else if model.isMedia && model.special == SEARCH_FRIENDS {
            LazyVStack(spacing: 28) {
                ForEach(model.medias, id: \.listKey) { activity in
                    ActivityRow(activity: activity) { app.open(.media(type: activity.type, id: activity.id)) }
                        .onAppear { if activity.listKey == model.medias.last?.listKey { model.loadMore() } }
                }
            }
        } else if model.isMedia {
            let upcoming = model.special == SEARCH_UPCOMING
            let showEpisode = upcoming || model.special == SEARCH_CONTINUE
            LazyVGrid(columns: columns, spacing: 60) {
                ForEach(Array(model.medias.enumerated()), id: \.element.listKey) { index, media in
                    MediaCard(media: media, showEpisode: showEpisode, showProgress: !upcoming, label: upcoming ? formatDate(media.releaseDate) : nil) {
                        app.open(.media(type: media.type, id: media.id))
                    }
                    .onAppear { if index >= model.medias.count - 6 { model.loadMore() } }
                }
            }
        } else if model.type == PEOPLE {
            LazyVGrid(columns: columns, spacing: 50) {
                ForEach(Array(model.people.enumerated()), id: \.element.id) { index, person in
                    PersonCard(person: person) { app.open(.person(id: person.id)) }
                        .onAppear { if index >= model.people.count - 6 { model.loadMore() } }
                }
            }
        } else {
            LazyVStack(spacing: 28) {
                ForEach(Array(model.users.enumerated()), id: \.element.id) { index, user in
                    UserRow(user: user, canFollow: app.user != nil && app.user?.id != user.id, onFollow: { model.toggleFollow(user) }) {
                        app.open(.user(id: user.id))
                    }
                    .onAppear { if index >= model.users.count - 6 { model.loadMore() } }
                }
            }
        }
    }

    private func specialTitle(_ special: String) -> String {
        switch special {
        case SEARCH_CONTINUE: L("home_continue_watching")
        case SEARCH_UPCOMING: L("home_coming_soon")
        case SEARCH_FRIENDS: L("home_friends_activity")
        case SEARCH_DIRECTSTREAM: L("home_direct_stream")
        case SEARCH_FEATURED: L("home_featured")
        case SEARCH_TOP_RATED: L("home_most_rated")
        case SEARCH_POPULAR: L("home_popular")
        default: special
        }
    }

    private func placeholder(_ type: String) -> String {
        switch type {
        case SERIES: L("search_placeholder_series")
        case PEOPLE: L("search_placeholder_people")
        case USERS: L("search_placeholder_users")
        default: L("search_placeholder_movies")
        }
    }

    private func typeName(_ type: String) -> String {
        switch type {
        case SERIES: L("search_type_series")
        case PEOPLE: L("search_type_people")
        case USERS: L("search_type_users")
        default: L("search_type_movies")
        }
    }
}

/// Row of the friends activity list (FriendsActivityList on the website)
private struct ActivityRow: View {
    let activity: Media
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 36) {
                RemoteImage(path: activity.episode?.posterUrl ?? activity.backdropUrl)
                    .frame(width: 330, height: 220)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                    .overlay { GlassRim(shape: RoundedRectangle(cornerRadius: 24, style: .continuous)) }
                VStack(alignment: .leading, spacing: 10) {
                    Text(activity.title.uppercased()).font(HTText.bold).lineLimit(2)
                    if let episode = activity.episode {
                        HStack(spacing: 16) {
                            EpisodeLabel(season: episode.seasonNumber, episode: episode.episodeNumber, color: .htGray)
                            if let name = episode.name {
                                SmallText(name)
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let friend = activity.user {
                    HStack(spacing: 18) {
                        ProfilePicture(user: friend, size: 64)
                        Text(friend.username).font(HTText.bold)
                    }
                }
                if activity.rewatch == true {
                    Label(L("media_rewatch"), systemImage: "arrow.triangle.2.circlepath").font(HTText.small)
                }
                if let date = formatDate(activity.watchedAt) {
                    SmallText(date)
                }
            }
            .foregroundStyle(Color.dBlack)
            .padding(24)
        }
        .buttonStyle(GlassRowStyle(radius: 40))
        .mediaMenu(MenuTarget(activity, showEpisode: true))
    }
}

private struct PersonCard: View {
    let person: People
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 28) {
                RemoteImage(path: person.picture)
                    .frame(width: 180, height: 240)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                    .overlay { GlassRim(shape: RoundedRectangle(cornerRadius: 24, style: .continuous)) }
                VStack(alignment: .leading, spacing: 8) {
                    Text(person.name).font(HTFont.bold(36)).lineLimit(2)
                    if let department = departmentName(person.department) {
                        SmallText(department)
                    }
                    if !person.knownFor.isEmpty {
                        Text(person.knownFor.map(\.title).joined(separator: ", "))
                            .font(HTText.small)
                            .foregroundStyle(Color.htGray)
                            .lineLimit(3)
                            .padding(.top, 8)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .foregroundStyle(Color.dBlack)
            .padding(20)
        }
        .buttonStyle(GlassRowStyle(radius: 36, focusScale: 1.04))
    }
}

private struct UserRow: View {
    let user: User
    let canFollow: Bool
    let onFollow: () -> Void
    let action: () -> Void

    var body: some View {
        HStack(spacing: 32) {
            // OK opens the profile with the history
            Button(action: action) {
                HStack(spacing: 32) {
                    ProfilePicture(user: user, size: 100)
                    Text(user.username).font(HTFont.bold(38))
                    Spacer()
                }
                .foregroundStyle(Color.dBlack)
                .padding(20)
            }
            .buttonStyle(GlassRowStyle(radius: 70))
            if canFollow {
                GlassButton(title: L(user.isFollowing == true ? "unfollow" : "follow"), variant: user.isFollowing == true ? .secondary : .primary, action: onFollow)
            }
        }
        .focusSection()
    }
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
