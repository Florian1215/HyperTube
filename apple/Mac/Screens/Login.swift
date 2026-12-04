import SwiftUI

/// The sign in modal of the website as a sheet: username and password (with the passwords of the keychain), the
/// account is added next to the ones already signed in
struct LoginSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var model = LoginModel()
    @State private var username = ""
    @State private var password = ""
    @State private var error: String?
    @State private var loading = false
    @FocusState private var focus: Field?

    private enum Field { case username, password }

    var body: some View {
        VStack(spacing: 22) {
            VStack(spacing: 12) {
                Logo(height: 16).foregroundStyle(Color.dBlack)
                ColorsBar(height: 4).frame(width: 120)
            }
            .padding(.top, 8)
            VStack(spacing: 4) {
                Text(L("mac_signin_title")).font(.title2.bold())
                Text(L("mac_signin_subtitle")).font(.callout).foregroundStyle(.secondary)
            }

            Form {
                TextField(L("mac_username"), text: $username)
                    .textContentType(.username)
                    .focused($focus, equals: .username)
                    .onSubmit { focus = .password }
                SecureField(L("mac_password"), text: $password)
                    .textContentType(.password)
                    .focused($focus, equals: .password)
                    .onSubmit(submit)
            }
            .formStyle(.grouped)
            .scrollDisabled(true)
            .frame(height: 120)
            .disabled(loading)

            if let error {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.callout)
                    .foregroundStyle(Color.htRed)
                    .multilineTextAlignment(.center)
                    .transition(.opacity)
            }

            HStack(spacing: 12) {
                Button(L("cancel"), role: .cancel) { dismiss() }
                    .keyboardShortcut(.cancelAction)
                    .buttonStyle(.glass)
                Button(action: submit) {
                    HStack(spacing: 8) {
                        if loading { ProgressView().controlSize(.small) }
                        Text(L("mac_signin_submit"))
                    }
                    .frame(minWidth: 120)
                }
                .buttonStyle(.glassProminent)
                .keyboardShortcut(.defaultAction)
                .disabled(username.trimmingCharacters(in: .whitespaces).isEmpty || password.isEmpty || loading)
            }
            .controlSize(.large)

            HStack(spacing: 4) {
                Text(L("mac_no_account")).foregroundStyle(.secondary)
                if let url = URL(string: ServerConfig.serverURL) {
                    Link(L("mac_register"), destination: url)
                }
            }
            .font(.callout)
        }
        .padding(28)
        .frame(width: 420)
        .animation(.easeOut(duration: 0.2), value: error)
        .onAppear { focus = .username }
    }

    private func submit() {
        guard !loading, !username.isEmpty, !password.isEmpty else { return }
        loading = true
        error = nil
        Task {
            error = await model.signIn(app, username: username, password: password)
            loading = false
            if error == nil {
                dismiss()
            } else {
                password = ""
                focus = .password
            }
        }
    }
}

/* ------------------------------------------------------ SETTINGS --------------------------------------------------- */
/// The settings window of the app (⌘,): appearance, accounts and server
struct SettingsView: View {
    var body: some View {
        TabView {
            Tab(L("mac_general"), systemImage: "gearshape") {
                GeneralSettings()
            }
            Tab(L("mac_accounts"), systemImage: "person.2") {
                AccountsSettings()
            }
        }
        .scenePadding()
        .frame(width: 520, height: 340)
    }
}

private struct GeneralSettings: View {
    @Environment(AppModel.self) private var app
    @AppStorage("serverURL") private var server = ""

    var body: some View {
        Form {
            Picker(L("mac_appearance"), selection: Binding(get: { app.dark }, set: { app.dark = $0 })) {
                Text(L("mac_appearance_system")).tag(Bool?.none)
                Text(L("nav_light_mode")).tag(Bool?.some(false))
                Text(L("nav_dark_mode")).tag(Bool?.some(true))
            }
            .pickerStyle(.inline)
            Section {
                TextField(L("mac_server"), text: $server, prompt: Text(defaultServer))
                    .textContentType(.URL)
                    .autocorrectionDisabled()
            } footer: {
                Text(L("mac_server_hint")).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
    }

    private var defaultServer: String {
        #if DEBUG
        "http://localhost:8080"
        #else
        "https://hypertube.bajeanno.com"
        #endif
    }
}

private struct AccountsSettings: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigation.self) private var navigation
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Form {
            Section {
                if app.accounts.isEmpty {
                    Text(L("mac_no_accounts")).foregroundStyle(.secondary)
                }
                ForEach(app.accounts) { user in
                    HStack(spacing: 10) {
                        ProfilePicture(user: user, size: 28)
                        Text(user.username).font(.headline)
                        if user.id == app.user?.id {
                            Text(L("nav_current")).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if user.id != app.user?.id {
                            Button(L("mac_switch_profile")) { app.switchTo(user.id) }
                        } else {
                            Button(L("nav_logout"), role: .destructive) { app.logout() }
                        }
                    }
                }
            }
            Section {
                Button(L("nav_add_account")) {
                    openWindow(id: "main")
                    navigation.showLogin = true
                }
                .disabled(app.accounts.count >= MAX_ACCOUNTS)
            }
        }
        .formStyle(.grouped)
    }
}
