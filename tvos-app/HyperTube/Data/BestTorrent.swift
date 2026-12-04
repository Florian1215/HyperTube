import Foundation

// Port of getBestTorrent (src/utils/getBestTorrent.tsx)
private struct SizeRange {
    let min: Double
    let ideal: Double
    let max: Double
}

private let movieSize = SizeRange(min: 1.5, ideal: 2.5, max: 3.5)
private let episodeSize = SizeRange(min: 0.3, ideal: 1.0, max: 1.5)

private let statusScore = ["completed": 3000.0, "transcoding": 2000, "downloading": 1000]
private let qualityScore = ["2160p": 100.0, "1080p": 70, "720p": 40, "480p": 20]
private let languageScore = ["MULTI": 30.0, "TRUEFRENCH": 25, "FRENCH": 20, "VOSTFR": 10, "VO": 0]

private func expectedSize(_ torrent: Torrent, isSeries: Bool, episodeCount: Int?) -> SizeRange? {
    if !isSeries { return movieSize }
    if !torrent.isSeasonPack { return episodeSize }
    guard let count = episodeCount, count > 0 else { return nil }
    let n = Double(count)
    return SizeRange(min: episodeSize.min * n, ideal: episodeSize.ideal * n, max: episodeSize.max * n)
}

func bestTorrent(_ torrents: [Torrent]?, isSeries: Bool, episodeCount: Int?) -> Torrent? {
    guard let torrents, !torrents.isEmpty else { return nil }

    func rank(strictSize: Bool) -> [(Torrent, Double)] {
        torrents.compactMap { torrent in
            let expected = expectedSize(torrent, isSeries: isSeries, episodeCount: episodeCount)
            let status = statusScore[torrent.status] ?? 0
            if strictSize, let expected, status == 0, torrent.size < expected.min || torrent.size > expected.max {
                return nil
            }
            let sizeScore = expected.map { 30 * (1 - Swift.min(1, abs(torrent.size - $0.ideal) / ($0.max - $0.min))) } ?? 0
            let seedScore = log10(Double(torrent.seeders) + 1) * 30
            let score = status + (qualityScore[torrent.quality ?? ""] ?? 0) + (languageScore[torrent.language ?? ""] ?? 0) + seedScore + sizeScore
            return (torrent, score)
        }
    }

    // When every torrent has an unexpected size (e.g. a finale only released in big files), still pick the best one
    let strict = rank(strictSize: true)
    return (strict.isEmpty ? rank(strictSize: false) : strict).max { $0.1 < $1.1 }?.0
}
