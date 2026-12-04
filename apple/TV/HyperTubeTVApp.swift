import SwiftUI

@main
struct HyperTubeTVApp: App {
    @State private var app = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    init() {
        HTFont.register()
        URLCache.shared = URLCache(memoryCapacity: 64 << 20, diskCapacity: 512 << 20)
    }

    private func setUp() {
        app.willCast = { PlayerController.dismissCurrent() }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                // The accent is the color of the signed in user and the mode the system one until chosen, like on the website
                .environment(\.accent, Color.named(app.accentName))
                .tint(Color.named(app.accentName))
                .preferredColorScheme(app.dark.map { $0 ? .dark : .light })
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            setUp()
            app.setForeground(phase == .active)
        }
    }
}
