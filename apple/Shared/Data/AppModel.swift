import Foundation
import Observation

let ACCENTS = ["yellow", "pink", "green", "purple", "blue", "red"]

let MAX_ACCOUNTS = 5

enum Route: Hashable {
    case search(type: String?, query: String?)
    case media(type: String, id: String, play: Bool = false, season: Int? = nil, episode: Int? = nil)
    case person(id: String)
    case user(id: Int)
    case users(UserList, of: Int)
    case comments(type: String, id: String)
    case credits(type: String, id: String)
#if os(macOS)
    case settings
#endif
    case login
}

enum AppDialog {
    case profiles
    case feature(Media, MediaDetails?)
    case watchedBy([WatchedBy])
    case log(MenuTarget)
    case sources(MediaModel)
    case update(SiteUpdate)
}

struct Notice: Equatable, Identifiable {
    let id = UUID()
    let text: String
    let error: Bool
}

@MainActor
@Observable
final class AppModel {
    let tokens: TokenStore
    let api: APIClient
    let repository: Repository

    private(set) var user: User?
    private(set) var accounts: [User]
    let defaultAccent = ACCENTS.randomElement()!

    private(set) var changes = 0

    var dark: Bool? {
        didSet { UserDefaults.standard.set(dark, forKey: "dark") }
    }
    private(set) var hiddenUpdate: String? = UserDefaults.standard.string(forKey: "hiddenUpdate")
    var path: [Route] = []
    private(set) var notice: Notice?
    var dialog: AppDialog?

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

    func setPreference(_ key: String, _ value: Any) {
        guard let user else { return }
        attempt {
            try await self.repository.updateUser(user.id, key, value)
            await self.refreshUser()
            self.notifyChanged()
        }
    }

    func closeOtherSessions() {
        guard let id = user?.id else { return }
        attempt {
            self.tokens.replaceTokens(id, try await self.repository.closeSessions())
            self.notify(L("settings_sessions_closed"), error: false)
        }
    }

    func hideUpdate(_ update: SiteUpdate) {
        hiddenUpdate = update.version
        UserDefaults.standard.set(update.version, forKey: "hiddenUpdate")
    }

    func attempt(_ message: String? = nil, _ action: @escaping () async throws -> Void) {
        Task {
            do {
                try await action()
            } catch {
                let text = errorText(error)
                notify(message.map { L($0, text) } ?? text)
            }
        }
    }

    func switchTo(_ id: Int) {
        guard id != user?.id else { return }
        tokens.select(id)
        publish()
        notifyChanged()
        Task { await refreshUser() }
    }

    func switchToGuest() {
        guard user != nil else { return }
        tokens.selectGuest()
        publish()
        notifyChanged()
    }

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
        }
    }

    private func publish() {
        user = tokens.current?.user
        accounts = tokens.accounts.map(\.user)
    }

    func open(_ route: Route) {
        path.append(route)
    }

    func home() {
        path.removeAll()
    }

    func openTopLevel(_ route: Route) {
        path = [route]
    }

    func back() {
        if !path.isEmpty {
            path.removeLast()
        }
    }

    func cast(_ cast: TvCast) {
        willCast()
        let episode = cast.season != nil && cast.episode != nil
        path = [.media(type: cast.type, id: cast.id, play: true, season: episode ? cast.season : nil, episode: episode ? cast.episode : nil)]
    }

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

    private static let deviceId: String = {
        if let id = UserDefaults.standard.string(forKey: "device") { return id }
        let id = UUID().uuidString.lowercased()
        UserDefaults.standard.set(id, forKey: "device")
        return id
    }()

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
