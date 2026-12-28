import AVFoundation
import Observation

private let MIN_5 = 5.0 * 60
/// The seconds of video ready after the position to resume before going there is offered
private let RESUME_MARGIN = 5.0
/// How long the button to resume stays over the video once it's ready, before it follows the other controls
private let RESUME_ANNOUNCE_SECONDS = 15.0

/// The playback of a stream, whatever shows it (the player of tvOS or of macOS): resume, progress saved like the website,
/// the audio language chosen first, the subtitles of tracks.json and the "next episode" moment (the last 5 minutes)
@MainActor
@Observable
final class PlaybackSession {
    struct Config {
        let url: URL
        let startAt: Double
        let runtimeMinutes: Int
        let title: String
        let subtitle: String?
        let artwork: String?
        let isEpisode: Bool
        /// Audio language chosen first: French for the accounts that prefer the French version, the original one otherwise
        let preferredAudio: String?
        let trackProgress: Bool
    }

    let config: Config
    @ObservationIgnored let player = AVPlayer()
    let subtitles: SubtitleStore
    /// The "next episode" button of the website is shown (the last 5 minutes)
    private(set) var nextVisible = false
    /// There is an episode after this one
    private(set) var hasFollowing = false
    /// Where the user stopped, once it's transcoded: the video started from its beginning meanwhile
    private(set) var resumePoint: Double?
    /// The position to resume was just made available
    private(set) var resumeAnnounced = false

    @ObservationIgnored var hasNext: () -> Bool = { false }
    /// Position, pourcent, minutes played and duration: returns whether this save finished the video
    @ObservationIgnored var onProgress: (Double, Double, [Int], Double) async -> Bool = { _, _, _, _ in false }
    /// The next episode is about to be needed: its download starts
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
    /// The position to resume, until it's reached
    @ObservationIgnored private var resumeTarget: Double?
    @ObservationIgnored private var resumeTask: Task<Void, Never>?

    init(config: Config, api: APIClient) {
        self.config = config
        fullDuration = Double(config.runtimeMinutes * 60)
        subtitles = SubtitleStore(streamDir: config.url.deletingLastPathComponent(), api: api)
    }

    /// Loads the stream, configure sets up the item before it plays (metadata of the platform)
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

    /* -------------------------------------------------- EVENTS ------------------------------------------------ */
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

    /// The stream is a growing playlist while transcoding, which AVPlayer would play from its end like a live:
    /// once ready, it starts where asked (the beginning, or where the user stopped)
    private func begin() {
        guard !started, !stopped else { return }
        started = true
        guard config.startAt > 0 else { return begin(at: 0) }
        Task {
            // The length can be known a little after the item is ready
            for _ in 0..<30 where available == nil && !stopped {
                try? await Task.sleep(for: .milliseconds(100))
            }
            guard !stopped else { return }
            if let available, available <= config.startAt {
                waitForResume(config.startAt)
                begin(at: 0)
            } else {
                begin(at: config.startAt)
            }
        }
    }

    private func begin(at position: Double) {
        let time = CMTime(seconds: position, preferredTimescale: 600)
        player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            Task { @MainActor in
                guard let self, !self.stopped else { return }
                self.player.play()
            }
        }
    }

    /* -------------------------------------------------- RESUME ------------------------------------------------ */
    /// The end of the video that can be played now, nil until it's known
    private var available: Double? {
        guard let item = player.currentItem else { return nil }
        if item.duration.seconds.isFinite, item.duration.seconds > 0 {
            return item.duration.seconds
        }
        guard let end = item.seekableTimeRanges.last?.timeRangeValue.end.seconds, end.isFinite, end > 0 else { return nil }
        return end
    }

    /// The position isn't transcoded yet: going there is offered as soon as it is, even if the video is paused
    private func waitForResume(_ target: Double) {
        resumeTarget = target
        resumeTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, self.resumeTarget != nil else { return }
                if let available = self.available {
                    if available >= target + RESUME_MARGIN { break }
                    // The whole video is shorter (another version of it): there is nowhere to go
                    if self.player.currentItem?.duration.seconds.isFinite == true { return self.clearResume() }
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

    /// Progress saved like the website: every 15 s after the first 5 minutes, with the minutes really played
    private func tick(_ position: Double) {
        guard !stopped, position.isFinite else { return }
        subtitles.update(position)

        if let duration = player.currentItem?.duration.seconds, duration.isFinite, duration > 0 {
            fullDuration = duration
        }
        watchedMinutes.track(position)
        // Reached, with the button or by itself
        if let resumeTarget, position >= resumeTarget {
            clearResume()
        }
        let seconds = position.rounded(.down)
        if config.trackProgress && !finished && fullDuration > 0 && seconds > MIN_5 && abs(seconds - lastSent) >= 15 {
            let minutes = watchedMinutes.minutes
            // A few seconds after a move in the video are not a playback
            if !minutes.isEmpty {
                lastSent = seconds
                // The position to resume isn't lost while the video plays before it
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
        let showNext = next && fullDuration > 0 && position + MIN_5 > fullDuration
        if showNext != nextVisible {
            nextVisible = showNext
            if showNext {
                onNextShown()
            }
        }
    }
}
