import Foundation
import Observation

@MainActor
@Observable
final class LoginModel {
    var url: String?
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
