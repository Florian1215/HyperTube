import AVFoundation
import Observation

private let maxPlaybackThreshold = 5.0 * 60
private let playbackThresholdShare = 0.2
private let RESUME_MARGIN = 5.0
private let RESUME_ANNOUNCE_SECONDS = 15.0

@MainActor
@Observable
final class PlaybackSession {
    struct Config {
        let url: URL
        let startAt: Double
        let fromStart: Bool
        let runtimeMinutes: Int
        let title: String
        let subtitle: String?
        let artwork: String?
        let isEpisode: Bool
        let preferredAudio: String?
        let trackProgress: Bool
    }

    let config: Config
    @ObservationIgnored let player = AVPlayer()
    let subtitles: SubtitleStore
    private(set) var nextVisible = false
    private(set) var hasFollowing = false
    private(set) var resumePoint: Double?
    private(set) var resumeAnnounced = false
    private(set) var waitingResume = false

    @ObservationIgnored var hasNext: () -> Bool = { false }
    @ObservationIgnored var onProgress: (Double, Double, [Int], Double) async -> Bool = { _, _, _, _ in false }
    @ObservationIgnored var onNextShown: () -> Void = {}
    @ObservationIgnored var onEnded: () -> Void = {}
    @ObservationIgnored var onError: (String) -> Void = { _ in }

    @ObservationIgnored private var timeObserver: Any?
    @ObservationIgnored private var statusObservation: NSKeyValueObservation?
    @ObservationIgnored private var notifications: [NSObjectProtocol] = []
    @ObservationIgnored private var stopped = false
    @ObservationIgnored private var started = false
    @ObservationIgnored private var fullDuration: Double
    @ObservationIgnored private var finished = false
    @ObservationIgnored private var watchedMinutes = WatchedMinutes()
    @ObservationIgnored private var lastSent = 0.0
    @ObservationIgnored private var resumeTarget: Double?
    @ObservationIgnored private var resumeTask: Task<Void, Never>?

    init(config: Config, api: APIClient) {
        self.config = config
        fullDuration = Double(config.runtimeMinutes * 60)
        subtitles = SubtitleStore(streamDir: config.url.deletingLastPathComponent(), api: api)
    }

    func start(configure: (AVPlayerItem) -> Void = { _ in }) {
        let item = AVPlayerItem(url: config.url)
        configure(item)
        player.replaceCurrentItem(with: item)
        observe(item)
        Task { [weak self] in
            await self?.selectPreferredAudio(item)
            await self?.subtitles.load()
        }
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        clearResume()
        if let timeObserver {
            player.removeTimeObserver(timeObserver)
        }
        timeObserver = nil
        statusObservation?.invalidate()
        notifications.forEach(NotificationCenter.default.removeObserver)
        notifications = []
        subtitles.stop()
        player.pause()
        player.replaceCurrentItem(with: nil)
    }

    private func observe(_ item: AVPlayerItem) {
        statusObservation = item.observe(\.status) { [weak self] item, _ in
            let status = item.status
            let message = item.error?.localizedDescription ?? "AVPlayerItem.failed"
            Task { @MainActor in
                if status == .readyToPlay {
                    self?.begin()
                } else if status == .failed {
                    self?.fail(message)
                }
            }
        }
        let center = NotificationCenter.default
        notifications = [
            center.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.onEnded() }
            },
            center.addObserver(forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: item, queue: .main) { [weak self] notification in
                let error = notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
                MainActor.assumeIsolated { self?.fail(error?.localizedDescription ?? "AVPlayerItem.failedToPlayToEndTime") }
            },
        ]
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 5), queue: .main) { [weak self] time in
            MainActor.assumeIsolated { self?.tick(time.seconds) }
        }
    }

    private func begin() {
        guard !started, !stopped else { return }
        started = true
        guard config.startAt > 0 else { return begin(at: 0) }
        Task {
            for _ in 0..<30 where available == nil && !stopped {
                try? await Task.sleep(for: .milliseconds(100))
            }
            guard !stopped else { return }
            guard let available, available <= config.startAt else { return begin(at: config.startAt) }
            if config.fromStart {
                startFromBeginning()
            } else {
                hold(until: config.startAt)
            }
        }
    }

    func startFromBeginning() {
        resumeTask?.cancel()
        waitingResume = false
        waitForResume(config.startAt)
        begin(at: 0)
    }

    private func hold(until target: Double) {
        waitingResume = true
        resumeTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, !self.stopped else { return }
                if self.player.rate > 0 { return self.startFromBeginning() }
                if let available = self.available, available >= target + RESUME_MARGIN || self.isComplete {
                    self.waitingResume = false
                    return self.begin(at: available > target ? target : 0)
                }
                try? await Task.sleep(for: .seconds(2))
            }
        }
    }

    private var isComplete: Bool { player.currentItem?.duration.seconds.isFinite == true }

    private func begin(at position: Double) {
        let time = CMTime(seconds: position, preferredTimescale: 600)
        player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            Task { @MainActor in
                guard let self, !self.stopped else { return }
                self.player.play()
            }
        }
    }

    private var available: Double? {
        guard let item = player.currentItem else { return nil }
        if item.duration.seconds.isFinite, item.duration.seconds > 0 {
            return item.duration.seconds
        }
        guard let end = item.seekableTimeRanges.last?.timeRangeValue.end.seconds, end.isFinite, end > 0 else { return nil }
        return end
    }

    private func waitForResume(_ target: Double) {
        resumeTarget = target
        resumeTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, self.resumeTarget != nil else { return }
                if let available = self.available {
                    if available >= target + RESUME_MARGIN { break }
                    if self.isComplete { return self.clearResume() }
                }
                try? await Task.sleep(for: .seconds(2))
            }
            guard !Task.isCancelled else { return }
            self?.resumePoint = target
            self?.resumeAnnounced = true
            try? await Task.sleep(for: .seconds(RESUME_ANNOUNCE_SECONDS))
            guard !Task.isCancelled else { return }
            self?.resumeAnnounced = false
        }
    }

    func goToResumePoint() {
        guard let resumePoint else { return }
        player.seek(to: CMTime(seconds: resumePoint, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        player.play()
        clearResume()
    }

    private func clearResume() {
        resumeTask?.cancel()
        resumeTask = nil
        resumeTarget = nil
        if waitingResume { waitingResume = false }
        if resumePoint != nil { resumePoint = nil }
        if resumeAnnounced { resumeAnnounced = false }
    }

    private func fail(_ message: String) {
        guard !stopped else { return }
        onError(message)
    }

    private func selectPreferredAudio(_ item: AVPlayerItem) async {
        guard let language = config.preferredAudio,
              let group = try? await item.asset.loadMediaSelectionGroup(for: .audible) else { return }
        let options = AVMediaSelectionGroup.mediaSelectionOptions(from: group.options, filteredAndSortedAccordingToPreferredLanguages: [language])
        if let option = options.first {
            item.select(option, in: group)
        }
    }

    private var playbackThreshold: Double {
        min(maxPlaybackThreshold, fullDuration * playbackThresholdShare)
    }

    private func tick(_ position: Double) {
        guard !stopped, position.isFinite else { return }
        subtitles.update(position)

        if let duration = player.currentItem?.duration.seconds, duration.isFinite, duration > 0 {
            fullDuration = duration
        }
        watchedMinutes.track(position)
        if let resumeTarget, position >= resumeTarget {
            clearResume()
        }
        let seconds = position.rounded(.down)
        if config.trackProgress && !finished && fullDuration > 0 && seconds > playbackThreshold && abs(seconds - lastSent) >= 15 {
            let minutes = watchedMinutes.minutes
            if !minutes.isEmpty {
                lastSent = seconds
                let saved = max(seconds, (resumeTarget ?? 0).rounded(.down))
                let pourcent = min(100, (max(position, saved) / fullDuration * 100).rounded(.up))
                Task { [onProgress, fullDuration, weak self] in
                    if await onProgress(saved, pourcent, minutes, fullDuration) {
                        self?.finished = true
                    }
                }
            }
        }

        let next = hasNext()
        if next != hasFollowing {
            hasFollowing = next
        }
        let showNext = next && fullDuration > 0 && position + playbackThreshold > fullDuration
        if showNext != nextVisible {
            nextVisible = showNext
            if showNext {
                onNextShown()
            }
        }
    }
}
