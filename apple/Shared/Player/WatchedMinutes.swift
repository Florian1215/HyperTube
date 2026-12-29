import Foundation

struct WatchedMinutes {
    private static let maxStep = 3.0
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
