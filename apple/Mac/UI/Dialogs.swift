import SwiftUI

struct WatchedBySheet: View {
    let users: [WatchedBy]
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L("media_watched_by")).font(.title2.bold()).padding(20)
            List(users.viewings) { viewing in
                let viewer = viewing.viewer
                Button {
                    onDismiss()
                    app.open(.user(id: viewer.id))
                } label: {
                    HStack(spacing: 12) {
                        ProfilePicture(user: viewer.user, size: 32)
                        Text(viewer.username).font(.headline).lineLimit(1)
                        Spacer()
                        OpinionBadges(liked: viewer.hasLike, commented: viewer.hasComment, size: 12)
                        if let stars = viewer.stars {
                            Stars(value: stars, size: 11)
                        }
                        if viewing.isRewatch {
                            Image(systemName: "arrow.triangle.2.circlepath").font(.caption).help(L("media_rewatch")).accessibilityLabel(L("media_rewatch"))
                        }
                        if let date = formatDate(viewing.date) {
                            Text(date).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            SheetFooter(onDismiss: onDismiss)
        }
        .frame(width: 560, height: 480)
    }
}

struct SourcesSheet: View {
    let model: MediaModel
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.accent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L("source_title")).font(.title2.bold()).padding(20)
            List(model.sources) { torrent in
                HStack(spacing: 14) {
                    Button {
                        onDismiss()
                        model.play(torrent.id)
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "play.fill").foregroundStyle(torrent.id == model.best?.id ? accent : .secondary)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(torrent.title).font(.headline).lineLimit(2)
                                Text(model.sourceDetails(torrent)).font(.subheadline).foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 0)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    if app.user?.hasPerm(PERM_DEFAULT_SOURCE) == true {
                        let title = L(torrent.isDefault ? "source_remove_default" : "source_set_default")
                        Button(title, systemImage: torrent.isDefault ? "star.fill" : "star") {
                            onDismiss()
                            model.setDefaultSource(torrent)
                        }
                        .labelStyle(.iconOnly)
                        .help(title)
                    }
                }
                .padding(.vertical, 5)
            }
            SheetFooter(onDismiss: onDismiss)
        }
        .frame(width: 680, height: 480)
    }
}

private struct SheetFooter: View {
    let onDismiss: () -> Void

    var body: some View {
        HStack {
            Spacer()
            Button(L("close"), action: onDismiss).keyboardShortcut(.cancelAction)
        }
        .padding(16)
    }
}

struct LogSheet: View {
    let target: MenuTarget
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app
    @State private var date = Date()
    @State private var rewatch: Bool

    init(target: MenuTarget, onDismiss: @escaping () -> Void) {
        self.target = target
        self.onDismiss = onDismiss
        _rewatch = State(initialValue: target.complete)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 4) {
                Text(L("log_title")).font(.title2.bold())
                Text(target.title).foregroundStyle(.secondary)
            }
            DatePicker(L("log_date"), selection: $date, in: ...Date(), displayedComponents: .date)
                .datePickerStyle(.field)
            Toggle(L("log_rewatch"), isOn: $rewatch)
            HStack {
                Spacer()
                Button(L("cancel"), role: .cancel, action: onDismiss).keyboardShortcut(.cancelAction)
                Button(L("save")) {
                    app.logView(target, watchedAt: logDate(date), rewatch: rewatch)
                    onDismiss()
                }
                .buttonStyle(.glassProminent)
                .keyboardShortcut(.defaultAction)
            }
        }
        .padding(24)
        .frame(width: 400)
    }
}

struct UpdateSheet: View {
    let update: SiteUpdate
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                Text(L("update_title", update.version)).font(.title2.bold())
                if let date = formatDate(update.publishedAt) {
                    Text(date).foregroundStyle(.secondary)
                }
            }
            .padding(24)
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(update.notes) { note in
                        switch note.kind {
                        case .heading: Text(note.styled).font(.title3.bold()).padding(.top, 8)
                        case .paragraph: Text(note.styled).textSelection(.enabled)
                        case .picture:
                            RemoteImage(path: note.text)
                                .frame(height: 260)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 24)
            }
            HStack {
                Spacer()
                Button(L("update_hide")) {
                    app.hideUpdate(update)
                    onDismiss()
                }
                Button(L("close"), action: onDismiss)
                    .buttonStyle(.glassProminent)
                    .keyboardShortcut(.cancelAction)
            }
            .padding(20)
        }
        .frame(width: 620, height: 560)
    }
}
