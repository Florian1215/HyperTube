import Foundation
import Observation

/// Sign in with a phone: the TV shows a QR code, the phone (signed in on the website) approves it, then the TV gets its
/// tokens. The code stays valid while this page polls it, a new one is only created when the backend forgot it (TV asleep...)
@MainActor
@Observable
final class LoginModel {
    /// Page opened on the phone by the QR code
    var url: String?
    /// Displayed with the QR code, to compare it with the one of the phone
    var code: String?
    var success = false

    func run(_ app: AppModel) async {
        while !Task.isCancelled {
            guard let session = try? await app.repository.startTvLogin() else {
                try? await Task.sleep(for: .seconds(3))
                continue
            }
            url = session.url
            code = session.code
            if await waitForApproval(app, code: session.code) {
                return
            }
        }
    }

    /// Sign in with a username and a password, like the sign in modal of the website. The error to show, nil when signed in
    func signIn(_ app: AppModel, username: String, password: String) async -> String? {
        do {
            let token = try await app.repository.login(username: username, password: password)
            try await app.login(access: token.access, refresh: token.refresh)
            success = true
            return nil
        } catch {
            return app.errorText(error)
        }
    }

    /// Polls the status until the phone approves the code, false when the backend does not know the code anymore.
    /// Network errors are retried silently, the QR code stays on screen
    private func waitForApproval(_ app: AppModel, code: String) async -> Bool {
        while !Task.isCancelled {
            let status = try? await app.repository.tvLoginStatus(code)
            if status?.status == "approved", let access = status?.access {
                guard (try? await app.login(access: access, refresh: status?.refresh)) != nil else { return false }
                success = true
                return true
            }
            if status?.status == "expired" {
                return false
            }
            try? await Task.sleep(for: .seconds(3))
        }
        return true
    }
}
