import SwiftUI

struct MediaCard: View {
    let media: Media
    var showEpisode = false
    var showProgress = true
    var width: CGFloat = CARD_WIDTH
    var label: String? = nil
    var stars: Double? = nil
    var liked = false
    @Environment(AppModel.self) private var app

    var body: some View {
        Button {
            let friend = media.user != nil ? media.episode : nil
            app.open(.media(type: media.type, id: media.id, season: friend?.seasonNumber, episode: friend?.episodeNumber))
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                ZStack(alignment: .bottomLeading) {
                    RemoteImage(path: media.backdropUrl ?? media.posterUrl)
                    if showProgress && media.complete {
                        Color.black.opacity(0.45)
                        Image(systemName: "eye.fill")
                            .font(.caption)
                            .foregroundStyle(.white)
                            .padding(8)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                    }
                    if media.user != nil || stars != nil || liked {
                        HStack(spacing: 8) {
                            if let user = media.user {
                                ProfilePicture(user: user, size: 26)
                            }
                            if let stars = stars ?? media.stars {
                                Stars(value: stars, size: 11)
                            }
                            OpinionBadges(liked: liked || media.hasLike, size: 11).foregroundStyle(.white)
                        }
                        .padding(10)
                        .shadow(color: .black.opacity(0.6), radius: 4)
                    }
                    if showEpisode, let episode = media.episode {
                        Text(L("serie_season_episode", episode.seasonNumber, episode.episodeNumber))
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .glassEffect(.regular.tint(.black.opacity(0.25)), in: Capsule())
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                    }
                    if showProgress && !media.complete && media.pourcent > 0 {
                        ProgressLine(fraction: media.pourcent / 100)
                    }
                }
                .frame(width: width, height: width * 9 / 16)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(.white.opacity(0.18), lineWidth: 1) }
                .hoverLift()

                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(media.title).font(.headline).lineLimit(1)
                    if let caption = label ?? (media.year.isEmpty ? nil : media.year) {
                        Text(caption).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                .foregroundStyle(Color.dBlack)
                .frame(width: width, alignment: .leading)
            }
        }
        .buttonStyle(CardButtonStyle())
        .mediaMenu(MenuTarget(media, showEpisode: showEpisode))
        .accessibilityLabel([media.title, media.year].filter { !$0.isEmpty }.joined(separator: ", "))
    }
}

struct MediaShelf: View {
    let title: String
    let medias: [Media]?
    var showEpisode = false
    var showProgress = true
    var label: (Media) -> String? = { _ in nil }
    var onShowAll: (() -> Void)? = nil

    var body: some View {
        if medias?.isEmpty != true {
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: title, action: onShowAll)
                    .padding(.horizontal, PAGE_PADDING)
                ScrollView(.horizontal) {
                    LazyHStack(alignment: .top, spacing: 18) {
                        if let medias {
                            ForEach(unique(medias), id: \.listKey) { media in
                                MediaCard(media: media, showEpisode: showEpisode, showProgress: showProgress, label: label(media))
                            }
                        } else {
                            ForEach(0..<5, id: \.self) { _ in
                                Placeholder().frame(width: CARD_WIDTH, height: CARD_WIDTH * 9 / 16)
                            }
                        }
                    }
                    .padding(.horizontal, PAGE_PADDING)
                    .padding(.vertical, 12)
                }
                .scrollIndicators(.never)
                .scrollClipDisabled()
            }
        }
    }
}

struct MediaGrid: View {
    let medias: [Media]
    var showEpisode = false
    var hasMore = false
    var label: (Media) -> String? = { _ in nil }
    var stars: (Media) -> Double? = { _ in nil }
    var showsLikes = false
    var loadMore: () -> Void = {}

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 240, maximum: 340), spacing: 22, alignment: .top)], spacing: 26) {
            ForEach(medias, id: \.listKey) { media in
                GridCard(media: media, showEpisode: showEpisode, label: label(media), stars: stars(media), liked: showsLikes && media.liked)
            }
            if hasMore {
                ProgressView().controlSize(.small).onAppear(perform: loadMore)
            }
        }
    }
}

private struct GridCard: View {
    let media: Media
    let showEpisode: Bool
    let label: String?
    let stars: Double?
    let liked: Bool

    var body: some View {
        GeometryReader { geometry in
            MediaCard(media: media, showEpisode: showEpisode, width: geometry.size.width, label: label, stars: stars, liked: liked)
        }
        .aspectRatio(16 / 9, contentMode: .fit)
        .padding(.bottom, 28)
    }
}

extension View {
    func mediaMenu(_ target: MenuTarget) -> some View {
        modifier(MediaMenuModifier(target: target))
    }
}

private struct MediaMenuModifier: ViewModifier {
    let target: MenuTarget
    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
        content.contextMenu {
            let media = target.media
            Button(L("media_watch"), systemImage: "play") {
                app.open(.media(type: media.type, id: media.id, play: true, season: target.season, episode: target.episode))
            }
            if app.user != nil {
                Divider()
                MediaMenuItems(target: target, app: app)
            }
        }
    }
}

struct FeatureSheet: View {
    let media: Media
    var details: MediaDetails?
    let onDismiss: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.accent) private var accent
    @State private var loaded: MediaDetails?
    @State private var feature = true
    @State private var backdrop: String?
    @State private var saving = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text(L("feature_title")).font(.title2.bold())
            Toggle(L("feature_toggle"), isOn: $feature).toggleStyle(.switch)
            Text(L("feature_choose_backdrop")).font(.headline)
            if let current = loaded {
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 200), spacing: 14)], spacing: 14) {
                        ForEach(current.backdropsUrl.isEmpty ? [current.backdropUrl].compactMap { $0 } : current.backdropsUrl, id: \.self) { url in
                            Button { backdrop = url } label: {
                                RemoteImage(path: url)
                                    .aspectRatio(16 / 9, contentMode: .fit)
                                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                    .overlay {
                                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                                            .strokeBorder(url == backdrop ? accent : .clear, lineWidth: 3)
                                    }
                                    .overlay(alignment: .topTrailing) {
                                        if url == backdrop {
                                            Image(systemName: "checkmark.circle.fill")
                                                .font(.title2)
                                                .foregroundStyle(.white, accent)
                                                .padding(8)
                                        }
                                    }
                            }
                            .buttonStyle(CardButtonStyle())
                            .accessibilityAddTraits(url == backdrop ? .isSelected : [])
                        }
                    }
                    .padding(4)
                }
                .frame(minHeight: 260)
            } else {
                Placeholder().frame(height: 260)
            }
            HStack {
                Spacer()
                Button(L("cancel"), role: .cancel, action: onDismiss)
                    .keyboardShortcut(.cancelAction)
                Button(L("feature_save")) { save() }
                    .buttonStyle(.glassProminent)
                    .keyboardShortcut(.defaultAction)
                    .disabled(loaded == nil || saving)
            }
        }
        .padding(24)
        .frame(width: 720, height: 560)
        .task {
            if let details {
                apply(details)
                return
            }
            do {
                apply(try await app.repository.media(media.type, media.id))
            } catch {
                app.notify(app.errorText(error))
                onDismiss()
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
