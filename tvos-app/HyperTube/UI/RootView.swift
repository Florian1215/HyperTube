import SwiftUI

/// Navigation of the app: the home is the root, the other pages are pushed over it and the Menu button of the remote
/// goes back. The dialogs and the notifications are shown over every page
struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app

        NavigationStack(path: $app.path) {
            HomeView()
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case let .search(type, query):
                        SearchView(type: type, query: query)
                    case let .media(type, id, play, season, episode):
                        MediaView(type: type, id: id, play: play, playEpisode: season.flatMap { s in episode.map { (s, $0) } })
                    case let .person(id):
                        PeopleView(id: id)
                    case let .user(id):
                        UserView(id: id)
                    case .login:
                        LoginView()
                    }
                }
        }
        .dialog(app.dialog) { dialog in
            switch dialog {
            case .profiles:
                ProfilesDialog { app.dialog = nil }
            case let .feature(media, details):
                FeatureDialog(media: media, details: details) { app.dialog = nil }
            case let .watchedBy(viewers):
                WatchedByDialog(viewers: viewers) { app.dialog = nil }
            }
        }
        .overlay(alignment: .bottomTrailing) {
            if let notice = app.notice {
                NoticeView(notice: notice)
                    .padding(.trailing, 20)
                    .padding(.bottom, 10)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .id(notice.id)
            }
        }
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: app.notice)
    }
}

/* ------------------------------------------------------- TOP BAR --------------------------------------------------- */
enum TopBarItem {
    case search, movies, series, none
}

/// Navbar of the website made of glass (the liquid-glass navbar): logo, search, movies, series and the profile.
/// Part of each page so it scrolls away with the content
struct TopBar: View {
    var selected: TopBarItem = .none
    @Environment(AppModel.self) private var app
    @Environment(\.accent) private var accent

    var body: some View {
        HStack(spacing: 12) {
            Button { app.home() } label: {
                Logo(height: 30)
            }
            .buttonStyle(PillStyle())
            Spacer()
            NavItem(title: L("nav_search"), icon: "magnifyingglass", selected: selected == .search) { app.openTopLevel(.search(type: nil, query: nil)) }
            NavItem(title: L("nav_movies"), selected: selected == .movies) { app.openTopLevel(.search(type: MOVIES, query: nil)) }
            NavItem(title: L("nav_series"), selected: selected == .series) { app.openTopLevel(.search(type: SERIES, query: nil)) }
            Spacer()
            AccountButton()
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
        .glassEffect(.regular, in: Capsule())
        .focusSection()
    }
}

private struct NavItem: View {
    let title: String
    var icon: String? = nil
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if let icon {
                    Image(systemName: icon).font(.system(size: 28, weight: .semibold))
                }
                Text(title.uppercased()).font(selected ? HTFont.regular(34) : HTFont.hairline(36))
            }
        }
        .buttonStyle(PillStyle(selected: selected))
    }
}

/// Account icon to sign in, the profile picture opening the profiles menu once an account is signed in (the guest included)
private struct AccountButton: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        Button {
            if app.user == nil && app.accounts.isEmpty {
                app.open(.login)
            } else {
                app.dialog = .profiles
            }
        } label: {
            Group {
                if let user = app.user {
                    ProfilePicture(user: user, size: 64)
                } else if !app.accounts.isEmpty {
                    GuestPicture(size: 64)
                } else {
                    Image(systemName: "person.crop.circle").font(.system(size: 56))
                }
            }
            .padding(-14)
        }
        .buttonStyle(PillStyle())
        .accessibilityLabel(L("nav_profiles"))
    }
}

/* -------------------------------------------------------- PROFILES ------------------------------------------------- */
/// Dropdown of the website navbar as a dialog of glass: the signed in accounts (OK on the current one opens its profile,
/// on another switches to it), the guest who watches without an account and the + to add an account while there is room,
/// then the switch of the mode and the logout (not for the guest)
struct ProfilesDialog: View {
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.colorScheme) private var scheme
    @FocusState private var focused: Int?

    var body: some View {
        let accounts = Array(app.accounts.prefix(MAX_ACCOUNTS))
        let dark = app.dark ?? (scheme == .dark)

        GlassDialog(title: L("nav_profiles"), maxWidth: 1400, onDismiss: onDismiss) {
            HStack(alignment: .top, spacing: 40) {
                ForEach(accounts) { user in
                    ProfileCell(name: user.username, current: user.id == app.user?.id) {
                        ProfilePicture(user: user, size: 150)
                    } action: {
                        onDismiss()
                        if user.id == app.user?.id {
                            app.open(.user(id: user.id))
                        } else {
                            app.switchTo(user.id)
                        }
                    }
                    .focused($focused, equals: user.id)
                }
                ProfileCell(name: L("nav_guest"), current: app.user == nil) {
                    GuestPicture(size: 150)
                } action: {
                    onDismiss()
                    app.switchToGuest()
                }
                .focused($focused, equals: -1)
                if accounts.count < MAX_ACCOUNTS {
                    ProfileCell(name: L("nav_add_account"), current: false) {
                        Image(systemName: "plus")
                            .font(.system(size: 56, weight: .medium))
                            .frame(width: 150, height: 150)
                            .glassEffect(.regular, in: Circle())
                    } action: {
                        onDismiss()
                        app.open(.login)
                    }
                }
            }
            .focusSection()
            HStack(spacing: 24) {
                // The mode shown is the one it switches to
                GlassButton(title: L(dark ? "nav_light_mode" : "nav_dark_mode"), icon: dark ? "sun.max.fill" : "moon.fill") {
                    app.dark = !dark
                }
                if app.user != nil {
                    GlassButton(title: L("nav_logout"), icon: "rectangle.portrait.and.arrow.right") {
                        onDismiss()
                        app.logout()
                    }
                }
            }
            .focusSection()
        }
        .defaultFocus($focused, app.user?.id ?? -1)
    }
}

/// Picture of a signed in account, of the guest or the + to add an account, with its name under it.
/// The current account has a ring of glass, the focus lifts the picture and rings it with the accent
private struct ProfileCell<Picture: View>: View {
    let name: String
    let current: Bool
    @ViewBuilder let picture: () -> Picture
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ProfileCellLabel(name: name, current: current, picture: picture)
        }
        .buttonStyle(.plain)
    }
}

private struct ProfileCellLabel<Picture: View>: View {
    let name: String
    let current: Bool
    let picture: () -> Picture
    @Environment(\.isFocused) private var focused
    @Environment(\.accent) private var accent

    var body: some View {
        VStack(spacing: 20) {
            picture()
                .padding(8)
                .overlay {
                    Circle().strokeBorder(focused ? accent : current ? Color.dBlack.opacity(0.6) : .clear, lineWidth: 5)
                }
                .scaleEffect(focused ? 1.12 : 1)
                .shadow(color: .black.opacity(focused ? 0.35 : 0), radius: 24, y: 14)
            Text(name)
                .font(focused ? HTText.bold : HTText.body)
                .foregroundStyle(Color.dBlack)
                .lineLimit(1)
                .frame(width: 190)
        }
        .animation(.spring(response: 0.3, dampingFraction: 0.75), value: focused)
    }
}

/* ------------------------------------------------------- WATCHED BY ------------------------------------------------ */
struct WatchedByDialog: View {
    let viewers: [WatchedBy]
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        GlassDialog(title: L("media_watched_by"), maxWidth: 1000, onDismiss: onDismiss) {
            ScrollView {
                LazyVStack(spacing: 20) {
                    ForEach(viewers) { viewer in
                        Button {
                            onDismiss()
                            app.open(.user(id: viewer.id))
                        } label: {
                            HStack(spacing: 28) {
                                ProfilePicture(user: viewer.user, size: 72)
                                Text(viewer.username).font(HTText.bold).foregroundStyle(Color.dBlack)
                                Spacer()
                                if viewer.watchCount > 1 {
                                    Text("×\(viewer.watchCount)").font(HTText.bold).foregroundStyle(Color.htGray)
                                }
                            }
                            .padding(.horizontal, 28)
                            .padding(.vertical, 16)
                        }
                        .buttonStyle(GlassRowStyle())
                    }
                }
                .padding(20)
            }
            .frame(maxHeight: 640)
            .scrollClipDisabled()
        }
    }
}
