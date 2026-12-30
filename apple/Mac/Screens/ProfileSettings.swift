import SwiftUI

struct ProfileSettings: View {
    @Environment(AppModel.self) private var app
    @State private var confirmsSessions = false

    var body: some View {
        if let user = app.user {
            form(user)
        } else {
            ContentUnavailableView(L("mac_signin_required"), systemImage: "person.crop.circle")
        }
    }

    private func form(_ user: User) -> some View {
        Form {
            Section {
                LabeledContent(L("settings_color")) {
                    HStack(spacing: 10) {
                        ForEach(ACCENTS, id: \.self) { name in
                            Button { app.setPreference("color", name) } label: {
                                Circle()
                                    .fill(Color.named(name))
                                    .frame(width: 26, height: 26)
                                    .overlay {
                                        if name == user.color {
                                            Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(Color.htBlack)
                                        }
                                    }
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(name)
                            .accessibilityAddTraits(name == user.color ? .isSelected : [])
                        }
                    }
                }
                Picker(L("settings_audio"), selection: preference("preferred_language", user.preferredLanguage == "vf" ? "vf" : "vo")) {
                    Text(L("settings_audio_vo")).tag("vo")
                    Text(L("settings_audio_vf")).tag("vf")
                }
            }
            Section {
                Picker(L("settings_visibility"), selection: preference("history_visibility", HistoryVisibility(user).rawValue)) {
                    ForEach(HistoryVisibility.allCases, id: \.rawValue) { choice in
                        Text(choice.title).tag(choice.rawValue)
                    }
                }
                Toggle(L("settings_own_activity"), isOn: preference("show_own_activity", user.showOwnActivity == true))
            } footer: {
                Text(HistoryVisibility(user).text).font(.footnote).foregroundStyle(.secondary)
            }
            Section {
                Button(L("profile_blocked_title")) { app.open(.users(.blocked, of: user.id)) }
                Button(L("settings_close_sessions"), role: .destructive) { confirmsSessions = true }
            }
        }
        .formStyle(.grouped)
        .confirmationDialog(L("settings_close_sessions"), isPresented: $confirmsSessions) {
            Button(L("settings_close_sessions"), role: .destructive) { app.closeOtherSessions() }
            Button(L("cancel"), role: .cancel) {}
        }
    }

    private func preference<Value>(_ key: String, _ value: Value) -> Binding<Value> {
        Binding(get: { value }, set: { app.setPreference(key, $0) })
    }
}
