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
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let media {
                    content(media)
                } else if failed {
                    ErrorView { Task { await load() } }.frame(maxWidth: .infinity)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 100)
                }
            }
            .padding(PAGE_PADDING)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(AppBackground(ambient: media?.backdropUrl))
        .navigationTitle(media?.title ?? "")
        .toolbar {
            if let media {
                ToolbarItem(placement: .principal) {
                    Picker(L("credits_title"), selection: $tab) {
                        Text(L("credits_info")).tag(CreditsTab.info)
                        Text("\(L("credits_cast")) \(media.fullCast.count)").tag(CreditsTab.cast)
                        Text("\(L("credits_crew")) \(media.fullCrew.count)").tag(CreditsTab.crew)
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .fixedSize()
                }
            }
        }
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
        BigTitle(title: media.title, exponent: media.year)
        if tab == .info {
            Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 24, verticalSpacing: 14) {
                ForEach(media.facts) { fact in
                    GridRow {
                        Text(fact.name).font(.headline).foregroundStyle(.secondary)
                        Text(fact.value).textSelection(.enabled)
                    }
                }
            }
            .foregroundStyle(Color.dBlack)
        } else {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 320), spacing: 16, alignment: .top)], spacing: 16) {
                ForEach(tab == .cast ? media.fullCast : media.fullCrew) { credit in
                    PersonCard(person: credit.person, role: credit.role)
                }
            }
        }
    }
}
