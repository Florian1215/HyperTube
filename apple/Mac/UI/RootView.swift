import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigation.self) private var navigation
    @State private var columns = NavigationSplitViewVisibility.all

    var body: some View {
        @Bindable var app = app
        @Bindable var navigation = navigation

        NavigationSplitView(columnVisibility: $columns) {
            Sidebar()
                .navigationSplitViewColumnWidth(min: 200, ideal: 230, max: 300)
        } detail: {
            NavigationStack(path: $app.path) {
                page(navigation.sidebar ?? .home)
                    .navigationDestination(for: Route.self) { route in
                        destination(route).id(route)
                    }
            }
            .id(navigation.sidebar)
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                AccountMenu()
            }
        }
        .overlay {
            if let playing = navigation.playing {
                PlayerScreen(playing: playing)
                    .id(playing.id)
                    .transition(.opacity)
            }
        }
        .overlay(alignment: .bottom) {
            NoticeView()
        }
        .toolbarVisibility(navigation.playing == nil ? .automatic : .hidden, for: .windowToolbar)
        .animation(.easeInOut(duration: 0.25), value: navigation.playing?.id)
        .sheet(isPresented: $navigation.showLogin) {
            LoginSheet()
        }
        .sheet(isPresented: Binding(get: { app.dialog != nil }, set: { if !$0 { app.dialog = nil } })) {
            dialog
        }
        .onChange(of: app.user?.id) {
            if app.user == nil, navigation.sidebar?.needsAccount == true {
                navigation.select(.home, app: app)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didEnterFullScreenNotification)) { _ in navigation.fullScreen = true }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didExitFullScreenNotification)) { _ in navigation.fullScreen = false }
    }

    @ViewBuilder
    private func page(_ item: SidebarItem) -> some View {
        switch item {
        case .home:
            HomeView()
        case let .search(type):
            SearchView(type: type, special: nil)
        case let .list(query):
            SearchView(type: MOVIES, special: query)
        case .watchlist:
            if let user = app.user { UserView(id: String(user.id), tab: .watchlist, own: true) }
        case .history:
            if let user = app.user { UserView(id: String(user.id), tab: .movies, own: true) }
        }
    }

    @ViewBuilder
    private func destination(_ route: Route) -> some View {
        switch route {
        case let .search(type, query):
            SearchView(type: type ?? MOVIES, special: query)
        case let .media(type, id, play, season, episode):
            MediaView(type: type, id: id, play: play, playEpisode: season.flatMap { s in episode.map { (s, $0) } })
        case let .person(id):
            PersonView(id: id)
        case let .user(id):
            UserView(id: String(id), tab: .movies, own: false)
        case let .users(list, userId):
            UsersView(list: list, userId: userId)
        case let .comments(type, id):
            CommentsView(type: type, id: id)
        case let .credits(type, id):
            CreditsView(type: type, id: id)
        case .settings:
            ProfileSettings().navigationTitle(L("settings_title"))
        case .login:
            HomeView()
        }
    }

    @ViewBuilder
    private var dialog: some View {
        switch app.dialog {
        case let .feature(media, details):
            FeatureSheet(media: media, details: details) { app.dialog = nil }
        case let .watchedBy(users):
            WatchedBySheet(users: users) { app.dialog = nil }
        case let .log(target):
            LogSheet(target: target) { app.dialog = nil }
        case let .sources(model):
            SourcesSheet(model: model) { app.dialog = nil }
        case let .update(update):
            UpdateSheet(update: update) { app.dialog = nil }
        case .profiles, nil:
            EmptyView()
        }
    }
}

private struct Sidebar: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigation.self) private var navigation

    var body: some View {
        @Bindable var navigation = navigation

        List(selection: Binding(get: { navigation.sidebar }, set: { item in
            if let item { navigation.select(item, app: app) }
        })) {
            Section(L("mac_browse")) {
                ForEach(SidebarItem.browse, id: \.self) { item in
                    Label(item.title, systemImage: item.icon).tag(item)
                }
            }
            Section(L("mac_library")) {
                if app.user != nil {
                    ForEach(SidebarItem.library, id: \.self) { item in
                        Label(item.title, systemImage: item.icon).tag(item)
                    }
                } else {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(L("mac_signin_required")).font(.callout).foregroundStyle(.secondary)
                        Button(L("nav_signin")) { navigation.showLogin = true }
                            .buttonStyle(.glassProminent)
                            .controlSize(.small)
                    }
                    .padding(.vertical, 6)
                    .selectionDisabled()
                }
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .top) {
            Logo(height: 13)
                .foregroundStyle(.primary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.bottom, 6)
                .accessibilityAddTraits(.isHeader)
        }
        .safeAreaInset(edge: .bottom) {
            ColorsBar(height: 4)
                .padding(.horizontal, 20)
                .padding(.bottom, 14)
        }
    }
}

private struct AccountMenu: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigation.self) private var navigation

    var body: some View {
        Menu {
            Section(L("nav_profiles")) {
                ForEach(app.accounts) { user in
                    Button {
                        app.switchTo(user.id)
                    } label: {
                        if user.id == app.user?.id {
                            Label(user.username, systemImage: "checkmark")
                        } else {
                            Text(user.username)
                        }
                    }
                }
                Button {
                    app.switchToGuest()
                } label: {
                    if app.user == nil {
                        Label(L("nav_guest"), systemImage: "checkmark")
                    } else {
                        Text(L("nav_guest"))
                    }
                }
                if app.accounts.count < MAX_ACCOUNTS {
                    Button(L("nav_add_account"), systemImage: "plus") { navigation.showLogin = true }
                }
            }
            if let user = app.user {
                Section {
                    Button(L("nav_my_profile"), systemImage: "person.crop.circle") { app.open(.user(id: user.id)) }
                    Button(L("settings_title") + "…", systemImage: "slider.horizontal.3") { app.open(.settings) }
                }
            }
            Section {
                Picker(L("mac_appearance"), selection: Binding(get: { app.dark }, set: { app.dark = $0 })) {
                    Text(L("mac_appearance_system")).tag(Bool?.none)
                    Text(L("nav_light_mode")).tag(Bool?.some(false))
                    Text(L("nav_dark_mode")).tag(Bool?.some(true))
                }
                SettingsLink {
                    Text(L("mac_general") + "…")
                }
            }
            if app.user != nil {
                Section {
                    Button(L("nav_logout"), systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) { app.logout() }
                }
            }
        } label: {
            HStack(spacing: 8) {
                if let user = app.user {
                    ProfilePicture(user: user, size: 24)
                    Text(user.username).font(.headline)
                } else {
                    GuestPicture(size: 24)
                    Text(L("nav_guest")).font(.headline)
                }
            }
        }
        .menuIndicator(.hidden)
        .help(L("nav_profiles"))
    }
}
