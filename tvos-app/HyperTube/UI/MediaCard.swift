import SwiftUI

/// MediaCard of the website: backdrop (or episode poster) framed like glass, title on a frosted plate, progress and watched
/// state. A long press on the remote opens the right click menu of the website
struct MediaCard: View {
    let media: Media
    var showEpisode = false
    var showProgress = true
    var label: String? = nil
    /// Title and episode only while the card has the focus (stacks of the friends activity)
    var textOnFocus = false
    /// Watched date (and rewatch icon) in the top right corner while focused, like the history of the website
    var inHistory = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            CardContent(media: media, showEpisode: showEpisode, showProgress: showProgress, label: label, textOnFocus: textOnFocus, inHistory: inHistory)
        }
        .buttonStyle(GlassCardStyle())
        .mediaMenu(MenuTarget(media, showEpisode: showEpisode))
    }
}

private struct CardContent: View {
    let media: Media
    let showEpisode: Bool
    let showProgress: Bool
    let label: String?
    let textOnFocus: Bool
    let inHistory: Bool
    @Environment(\.isFocused) private var focused

    var body: some View {
        let episode = showEpisode ? media.episode : nil
        ZStack(alignment: .bottom) {
            RemoteImage(path: episode?.posterUrl ?? media.backdropUrl)
            LinearGradient(colors: [.clear, .clear, .black.opacity(0.75)], startPoint: .top, endPoint: .bottom)
            if showProgress && media.complete {
                Color.black.opacity(0.55)
                if !inHistory {
                    Image(systemName: "eye.fill")
                        .font(.system(size: 30))
                        .foregroundStyle(.white)
                        .padding(14)
                        .glassEffect(.regular.tint(.black.opacity(0.2)), in: Circle())
                        .padding(18)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                }
            }
            if inHistory && focused, let watchedAt = formatDate(media.watchedAt) {
                HStack(spacing: 12) {
                    Image(systemName: media.rewatch == true ? "arrow.triangle.2.circlepath" : "eye.fill")
                    Text(watchedAt).font(HTFont.bold(24))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 22)
                .padding(.vertical, 12)
                .glassCaption(radius: 30)
                .padding(18)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            }
            if !textOnFocus || focused {
                VStack(spacing: 4) {
                    if let label {
                        Text(label).font(HTFont.light(22)).foregroundStyle(.white.opacity(0.75)).lineLimit(1)
                    }
                    if let episode {
                        Text(L("serie_season_episode", episode.seasonNumber, episode.episodeNumber)).font(HTFont.light(22)).foregroundStyle(.white)
                    }
                    Text(media.title.uppercased())
                        .font(HTFont.condensed(64))
                        .foregroundStyle(.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
                .padding(.horizontal, 22)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity)
                .glassCaption()
                .padding(16)
            }
            if showProgress && !media.complete && media.pourcent > 0 {
                ProgressLine(fraction: media.pourcent / 100)
            }
        }
        .aspectRatio(10 / 7, contentMode: .fit)
    }
}

/// Last card of a row of the home page: opens the whole list
struct SeeAllCard: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 18) {
                Image(systemName: "arrow.right").font(.system(size: 54, weight: .semibold))
                Text(L("home_see_all").uppercased()).font(HTText.bold)
            }
            .foregroundStyle(Color.dBlack)
            .frame(width: CARD_WIDTH * 0.5)
            .aspectRatio(5 / 7, contentMode: .fit)
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        }
        .buttonStyle(GlassCardStyle())
    }
}

/* -------------------------------------------------------- MENU ----------------------------------------------------- */
/// What a context menu acts on: a media, one of its seasons or one of its episodes
struct MenuTarget {
    var media: Media
    var season: Int?
    var episode: Int?
    var complete: Bool
    var pourcent: Double
    var progress: Double

    init(_ media: Media, showEpisode: Bool = false) {
        self.media = media
        if showEpisode, let episode = media.episode {
            season = episode.seasonNumber
            self.episode = episode.episodeNumber
        }
        complete = media.complete
        pourcent = media.pourcent
        progress = media.progress
    }

    init(_ media: Media, season: Int, episode: Int?, complete: Bool, pourcent: Double, progress: Double) {
        self.media = media
        self.season = season
        self.episode = episode
        self.complete = complete
        self.pourcent = pourcent
        self.progress = progress
    }
}

extension View {
    /// Port of MediaRightClick: watchlist, watched state, featuring and progress, with a long press on the remote.
    /// Only for an account, the guest has no list
    func mediaMenu(_ target: MenuTarget) -> some View {
        modifier(MediaMenuModifier(target: target))
    }
}

private struct MediaMenuModifier: ViewModifier {
    let target: MenuTarget
    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
        if let user = app.user {
            content.contextMenu {
                let media = target.media
                let inWatchlist = media.inWatchlist == true
                Button(L(inWatchlist ? "media_remove_watchlist" : "media_add_watchlist"), systemImage: inWatchlist ? "bookmark.fill" : "bookmark") {
                    app.setWatchlist(media, !inWatchlist)
                }
                if target.complete {
                    Button(L("media_set_not_watched"), systemImage: "eye.slash") { app.clearProgress(target) }
                } else {
                    Button(L("media_set_watched"), systemImage: "checkmark") { app.setWatched(target) }
                }
                if user.hasPerm(PERM_RECOMMEND) {
                    Button(L("media_set_feature"), systemImage: "star") { app.dialog = .feature(media, nil) }
                }
                if !target.complete && target.pourcent > 0 && target.pourcent < 100 {
                    Button(L("media_clear_progress"), systemImage: "trash", role: .destructive) { app.clearProgress(target) }
                }
            }
        } else {
            content
        }
    }
}

extension AppModel {
    func setWatchlist(_ media: Media, _ inWatchlist: Bool) {
        Task {
            do {
                _ = try await repository.setWatchlist(media.type, media.id, inWatchlist: inWatchlist)
                notifyChanged()
            } catch {
                notify(L("error_watchlist", errorText(error)))
            }
        }
    }

    func setWatched(_ target: MenuTarget) {
        progressAction {
            try await self.repository.updateProgress(target.media.type, target.media.id, progress: 0, pourcent: 100, complete: true,
                                                     addWatchedAt: target.progress > 0, season: target.season, episode: target.episode)
        }
    }

    func clearProgress(_ target: MenuTarget) {
        progressAction {
            try await self.repository.deleteProgress(target.media.type, target.media.id, season: target.season, episode: target.episode)
        }
    }

    private func progressAction(_ action: @escaping () async throws -> Void) {
        Task {
            do {
                try await action()
                notifyChanged()
            } catch {
                notify(L("error_progress", errorText(error)))
            }
        }
    }
}

/* ------------------------------------------------------- FEATURE --------------------------------------------------- */
/// SetFeatureModal: feature the media on the home page with one of its backdrops
struct FeatureDialog: View {
    let media: Media
    var details: MediaDetails?
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app
    @State private var loaded: MediaDetails?
    @State private var feature = true
    @State private var backdrop: String?
    @State private var saving = false

    var body: some View {
        GlassDialog(title: L("feature_title"), maxWidth: 1500, onDismiss: onDismiss) {
            GlassChip(title: L("feature_toggle"), selected: feature) { feature.toggle() }
            Text(L("feature_choose_backdrop")).font(HTText.label)
            if let current = loaded {
                ScrollView(.horizontal) {
                    LazyHStack(spacing: 32) {
                        ForEach(current.backdropsUrl.isEmpty ? [current.backdropUrl].compactMap { $0 } : current.backdropsUrl, id: \.self) { url in
                            Button { backdrop = url } label: {
                                ZStack {
                                    RemoteImage(path: url)
                                    if url == backdrop {
                                        Image(systemName: "checkmark")
                                            .font(.system(size: 40, weight: .bold))
                                            .foregroundStyle(.white)
                                            .padding(22)
                                            .glassEffect(.regular.tint(.black.opacity(0.2)), in: Circle())
                                    }
                                }
                                .frame(width: 400, height: 225)
                            }
                            .buttonStyle(GlassCardStyle(radius: 24))
                        }
                    }
                    .padding(.vertical, 30)
                    .padding(.horizontal, 10)
                }
                .scrollClipDisabled()
            } else {
                Placeholder().frame(height: 285)
            }
            HStack(spacing: 24) {
                GlassButton(title: L("feature_save"), variant: .primary, enabled: loaded != nil && !saving) { save() }
                GlassButton(title: L("cancel"), action: onDismiss)
            }
        }
        .task {
            if let details {
                apply(details)
                return
            }
            do {
                apply(try await app.repository.media(media.type, media.id))
            } catch {
                app.notify(app.errorText(error))
            }
        }
    }

    private func apply(_ details: MediaDetails) {
        loaded = details
        feature = details.feature
        backdrop = details.backdropUrl
    }

    private func save() {
        saving = true
        Task {
            do {
                try await app.repository.setFeature(media.type, media.id, feature: feature, backdropUrl: backdrop)
                app.notifyChanged()
                onDismiss()
            } catch {
                app.notify(app.errorText(error))
            }
            saving = false
        }
    }
}
