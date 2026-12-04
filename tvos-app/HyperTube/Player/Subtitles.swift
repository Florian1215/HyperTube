import UIKit

/// The subtitles of tracks.json, WebVTT files written next to the playlist by the transcoder. AVPlayer only shows the
/// subtitles of the playlist, so the app reads and draws them over the video. The files grow while transcoding: the one
/// shown is read again every 20 seconds. The language chosen is restored next time, like the website
@MainActor
final class SubtitleRenderer {
    struct Option {
        let index: Int
        let track: SubtitleTrack
        let label: String
    }

    var onChange: () -> Void = {}
    private(set) var options: [Option] = []
    private(set) var selected: Int?

    private let streamDir: URL
    private let api: APIClient
    private let label = UILabel()
    private var cues: [Cue] = []
    private var reloadTask: Task<Void, Never>?
    private var lastPosition = 0.0

    private static let languageKey = "subtitleLang"
    private static let off = "off"

    init(streamDir: URL, api: APIClient) {
        self.streamDir = streamDir
        self.api = api
        label.numberOfLines = 0
        label.textAlignment = .center
        label.textColor = .white
        label.font = HTFont.uiBold(52)
        label.layer.shadowColor = UIColor.black.cgColor
        label.layer.shadowOpacity = 0.9
        label.layer.shadowRadius = 6
        label.layer.shadowOffset = CGSize(width: 0, height: 2)
        label.translatesAutoresizingMaskIntoConstraints = false
    }

    func attach(to view: UIView) {
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            label.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, multiplier: 0.8),
            label.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -90),
        ])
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
        label.text = nil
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
        let text = cues.first { $0.start <= position && position < $0.end }?.text
        if label.text != text {
            label.text = text
        }
    }

    func stop() {
        reloadTask?.cancel()
        label.removeFromSuperview()
    }

    /// Menu of the transport bar: off, then the tracks
    func menu() -> UIMenu? {
        guard !options.isEmpty else { return nil }
        let off = UIAction(title: L("player_subtitles_off"), state: selected == nil ? .on : .off) { [weak self] _ in self?.select(nil) }
        let tracks = options.map { option in
            UIAction(title: option.label, state: selected == option.index ? .on : .off) { [weak self] _ in self?.select(option.index) }
        }
        return UIMenu(title: L("player_subtitles"), image: UIImage(systemName: "captions.bubble"), options: .singleSelection, children: [off] + tracks)
    }

    /// getTrackLabel of the website: language name, then the details that are not already in it
    private static func label(_ track: SubtitleTrack, index: Int) -> String {
        let name = displayLanguage(track.language) ?? L("player_track", index + 1)
        let details = [track.title, track.forced ? L("player_forced") : ""].filter { !$0.isEmpty && $0.lowercased() != name.lowercased() }
        return details.isEmpty ? name : "\(name) (\(details.joined(separator: ", ")))"
    }
}

struct Cue {
    let start: Double
    let end: Double
    let text: String
}

enum WebVTT {
    static func parse(_ text: String) -> [Cue] {
        var cues: [Cue] = []
        let blocks = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n\n")
        for block in blocks {
            let lines = block.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
            guard let timing = lines.firstIndex(where: { $0.contains("-->") }) else { continue }
            let parts = lines[timing].components(separatedBy: "-->")
            guard parts.count == 2, let start = time(parts[0]), let end = time(parts[1].split(separator: " ").first.map(String.init) ?? parts[1]) else { continue }
            let body = lines[(timing + 1)...].joined(separator: "\n")
                .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
                .replacingOccurrences(of: "&amp;", with: "&")
                .replacingOccurrences(of: "&lt;", with: "<")
                .replacingOccurrences(of: "&gt;", with: ">")
                .replacingOccurrences(of: "&nbsp;", with: " ")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !body.isEmpty {
                cues.append(Cue(start: start, end: end, text: body))
            }
        }
        return cues
    }

    /// "01:02:03.456" or "02:03.456"
    private static func time(_ value: String) -> Double? {
        let parts = value.trimmingCharacters(in: .whitespaces).split(separator: ":")
        guard parts.count >= 2, parts.count <= 3 else { return nil }
        var seconds = 0.0
        for part in parts {
            guard let number = Double(part.replacingOccurrences(of: ",", with: ".")) else { return nil }
            seconds = seconds * 60 + number
        }
        return seconds
    }
}
