import Foundation
import Observation

/// The subtitles of tracks.json, WebVTT files written next to the playlist by the transcoder. AVPlayer only shows the
/// subtitles of the playlist, so the app reads them and gives the text of the moment to draw over the video. The files
/// grow while transcoding: the one shown is read again every 20 seconds. The language chosen is restored next time,
/// like the website
@MainActor
@Observable
final class SubtitleStore {
    struct Option: Identifiable {
        let index: Int
        let track: SubtitleTrack
        let label: String

        var id: Int { index }
    }

    private(set) var options: [Option] = []
    private(set) var selected: Int?
    /// Text of the cue of the moment
    private(set) var text: String?
    /// The options or the selection changed (menus of the player)
    @ObservationIgnored var onChange: () -> Void = {}
    @ObservationIgnored var onText: (String?) -> Void = { _ in }

    @ObservationIgnored private let streamDir: URL
    @ObservationIgnored private let api: APIClient
    @ObservationIgnored private var cues: [Cue] = []
    @ObservationIgnored private var reloadTask: Task<Void, Never>?
    @ObservationIgnored private var lastPosition = 0.0

    private static let languageKey = "subtitleLang"
    private static let off = "off"

    init(streamDir: URL, api: APIClient) {
        self.streamDir = streamDir
        self.api = api
    }

    /// Reads tracks.json (it may not be there yet: 4 seconds at most), then restores the language chosen last time
    func load() async {
        let tracks = await withTaskGroup(of: StreamTracks?.self) { group in
            group.addTask { [api, streamDir] in await Repository(api: api).streamTracks(streamDir) }
            group.addTask {
                try? await Task.sleep(for: .seconds(4))
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
        options = (tracks?.subtitles ?? []).enumerated().map { index, track in
            Option(index: index, track: track, label: Self.label(track, index: index))
        }.sorted { $0.label < $1.label }
        onChange()

        guard let saved = UserDefaults.standard.string(forKey: Self.languageKey), saved != Self.off else { return }
        let sameLanguage = options.filter { $0.track.language == saved }
        if let option = sameLanguage.first(where: { !$0.track.forced }) ?? sameLanguage.first {
            select(option.index, remember: false)
        }
    }

    func select(_ index: Int?, remember: Bool = true) {
        selected = index
        cues = []
        setText(nil)
        reloadTask?.cancel()
        if remember {
            let language = index.flatMap { i in options.first { $0.index == i } }?.track.language
            UserDefaults.standard.set(language.flatMap { $0.isEmpty ? nil : $0 } ?? Self.off, forKey: Self.languageKey)
        }
        onChange()
        guard let option = options.first(where: { $0.index == index }) else { return }
        let url = streamDir.appendingPathComponent(option.track.file)
        reloadTask = Task { [weak self] in
            while !Task.isCancelled {
                if let data = try? await self?.api.file(url), let text = String(data: data, encoding: .utf8) {
                    let cues = WebVTT.parse(text)
                    guard !Task.isCancelled, let self else { return }
                    self.cues = cues
                    self.update(self.lastPosition)
                }
                try? await Task.sleep(for: .seconds(20))
            }
        }
    }

    func update(_ position: Double) {
        lastPosition = position
        setText(cues.first { $0.start <= position && position < $0.end }?.text)
    }

    func stop() {
        reloadTask?.cancel()
    }

    private func setText(_ text: String?) {
        guard text != self.text else { return }
        self.text = text
        onText(text)
    }

    /// getTrackLabel of the website: language name, then the details that are not already in it
    private static func label(_ track: SubtitleTrack, index: Int) -> String {
        let name = displayLanguage(track.language) ?? L("player_track", index + 1)
        let details = [track.title, track.forced ? L("player_forced") : ""].filter { !$0.isEmpty && $0.lowercased() != name.lowercased() }
        return details.isEmpty ? name : "\(name) (\(details.joined(separator: ", ")))"
    }
}
