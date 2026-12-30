import SwiftUI

private let CONTENT_WIDTH: CGFloat = 1500

struct MediaView: View {
    let type: String
    let id: String
    var play = false
    var playEpisode: (Int, Int)?
    @Environment(AppModel.self) private var app
    @State private var model: MediaModel?
    @State private var player: PlayerController?
    @State private var seasonTab: Int?
    @FocusState private var heroFocused: Bool

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.vertical) {
                LazyVStack(spacing: 64) {
                    TopBar()
                    if let model {
                        page(model, proxy: proxy)
                    } else {
                        heroPlaceholder
                    }
                }
            }
            .scrollClipDisabled()
        }
        .background(AppBackground(ambient: model?.media?.backdropUrl))
        .dialog(model?.playerError) { error in
            PlayerErrorDialog(isSeries: model?.isSeries == true, error: error, onReload: { model?.reloadPlayer() }, onClose: { model?.closePlayer() })
        }
        .task {
            let model = model ?? MediaModel(app: app, type: type, id: id, play: play, playEpisode: playEpisode)
            self.model = model
            model.show()
            if model.media == nil && !model.notFound && !model.error {
                await model.load()
            }
        }
        .onDisappear { model?.hide() }
        .onChange(of: app.changes) {
            Task { await model?.refresh() }
        }
        .onChange(of: model?.media != nil) { _, loaded in
            guard loaded else { return }
            Task {
                try? await Task.sleep(for: .milliseconds(150))
                heroFocused = true
            }
        }
        .onChange(of: playerRequest) { _, request in
            updatePlayer(request)
        }
        .onChange(of: seasonShown) { _, number in
            if let number { Task { await model?.loadSeason(number) } }
        }
    }

    @ViewBuilder
    private func page(_ model: MediaModel, proxy: ScrollViewProxy) -> some View {
        if model.notFound {
            CenteredMessage(text: L(type == SERIES ? "error_not_found_series" : "error_not_found_movie"))
        } else if model.error {
            ErrorMessage { Task { await model.load() } }
        } else if let media = model.media {
            MediaHero(media: media, model: model, focus: $heroFocused)
                .id("hero")
            MediaActions(media: media, model: model)
            InfoSection(media: media, watchedBy: model.watchedBy)
            if media.isSeries {
                SeasonsSection(serie: media, model: model, tab: seasonShown ?? 1, onTab: { seasonTab = $0 }) { episode in
                    model.selectEpisode(episode)
                    withAnimation { proxy.scrollTo("hero", anchor: .top) }
                    heroFocused = true
                }
            } else {
                CollectionSection(media: media, collection: model.collection)
            }
            ColorsBar().padding(.top, 20)
        } else {
            heroPlaceholder
        }
    }

    private var heroPlaceholder: some View {
        Placeholder(radius: 48).frame(maxWidth: .infinity).aspectRatio(HERO_RATIO, contentMode: .fit)
    }

    private var seasonShown: Int? {
        guard let model, model.isSeries else { return nil }
        return seasonTab ?? model.watched.season
    }

    private var playerRequest: PlayerRequest? {
        guard let model, let url = model.streamURL, model.playerError == nil else { return nil }
        return PlayerRequest(url: url, key: model.playerKey)
    }

    private func updatePlayer(_ request: PlayerRequest?) {
        player?.dismiss()
        player = nil
        guard let request, let model else { return }
        guard let config = model.playbackConfig(url: request.url, user: app.user) else { return }
        let controller = PlayerController(config: config, repository: app.repository)
        model.bind(controller.session)
        controller.onNext = { [weak model] in model?.playFollowing() }
        controller.onClose = { [weak model] in model?.closePlayer() }
        controller.present()
        player = controller
    }
}

private struct PlayerRequest: Equatable {
    let url: URL
    let key: Int
}

private struct MediaHero: View {
    let media: MediaDetails
    let model: MediaModel
    var focus: FocusState<Bool>.Binding

    var body: some View {
        Button {
            if !model.starting { model.play() }
        } label: {
            HeroLabel(media: media, model: model)
        }
        .buttonStyle(GlassCardStyle(radius: 48, focusScale: 1.015))
        .focused(focus)
        .mediaMenu(model.menuTarget ?? MenuTarget(media.asMedia))
    }
}

private struct HeroLabel: View {
    let media: MediaDetails
    let model: MediaModel
    @Environment(\.isFocused) private var focused
    @Environment(\.accent) private var accent

    var body: some View {
        ZStack(alignment: .bottom) {
            RemoteImage(path: media.backdropUrl)
            LinearGradient(colors: [.clear, .clear, .black.opacity(0.85)], startPoint: .top, endPoint: .bottom)
            VStack(spacing: 22) {
                if media.isSeries {
                    EpisodeLabel(season: model.watched.season, episode: model.watched.episode, color: .white)
                }
                status
            }
            .padding(.bottom, 48)
            if !media.isSeries && !media.complete && media.pourcent > 0 {
                ProgressLine(fraction: media.pourcent / 100)
            } else if media.isSeries, let episode = model.episodeDetails, !episode.complete, episode.pourcent > 0 {
                ProgressLine(fraction: episode.pourcent / 100)
            }
        }
        .frame(maxWidth: .infinity)
        .aspectRatio(HERO_RATIO, contentMode: .fit)
        .clipped()
    }

    private var startingText: String {
        guard model.waitingResume else { return L(media.isSeries ? "media_downloading_series" : "media_downloading_movie") }
        return L("resume_at", formatTime(model.resumeAt)) + "\n" + L(media.isSeries ? "resume_waiting_series" : "resume_waiting_movie")
    }

    @ViewBuilder
    private var status: some View {
        if let error = model.startError {
            VStack(spacing: 8) {
                Text(error.title).font(HTText.bold).lineLimit(2)
                if let advice = error.advice {
                    Text(advice).font(HTText.small)
                }
            }
            .foregroundStyle(Color.htBlack)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 32)
            .padding(.vertical, 18)
            .background(Color.htRed, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .frame(maxWidth: 1100)
        }
        if model.starting {
            HStack(spacing: 22) {
                ProgressView().tint(.white)
                Text(startingText)
                    .font(HTText.small)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: 800)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 32)
            .padding(.vertical, 20)
            .glassCaption(radius: 36)
        } else if model.unavailable || model.sourcesFailure != nil && !model.torrentsLoading {
            let requested = model.torrentRequest?.requested == true
            Text(model.sourcesFailure?.text ?? L(requested ? (media.isSeries ? "torrent_requested_series" : "torrent_requested_movie")
                                                           : (media.isSeries ? "torrent_unavailable_series" : "torrent_unavailable_movie")))
                .font(HTText.small)
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
                .padding(.vertical, 18)
                .glassCaption(radius: 36)
        } else {
            let available = !model.torrentsLoading && model.best != nil
            HStack(spacing: 18) {
                Image(systemName: "play.fill").font(.system(size: 34))
                Text(L(model.resumeAt > 0 ? "media_resume" : "media_watch").uppercased()).font(HTFont.bold(36))
            }
            .foregroundStyle(focused && available ? Color.htBlack : .white)
            .padding(.horizontal, 48)
            .padding(.vertical, 22)
            .glassEffect(available ? .regular.tint(accent.opacity(focused ? 0.95 : 0.55)) : .regular.tint(.black.opacity(0.3)), in: Capsule())
            .opacity(available ? 1 : 0.6)
            .scaleEffect(focused ? 1.06 : 1)
            .animation(.spring(response: 0.3, dampingFraction: 0.7), value: focused)
        }
    }
}

private struct MediaActions: View {
    let media: MediaDetails
    let model: MediaModel
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(spacing: 36) {
            BigTitle(title: media.title, exponent: media.year)
            HStack(spacing: 24) {
                if model.starting {
                    GlassButton(title: L("cancel"), icon: "xmark") { model.closePlayer() }
                }
                if model.waitingResume {
                    GlassButton(title: L("resume_start"), icon: "backward.end.fill") { model.startFromBeginning() }
                }
                if model.sourcesFailure != nil && !model.torrentsLoading {
                    GlassButton(title: L("retry"), icon: "arrow.clockwise", variant: .primary) { model.loadEpisodeData() }
                }
                if !model.starting && !model.torrents.isEmpty {
                    GlassButton(title: L("source_button"), icon: "square.stack.3d.up") { app.dialog = .sources(model) }
                }
                if app.user != nil {
                    GlassButton(title: L("media_watchlist"), icon: media.inWatchlist == true ? "bookmark.fill" : "bookmark") { model.toggleWatchlist() }
                }
                if model.unavailable, let request = model.torrentRequest {
                    GlassButton(title: L(request.requested ? "torrent_cancel_request" : (media.isSeries ? "torrent_request_series" : "torrent_request")), icon: request.requested ? "xmark.circle" : "arrow.down.circle",
                                variant: request.requested ? .secondary : .primary) { model.toggleTorrentRequest() }
                }
                GlassButton(title: L("media_more_info"), icon: "info.circle") { app.open(.credits(type: media.type, id: media.id)) }
                GlassButton(title: L("comments_title"), icon: "text.bubble") { app.open(.comments(type: media.type, id: media.id)) }
                if app.user != nil, let target = model.menuTarget {
                    Menu {
                        MediaMenuItems(target: target, app: app)
                    } label: {
                        Image(systemName: "ellipsis").font(.system(size: 28, weight: .semibold)).padding(.vertical, 4).accessibilityLabel(L("media_more_options"))
                    }
                    .buttonStyle(.glass)
                }
            }
            .focusSection()
        }
        .frame(maxWidth: .infinity)
    }
}

private struct InfoSection: View {
    let media: MediaDetails
    let watchedBy: [WatchedBy]
    @Environment(AppModel.self) private var app

    var body: some View {
        Button {
            if !watchedBy.isEmpty { app.dialog = .watchedBy(watchedBy) }
        } label: {
            VStack(alignment: .leading, spacing: 22) {
                if isFuture(media.releaseDate) {
                    InfoRow(name: L("media_release"), value: formatDate(media.releaseDate) ?? "")
                }
                if media.rating > 0 {
                    InfoRow(name: L("media_rating")) {
                        HStack(spacing: 16) {
                            Text(String(format: "%.1f", media.rating / 2)).font(HTText.bold)
                            Stars(value: media.rating / 2, size: 26)
                        }
                    }
                }
                if !watchedBy.isEmpty {
                    InfoRow(name: L("media_watched_by")) {
                        HStack(spacing: 18) {
                            AvatarStack(users: watchedBy.prefix(10).map(\.user), size: 56)
                            Image(systemName: "chevron.right").font(.system(size: 26, weight: .semibold)).foregroundStyle(Color.htGray)
                        }
                    }
                }
                if let status = statusName(media.status) {
                    InfoRow(name: L("media_status"), value: status)
                }
                if let runtime = media.runtime, runtime > 0, !media.isSeries {
                    InfoRow(name: L("media_length"), value: formatRuntime(runtime))
                }
                if !media.genres.isEmpty {
                    InfoRow(name: L("media_genre"), value: genres(of: media.genres).map(\.name).joined(separator: ", "))
                }
                peopleRow(L("media_directors"), media.crew.filter { $0.job == "Director" })
                peopleRow(L("media_creators"), media.crew.filter { $0.job == "Creator" })
                peopleRow(L("media_stars"), Array(media.cast.prefix(5)))
                if !media.summary.isEmpty {
                    InfoRow(name: L("media_synopsis"), value: media.summary)
                }
            }
            .foregroundStyle(Color.dBlack)
            .padding(44)
            .frame(maxWidth: CONTENT_WIDTH)
        }
        .buttonStyle(GlassRowStyle(radius: 44, focusScale: 1.01))
    }

    @ViewBuilder
    private func peopleRow(_ name: String, _ people: [People]) -> some View {
        if !people.isEmpty {
            InfoRow(name: name, value: people.map(\.name).joined(separator: ", "))
        }
    }
}

private struct InfoRow<Value: View>: View {
    let name: String
    @ViewBuilder let value: () -> Value

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 48) {
            Text(name.prefix(1).uppercased() + name.dropFirst())
                .font(HTFont.bold(32))
                .lineLimit(1)
                .frame(width: 400, alignment: .trailing)
            value().frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

extension InfoRow where Value == Text {
    init(name: String, value: String) {
        self.name = name
        self.value = { Text(value).font(HTText.body) }
    }
}

private func statusName(_ status: String?) -> String? {
    switch status {
    case nil, "Released": nil
    case "Rumored": L("status_rumored")
    case "Planned": L("status_planned")
    case "In Production": L("status_in_production")
    case "Post Production": L("status_post_production")
    case "Canceled": L("status_canceled")
    case "Returning Series": L("status_returning")
    case "Ended": L("status_ended")
    case "Pilot": L("status_pilot")
    default: status
    }
}

private struct SeasonsSection: View {
    let serie: MediaDetails
    let model: MediaModel
    let tab: Int
    let onTab: (Int) -> Void
    let onEpisode: (WatchEpisode) -> Void
    @FocusState private var focusedTab: Int?

    var body: some View {
        let count = serie.numberOfSeasons ?? 0
        let season = model.seasons[tab]

        VStack(spacing: 40) {
            BigTitle(title: L("serie_seasons"), exponent: String(count))
            ScrollViewReader { proxy in
                ScrollView(.horizontal) {
                    LazyHStack(spacing: 20) {
                        ForEach(1...max(1, count), id: \.self) { number in
                            GlassChip(title: L("serie_season_number", number), selected: number == tab) { onTab(number) }
                                .focused($focusedTab, equals: number)
                                .id(number)
                        }
                    }
                    .padding(.vertical, 24)
                    .padding(.horizontal, 10)
                }
                .scrollClipDisabled()
                .defaultFocus($focusedTab, tab)
                .focusSection()
                .onAppear { proxy.scrollTo(tab, anchor: .center) }
            }

            if let season {
                SeasonBanner(season: season)
                let sameDate = season.episodes.count > 1 && season.episodes.first?.releaseDate == season.episodes.last?.releaseDate
                LazyVStack(spacing: 28) {
                    ForEach(season.episodes) { episode in
                        let minutes = episode.runtime.map { L("serie_minutes", $0) }
                        ListRow(
                            number: episode.episodeNumber,
                            title: episode.name,
                            subtitle: [minutes, sameDate ? nil : formatDate(episode.releaseDate)].compactMap { $0 }.joined(separator: " - "),
                            overview: episode.overview,
                            image: episode.posterUrl,
                            selected: season.seasonNumber == model.watched.season && episode.episodeNumber == model.watched.episode,
                            complete: episode.complete,
                            pourcent: episode.pourcent
                        ) {
                            onEpisode(WatchEpisode(season: season.seasonNumber, episode: episode.episodeNumber, runtime: episode.complete ? 0 : episode.progress))
                        }
                        .mediaMenu(MenuTarget(serie.asMedia, season: season.seasonNumber, episode: episode.episodeNumber, details: episode))
                    }
                }
            } else {
                Placeholder(radius: 40).frame(height: 360).frame(maxWidth: CONTENT_WIDTH)
            }
        }
        .frame(maxWidth: CONTENT_WIDTH)
    }
}

private struct SeasonBanner: View {
    let season: Season

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            ZStack(alignment: .bottom) {
                RemoteImage(path: season.posterUrl)
                if season.complete {
                    Color.black.opacity(0.55)
                } else if season.pourcent > 0 {
                    ProgressLine(fraction: season.pourcent / 100)
                }
            }
            .frame(height: 360)
            .clipShape(RoundedRectangle(cornerRadius: 40, style: .continuous))
            .overlay { GlassRim(shape: RoundedRectangle(cornerRadius: 40, style: .continuous)) }
            .shadow(color: .black.opacity(0.2), radius: 20, y: 10)
            HStack(alignment: .lastTextBaseline, spacing: 24) {
                Text(String.localizedStringWithFormat(L("serie_episodes_count"), season.episodes.count).uppercased()).font(HTFont.condensed(64))
                SmallText(String(season.releaseDate?.prefix(4) ?? ""))
            }
            .foregroundStyle(Color.dBlack)
            if !season.overview.isEmpty {
                Text(season.overview).font(HTText.small).foregroundStyle(Color.htGray).lineLimit(3)
            }
        }
    }
}

private struct CollectionSection: View {
    let media: MediaDetails
    let collection: MediaCollection?
    @Environment(AppModel.self) private var app

    var body: some View {
        if let collection, let name = collection.name, collection.parts.count > 1 {
            VStack(spacing: 40) {
                BigTitle(title: name, exponent: String(collection.parts.count))
                LazyVStack(spacing: 28) {
                    ForEach(Array(collection.parts.enumerated()), id: \.element.id) { index, part in
                        let current = part.id == media.id
                        ListRow(number: index + 1, title: part.title, subtitle: part.year, overview: part.summary,
                                image: part.backdropUrl ?? part.posterUrl, selected: current, complete: part.complete, pourcent: part.pourcent) {
                            if !current { app.open(.media(type: part.type, id: part.id)) }
                        }
                        .mediaMenu(MenuTarget(part))
                    }
                }
            }
            .frame(maxWidth: CONTENT_WIDTH)
        }
    }
}

private struct ListRow: View {
    let number: Int
    let title: String
    let subtitle: String
    let overview: String?
    let image: String?
    let selected: Bool
    let complete: Bool
    let pourcent: Double
    let action: () -> Void
    @Environment(\.accent) private var accent

    var body: some View {
        Button(action: action) {
            HStack(spacing: 36) {
                Text(String(number)).font(HTFont.condensed(72)).frame(width: 80, alignment: .leading)
                ZStack(alignment: .bottom) {
                    RemoteImage(path: image)
                    if complete {
                        Color.black.opacity(0.55)
                        Image(systemName: "eye.fill")
                            .font(.system(size: 26))
                            .foregroundStyle(.white)
                            .padding(14)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                    } else if pourcent > 0 {
                        ProgressLine(fraction: pourcent / 100)
                    }
                }
                .frame(width: 400, height: 225)
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(selected ? accent : .clear, lineWidth: 5) }
                .overlay { GlassRim(shape: RoundedRectangle(cornerRadius: 24, style: .continuous)) }
                VStack(alignment: .leading, spacing: 10) {
                    Text(title).font(HTText.bold).lineLimit(1)
                    if !subtitle.isEmpty {
                        SmallText(subtitle)
                    }
                    if let overview, !overview.isEmpty {
                        Text(overview).font(HTText.small).foregroundStyle(Color.dBlackLight).lineLimit(2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .foregroundStyle(Color.dBlack)
            .padding(24)
        }
        .buttonStyle(GlassRowStyle(radius: 40))
    }
}

private struct PlayerErrorDialog: View {
    let isSeries: Bool
    let error: String
    let onReload: () -> Void
    let onClose: () -> Void

    var body: some View {
        GlassDialog(title: nil, maxWidth: 1000, onDismiss: onClose) {
            Text(L(isSeries ? "media_error_series" : "media_error_movie")).font(HTText.bold).foregroundStyle(Color.htRed)
            Text(error).font(HTText.small).foregroundStyle(Color.htGray)
            HStack(spacing: 24) {
                GlassButton(title: L("media_reload_player"), icon: "arrow.clockwise", variant: .primary, action: onReload)
                GlassButton(title: L("cancel"), action: onClose)
            }
        }
    }
}
