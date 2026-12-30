import SwiftUI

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
        .onChange(of: app.changes) { Task { await model?.refresh() } }
    }

    @ViewBuilder
    private func content(_ model: UserModel) -> some View {
        if model.notFound {
            CenteredMessage(text: L("error_not_found_user"))
        } else if model.error && model.user == nil {
            ErrorMessage { model.load() }
        } else if let user = model.user {
            UserHeader(model: model, user: user)
            HStack(spacing: 20) {
                ForEach(UserTab.allCases, id: \.self) { tab in
                    GlassChip(title: tab.title, count: model.counts[tab], selected: model.tab == tab) { model.setTab(tab) }
                }
            }
            .focusSection()

            if !model.isVisible {
                CenteredMessage(text: model.tab.privateText)
            } else if let comments = model.comments {
                CommentList(comments: comments)
            } else {
                LibraryTools(model: model)
                library(model)
            }
        } else {
            Placeholder(radius: 56).frame(height: 400)
        }
    }

    @ViewBuilder
    private func library(_ model: UserModel) -> some View {
        if model.medias.isEmpty && model.loading {
            MediaGridPlaceholder()
        } else if model.medias.isEmpty && model.error {
            ErrorMessage { model.reload() }
        } else if model.medias.isEmpty {
            CenteredMessage(text: model.tab.emptyText)
        } else {
            MediaGrid(medias: model.medias, inHistory: model.tab != .watchlist, label: model.tab.label,
                      stars: { model.isSelf ? $0.userRating : $0.ownerRating }, showsLikes: model.isSelf, onLast: model.loadMore)
        }
    }
}

private struct UserHeader: View {
    let model: UserModel
    let user: User
    @Environment(AppModel.self) private var app

    var body: some View {
        let blocked = user.isBlocked == true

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
            HStack(spacing: 24) {
                if app.user != nil && !model.isSelf && !blocked {
                    FollowButton(user: user, enabled: !model.following) { model.toggleFollow() }
                }
                GlassButton(title: String.localizedStringWithFormat(L("profile_following_count"), user.followingCount)) { app.open(.users(.following, of: user.id)) }
                GlassButton(title: String.localizedStringWithFormat(L("profile_followers_count"), user.followersCount)) { app.open(.users(.followers, of: user.id)) }
                if app.user != nil && !model.isSelf {
                    Menu {
                        UserMenuItems(user: user, app: app, onChanged: model.setUser)
                    } label: {
                        Image(systemName: "ellipsis").font(.system(size: 28, weight: .semibold)).padding(.vertical, 4).accessibilityLabel(L("media_more_options"))
                    }
                    .buttonStyle(.glass)
                }
            }
            .focusSection()
        }
        .frame(maxWidth: .infinity)
        .glassPanel(radius: 56, padding: 56)
    }
}

private struct LibraryTools: View {
    let model: UserModel
    @State private var text = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 28) {
            TextField(L("filter_search"), text: $text)
                .submitLabel(.search)
                .focusSection()
            ScrollView(.horizontal) {
                HStack(spacing: 18) {
                    LibraryMenus(model: model)
                    if model.page > 0 {
                        SmallText(String.localizedStringWithFormat(L("library_count"), model.options.count)).padding(.leading, 12)
                    }
                }
                .buttonStyle(.glass)
                .font(HTText.small)
                .padding(.vertical, 24)
                .padding(.horizontal, 10)
            }
            .scrollClipDisabled()
            .focusSection()
        }
        .onChange(of: text) { _, text in model.setSearch(text) }
        .onChange(of: model.tab) { text = "" }
    }
}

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

struct MediaGrid: View {
    let medias: [Media]
    var inHistory = false
    var label: (Media) -> String? = { _ in nil }
    var stars: (Media) -> Double? = { _ in nil }
    var showsLikes = false
    let onLast: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 50), count: 3), spacing: 60) {
            ForEach(Array(medias.enumerated()), id: \.element.listKey) { index, media in
                MediaCard(media: media, label: label(media), inHistory: inHistory, stars: stars(media), liked: showsLikes && media.liked) {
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
