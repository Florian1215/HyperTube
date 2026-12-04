import Foundation

/// An answer of the API that is not a success
struct HTTPError: Error {
    let status: Int
    let body: Data

    var isNotFound: Bool { status == 404 }

    /// Message of the API ({"detail": ...}, {"message": ...} or {"field": ["..."]}), nil when unknown
    var message: String? {
        guard let content = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else { return nil }
        for key in ["detail", "message"] {
            if let text = content[key] as? String { return text }
        }
        for value in content.values {
            if let list = value as? [Any], let first = list.first as? String { return first }
        }
        return nil
    }
}

extension Error {
    var isNotFound: Bool { (self as? HTTPError)?.isNotFound == true }
    var isCancellation: Bool { self is CancellationError || (self as? URLError)?.code == .cancelled }
}

/// JSON requests to the API with the tokens of the current account. A 401 refreshes the access token once and sends the
/// request again, like apiClient on the website; a refused refresh token signs the account out
final class APIClient: @unchecked Sendable {
    let tokens: TokenStore
    var onSessionExpired: (@Sendable () -> Void)?
    private let session: URLSession
    private let refresher = Refresher()

    let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }()

    init(tokens: TokenStore) {
        self.tokens = tokens
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 30
        // The pictures of the lists come back often
        configuration.urlCache = URLCache(memoryCapacity: 64 << 20, diskCapacity: 512 << 20)
        session = URLSession(configuration: configuration)
    }

    /* ------------------------------------------------ REQUESTS ------------------------------------------------ */
    func get<T: Decodable>(_ path: String, query: [String: Any?] = [:]) async throws -> T {
        try decode(try await send("GET", path, query: query))
    }

    func send<T: Decodable>(_ method: String, _ path: String, query: [String: Any?] = [:], body: [String: Any]? = nil) async throws -> T {
        try decode(try await send(method, path, query: query, body: body))
    }

    /// The body of the answer, empty for a 204
    @discardableResult
    func send(_ method: String, _ path: String, query: [String: Any?] = [:], body: [String: Any]? = nil) async throws -> Data {
        var request = URLRequest(url: url(path, query: query))
        request.httpMethod = method
        request.setValue(currentLanguage(), forHTTPHeaderField: "Accept-Language")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let sent = tokens.access
        if let sent {
            request.setValue("Bearer \(sent)", forHTTPHeaderField: "Authorization")
        }
        var (data, response) = try await session.data(for: request)
        var status = (response as? HTTPURLResponse)?.statusCode ?? 0

        if status == 401, let sent {
            switch await refresher.refresh(sent: sent, client: self) {
            case .token(let access):
                request.setValue("Bearer \(access)", forHTTPHeaderField: "Authorization")
            case .signedOut:
                request.setValue(nil, forHTTPHeaderField: "Authorization")
            case .failed:
                throw HTTPError(status: status, body: data)
            }
            (data, response) = try await session.data(for: request)
            status = (response as? HTTPURLResponse)?.statusCode ?? 0
        }
        guard (200..<300).contains(status) else { throw HTTPError(status: status, body: data) }
        return data
    }

    /// Whether a file of the stream answers (the HLS playlist is only there once the transcoding started)
    func isAvailable(_ url: URL) async -> Bool {
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (_, response) = try? await session.data(for: request) else { return false }
        return ((response as? HTTPURLResponse)?.statusCode ?? 0) / 100 == 2
    }

    /// A file of the stream (tracks.json, subtitles), not cached: they grow while transcoding
    func file(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw HTTPError(status: status, body: data) }
        return data
    }

    func decode<T: Decodable>(_ data: Data) throws -> T {
        try decoder.decode(T.self, from: data)
    }

    private func url(_ path: String, query: [String: Any?]) -> URL {
        var components = URLComponents(string: ServerConfig.apiURL + path)!
        let items = query.compactMap { key, value in value.map { URLQueryItem(name: key, value: "\($0)") } }
        if !items.isEmpty {
            components.queryItems = items.sorted { $0.name < $1.name }
        }
        return components.url!
    }

    /* ------------------------------------------------ REFRESH ------------------------------------------------- */
    fileprivate enum RefreshResult {
        case token(String)
        case signedOut
        case failed
    }

    /// One refresh at a time: the requests that failed together wait for the same new token
    fileprivate actor Refresher {
        func refresh(sent: String, client: APIClient) async -> RefreshResult {
            let tokens = client.tokens
            if let current = tokens.access, current != sent {
                return .token(current)
            }
            guard let refresh = tokens.refresh else {
                tokens.clear()
                client.onSessionExpired?()
                return .signedOut
            }
            var request = URLRequest(url: URL(string: ServerConfig.apiURL + "auth/refresh/")!)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try? JSONSerialization.data(withJSONObject: ["refresh": refresh])

            // A network error keeps the session, only a refused refresh token signs out
            guard let (data, response) = try? await client.session.data(for: request) else { return .failed }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if (200..<300).contains(status), let token = try? client.decoder.decode(Token.self, from: data) {
                tokens.save(access: token.access, refresh: token.refresh)
                return .token(token.access)
            }
            if status >= 500 {
                return .failed
            }
            tokens.clear()
            client.onSessionExpired?()
            return .signedOut
        }
    }
}
