import SwiftUI
import CoreImage.CIFilterBuiltins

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
                        if let code = model.code {
                            Text(code).font(.system(size: 48, weight: .bold, design: .monospaced))
                        }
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
