import SwiftUI

/* -------------------------------------------------------- USER ----------------------------------------------------- */
/// Tabs of the profile on the website, without the comments
enum UserTab: CaseIterable {
    case movies, series, watchlist

    var title: String {
        switch self {
        case .movies: L("profile_tab_movies")
        case .series: L("profile_tab_series")
        case .watchlist: L("profile_tab_watchlist")
        }
    }
}

@MainActor
@Observable
final class UserModel {
    let id: String
    var user: User?
    var notFound = false
    var error = false
    var tab = UserTab.movies
    var counts: [UserTab: Int] = [:]
    var medias: [Media] = []
    var page = 0
    var hasMore = false
    var loading = true
    var following = false

    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private var task: Task<Void, Never>?

    init(app: AppModel, id: String) {
        self.app = app
        self.id = id
    }

    func load() {
        task?.cancel()
        user = nil
        notFound = false
        error = false
        loading = true
        task = Task {
            guard let repository = app?.repository else { return }
            do {
                user = try await repository.user(id)
                await loadTabs()
            } catch {
                guard !error.isCancellation else { return }
                loading = false
                notFound = error.isNotFound
                self.error = !error.isNotFound
            }
        }
    }

    /// The first page of each tab gives the counts shown next to the tab names
    func loadTabs() async {
        guard let user else { return }
        do {
            async let movies = fetch(user.id, .movies, 1)
            async let series = fetch(user.id, .series, 1)
            async let watchlist = fetch(user.id, .watchlist, 1)
            let pages: [UserTab: Page<Media>] = [.movies: try await movies, .series: try await series, .watchlist: try await watchlist]
            counts = pages.mapValues(\.count)
            let page = pages[tab]!
            medias = unique(page.results)
            self.page = 1
            hasMore = page.next != nil
            loading = false
        } catch {
            guard !error.isCancellation else { return }
            loading = false
            self.error = true
        }
    }

    func setTab(_ tab: UserTab) {
        guard tab != self.tab else { return }
        task?.cancel()
        self.tab = tab
        medias = []
        page = 0
        hasMore = false
        task = Task { await loadPage(1) }
    }

    func loadMore() {
        guard !loading, hasMore else { return }
        task = Task { await loadPage(page + 1) }
    }

    private func loadPage(_ page: Int) async {
        guard let user else { return }
        let tab = tab
        loading = true
        do {
            let result = try await fetch(user.id, tab, page)
            guard !Task.isCancelled else { return }
            medias = unique((page == 1 ? [] : medias) + result.results)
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

    private func fetch(_ userId: Int, _ tab: UserTab, _ page: Int) async throws -> Page<Media> {
        guard let repository = app?.repository else { throw CancellationError() }
        switch tab {
        case .movies: return try await repository.history(userId, type: MOVIES, page: page)
        case .series: return try await repository.history(userId, type: SERIES, page: page)
        case .watchlist: return try await repository.watchlist(userId, page: page)
        }
    }

    func toggleFollow() {
        guard let user, let app, !following else { return }
        following = true
        Task {
            do {
                let updated = try await app.repository.setFollow(user.id, follow: user.isFollowing != true)
                self.user?.isFollowing = updated.isFollowing ?? (user.isFollowing != true)
                app.notifyChanged()
            } catch {
                app.notify(app.errorText(error))
            }
            following = false
        }
    }
}

/// Port of src/app/users/[id]/page.tsx: profile, follow button and history (movies, series, watchlist)
struct UserView: View {
    let id: Int
    @Environment(AppModel.self) private var app
    @State private var model: UserModel?

    var body: some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 56) {
                TopBar()
                if let model {
                    content(model)
                }
            }
        }
        .scrollClipDisabled()
        .background(AppBackground())
        .task {
            if model == nil {
                let model = UserModel(app: app, id: String(id))
                self.model = model
                model.load()
            }
        }
        // Watched state or watchlist changed from the context menu
        .onChange(of: app.changes) { Task { await model?.loadTabs() } }
    }

    @ViewBuilder
    private func content(_ model: UserModel) -> some View {
        if model.notFound {
            CenteredMessage(text: L("error_not_found_user"))
        } else if model.error && model.user == nil {
            ErrorMessage { model.load() }
        } else if let user = model.user {
            // Follow only when signed in and not on its own profile
            let canFollow = app.user != nil && app.user?.id != user.id
            VStack(spacing: 36) {
                HStack(spacing: 48) {
                    ProfilePicture(user: user, size: 220)
                    VStack(alignment: .leading, spacing: 8) {
                        Text(user.username.uppercased()).font(HTText.title)
                        if let date = formatDate(user.createdAt) {
                            Text(L("profile_member_since", date).uppercased()).font(HTText.body)
                        }
                    }
                    .foregroundStyle(Color.dBlack)
                }
                if canFollow {
                    GlassButton(title: L(user.isFollowing == true ? "unfollow" : "follow"), variant: user.isFollowing == true ? .secondary : .primary,
                                enabled: !model.following) { model.toggleFollow() }
                }
            }
            .frame(maxWidth: .infinity)
            .glassPanel(radius: 56, padding: 56)

            HStack(spacing: 20) {
                ForEach(UserTab.allCases, id: \.self) { tab in
                    GlassChip(title: tab.title, count: model.counts[tab], selected: model.tab == tab) { model.setTab(tab) }
                }
            }
            .focusSection()

            if model.medias.isEmpty && model.loading {
                MediaGridPlaceholder()
            } else if model.medias.isEmpty && model.error {
                ErrorMessage { model.load() }
            } else if model.medias.isEmpty {
                CenteredMessage(text: L(model.tab == .watchlist ? "profile_no_watchlist" : "profile_no_medias"))
            } else {
                MediaGrid(medias: model.medias, inHistory: model.tab != .watchlist, onLast: model.loadMore)
            }
        } else {
            Placeholder(radius: 56).frame(height: 400)
        }
    }
}

/* ------------------------------------------------------- PEOPLE ---------------------------------------------------- */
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

/// Port of src/app/people/[id]/page.tsx: infos of the person, then its medias by role
struct PeopleView: View {
    let id: String
    @Environment(AppModel.self) private var app
    @State private var model: PeopleModel?

    var body: some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 56) {
                TopBar()
                if let model {
                    content(model)
                }
            }
        }
        .scrollClipDisabled()
        .background(AppBackground())
        .task {
            if model == nil {
                let model = PeopleModel(app: app, id: id)
                self.model = model
                model.load()
            }
        }
        // Watched state changed from the context menu
        .onChange(of: app.changes) {
            if let role = model?.role { model?.reloadMedias(role) }
        }
    }

    @ViewBuilder
    private func content(_ model: PeopleModel) -> some View {
        if model.notFound {
            CenteredMessage(text: L("error_not_found_person"))
        } else if model.error && model.person == nil {
            ErrorMessage { model.load() }
        } else if let person = model.person {
            PersonInfo(person: person)
            let roles = model.roles
            if model.counts != nil && !roles.isEmpty {
                HStack(spacing: 20) {
                    ForEach(roles, id: \.self) { role in
                        GlassChip(title: roleName(role), count: model.counts?[role], selected: model.role == role) { model.setRole(role) }
                    }
                }
                .focusSection()
            }
            if model.medias.isEmpty && model.loading {
                MediaGridPlaceholder()
            } else if model.medias.isEmpty && model.error {
                ErrorMessage { model.load() }
            } else if model.medias.isEmpty {
                CenteredMessage(text: L("people_no_medias"))
            } else {
                MediaGrid(medias: model.medias, label: { $0.roles.isEmpty ? nil : $0.roles.joined(separator: ", ") }, onLast: model.loadMore)
            }
        } else {
            Placeholder(radius: 56).frame(height: 560)
        }
    }

    private func roleName(_ role: String) -> String {
        switch role {
        case "cast": L("people_cast")
        case "directing": L("people_directing")
        case "writing": L("people_writing")
        default: L("people_crew")
        }
    }
}

/// PersonInfo of the website on a pane of glass: picture on the left, name, department, dates and biography on the right
private struct PersonInfo: View {
    let person: Person
    @Environment(AppModel.self) private var app
    @Environment(\.accent) private var accent
    @State private var expanded = false

    var body: some View {
        let born = [formatDate(person.birthday), person.placeOfBirth?.isEmpty == false ? person.placeOfBirth : nil].compactMap { $0 }.joined(separator: " · ")
        let died = formatDate(person.deathday) ?? ""

        HStack(alignment: .top, spacing: 64) {
            RemoteImage(path: person.picture)
                .frame(width: 400, height: 480)
                .clipShape(RoundedRectangle(cornerRadius: 40, style: .continuous))
                .overlay { GlassRim(shape: RoundedRectangle(cornerRadius: 40, style: .continuous)) }
                .shadow(color: .black.opacity(0.25), radius: 24, y: 12)
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(person.name.uppercased()).font(HTText.title)
                    HStack(spacing: 28) {
                        if let department = departmentName(person.department) {
                            Text(department.uppercased()).font(HTText.body)
                        }
                        if person.mediasCount > 0 {
                            let full = app.user != nil && person.watchedCount == person.mediasCount
                            Label("\(person.watchedCount)/\(person.mediasCount)", systemImage: "eye.fill")
                                .font(HTText.bold)
                                .foregroundStyle(full ? accent : Color.htGray)
                        }
                    }
                }
                ForEach([(L("people_born"), born), (L("people_died"), died)].filter { !$0.1.isEmpty }, id: \.0) { name, value in
                    HStack(spacing: 32) {
                        Text(name).font(HTText.label).frame(width: 260, alignment: .leading)
                        Text(value).font(HTText.body)
                    }
                }
                // ExpandableText of the website: OK shows the whole biography
                if !person.biography.isEmpty {
                    Button { expanded.toggle() } label: {
                        Text(person.biography)
                            .font(HTText.body)
                            .foregroundStyle(Color.dBlackLight)
                            .lineLimit(expanded ? nil : 4)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(28)
                    }
                    .buttonStyle(GlassRowStyle(radius: 32, focusScale: 1.01))
                }
            }
            .foregroundStyle(Color.dBlack)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/* -------------------------------------------------------- GRIDS ---------------------------------------------------- */
/// 3 big cards per line, the next page is loaded when the last line shows up
struct MediaGrid: View {
    let medias: [Media]
    var inHistory = false
    var label: (Media) -> String? = { _ in nil }
    let onLast: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 50), count: 3), spacing: 60) {
            // The history has the same movie several times when it was watched again
            ForEach(Array(medias.enumerated()), id: \.element.listKey) { index, media in
                MediaCard(media: media, label: label(media), inHistory: inHistory) {
                    app.open(.media(type: media.type, id: media.id))
                }
                .onAppear { if index >= medias.count - 6 { onLast() } }
            }
        }
    }
}

struct MediaGridPlaceholder: View {
    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 50), count: 3), spacing: 60) {
            ForEach(0..<3, id: \.self) { _ in Placeholder().aspectRatio(10 / 7, contentMode: .fit) }
        }
    }
}
