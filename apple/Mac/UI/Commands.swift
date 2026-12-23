import SwiftUI
import AppKit

/// The menus of the menu bar: every page of the sidebar has its shortcut, like the Mac apps of Apple
struct AppCommands: Commands {
    let app: AppModel
    let navigation: Navigation

    var body: some Commands {
        SidebarCommands()
        ToolbarCommands()

        CommandGroup(after: .newItem) {
            Button(L("nav_add_account")) { navigation.showLogin = true }
                .keyboardShortcut("l", modifiers: [.command, .shift])
        }

        CommandGroup(after: .textEditing) {
            Button(L("mac_find")) {
                // The search field is in the toolbar of the search pages and of the lists
                switch navigation.sidebar {
                case .search, .list: app.home()
                default: navigation.select(.search(MOVIES), app: app)
                }
                navigation.focusSearch = true
            }
            .keyboardShortcut("f")
            .disabled(navigation.playing != nil)
        }

        CommandGroup(before: .toolbar) {
            Button(L("mac_reload")) { app.notifyChanged() }
                .keyboardShortcut("r")
            Divider()
        }

        CommandMenu(L("mac_menu_go")) {
            Button(L("back")) { app.back() }
                .keyboardShortcut("[")
                .disabled(app.path.isEmpty || navigation.playing != nil)
            Divider()
            let items = SidebarItem.browse + SidebarItem.library
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                Button(item.title) { navigation.select(item, app: app) }
                    .keyboardShortcut(index < 9 ? KeyEquivalent(Character(String(index + 1))) : "0")
                    .disabled(item.needsAccount && app.user == nil || navigation.playing != nil)
                if index == SidebarItem.browse.count - 1 { Divider() }
            }
        }

        CommandMenu(L("mac_account")) {
            ForEach(app.accounts) { user in
                Toggle(user.username, isOn: Binding(get: { app.user?.id == user.id }, set: { if $0 { app.switchTo(user.id) } }))
            }
            Toggle(L("nav_guest"), isOn: Binding(get: { app.user == nil }, set: { if $0 { app.switchToGuest() } }))
            Divider()
            if let user = app.user {
                Button(L("nav_my_profile")) { app.open(.user(id: user.id)) }
            }
            Button(L("nav_add_account")) { navigation.showLogin = true }
                .disabled(app.accounts.count >= MAX_ACCOUNTS)
            if app.user != nil {
                Divider()
                Button(L("nav_logout")) { app.logout() }
            }
        }
    }
}
