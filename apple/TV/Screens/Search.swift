import SwiftUI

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
        if model.canArrange {
            HStack(spacing: 18) {
                GenreMenu(selected: model.genres, onChange: model.setGenres)
                SortMenu(options: [(nil, L("sort_default"))] + SearchSort.allCases.map { ($0, $0.name) }, selected: model.sort, reversed: model.reversed, onSelect: model.setSort)
            }
            .buttonStyle(.glass)
            .font(HTText.small)
            .focusSection()
        }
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
        } else if model.isMedia && model.shownMedias.isEmpty && model.searchesFurther {
            ProgressView().frame(maxWidth: .infinity).task(id: model.page) { model.loadMore() }
        } else if !model.loading && model.isMedia && model.shownMedias.isEmpty {
            CenteredMessage(text: L("search_no_results"))
        } else if !model.loading && model.type == PEOPLE && model.people.isEmpty {
            CenteredMessage(text: L("search_no_people"))
        } else if !model.loading && model.type == USERS && model.users.isEmpty {
            CenteredMessage(text: L("search_no_users"))
        } else if model.isMedia && model.special == SEARCH_FRIENDS {
            LazyVStack(spacing: 28) {
                ForEach(model.medias, id: \.listKey) { activity in
                    ActivityRow(activity: activity) {
                        app.open(.media(type: activity.type, id: activity.id, season: activity.episode?.seasonNumber, episode: activity.episode?.episodeNumber))
                    }
                        .onAppear { if activity.listKey == model.medias.last?.listKey { model.loadMore() } }
                }
            }
        } else if model.isMedia {
            let upcoming = model.special == SEARCH_UPCOMING
            let showEpisode = upcoming || model.special == SEARCH_CONTINUE
            LazyVGrid(columns: columns, spacing: 60) {
                ForEach(Array(model.shownMedias.enumerated()), id: \.element.listKey) { index, media in
                    MediaCard(media: media, showEpisode: showEpisode, showProgress: !upcoming, label: upcoming ? formatDate(media.releaseDate) : nil) {
                        app.open(.media(type: media.type, id: media.id))
                    }
                    .onAppear { if index >= model.shownMedias.count - 6 && model.searchesFurther { model.loadMore() } }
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
                    UserRow(user: user, onChanged: model.updateUser)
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
                if let stars = activity.stars {
                    Stars(value: stars, size: 24)
                }
                OpinionBadges(liked: activity.hasLike, size: 26)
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

struct PersonCard: View {
    let person: People
    var role: String? = nil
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
                    if let role = role ?? departmentName(person.department) {
                        SmallText(role)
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
