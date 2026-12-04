import Foundation
import Security

/// The user is kept with the tokens so the profiles menu shows the other accounts without a request
struct Account: Codable, Hashable {
    var user: User
    var access: String
    var refresh: String?
}

/// Every signed in account, the requests use the tokens of the current one. The tokens are in the keychain, the choice
/// of the account in the defaults. Used from the requests of any thread, so every access is locked
final class TokenStore: @unchecked Sendable {
    private let lock = NSLock()
    private let defaults = UserDefaults.standard
    private let keychain = Keychain(service: "com.hypertube.tv.accounts")

    /// Tokens of an account being added, used until its user is known
    private var pending: Token?
    private var _accounts: [Account]
    /// nil with saved accounts: the guest, who watches without an account
    private var currentId: Int?

    init() {
        let accounts = keychain.read().flatMap { try? JSONDecoder().decode([Account].self, from: $0) } ?? []
        _accounts = accounts
        if defaults.bool(forKey: Self.guestKey) {
            currentId = nil
        } else {
            let saved = defaults.object(forKey: Self.currentKey) as? Int
            currentId = accounts.contains { $0.user.id == saved } ? saved : accounts.first?.user.id
        }
    }

    var accounts: [Account] { locked { _accounts } }
    var current: Account? { locked { currentAccount } }
    var access: String? { locked { pending?.access ?? currentAccount?.access } }
    var refresh: String? { locked { pending.map { $0.refresh } ?? currentAccount?.refresh } }

    func save(access: String, refresh: String?) {
        locked {
            if let token = pending {
                pending = Token(access: access, refresh: refresh ?? token.refresh)
                return
            }
            guard var account = currentAccount else { return }
            account.access = access
            account.refresh = refresh ?? account.refresh
            replace(account)
        }
    }

    func begin(_ token: Token) { locked { pending = token } }

    func cancel() { locked { pending = nil } }

    /// Stores the pending tokens as the account of the user and switches to it, signing in again replaces the old tokens
    func add(_ user: User) {
        locked {
            guard let token = pending else { return }
            pending = nil
            _accounts = _accounts.filter { $0.user.id != user.id } + [Account(user: user, access: token.access, refresh: token.refresh)]
            currentId = user.id
            persist()
        }
    }

    func update(_ user: User) {
        locked {
            guard var account = currentAccount, account.user.id == user.id else { return }
            account.user = user
            replace(account)
        }
    }

    func select(_ id: Int) {
        locked {
            guard pending == nil, _accounts.contains(where: { $0.user.id == id }) else { return }
            currentId = id
            persist()
        }
    }

    /// The accounts stay signed in, the requests are sent without tokens
    func selectGuest() {
        locked {
            guard pending == nil else { return }
            currentId = nil
            persist()
        }
    }

    /// Removes an account, the next one becomes the current account
    func remove(_ id: Int) {
        locked { removeAccount(id) }
    }

    /// Forgets the tokens in use: the account being added or the current one
    func clear() {
        locked {
            if pending != nil {
                pending = nil
            } else if let id = currentId {
                removeAccount(id)
            }
        }
    }

    /* ------------------------------------------------ PRIVATE ------------------------------------------------- */
    private var currentAccount: Account? { _accounts.first { $0.user.id == currentId } }

    private func removeAccount(_ id: Int) {
        _accounts.removeAll { $0.user.id == id }
        if currentId == id {
            currentId = _accounts.first?.user.id
        }
        persist()
    }

    private func replace(_ account: Account) {
        _accounts = _accounts.map { $0.user.id == account.user.id ? account : $0 }
        persist()
    }

    private func persist() {
        if let data = try? JSONEncoder().encode(_accounts) {
            keychain.write(data)
        }
        defaults.set(currentId, forKey: Self.currentKey)
        defaults.set(currentId == nil && !_accounts.isEmpty, forKey: Self.guestKey)
    }

    private func locked<T>(_ block: () -> T) -> T {
        lock.lock()
        defer { lock.unlock() }
        return block()
    }

    private static let currentKey = "currentAccount"
    private static let guestKey = "guest"
}

/// One generic password item holding the data
private struct Keychain {
    let service: String

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "accounts"]
    }

    func read() -> Data? {
        var query = query
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }
        return result as? Data
    }

    func write(_ data: Data) {
        let attributes: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock]
        if SecItemUpdate(query as CFDictionary, attributes as CFDictionary) == errSecItemNotFound {
            SecItemAdd(query.merging(attributes) { $1 } as CFDictionary, nil)
        }
    }
}
