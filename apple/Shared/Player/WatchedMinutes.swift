import Foundation

/// The minutes really played since the player was opened, from 0. The API decides with them whether the video is watched
struct WatchedMinutes {
    /// Between two positions in seconds: more is a move in the video
    private static let maxStep = 3.0
    /// Different seconds played for a minute to be watched
    private static let minuteWatched = 30

    private var position: Double?
    private var seconds: Set<Int> = []

    var minutes: [Int] {
        Dictionary(grouping: seconds) { $0 / 60 }.filter { $0.value.count >= Self.minuteWatched }.keys.sorted()
    }

    mutating func track(_ newPosition: Double) {
        let last = position ?? newPosition
        let step = newPosition - last
        if step > 0 && step <= Self.maxStep {
            seconds.formUnion(Int(last.rounded(.down))..<Int(newPosition.rounded(.down)))
        }
        position = newPosition
    }
}
