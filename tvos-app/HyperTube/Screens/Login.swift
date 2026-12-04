import SwiftUI
import CoreImage.CIFilterBuiltins

/// Sign in with a phone: the TV shows a QR code, the phone (signed in on the website) approves it, then the TV gets its
/// tokens. The code stays valid while this page polls it, a new one is only created when the backend forgot it (TV asleep...)
@MainActor
@Observable
final class LoginModel {
    /// Page opened on the phone by the QR code
    var url: String?
    var success = false

    func run(_ app: AppModel) async {
        while !Task.isCancelled {
            guard let session = try? await app.repository.startTvLogin() else {
                try? await Task.sleep(for: .seconds(3))
                continue
            }
            url = session.url
            if await waitForApproval(app, code: session.code) {
                return
            }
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

struct LoginView: View {
    @Environment(AppModel.self) private var app
    @State private var model = LoginModel()

    var body: some View {
        VStack(spacing: 0) {
            ColorsBar(height: 14)
            Spacer()
            HStack(spacing: 120) {
                // Steps on the left, the only action is going back
                VStack(alignment: .leading, spacing: 34) {
                    Logo(height: 44, color: .dBlack)
                    Text(L(model.success ? "login_success" : "login_title").uppercased())
                        .font(HTText.hero)
                        .lineLimit(3)
                        .minimumScaleFactor(0.7)
                    VStack(alignment: .leading, spacing: 18) {
                        Text(L("login_step_scan"))
                        Text(L("login_step_signin"))
                        Text(L("login_step_confirm"))
                    }
                    .font(HTText.body)
                    GlassButton(title: L("back"), icon: "arrow.left") { app.back() }
                        .padding(.top, 20)
                }
                .foregroundStyle(Color.dBlack)
                .frame(maxWidth: .infinity, alignment: .leading)

                // The QR code on white whatever the mode, in a frame of glass
                ZStack {
                    RoundedRectangle(cornerRadius: 36, style: .continuous).fill(.white)
                    if let url = model.url, let image = qrCode(url) {
                        Image(uiImage: image)
                            .interpolation(.none)
                            .resizable()
                            .scaledToFit()
                            .padding(36)
                            .transition(.opacity)
                    } else {
                        ProgressView().tint(.htBlack)
                    }
                    if model.success {
                        RoundedRectangle(cornerRadius: 36, style: .continuous).fill(.white.opacity(0.85))
                        Image(systemName: "checkmark.circle.fill").font(.system(size: 160)).foregroundStyle(Color.htGreen)
                    }
                }
                .frame(width: 620, height: 620)
                .padding(24)
                .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 56, style: .continuous))
            }
            Spacer()
            ColorsBar(height: 14)
        }
        .animation(.spring, value: model.success)
        .background(AppBackground())
        .task { await model.run(app) }
        .task(id: model.success) {
            guard model.success else { return }
            try? await Task.sleep(for: .milliseconds(900))
            app.back()
        }
    }

    private func qrCode(_ content: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(content.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 12, y: 12)),
              let image = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: image)
    }
}
