import SwiftUI

/// Port of src/app/search/page.tsx: the search field of the toolbar, its scopes (movies, series, people, users) and the
/// results loaded page after page. Also the "see all" lists of the home page (special) with the movies / series scopes
struct SearchView: View {
    let type: String
    let special: String?
    @Environment(AppModel.self) private var app
    @Environment(Navigation.self) private var navigation
    @State private var model: SearchModel?
    @State private var searchPresented = false

    var body: some View {
        @Bindable var navigation = navigation

        ScrollView {
            if let model {
                results(model)
                    .padding(PAGE_PADDING)
            }
        }
        .background(AppBackground())
        .overlay {
            if let model { emptyState(model) }
        }
        .navigationTitle(title)
        .searchable(text: $navigation.searchText, isPresented: $searchPresented, placement: .toolbar,
                    prompt: model.map { placeholder($0.type) } ?? "")
        .modifier(TypeScopes(enabled: special != nil, type: Binding(get: { model?.type ?? type }, set: { model?.setType($0) })))
        .onChange(of: navigation.searchText) { _, text in
            model?.setText(text)
        }
        .onChange(of: navigation.focusSearch, initial: true) { _, focus in
            guard focus else { return }
            navigation.focusSearch = false
            searchPresented = true
        }
        .task {
            if model == nil {
                let model = SearchModel(app: app, type: type, query: special)
                if special == nil && !navigation.searchText.isEmpty {
                    model.text = navigation.searchText
                }
                self.model = model
                model.reload()
            }
        }
        .onChange(of: app.changes) {
            model?.reload()
        }
    }

    private var title: String {
        if let special { return specialTitle(special) }
        return SidebarItem.search(type).title
    }

    @ViewBuilder
    private func results(_ model: SearchModel) -> some View {
        if model.isMedia && model.special == SEARCH_FRIENDS {
            LazyVStack(spacing: 10) {
                ForEach(model.medias, id: \.listKey) { activity in
                    ActivityRow(activity: activity)
                        .onAppear { if activity.listKey == model.medias.last?.listKey { model.loadMore() } }
                }
            }
        } else if model.isMedia {
            let upcoming = model.special == SEARCH_UPCOMING
            let showEpisode = upcoming || model.special == SEARCH_CONTINUE
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 240, maximum: 340), spacing: 22, alignment: .top)], spacing: 26) {
                ForEach(Array(model.medias.enumerated()), id: \.element.listKey) { index, media in
                    GeometryReader { geometry in
                        MediaCard(media: media, showEpisode: showEpisode, showProgress: !upcoming, width: geometry.size.width,
                                  label: upcoming ? formatDate(media.releaseDate) : nil)
                    }
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .padding(.bottom, 28)
                    .onAppear { if index >= model.medias.count - 6 { model.loadMore() } }
                }
            }
        } else if model.type == PEOPLE {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 360), spacing: 16)], spacing: 16) {
                ForEach(Array(model.people.enumerated()), id: \.element.id) { index, person in
                    PersonCard(person: person)
                        .onAppear { if index >= model.people.count - 6 { model.loadMore() } }
                }
            }
        } else {
            LazyVStack(spacing: 8) {
                ForEach(Array(model.users.enumerated()), id: \.element.id) { index, user in
                    UserRow(user: user, canFollow: app.user != nil && app.user?.id != user.id) { model.toggleFollow(user) }
                        .onAppear { if index >= model.users.count - 6 { model.loadMore() } }
                }
            }
        }
        if model.loading {
            ProgressView().controlSize(.small).frame(maxWidth: .infinity).padding()
        }
    }

    @ViewBuilder
    private func emptyState(_ model: SearchModel) -> some View {
        if model.error {
            ErrorView { model.reload() }
        } else if !model.loading {
            if model.type == PEOPLE && model.people.isEmpty {
                ContentUnavailableView(L("search_no_people"), systemImage: "person.2.slash")
            } else if model.type == USERS && model.users.isEmpty {
                ContentUnavailableView(L("search_no_users"), systemImage: "person.crop.circle.badge.questionmark")
            } else if model.isMedia && model.medias.isEmpty {
                ContentUnavailableView(L("search_no_results"), systemImage: "film.stack")
            }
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

}

/// The lists of the home page are for movies or for series: the scopes of the search field switch between them
private struct TypeScopes: ViewModifier {
    let enabled: Bool
    @Binding var type: String

    func body(content: Content) -> some View {
        if enabled {
            content.searchScopes($type) {
                Text(L("search_type_movies")).tag(MOVIES)
                Text(L("search_type_series")).tag(SERIES)
            }
        } else {
            content
        }
    }
}

func specialTitle(_ special: String) -> String {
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

/* -------------------------------------------------------- ROWS ----------------------------------------------------- */
/// Row of the friends activity list (FriendsActivityList on the website)
private struct ActivityRow: View {
    let activity: Media
    @Environment(AppModel.self) private var app
    @State private var hovered = false

    var body: some View {
        Button {
            app.open(.media(type: activity.type, id: activity.id))
        } label: {
            HStack(spacing: 18) {
                RemoteImage(path: activity.episode?.posterUrl ?? activity.backdropUrl)
                    .frame(width: 160, height: 90)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    Text(activity.title).font(.headline).lineLimit(1)
                    if let episode = activity.episode {
                        Text([L("serie_season_episode", episode.seasonNumber, episode.episodeNumber), episode.name].compactMap { $0 }.joined(separator: " · "))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if activity.rewatch == true {
                    Label(L("media_rewatch"), systemImage: "arrow.triangle.2.circlepath")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                if let friend = activity.user {
                    HStack(spacing: 8) {
                        ProfilePicture(user: friend, size: 28)
                        Text(friend.username).font(.subheadline.weight(.medium))
                    }
                }
                if let date = formatDate(activity.watchedAt) {
                    Text(date).font(.subheadline).foregroundStyle(.secondary).frame(minWidth: 90, alignment: .trailing)
                }
            }
            .foregroundStyle(Color.dBlack)
            .padding(10)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.dBlack.opacity(hovered ? 0.07 : 0.03)))
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(CardButtonStyle())
        .onHover { hovered = $0 }
        .mediaMenu(MenuTarget(activity, showEpisode: true))
    }
}

private struct PersonCard: View {
    let person: People
    @Environment(AppModel.self) private var app
    @State private var hovered = false

    var body: some View {
        Button {
            app.open(.person(id: person.id))
        } label: {
            HStack(alignment: .top, spacing: 16) {
                RemoteImage(path: person.picture)
                    .frame(width: 96, height: 128)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    Text(person.name).font(.title3.weight(.semibold)).lineLimit(2)
                    if let department = departmentName(person.department) {
                        Text(department).font(.subheadline).foregroundStyle(.secondary)
                    }
                    if !person.knownFor.isEmpty {
                        Text(person.knownFor.map(\.title).joined(separator: ", "))
                            .font(.callout)
                            .foregroundStyle(.secondary)
                            .lineLimit(3)
                            .padding(.top, 4)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .foregroundStyle(Color.dBlack)
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color.dBlack.opacity(hovered ? 0.07 : 0.03)))
            .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(CardButtonStyle())
        .onHover { hovered = $0 }
    }
}

struct UserRow: View {
    let user: User
    let canFollow: Bool
    let onFollow: () -> Void
    @Environment(AppModel.self) private var app
    @State private var hovered = false

    var body: some View {
        HStack(spacing: 14) {
            Button {
                app.open(.user(id: user.id))
            } label: {
                HStack(spacing: 14) {
                    ProfilePicture(user: user, size: 44)
                    Text(user.username).font(.title3.weight(.semibold))
                    Spacer()
                }
                .foregroundStyle(Color.dBlack)
                .contentShape(Rectangle())
            }
            .buttonStyle(CardButtonStyle())
            if canFollow {
                FollowButton(following: user.isFollowing == true, action: onFollow)
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.dBlack.opacity(hovered ? 0.07 : 0.03)))
        .onHover { hovered = $0 }
    }
}

/// Follow in the accent of the user, unfollow in plain glass
struct FollowButton: View {
    let following: Bool
    let action: () -> Void

    var body: some View {
        if following {
            Button(L("unfollow"), action: action).buttonStyle(.glass)
        } else {
            Button(L("follow"), action: action).buttonStyle(.glassProminent)
        }
    }
}
