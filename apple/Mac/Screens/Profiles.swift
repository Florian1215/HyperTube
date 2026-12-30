import SwiftUI

struct UserView: View {
    let id: String
    let tab: UserTab
    let own: Bool
    @Environment(AppModel.self) private var app
    @State private var model: UserModel?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if let model {
                    content(model)
                }
            }
            .padding(PAGE_PADDING)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(AppBackground())
        .navigationTitle(own ? (tab == .watchlist ? L("media_watchlist") : L("mac_history")) : model?.user?.username ?? "")
        .toolbar {
            if let model, model.user != nil {
                ToolbarItem(placement: .principal) {
                    Picker(L("mac_history"), selection: Binding(get: { model.tab }, set: { model.setTab($0) })) {
                        ForEach(UserTab.allCases, id: \.self) { tab in
                            Text(title(model, tab)).tag(tab)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .fixedSize()
                }
            }
        }
        .task {
            if model == nil {
                let model = UserModel(app: app, id: id, tab: tab)
                self.model = model
                model.load()
            }
        }
        .onChange(of: app.changes) {
            Task { await model?.refresh() }
        }
    }

    @ViewBuilder
    private func content(_ model: UserModel) -> some View {
        if model.notFound {
            ContentUnavailableView(L("error_not_found_user"), systemImage: "person.crop.circle.badge.questionmark")
                .frame(maxWidth: .infinity)
                .padding(.top, 100)
        } else if model.error && model.user == nil {
            ErrorView { model.load() }
                .frame(maxWidth: .infinity)
        } else if let user = model.user {
            if !own {
                header(model, user)
            }
            if !model.isVisible {
                ContentUnavailableView(model.tab.privateText, systemImage: "lock")
                    .frame(maxWidth: .infinity)
                    .padding(.top, 60)
            } else if let comments = model.comments {
                CommentList(comments: comments).frame(maxWidth: 820)
            } else {
                LibraryTools(model: model)
                library(model)
            }
        } else {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 100)
        }
    }

    @ViewBuilder
    private func library(_ model: UserModel) -> some View {
        if model.medias.isEmpty && model.error {
            ErrorView { model.reload() }.frame(maxWidth: .infinity)
        } else if model.medias.isEmpty && !model.loading {
            ContentUnavailableView(model.tab.emptyText, systemImage: model.tab == .watchlist ? "bookmark" : "film.stack")
                .frame(maxWidth: .infinity)
                .padding(.top, 60)
        } else {
            MediaGrid(medias: model.medias, hasMore: model.hasMore, label: model.tab.label,
                      stars: { model.isSelf ? $0.userRating : $0.ownerRating }, showsLikes: model.isSelf, loadMore: model.loadMore)
        }
    }

    private func header(_ model: UserModel, _ user: User) -> some View {
        HStack(spacing: 22) {
            ProfilePicture(user: user, size: 96)
            VStack(alignment: .leading, spacing: 6) {
                Text(user.username.uppercased()).font(HTFont.condensed(48)).foregroundStyle(Color.dBlack)
                if let date = formatDate(user.createdAt) {
                    Text(L("profile_member_since", date)).font(.callout).foregroundStyle(.secondary)
                }
                HStack(spacing: 14) {
                    Button(String.localizedStringWithFormat(L("profile_following_count"), user.followingCount)) { app.open(.users(.following, of: user.id)) }
                    Button(String.localizedStringWithFormat(L("profile_followers_count"), user.followersCount)) { app.open(.users(.followers, of: user.id)) }
                }
                .buttonStyle(.link)
            }
            Spacer()
            if model.isSelf {
                Button(L("settings_title"), systemImage: "slider.horizontal.3") { app.open(.settings) }
                    .buttonStyle(.glass)
                    .controlSize(.large)
            } else if app.user != nil {
                if user.isBlocked != true {
                    FollowButton(following: user.isFollowing == true) { model.toggleFollow() }
                        .controlSize(.large)
                        .disabled(model.following)
                }
                Menu {
                    UserMenuItems(user: user, app: app, onChanged: model.setUser)
                } label: {
                    Image(systemName: "ellipsis").accessibilityLabel(L("media_more_options"))
                }
                .menuIndicator(.hidden)
                .filterMenus()
                .controlSize(.large)
            }
        }
    }

    private func title(_ model: UserModel, _ tab: UserTab) -> String {
        if let count = model.counts[tab] { return "\(tab.title) \(count)" }
        return tab.title
    }
}

private struct LibraryTools: View {
    let model: UserModel
    @State private var text = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 14) {
                TextField(L("filter_search"), text: $text)
                    .textFieldStyle(.roundedBorder)
                    .frame(maxWidth: 320)
                if model.page > 0 {
                    Text(String.localizedStringWithFormat(L("library_count"), model.options.count)).font(.callout).foregroundStyle(.secondary)
                }
            }
            ScrollView(.horizontal) {
                HStack(spacing: 10) { LibraryMenus(model: model) }
                    .filterMenus()
                    .padding(.vertical, 4)
            }
            .scrollIndicators(.never)
            .scrollClipDisabled()
        }
        .onChange(of: text) { _, text in model.setSearch(text) }
        .onChange(of: model.tab) { text = "" }
    }
}

struct PersonView: View {
    let id: String
    @Environment(AppModel.self) private var app
    @State private var model: PeopleModel?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if let model {
                    content(model)
                }
            }
            .padding(PAGE_PADDING)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(AppBackground())
        .navigationTitle(model?.person?.name ?? "")
        .toolbar {
            if let model, model.counts != nil, model.roles.count > 1 {
                ToolbarItem(placement: .principal) {
                    Picker(L("mac_people"), selection: Binding(get: { model.role ?? "" }, set: { model.setRole($0) })) {
                        ForEach(model.roles, id: \.self) { role in
                            Text(model.counts?[role].map { "\(roleName(role)) \($0)" } ?? roleName(role)).tag(role)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .fixedSize()
                }
            }
        }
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
            ContentUnavailableView(L("error_not_found_person"), systemImage: "person.crop.circle.badge.questionmark")
                .frame(maxWidth: .infinity)
                .padding(.top, 100)
        } else if model.error {
            ErrorView { model.load() }.frame(maxWidth: .infinity)
        } else if let person = model.person {
            PersonInfo(person: person)
            if model.counts != nil && model.roles.isEmpty {
                ContentUnavailableView(L("people_no_medias"), systemImage: "film.stack").frame(maxWidth: .infinity)
            } else {
                MediaGrid(medias: model.medias, hasMore: model.hasMore, loadMore: model.loadMore)
            }
        } else {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 100)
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

        HStack(alignment: .top, spacing: 28) {
            RemoteImage(path: person.picture)
                .frame(width: 180, height: 240)
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                .shadow(color: .black.opacity(0.15), radius: 12, y: 6)
            VStack(alignment: .leading, spacing: 10) {
                Text(person.name.uppercased()).font(HTFont.condensed(52)).foregroundStyle(Color.dBlack)
                    .accessibilityAddTraits(.isHeader)
                HStack(spacing: 14) {
                    if let department = departmentName(person.department) {
                        Text(department).font(.title3.weight(.medium)).foregroundStyle(.secondary)
                    }
                    if person.mediasCount > 0 {
                        let full = app.user != nil && person.watchedCount == person.mediasCount
                        Label("\(person.watchedCount)/\(person.mediasCount)", systemImage: "eye.fill")
                            .font(.callout.weight(.semibold))
                            .foregroundStyle(full ? Color.htBlack : Color.dBlack)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .glassEffect(full ? .regular.tint(accent) : .regular, in: Capsule())
                    }
                }
                Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 12, verticalSpacing: 4) {
                    ForEach([(L("people_born"), born), (L("people_died"), died)].filter { !$0.1.isEmpty }, id: \.0) { name, value in
                        GridRow {
                            Text(name).font(.callout.weight(.semibold)).foregroundStyle(.secondary)
                            Text(value).font(.callout).foregroundStyle(Color.dBlack)
                        }
                    }
                }
                if !person.biography.isEmpty {
                    Text(person.biography)
                        .font(.body)
                        .lineSpacing(3)
                        .foregroundStyle(Color.dBlackLight)
                        .lineLimit(expanded ? nil : 5)
                        .textSelection(.enabled)
                        .padding(.top, 6)
                    Button(expanded ? L("search_clear") : L("biography_more")) {
                        withAnimation { expanded.toggle() }
                    }
                    .buttonStyle(.link)
                    .opacity(expanded ? 0 : 1)
                    .disabled(expanded)
                }
            }
            .frame(maxWidth: 820, alignment: .leading)
        }
    }
}
