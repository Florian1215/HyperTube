import SwiftUI

/// Port of src/app/page.tsx: the featured medias in the hero, then the rows of the website
struct HomeView: View {
    @Environment(AppModel.self) private var app
    @State private var model = HomeModel()
    @State private var heroIndex = 0

    var body: some View {
        let heroes = model.featured.map { Array($0.prefix(5)) }

        ScrollView(.vertical) {
            VStack(alignment: .leading, spacing: 36) {
                Hero(medias: heroes, index: $heroIndex)
                if model.error {
                    ErrorView { Task { await model.load(app) } }
                }
                if !model.friends.isEmpty {
                    MediaShelf(title: L("home_friends_activity"), medias: model.friends.compactMap(\.first), showEpisode: true, showProgress: false, onShowAll: {
                        seeAll(model.friends[0][0].type, SEARCH_FRIENDS)
                    })
                }
                if !model.continueWatching.isEmpty {
                    MediaShelf(title: L("home_continue_watching"), medias: model.continueWatching, showEpisode: true, onShowAll: {
                        seeAll(model.continueWatching[0].type, SEARCH_CONTINUE)
                    })
                }
                if model.featured == nil || model.featured!.count > 5 {
                    MediaShelf(title: L("home_featured"), medias: model.featured.map { Array($0.dropFirst(5).prefix(10)) }, onShowAll: {
                        seeAll(MOVIES, SEARCH_FEATURED)
                    })
                }
                MediaShelf(title: L("home_popular"), medias: model.popular, onShowAll: {
                    seeAll(model.popular?.first?.type ?? MOVIES, SEARCH_POPULAR)
                })
                MediaShelf(title: L("home_most_rated"), medias: model.mostRated, onShowAll: {
                    seeAll(MOVIES, SEARCH_TOP_RATED)
                })
                if !model.comingSoon.isEmpty {
                    MediaShelf(title: L("home_coming_soon"), medias: model.comingSoon, showEpisode: true, showProgress: false,
                               label: { formatDate($0.releaseDate) }, onShowAll: {
                        seeAll(model.comingSoon[0].type, SEARCH_UPCOMING)
                    })
                }
                if !model.directStream.isEmpty {
                    MediaShelf(title: L("home_direct_stream"), medias: model.directStream, onShowAll: {
                        seeAll(model.directStream[0].type, SEARCH_DIRECTSTREAM)
                    })
                }
                ColorsBar(height: 6)
                    .padding(.horizontal, PAGE_PADDING)
                    .padding(.bottom, 28)
            }
        }
        .background(AppBackground())
        .navigationTitle(L("mac_home"))
        .toolbarTitleDisplayMode(.inlineLarge)
        .task(id: app.changes) { await model.load(app) }
    }

    private func seeAll(_ type: String, _ query: String) {
        app.open(.search(type: type, query: query))
    }
}

/* -------------------------------------------------------- HERO ----------------------------------------------------- */
/// The featured medias, sliding every 6 seconds like the website (not while the pointer is over it). The backdrop
/// extends under the sidebar of glass, the title and the buttons sit on a pane of glass
private struct Hero: View {
    let medias: [Media]?
    @Binding var index: Int
    @Environment(AppModel.self) private var app
    @State private var hovered = false

    var body: some View {
        if let medias, !medias.isEmpty {
            let current = medias[index % medias.count]
            ZStack(alignment: .bottomLeading) {
                RemoteImage(path: current.backdropUrl)
                    .id(current.listKey)
                    .transition(.opacity)
                    .frame(height: 480)
                    .frame(maxWidth: .infinity)
                    .clipped()
                    .backgroundExtensionEffect()
                    .overlay {
                        LinearGradient(colors: [.clear, .clear, .black.opacity(0.7)], startPoint: .top, endPoint: .bottom)
                            .allowsHitTesting(false)
                    }
                    .onTapGesture { open(current) }
                    .accessibilityHidden(true)

                HStack(alignment: .bottom) {
                    VStack(alignment: .leading, spacing: 14) {
                        Text(current.title.uppercased())
                            .font(HTFont.condensed(64))
                            .lineLimit(2)
                            .minimumScaleFactor(0.6)
                            .foregroundStyle(.white)
                            .shadow(color: .black.opacity(0.4), radius: 12)
                            .id("title-\(current.listKey)")
                            .transition(.opacity)
                            .accessibilityAddTraits(.isHeader)
                        GlassEffectContainer(spacing: 12) {
                            HStack(spacing: 12) {
                                Button {
                                    app.open(.media(type: current.type, id: current.id, play: true))
                                } label: {
                                    Label(L("media_watch"), systemImage: "play.fill").padding(.horizontal, 6)
                                }
                                .buttonStyle(.glassProminent)
                                Button {
                                    open(current)
                                } label: {
                                    Label(L("media_synopsis"), systemImage: "info.circle")
                                }
                                .buttonStyle(.glass)
                            }
                            .controlSize(.extraLarge)
                        }
                    }
                    Spacer(minLength: 24)
                    if medias.count > 1 {
                        pager(medias.count)
                    }
                }
                .padding(.horizontal, PAGE_PADDING)
                .padding(.bottom, 28)
            }
            .mediaMenu(MenuTarget(current))
            .onHover { hovered = $0 }
            .task(id: "\(index)-\(hovered)") {
                guard medias.count > 1, !hovered else { return }
                try? await Task.sleep(for: .seconds(6))
                if !Task.isCancelled { slide(1, count: medias.count) }
            }
        } else {
            Placeholder(radius: 0)
                .frame(height: 480)
                .frame(maxWidth: .infinity)
        }
    }

    /// Previous / next and the dots of the slides on a capsule of glass
    private func pager(_ count: Int) -> some View {
        HStack(spacing: 12) {
            Button { slide(-1, count: count) } label: { Image(systemName: "chevron.left") }
                .buttonStyle(.plain)
            HStack(spacing: 6) {
                ForEach(0..<count, id: \.self) { i in
                    Capsule()
                        .fill(i == index % count ? Color.white : Color.white.opacity(0.4))
                        .frame(width: i == index % count ? 18 : 6, height: 6)
                        .onTapGesture { withAnimation(.smooth(duration: 0.6)) { index = i } }
                }
            }
            Button { slide(1, count: count) } label: { Image(systemName: "chevron.right") }
                .buttonStyle(.plain)
        }
        .font(.body.weight(.semibold))
        .foregroundStyle(.white)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .glassEffect(.regular.tint(.black.opacity(0.15)).interactive(), in: Capsule())
    }

    private func open(_ media: Media) {
        app.open(.media(type: media.type, id: media.id))
    }

    private func slide(_ side: Int, count: Int) {
        withAnimation(.smooth(duration: 0.6)) {
            index = (index + side + count) % count
        }
    }
}
