import SwiftUI

struct WatchedByDialog: View {
    let viewers: [WatchedBy]
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        GlassDialog(title: L("media_watched_by"), maxWidth: 1300, onDismiss: onDismiss) {
            DialogList {
                ForEach(viewers.viewings) { viewing in
                    let viewer = viewing.viewer
                    Button {
                        onDismiss()
                        app.open(.user(id: viewer.id))
                    } label: {
                        HStack(spacing: 28) {
                            ProfilePicture(user: viewer.user, size: 72)
                            Text(viewer.username).font(HTText.bold).lineLimit(1)
                            Spacer()
                            OpinionBadges(liked: viewer.hasLike, commented: viewer.hasComment, size: 26)
                            if let stars = viewer.stars {
                                Stars(value: stars, size: 24)
                            }
                            if viewing.isRewatch {
                                Image(systemName: "arrow.triangle.2.circlepath").font(.system(size: 26)).accessibilityLabel(L("media_rewatch"))
                            }
                            if let date = formatDate(viewing.date) {
                                SmallText(date)
                            }
                        }
                        .foregroundStyle(Color.dBlack)
                        .padding(.horizontal, 28)
                        .padding(.vertical, 16)
                    }
                    .buttonStyle(GlassRowStyle())
                }
            }
        }
    }
}

struct SourcesDialog: View {
    let model: MediaModel
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        GlassDialog(title: L("source_title"), maxWidth: 1500, onDismiss: onDismiss) {
            DialogList {
                ForEach(model.sources) { torrent in
                    HStack(spacing: 24) {
                        Button {
                            onDismiss()
                            model.play(torrent.id)
                        } label: {
                            HStack(spacing: 24) {
                                VStack(alignment: .leading, spacing: 8) {
                                    Text(torrent.title).font(HTText.bold).lineLimit(2).multilineTextAlignment(.leading)
                                    SmallText(model.sourceDetails(torrent))
                                }
                                Spacer()
                                if torrent.id == model.best?.id {
                                    Image(systemName: "checkmark").font(.system(size: 30, weight: .bold))
                                }
                            }
                            .foregroundStyle(Color.dBlack)
                            .padding(26)
                        }
                        .buttonStyle(GlassRowStyle())
                        if app.user?.hasPerm(PERM_DEFAULT_SOURCE) == true {
                            GlassButton(title: nil, icon: torrent.isDefault ? "star.fill" : "star", variant: torrent.isDefault ? .primary : .secondary) {
                                onDismiss()
                                model.setDefaultSource(torrent)
                            }
                            .accessibilityLabel(L(torrent.isDefault ? "source_remove_default" : "source_set_default"))
                        }
                    }
                }
            }
        }
    }
}

struct DialogList<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 20) {
                content()
            }
            .padding(20)
        }
        .frame(maxHeight: 640)
        .scrollClipDisabled()
        .mask { Rectangle().padding(.horizontal, -60) }
        .focusSection()
    }
}

struct LogDialog: View {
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
        GlassDialog(title: L("log_title"), maxWidth: 1000, onDismiss: onDismiss) {
            VStack(alignment: .leading, spacing: 10) {
                Text(target.title).font(HTText.bold)
                Text("\(L("log_date")) · \(date.formatted(date: .complete, time: .omitted))").font(HTText.body)
            }
            .foregroundStyle(Color.dBlack)
            VStack(spacing: 18) {
                DateStep(name: L("log_day"), value: date.formatted(.dateTime.day())) { move(.day, $0) }
                DateStep(name: L("log_month"), value: date.formatted(.dateTime.month(.wide))) { move(.month, $0) }
                DateStep(name: L("filter_year"), value: date.formatted(.dateTime.year())) { move(.year, $0) }
                Button { rewatch.toggle() } label: {
                    HStack {
                        Text(L("log_rewatch")).font(HTText.body)
                        Spacer()
                        Image(systemName: rewatch ? "checkmark.circle.fill" : "circle").font(.system(size: 34))
                    }
                    .foregroundStyle(Color.dBlack)
                    .padding(24)
                }
                .buttonStyle(GlassRowStyle())
                .accessibilityAddTraits(rewatch ? .isSelected : [])
            }
            HStack(spacing: 24) {
                GlassButton(title: L("save"), variant: .primary) {
                    app.logView(target, watchedAt: logDate(date), rewatch: rewatch)
                    onDismiss()
                }
                GlassButton(title: L("cancel"), action: onDismiss)
            }
        }
    }

    private func move(_ unit: Calendar.Component, _ step: Int) {
        let moved = Calendar.current.date(byAdding: unit, value: step, to: date) ?? date
        date = min(moved, Date())
    }
}

private struct DateStep: View {
    let name: String
    let value: String
    let onStep: (Int) -> Void

    var body: some View {
        Button {} label: {
            HStack(spacing: 24) {
                Text(name).font(HTText.body)
                Spacer()
                Image(systemName: "chevron.left")
                Text(value).font(HTText.bold).frame(width: 260)
                Image(systemName: "chevron.right")
            }
            .foregroundStyle(Color.dBlack)
            .padding(24)
        }
        .buttonStyle(GlassRowStyle())
        .onMoveCommand { direction in
            switch direction {
            case .left: onStep(-1)
            case .right: onStep(1)
            default: break
            }
        }
        .accessibilityValue(value)
        .accessibilityAdjustableAction { direction in onStep(direction == .increment ? 1 : -1) }
    }
}

struct UpdateDialog: View {
    let update: SiteUpdate
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        GlassDialog(title: L("update_title", update.version), maxWidth: 1400, onDismiss: onDismiss) {
            if let date = formatDate(update.publishedAt) {
                SmallText(date)
            }
            DialogList {
                ForEach(update.notes) { note in
                    Button {} label: {
                        Group {
                            switch note.kind {
                            case .heading: Text(note.styled).font(HTText.section)
                            case .paragraph: Text(note.styled).font(HTText.body)
                            case .picture: RemoteImage(path: note.text).frame(height: 420)
                            }
                        }
                        .foregroundStyle(Color.dBlack)
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(22)
                    }
                    .buttonStyle(GlassRowStyle(radius: 24, focusScale: 1.01))
                }
            }
            HStack(spacing: 24) {
                GlassButton(title: L("close"), variant: .primary, action: onDismiss)
                GlassButton(title: L("update_hide")) {
                    app.hideUpdate(update)
                    onDismiss()
                }
            }
        }
    }
}
