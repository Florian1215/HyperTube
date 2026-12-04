import SwiftUI

/// Same sections as the home page of the website (src/app/page.tsx)
@MainActor
@Observable
final class HomeModel {
    /// nil while loading
    var featured: [Media]?
    var popular: [Media]?
    var mostRated: [Media]?
    var continueWatching: [Media] = []
    var comingSoon: [Media] = []
    var directStream: [Media] = []
    var friends: [[Media]] = []
    var error = false
    @ObservationIgnored private var seed = UInt64.random(in: 1...UInt64.max)

    func load(_ app: AppModel) async {
        let repository = app.repository
        let user = app.user

        @Sendable func list(_ type: String, _ query: String?) async -> [Media]? {
            try? await repository.medias(type, query: query).results
        }

        async let featuredMovies = list(MOVIES, SEARCH_FEATURED)
        async let featuredSeries = list(SERIES, SEARCH_FEATURED)
        async let movies = list(MOVIES, nil)
        async let series = list(SERIES, nil)
        async let topRated = list(MOVIES, SEARCH_TOP_RATED)
        async let streamMovies = list(MOVIES, SEARCH_DIRECTSTREAM)
        async let streamSeries = list(SERIES, SEARCH_DIRECTSTREAM)
        async let continueWatching = user != nil ? ((try? await repository.continueWatching(user!.id)) ?? []) : []
        async let comingSoon = user != nil ? ((try? await repository.comingSoon(user!.id)) ?? []) : []
        async let friends = user != nil ? ((try? await repository.followingActivity()) ?? []) : []

        let (fm, fs, mv, sr, tr, sm, ss) = await (featuredMovies, featuredSeries, movies, series, topRated, streamMovies, streamSeries)
        let (cw, cs, fr) = await (continueWatching, comingSoon, friends)
        guard !Task.isCancelled else { return }

        var random = SeededRandom(seed: seed)
        featured = (notWatched(fm) + notWatched(fs)).sorted { ($0.featureAt ?? "") > ($1.featureAt ?? "") }
        popular = (notWatched(mv) + notWatched(sr)).shuffled(using: &random)
        mostRated = notWatched(tr).shuffled(using: &random)
        self.continueWatching = cw
        self.comingSoon = cs
        directStream = (notWatched(sm) + notWatched(ss)).sorted { ($0.lastWatchedAt ?? "") > ($1.lastWatchedAt ?? "") }
        self.friends = groupActivities(fr.filter { $0.backdropUrl?.isEmpty == false })
        error = fm == nil && mv == nil
    }

    private func notWatched(_ medias: [Media]?) -> [Media] {
        (medias ?? []).filter { !$0.complete && $0.backdropUrl?.isEmpty == false }
    }
}

/// The same shuffle between two loads, so the rows do not change under the user after a change of progress
struct SeededRandom: RandomNumberGenerator {
    private var state: UInt64

    init(seed: UInt64) {
        state = seed
    }

    mutating func next() -> UInt64 {
        state &+= 0x9E3779B97F4A7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
        z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
        return z ^ (z >> 31)
    }
}

struct HomeView: View {
    @Environment(AppModel.self) private var app
    @State private var model = HomeModel()
    @State private var heroIndex = 0
    @FocusState private var heroFocused: Bool
    @State private var heroFocusedOnce = false

    var body: some View {
        let heroes = model.featured.map { Array($0.prefix(5)) }

        ScrollView(.vertical) {
            LazyVStack(alignment: .leading, spacing: 70) {
                TopBar()
                Hero(medias: heroes, index: $heroIndex, focus: $heroFocused)
                if model.error {
                    ErrorMessage { Task { await model.load(app) } }
                }
                if !model.friends.isEmpty {
                    Row(title: L("home_friends_activity"), onSeeAll: { seeAll(model.friends[0][0].type, SEARCH_FRIENDS) }) {
                        ForEach(model.friends, id: \.first!.listKey) { stack in
                            FriendStack(stack: stack)
                        }
                    }
                }
                if !model.continueWatching.isEmpty {
                    MediaRow(title: L("home_continue_watching"), medias: model.continueWatching, showEpisode: true) {
                        seeAll(model.continueWatching[0].type, SEARCH_CONTINUE)
                    }
                }
                if model.featured == nil || model.featured!.count > 5 {
                    MediaRow(title: L("home_featured"), medias: model.featured.map { Array($0.dropFirst(5).prefix(5)) }) { seeAll(MOVIES, SEARCH_FEATURED) }
                }
                if model.popular?.isEmpty != true {
                    MediaRow(title: L("home_popular"), medias: model.popular) { seeAll(model.popular?.first?.type ?? MOVIES, SEARCH_POPULAR) }
                }
                if model.mostRated?.isEmpty != true {
                    MediaRow(title: L("home_most_rated"), medias: model.mostRated) { seeAll(MOVIES, SEARCH_TOP_RATED) }
                }
                if !model.comingSoon.isEmpty {
                    MediaRow(title: L("home_coming_soon"), medias: model.comingSoon, showEpisode: true, showProgress: false, label: { formatDate($0.releaseDate) }) {
                        seeAll(model.comingSoon[0].type, SEARCH_UPCOMING)
                    }
                }
                if !model.directStream.isEmpty {
                    MediaRow(title: L("home_direct_stream"), medias: model.directStream) { seeAll(model.directStream[0].type, SEARCH_DIRECTSTREAM) }
                }
                ColorsBar().padding(.top, 20)
            }
        }
        .scrollClipDisabled()
        .background(AppBackground(ambient: heroes.flatMap { $0.isEmpty ? nil : $0[heroIndex % $0.count].backdropUrl }))
        .task(id: app.changes) { await model.load(app) }
        // The hero gets the focus when the page opens, once its content is there
        .onChange(of: model.featured?.isEmpty == false) { _, ready in
            guard ready && !heroFocusedOnce else { return }
            heroFocusedOnce = true
            Task {
                try? await Task.sleep(for: .milliseconds(150))
                heroFocused = true
            }
        }
    }

    private func seeAll(_ type: String, _ query: String) {
        app.open(.search(type: type, query: query))
    }
}

/* -------------------------------------------------------- ROWS ----------------------------------------------------- */
/// A section of the home page: its title, then a row of cards scrolled by the remote, ended by the card opening the
/// whole list ("see all" of the website)
struct Row<Content: View>: View {
    let title: String
    let onSeeAll: (() -> Void)?
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(title: title)
            ScrollView(.horizontal) {
                LazyHStack(alignment: .center, spacing: 44) {
                    content()
                    if let onSeeAll {
                        SeeAllCard(action: onSeeAll)
                    }
                }
                .padding(.vertical, 40)
            }
            .scrollClipDisabled()
            .focusSection()
        }
    }
}

struct MediaRow: View {
    let title: String
    let medias: [Media]?
    var showEpisode = false
    var showProgress = true
    var label: (Media) -> String? = { _ in nil }
    let onSeeAll: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        Row(title: title, onSeeAll: medias == nil ? nil : onSeeAll) {
            if let medias {
                // The same media can come back for another episode: a key used twice breaks the row
                ForEach(unique(medias), id: \.listKey) { media in
                    MediaCard(media: media, showEpisode: showEpisode, showProgress: showProgress, label: label(media)) {
                        app.open(.media(type: media.type, id: media.id))
                    }
                    .frame(width: CARD_WIDTH)
                }
            } else {
                ForEach(0..<4, id: \.self) { _ in
                    Placeholder().frame(width: CARD_WIDTH, height: CARD_WIDTH * 0.7)
                }
            }
        }
    }
}

func unique(_ medias: [Media]) -> [Media] {
    var seen = Set<String>()
    return medias.filter { seen.insert($0.listKey).inserted }
}

/* -------------------------------------------------------- HERO ----------------------------------------------------- */
/// Featured medias, auto slide every 6 seconds. The whole hero is focusable: OK opens the media, left/right change the slide
private struct Hero: View {
    let medias: [Media]?
    @Binding var index: Int
    var focus: FocusState<Bool>.Binding
    @Environment(AppModel.self) private var app
    /// 1 slides from the right, -1 from the left
    @State private var direction = 1

    var body: some View {
        if let medias, !medias.isEmpty {
            let current = medias[index % medias.count]
            Button {
                app.open(.media(type: current.type, id: current.id))
            } label: {
                ZStack(alignment: .bottom) {
                    RemoteImage(path: current.backdropUrl)
                        .id(current.listKey)
                        .transition(.asymmetric(insertion: .move(edge: direction > 0 ? .trailing : .leading),
                                                removal: .move(edge: direction > 0 ? .leading : .trailing)))
                    LinearGradient(colors: [.clear, .clear, .black.opacity(0.85)], startPoint: .top, endPoint: .bottom)
                    VStack(spacing: 30) {
                        Text(current.title.uppercased())
                            .font(HTText.hero)
                            .foregroundStyle(.white)
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                            .minimumScaleFactor(0.6)
                            .frame(maxWidth: 1200)
                            .id("title-\(current.listKey)")
                            .transition(.opacity)
                        if medias.count > 1 {
                            HStack(spacing: 14) {
                                ForEach(medias.indices, id: \.self) { i in
                                    Capsule()
                                        .fill(i == index % medias.count ? Color.white : Color.white.opacity(0.4))
                                        .frame(width: i == index % medias.count ? 40 : 12, height: 12)
                                }
                            }
                            .padding(.horizontal, 22)
                            .padding(.vertical, 14)
                            .glassCaption(radius: 30)
                        }
                    }
                    .padding(.bottom, 44)
                }
                .frame(maxWidth: .infinity)
                .aspectRatio(HERO_RATIO, contentMode: .fit)
                .clipped()
            }
            .buttonStyle(GlassCardStyle(radius: 48, focusScale: 1.015))
            .focused(focus)
            .mediaMenu(MenuTarget(current))
            .onMoveCommand { move in
                guard medias.count > 1 else { return }
                switch move {
                case .left: slide(-1, count: medias.count)
                case .right: slide(1, count: medias.count)
                default: break
                }
            }
            // Automatic slider like the website, the timer restarts after each slide
            .task(id: index) {
                guard medias.count > 1 else { return }
                try? await Task.sleep(for: .seconds(6))
                if !Task.isCancelled {
                    slide(1, count: medias.count)
                }
            }
        } else {
            Placeholder(radius: 48)
                .frame(maxWidth: .infinity)
                .aspectRatio(HERO_RATIO, contentMode: .fit)
        }
    }

    private func slide(_ side: Int, count: Int) {
        direction = side
        withAnimation(.smooth(duration: 0.6)) {
            index = (index + side + count) % count
        }
    }
}

/* ------------------------------------------------------- FRIENDS --------------------------------------------------- */
/// Port of FriendActivityCard: the episodes seen by the same friends are stacked, the focused one comes to the front
/// (the hover on the website)
private struct FriendStack: View {
    let stack: [Media]
    @Environment(AppModel.self) private var app
    @FocusState private var focused: Int?
    private let offset: CGFloat = 90

    var body: some View {
        let episodes = uniqueEpisodes
        let users = stack.compactMap(\.user).reduce(into: [User]()) { list, user in
            if !list.contains(where: { $0.id == user.id }) { list.append(user) }
        }

        ZStack(alignment: .topLeading) {
            ForEach(Array(episodes.enumerated()), id: \.element.listKey) { index, episode in
                MediaCard(media: episode, showEpisode: true, showProgress: false, textOnFocus: true) {
                    app.open(.media(type: episode.type, id: episode.id))
                }
                .frame(width: CARD_WIDTH)
                .focused($focused, equals: index)
                .overlay(alignment: .bottomLeading) {
                    if index == 0 {
                        AvatarStack(users: Array(users.prefix(6)), size: 52)
                            .padding(18)
                            .opacity(focused == nil || focused == 0 ? 1 : 0)
                            .allowsHitTesting(false)
                    }
                }
                .padding(.leading, offset * CGFloat(index))
                .zIndex(focused == index ? 100 : Double(episodes.count - index))
            }
        }
        .frame(width: CARD_WIDTH + offset * CGFloat(episodes.count - 1), alignment: .leading)
        .animation(.spring(response: 0.3, dampingFraction: 0.8), value: focused)
    }

    private var uniqueEpisodes: [Media] {
        var seen = Set<String>()
        return stack.filter { seen.insert(activityKey($0)).inserted }
    }
}
