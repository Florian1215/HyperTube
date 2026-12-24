import SwiftUI

private let CONTENT_WIDTH: CGFloat = 1100

/// Port of src/app/[type]/[id]/page.tsx: watch / resume (best source chosen automatically), watchlist, feature,
/// torrent request, information, watched by, seasons and episodes, collection
struct MediaView: View {
    let type: String
    let id: String
    var play = false
    var playEpisode: (Int, Int)?
    @Environment(AppModel.self) private var app
    @Environment(Navigation.self) private var navigation
    @State private var model: MediaModel?
    /// Season shown in the seasons section, the one of the episode to play until another is chosen
    @State private var seasonTab: Int?

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.vertical) {
                VStack(spacing: 40) {
                    if let model {
                        page(model, proxy: proxy)
                    } else {
                        heroPlaceholder
                    }
                }
                .padding(.bottom, 32)
            }
        }
        .background(AppBackground(ambient: model?.media?.backdropUrl))
        .navigationTitle(model?.media?.title ?? "")
        .toolbar {
            if let model, let media = model.media {
                ToolbarItemGroup(placement: .secondaryAction) {
                    if app.user != nil {
                        Button {
                            model.toggleWatchlist()
                        } label: {
                            Label(L("media_watchlist"), systemImage: media.inWatchlist == true ? "bookmark.fill" : "bookmark")
                        }
                        .help(L(media.inWatchlist == true ? "media_remove_watchlist" : "media_add_watchlist"))
                    }
                    if app.user?.hasPerm(PERM_RECOMMEND) == true {
                        Button {
                            app.dialog = .feature(media.asMedia, media)
                        } label: {
                            Label(L("media_set_feature"), systemImage: media.feature ? "star.fill" : "star")
                        }
                        .help(L("feature_title"))
                    }
                }
            }
        }
        .alert(L(model?.isSeries == true ? "media_error_series" : "media_error_movie"),
               isPresented: Binding(get: { model?.playerError != nil }, set: { if !$0 { model?.closePlayer() } })) {
            Button(L("media_reload_player")) { model?.reloadPlayer() }
            Button(L("cancel"), role: .cancel) { model?.closePlayer() }
        } message: {
            Text(model?.playerError ?? "")
        }
        .task {
            let model = model ?? MediaModel(app: app, type: type, id: id, play: play, playEpisode: playEpisode)
            self.model = model
            if model.media == nil && !model.notFound && !model.error {
                await model.load()
            }
        }
        .onChange(of: app.changes) {
            Task { await model?.refresh() }
        }
        .onChange(of: playerRequest) { _, request in
            updatePlayer(request)
        }
        .onChange(of: seasonShown) { _, number in
            if let number { Task { await model?.loadSeason(number) } }
        }
        .onDisappear {
            // The page left while its stream was starting: nothing to play anymore
            if navigation.playing?.model !== model {
                model?.closePlayer(refresh: false)
            }
        }
    }

    @ViewBuilder
    private func page(_ model: MediaModel, proxy: ScrollViewProxy) -> some View {
        if model.notFound {
            ContentUnavailableView(L(type == SERIES ? "error_not_found_series" : "error_not_found_movie"), systemImage: "film")
                .padding(.top, 120)
        } else if model.error {
            ErrorView { Task { await model.load() } }
                .padding(.top, 120)
        } else if let media = model.media {
            MediaHero(media: media, model: model)
                .id("hero")
            HStack(alignment: .top, spacing: 32) {
                InfoSection(media: media, watchedBy: media.isSeries ? model.episodeDetails?.watchedBy ?? [] : media.watchedBy)
            }
            .frame(maxWidth: CONTENT_WIDTH)
            .padding(.horizontal, PAGE_PADDING)
            if media.isSeries {
                SeasonsSection(serie: media, model: model, tab: Binding(get: { seasonShown ?? 1 }, set: { seasonTab = $0 })) { episode, play in
                    model.selectEpisode(episode, play: play)
                    withAnimation { proxy.scrollTo("hero", anchor: .top) }
                }
                .frame(maxWidth: CONTENT_WIDTH)
                .padding(.horizontal, PAGE_PADDING)
            } else if let collection = model.collection, let name = collection.name, collection.parts.count > 1 {
                MediaShelf(title: name, medias: collection.parts)
            }
            ColorsBar(height: 6)
                .frame(maxWidth: CONTENT_WIDTH)
                .padding(.horizontal, PAGE_PADDING)
        } else {
            heroPlaceholder
        }
    }

    private var heroPlaceholder: some View {
        Placeholder(radius: 0).frame(height: 520).frame(maxWidth: .infinity)
    }

    private var seasonShown: Int? {
        guard let model, model.isSeries else { return nil }
        return seasonTab ?? model.watched.season
    }

    /* ------------------------------------------------- PLAYER ------------------------------------------------- */
    /// Like the website, the player covers the page while it plays: a new request (another stream, or the same one
    /// reloaded) starts a new playback, none closes it
    private var playerRequest: PlayerRequest? {
        guard let model, let url = model.streamURL, model.playerError == nil else { return nil }
        return PlayerRequest(url: url, key: model.playerKey)
    }

    private func updatePlayer(_ request: PlayerRequest?) {
        if let playing = navigation.playing, playing.model === model {
            playing.session.stop()
            navigation.playing = nil
        }
        guard let request, let model else { return }
        guard let config = model.playbackConfig(url: request.url, user: app.user) else { return }
        let session = PlaybackSession(config: config, api: app.api)
        model.bind(session)
        navigation.playing = Playing(session: session, model: model)
    }
}

private struct PlayerRequest: Equatable {
    let url: URL
    let key: Int
}

/* -------------------------------------------------------- HERO ----------------------------------------------------- */
/// The backdrop extends under the sidebar of glass, the title, the infos and the buttons are over it. A click on the
/// backdrop plays the media like on the website
private struct MediaHero: View {
    let media: MediaDetails
    let model: MediaModel
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            RemoteImage(path: media.backdropUrl)
                .frame(height: 520)
                .frame(maxWidth: .infinity)
                .clipped()
                .backgroundExtensionEffect()
                .overlay {
                    LinearGradient(stops: [.init(color: .clear, location: 0.35), .init(color: .black.opacity(0.8), location: 1)],
                                   startPoint: .top, endPoint: .bottom)
                        .allowsHitTesting(false)
                }
                .overlay(alignment: .bottom) { progress }
                .onTapGesture { if canPlay { model.play() } }
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 14) {
                if media.isSeries {
                    Text(episodeTitle)
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(.white.opacity(0.85))
                }
                HStack(alignment: .top, spacing: 8) {
                    Text(media.title.uppercased())
                        .font(HTFont.condensed(66))
                        .lineLimit(2)
                        .minimumScaleFactor(0.5)
                    if !media.year.isEmpty {
                        Text(media.year).font(HTFont.hairline(26))
                    }
                }
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.4), radius: 12)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                facts
                actions
                    .padding(.top, 6)
            }
            .frame(maxWidth: 760, alignment: .leading)
            .padding(.horizontal, PAGE_PADDING)
            .padding(.bottom, 32)
        }
        .mediaMenu(menuTarget)
    }

    private var canPlay: Bool { !model.starting && !model.torrentsLoading && model.best != nil }

    private var episodeTitle: String {
        [L("serie_season_episode", model.watched.season, model.watched.episode), model.episodeDetails?.name].compactMap { $0 }.joined(separator: " · ")
    }

    /// Rating, length and genres in one line
    private var facts: some View {
        HStack(spacing: 14) {
            if media.rating > 0 {
                Label(String(format: "%.1f", media.rating), systemImage: "star.fill")
            }
            if let runtime = model.runtime, runtime > 0 {
                Text(formatRuntime(runtime))
            }
            if media.isSeries, let seasons = media.numberOfSeasons {
                Text("\(seasons) \(L("serie_seasons").lowercased())")
            }
            if !media.genres.isEmpty {
                Text(genres(of: media.genres).prefix(3).map(\.name).joined(separator: ", "))
            }
        }
        .font(.callout.weight(.medium))
        .foregroundStyle(.white.opacity(0.85))
        .lineLimit(1)
    }

    @ViewBuilder
    private var actions: some View {
        GlassEffectContainer(spacing: 12) {
            HStack(spacing: 12) {
                if model.starting {
                    HStack(spacing: 12) {
                        ProgressView().controlSize(.small)
                        Text(L(media.isSeries ? "media_downloading_series" : "media_downloading_movie"))
                            .font(.callout)
                            .lineLimit(2)
                            .frame(maxWidth: 380, alignment: .leading)
                    }
                    .foregroundStyle(.white)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .glassEffect(.regular.tint(.black.opacity(0.2)), in: Capsule())
                    Button(L("cancel"), systemImage: "xmark") { model.closePlayer() }
                        .buttonStyle(.glass)
                } else if model.unavailable {
                    let requested = model.torrentRequest?.requested == true
                    Text(L(requested ? (media.isSeries ? "torrent_requested_series" : "torrent_requested_movie")
                                     : (media.isSeries ? "torrent_unavailable_series" : "torrent_unavailable_movie")))
                        .font(.callout)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .glassEffect(.regular.tint(.black.opacity(0.2)), in: Capsule())
                    if let request = model.torrentRequest {
                        if request.requested {
                            Button(L("torrent_cancel_request"), systemImage: "xmark.circle") { model.toggleTorrentRequest() }
                                .buttonStyle(.glass)
                        } else {
                            Button(L(media.isSeries ? "torrent_request_series" : "torrent_request"), systemImage: "arrow.down.circle") { model.toggleTorrentRequest() }
                                .buttonStyle(.glassProminent)
                        }
                    }
                } else {
                    Button {
                        model.play()
                    } label: {
                        Label(L(model.resumeAt > 0 ? "media_resume" : "media_watch"), systemImage: "play.fill")
                            .padding(.horizontal, 8)
                    }
                    .buttonStyle(.glassProminent)
                    .keyboardShortcut(.defaultAction)
                    .disabled(!canPlay)
                    if model.torrentsLoading {
                        ProgressView().controlSize(.small).tint(.white)
                    }
                }
            }
            .controlSize(.extraLarge)
        }
    }

    @ViewBuilder
    private var progress: some View {
        if !media.isSeries && !media.complete && media.pourcent > 0 {
            ProgressLine(fraction: media.pourcent / 100, height: 5)
        } else if media.isSeries, let episode = model.episodeDetails, !episode.complete, episode.pourcent > 0 {
            ProgressLine(fraction: episode.pourcent / 100, height: 5)
        }
    }

    private var menuTarget: MenuTarget {
        model.isSeries
            ? MenuTarget(media.asMedia, season: model.watched.season, episode: model.watched.episode,
                         complete: model.episodeDetails?.complete ?? false, pourcent: model.episodeDetails?.pourcent ?? 0,
                         progress: model.episodeDetails?.progress ?? 0)
            : MenuTarget(media.asMedia)
    }
}

/* -------------------------------------------------------- INFO ----------------------------------------------------- */
/// InfoMedia of the website: synopsis on the left, the details on the right
private struct InfoSection: View {
    let media: MediaDetails
    let watchedBy: [WatchedBy]
    @Environment(AppModel.self) private var app
    @Environment(\.accent) private var accent

    var body: some View {
        HStack(alignment: .top, spacing: 40) {
            VStack(alignment: .leading, spacing: 10) {
                if !media.summary.isEmpty {
                    Text(L("media_synopsis")).font(.headline)
                    Text(media.summary)
                        .font(.body)
                        .lineSpacing(3)
                        .foregroundStyle(Color.dBlackLight)
                        .textSelection(.enabled)
                }
                if !watchedBy.isEmpty {
                    Button {
                        app.dialog = .watchedBy(watchedBy)
                    } label: {
                        HStack(spacing: 10) {
                            AvatarStack(users: watchedBy.prefix(8).map(\.user), size: 28)
                            Text(L("media_watched_by")).font(.callout.weight(.medium))
                            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        }
                        .foregroundStyle(Color.dBlack)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.interactive(), in: Capsule())
                    .padding(.top, 10)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 16, verticalSpacing: 10) {
                if isFuture(media.releaseDate), let date = formatDate(media.releaseDate) {
                    row(L("media_release"), date)
                }
                if let status = statusName(media.status) {
                    row(L("media_status"), status)
                }
                if !media.genres.isEmpty {
                    row(L("media_genre"), genres(of: media.genres).map(\.name).joined(separator: ", "))
                }
                peopleRow(L("media_directors"), media.crew.filter { $0.job == "Director" })
                peopleRow(L("media_creators"), media.crew.filter { $0.job == "Creator" })
                peopleRow(L("media_stars"), Array(media.cast.prefix(6)))
            }
            .frame(width: 360, alignment: .leading)
        }
        .foregroundStyle(Color.dBlack)
    }

    private func row(_ name: String, _ value: String) -> some View {
        GridRow {
            Text(name.prefix(1).uppercased() + name.dropFirst()).font(.callout.weight(.semibold)).foregroundStyle(.secondary)
            Text(value).font(.callout)
        }
    }

    /// The people link to their page
    @ViewBuilder
    private func peopleRow(_ name: String, _ people: [People]) -> some View {
        if !people.isEmpty {
            GridRow {
                Text(name).font(.callout.weight(.semibold)).foregroundStyle(.secondary)
                FlowText(people: people)
            }
        }
    }
}

/// Names of people, each one a link to its page
private struct FlowText: View {
    let people: [People]
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            ForEach(people) { person in
                Button(person.name) { app.open(.person(id: person.id)) }
                    .buttonStyle(.link)
                    .font(.callout)
                    .foregroundStyle(Color.dBlack)
            }
        }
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

/* ------------------------------------------------------- SEASONS --------------------------------------------------- */
private struct SeasonsSection: View {
    let serie: MediaDetails
    let model: MediaModel
    @Binding var tab: Int
    /// The episode chosen, true to play it right away
    let onEpisode: (WatchEpisode, Bool) -> Void

    var body: some View {
        let count = max(1, serie.numberOfSeasons ?? 1)
        let season = model.seasons[tab]

        VStack(alignment: .leading, spacing: 20) {
            HStack(alignment: .center) {
                BigTitle(title: L("serie_seasons"), exponent: String(count), size: 36)
                Spacer()
                Picker(L("serie_seasons"), selection: $tab) {
                    ForEach(1...count, id: \.self) { number in
                        Text(L("serie_season_number", number)).tag(number)
                    }
                }
                .labelsHidden()
                .pickerStyle(.menu)
                .fixedSize()
            }

            if let season {
                SeasonBanner(season: season)
                let sameDate = season.episodes.count > 1 && season.episodes.first?.releaseDate == season.episodes.last?.releaseDate
                LazyVStack(spacing: 6) {
                    ForEach(season.episodes) { episode in
                        let minutes = episode.runtime.map { L("serie_minutes", $0) }
                        let watch = WatchEpisode(season: season.seasonNumber, episode: episode.episodeNumber, runtime: episode.complete ? 0 : episode.progress)
                        EpisodeRow(
                            episode: episode,
                            subtitle: [minutes, sameDate ? nil : formatDate(episode.releaseDate)].compactMap { $0 }.joined(separator: " · "),
                            selected: season.seasonNumber == model.watched.season && episode.episodeNumber == model.watched.episode,
                            onSelect: { onEpisode(watch, false) },
                            onPlay: { onEpisode(watch, true) }
                        )
                        .mediaMenu(MenuTarget(serie.asMedia, season: season.seasonNumber, episode: episode.episodeNumber,
                                              complete: episode.complete, pourcent: episode.pourcent, progress: episode.progress))
                    }
                }
            } else {
                Placeholder().frame(height: 220)
            }
        }
    }
}

/// Picture of the season, its number of episodes and its overview
private struct SeasonBanner: View {
    let season: Season

    var body: some View {
        HStack(alignment: .top, spacing: 20) {
            ZStack(alignment: .bottom) {
                RemoteImage(path: season.posterUrl)
                if season.complete {
                    Color.black.opacity(0.5)
                } else if season.pourcent > 0 {
                    ProgressLine(fraction: season.pourcent / 100)
                }
            }
            .frame(width: 120, height: 180)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .lastTextBaseline, spacing: 10) {
                    Text(String.localizedStringWithFormat(L("serie_episodes_count"), season.episodes.count).uppercased())
                        .font(HTFont.condensed(30))
                    Text(String(season.releaseDate?.prefix(4) ?? "")).foregroundStyle(.secondary)
                }
                if !season.overview.isEmpty {
                    Text(season.overview).font(.callout).foregroundStyle(.secondary).lineLimit(6)
                }
            }
        }
        .foregroundStyle(Color.dBlack)
    }
}

/// MediaRow of the website: number, image, title, length, overview and progress. A click chooses the episode, the
/// play button (shown under the pointer) plays it
private struct EpisodeRow: View {
    let episode: Episode
    let subtitle: String
    let selected: Bool
    let onSelect: () -> Void
    let onPlay: () -> Void
    @Environment(\.accent) private var accent
    @State private var hovered = false

    var body: some View {
        Button(action: onSelect) {
            HStack(spacing: 16) {
                Text(String(episode.episodeNumber))
                    .font(HTFont.condensed(30))
                    .frame(width: 36, alignment: .leading)
                ZStack(alignment: .bottom) {
                    RemoteImage(path: episode.posterUrl)
                    if episode.complete {
                        Color.black.opacity(0.45)
                    } else if episode.pourcent > 0 {
                        ProgressLine(fraction: episode.pourcent / 100)
                    }
                    if hovered {
                        Image(systemName: "play.fill")
                            .font(.title3)
                            .foregroundStyle(.white)
                            .padding(12)
                            .glassEffect(.regular.tint(accent.opacity(0.6)), in: Circle())
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .transition(.opacity)
                    }
                }
                .frame(width: 192, height: 108)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(selected ? accent : .clear, lineWidth: 3) }
                .onTapGesture(perform: onPlay)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(episode.name).font(.headline).lineLimit(1)
                        if episode.complete {
                            Image(systemName: "eye.fill").font(.caption).foregroundStyle(.secondary)
                                .accessibilityLabel(L("media_set_watched"))
                        }
                    }
                    if !subtitle.isEmpty {
                        Text(subtitle).font(.subheadline).foregroundStyle(.secondary)
                    }
                    if !episode.overview.isEmpty {
                        Text(episode.overview).font(.callout).foregroundStyle(Color.dBlackLight).lineLimit(2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .foregroundStyle(Color.dBlack)
            .padding(10)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(selected ? accent.opacity(0.12) : Color.dBlack.opacity(hovered ? 0.06 : 0)))
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(CardButtonStyle())
        .onHover { hovered in withAnimation(.easeOut(duration: 0.15)) { self.hovered = hovered } }
        .accessibilityAction(named: L("media_watch"), onPlay)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
