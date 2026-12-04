import SwiftUI

/// HyperTube for the Mac: one main window like the TV app of Apple (a sidebar, the pages in a stack, the player over the
/// window), the settings window of every Mac app and the menus of the menu bar with their keyboard shortcuts
@main
struct HyperTubeMacApp: App {
    @State private var app = AppModel()
    @State private var navigation = Navigation()

    init() {
        HTFont.register()
        URLCache.shared = URLCache(memoryCapacity: 64 << 20, diskCapacity: 512 << 20)
    }

    var body: some Scene {
        Window(L("app_name"), id: "main") {
            RootView()
                .environment(app)
                .environment(navigation)
                .environment(\.accent, Color.named(app.accentName))
                .tint(Color.named(app.accentName))
                .preferredColorScheme(app.dark.map { $0 ? .dark : .light })
                .frame(minWidth: 900, minHeight: 600)
        }
        .defaultSize(width: 1400, height: 900)
        .windowToolbarStyle(.unified)
        .commands {
            AppCommands(app: app, navigation: navigation)
        }

        Settings {
            SettingsView()
                .environment(app)
                .environment(navigation)
                .tint(Color.named(app.accentName))
                .preferredColorScheme(app.dark.map { $0 ? .dark : .light })
        }
    }
}
