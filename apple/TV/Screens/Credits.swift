import SwiftUI

private enum CreditsTab {
    case info, cast, crew
}

struct CreditsView: View {
    let type: String
    let id: String
    @Environment(AppModel.self) private var app
    @State private var media: MediaDetails?
    @State private var failed = false
    @State private var tab = CreditsTab.info

    var body: some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 50) {
                TopBar()
                if let media {
                    content(media)
                } else if failed {
                    ErrorMessage { Task { await load() } }
                } else {
                    Placeholder(radius: 40).frame(height: 400)
                }
            }
        }
        .scrollClipDisabled()
        .background(AppBackground(ambient: media?.backdropUrl))
        .task { if media == nil { await load() } }
    }

    private func load() async {
        failed = false
        do {
            media = try await app.repository.media(type, id)
        } catch {
            failed = !error.isCancellation
        }
    }

    @ViewBuilder
    private func content(_ media: MediaDetails) -> some View {
        let cast = media.fullCast, crew = media.fullCrew
        let columns = Array(repeating: GridItem(.flexible(), spacing: 40, alignment: .top), count: 3)

        BigTitle(title: media.title, exponent: media.year)
        HStack(spacing: 20) {
            GlassChip(title: L("credits_info"), selected: tab == .info) { tab = .info }
            GlassChip(title: L("credits_cast"), count: cast.count, selected: tab == .cast) { tab = .cast }
            GlassChip(title: L("credits_crew"), count: crew.count, selected: tab == .crew) { tab = .crew }
        }
        .focusSection()
        if tab == .info {
            if !media.summary.isEmpty {
                FactCard(fact: Fact(name: L("media_synopsis"), value: media.summary))
            }
            LazyVGrid(columns: columns, spacing: 40) {
                ForEach(media.facts) { FactCard(fact: $0) }
            }
        } else {
            LazyVGrid(columns: columns, spacing: 50) {
                ForEach(tab == .cast ? cast : crew) { credit in
                    PersonCard(person: credit.person, role: credit.role) { app.open(.person(id: credit.person.id)) }
                }
            }
        }
    }
}

private struct FactCard: View {
    let fact: Fact

    var body: some View {
        Button {} label: {
            VStack(alignment: .leading, spacing: 10) {
                Text(fact.name).font(HTText.label)
                Text(fact.value).font(HTText.body).multilineTextAlignment(.leading)
            }
            .foregroundStyle(Color.dBlack)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(30)
        }
        .buttonStyle(GlassRowStyle(radius: 32, focusScale: 1.01))
    }
}
