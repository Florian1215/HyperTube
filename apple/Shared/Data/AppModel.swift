import Foundation
import Observation

let ACCENTS = ["yellow", "pink", "green", "purple", "blue", "red"]

/// Accounts the profiles menu has room for, the guest and the + come after
let MAX_ACCOUNTS = 5

/// Pages of the app, the home is the root of the stack
enum Route: Hashable {
    case search(type: String?, query: String?)
    /// play starts the playback once loaded (media cast from the website), of the given episode for a series
    case media(type: String, id: String, play: Bool = false, season: Int? = nil, episode: Int? = nil)
    case person(id: String)
    case user(id: Int)
    case login
}

/// Dialogs shown over every page
enum AppDialog {
    /// Profiles menu of the top bar: switch account, guest, add an account, mode, log out
    case profiles
    case feature(Media, MediaDetails?)
    case watchedBy([WatchedBy])
}

struct Notice: Equatable, Identifiable {
    let id = UUID()
    let text: String
    let error: Bool
}

/// State shared by the whole app: the accounts, the mode, the navigation and the notifications.
/// The equivalent of AppContainer and SessionManager of the Android TV app
@MainActor
@Observable
final class AppModel {
    let tokens: TokenStore
    let api: APIClient
    let repository: Repository

    /* ------------------------------------------------ SESSION ------------------------------------------------- */
    /// The saved user is shown right away, then refreshed from the API
    private(set) var user: User?
    /// Every signed in account, the current one included
    private(set) var accounts: [User]
    /// Random accent color when nobody is signed in, like the website
    let defaultAccent = ACCENTS.randomElement()!

    /// Increased when something the lists depend on changed (progress, watchlist, account...): the pages reload
    private(set) var changes = 0

    /* ------------------------------------------------- UI ----------------------------------------------------- */
    /// Mode chosen in the profiles menu, nil follows the system like the website
    var dark: Bool? {
        didSet { UserDefaults.standard.set(dark, forKey: "dark") }
    }
    var path: [Route] = []
    private(set) var notice: Notice?
    var dialog: AppDialog?

    /// Called before a cast replaces the pages (the TV closes the player on screen)
    @ObservationIgnored var willCast: () -> Void = {}
    @ObservationIgnored private var noticeTask: Task<Void, Never>?
    @ObservationIgnored private var castTask: Task<Void, Never>?

    init() {
        let tokens = TokenStore()
        let api = APIClient(tokens: tokens)
        self.tokens = tokens
        self.api = api
        repository = Repository(api: api)
        user = tokens.current?.user
        accounts = tokens.accounts.map(\.user)
        dark = UserDefaults.standard.object(forKey: "dark") as? Bool

        api.onSessionExpired = { [weak self] in
            Task { @MainActor in
                self?.publish()
                self?.notifyChanged()
            }
        }
        if tokens.access != nil {
            Task { await refreshUser() }
        }
    }

    var accentName: String { user?.color ?? defaultAccent }

    func notifyChanged() {
        changes += 1
    }

    /// Adds the account and switches to it, the current account stays signed in
    func login(access: String, refresh: String?) async throws {
        tokens.begin(Token(access: access, refresh: refresh))
        let user: User
        do {
            user = try await repository.me()
        } catch {
            tokens.cancel()
            throw error
        }
        tokens.add(user)
        publish()
        notifyChanged()
    }

    func switchTo(_ id: Int) {
        guard id != user?.id else { return }
        tokens.select(id)
        publish()
        notifyChanged()
        Task { await refreshUser() }
    }

    /// Watches without an account while keeping the accounts signed in, like signed out
    func switchToGuest() {
        guard user != nil else { return }
        tokens.selectGuest()
        publish()
        notifyChanged()
    }

    /// Signs out of the current account only, the next one takes its place
    func logout() {
        guard let id = user?.id else { return }
        let refresh = tokens.current?.refresh
        tokens.remove(id)
        publish()
        notifyChanged()
        if let refresh {
            Task { await repository.logout(refresh: refresh) }
        }
    }

    private func refreshUser() async {
        do {
            tokens.update(try await repository.me())
            publish()
        } catch {
            // Offline: the saved user is kept, a refused refresh token already removed the account
        }
    }

    private func publish() {
        user = tokens.current?.user
        accounts = tokens.accounts.map(\.user)
    }

    /* ---------------------------------------------- NAVIGATION ------------------------------------------------ */
    func open(_ route: Route) {
        path.append(route)
    }

    func home() {
        path.removeAll()
    }

    /// The pages of the top bar replace the pages opened since the home
    func openTopLevel(_ route: Route) {
        path = [route]
    }

    func back() {
        if !path.isEmpty {
            path.removeLast()
        }
    }

    /// Media cast from the website: its page starts the playback, of the given episode for a series.
    /// It replaces the pages opened since the home, so back does not come back to a previous player
    func cast(_ cast: TvCast) {
        willCast()
        let episode = cast.season != nil && cast.episode != nil
        path = [.media(type: cast.type, id: cast.id, play: true, season: episode ? cast.season : nil, episode: episode ? cast.episode : nil)]
    }

    /* ---------------------------------------------- CAST -------------------------------------------------------- */
    /// Medias cast from the website signed in with the same account. Polling keeps the TV online for the backend,
    /// so the website shows its "Watch on TV" button while the app is in the foreground with an account
    func setForeground(_ foreground: Bool) {
        castTask?.cancel()
        castTask = nil
        guard foreground else { return }
        castTask = Task { [weak self] in
            let device = Self.deviceId
            while !Task.isCancelled {
                if let self, self.user != nil, let cast = try? await self.repository.tvPoll(device: device).cast {
                    self.cast(cast)
                }
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    /// Identifies this TV for the backend, kept across launches
    private static let deviceId: String = {
        if let id = UserDefaults.standard.string(forKey: "device") { return id }
        let id = UUID().uuidString.lowercased()
        UserDefaults.standard.set(id, forKey: "device")
        return id
    }()

    /* ---------------------------------------------- NOTICES --------------------------------------------------- */
    /// Notifications of the website (errors of the API calls), shown 4 seconds
    func notify(_ text: String, error: Bool = true) {
        notice = Notice(text: text, error: error)
        noticeTask?.cancel()
        noticeTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
            if !Task.isCancelled {
                self?.notice = nil
            }
        }
    }

    /// Message of the API when it gives one, otherwise what went wrong: the network, the server or something else
    func errorText(_ error: Error) -> String {
        if let stream = error as? StreamError {
            return stream.message ?? L("error_unknown")
        }
        if let http = error as? HTTPError {
            return http.message ?? L(http.status >= 500 ? "error_server" : "error_unknown")
        }
        return L(error is URLError ? "error_network" : "error_unknown")
    }
}
