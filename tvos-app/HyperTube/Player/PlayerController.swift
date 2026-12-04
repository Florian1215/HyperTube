import AVKit
import UIKit

private let MIN_5 = 5.0 * 60

/// Port of the website VideoPlayer with the player of tvOS (AVPlayerViewController): its transport bar of glass, the
/// scrubbing and the ±10 s of the remote, and the audio tracks of the master playlist. On top of it: resume, progress
/// saved like the website, the subtitles of tracks.json (drawn by the app: they are WebVTT files next to the playlist,
/// not in it) and the next episode (downloaded as soon as its button shows up, played at the end)
@MainActor
final class PlayerController: NSObject, AVPlayerViewControllerDelegate {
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

    var hasNext: () -> Bool = { false }
    var onProgress: (Double, Double, Bool) -> Void = { _, _, _ in }
    var onNextShown: () -> Void = {}
    var onNext: () -> Void = {}
    var onEnded: () -> Void = {}
    var onError: (String) -> Void = { _ in }
    /// The user closed the player with the Menu button
    var onClose: () -> Void = {}

    private let config: Config
    private let repository: Repository
    private let player = AVPlayer()
    private let viewController = HTPlayerViewController()
    private let subtitles: SubtitleRenderer
    private var timeObserver: Any?
    private var statusObservation: NSKeyValueObservation?
    private var notifications: [NSObjectProtocol] = []
    private var closed = false
    private var started = false

    /// The player on screen: a media cast from the website replaces it
    private(set) static weak var current: PlayerController?

    private var fullDuration: Double
    private var completeSent = false
    private var lastSent = 0.0
    private var nextShown = false
    private var hadNext = false

    init(config: Config, repository: Repository) {
        self.config = config
        self.repository = repository
        fullDuration = Double(config.runtimeMinutes * 60)
        subtitles = SubtitleRenderer(streamDir: config.url.deletingLastPathComponent(), api: repository.api)
        super.init()
    }

    /* --------------------------------------------------- SHOW ------------------------------------------------- */
    func present(attempt: Int = 0) {
        guard !closed else { return }
        guard let presenter = Self.topViewController() else { return }
        // The previous player may still be leaving (next episode, reload)
        if presenter.presentedViewController?.isBeingDismissed == true || presenter.isBeingDismissed {
            if attempt < 20 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in self?.present(attempt: attempt + 1) }
            }
            return
        }

        let item = AVPlayerItem(url: config.url)
        item.externalMetadata = metadata()
        player.replaceCurrentItem(with: item)
        viewController.player = player
        viewController.delegate = self
        viewController.onDismissed = { [weak self] in self?.closedByUser() }
        viewController.modalPresentationStyle = .overFullScreen
        viewController.loadViewIfNeeded()
        if let overlay = viewController.contentOverlayView {
            subtitles.attach(to: overlay)
        }
        subtitles.onChange = { [weak self] in self?.updateMenus() }
        updateMenus()
        observe(item)

        presenter.present(viewController, animated: true)
        Self.current = self

        Task { [weak self] in
            await self?.selectPreferredAudio(item)
            await self?.subtitles.load()
        }
    }

    /// Closes the player from the app (next episode, error): no onClose, the page already knows
    func dismiss() {
        guard !closed else { return }
        closed = true
        cleanUp()
        if viewController.presentingViewController != nil {
            viewController.dismiss(animated: true)
        }
    }

    private func metadata() -> [AVMetadataItem] {
        func item(_ identifier: AVMetadataIdentifier, _ value: String?) -> AVMetadataItem? {
            guard let value, !value.isEmpty else { return nil }
            let item = AVMutableMetadataItem()
            item.identifier = identifier
            item.value = value as NSString
            item.extendedLanguageTag = "und"
            return item.copy() as? AVMetadataItem
        }
        var items = [item(.commonIdentifierTitle, config.title), item(.iTunesMetadataTrackSubTitle, config.subtitle)].compactMap { $0 }
        if let url = ServerConfig.fileURL(config.artwork), let image = ImageCache.shared.cached(url), let data = image.jpegData(compressionQuality: 0.8) {
            let artwork = AVMutableMetadataItem()
            artwork.identifier = .commonIdentifierArtwork
            artwork.value = data as NSData
            artwork.dataType = kCMMetadataBaseDataType_JPEG as String
            artwork.extendedLanguageTag = "und"
            items.append(artwork)
        }
        return items
    }

    private func selectPreferredAudio(_ item: AVPlayerItem) async {
        guard let language = config.preferredAudio,
              let group = try? await item.asset.loadMediaSelectionGroup(for: .audible) else { return }
        let options = AVMediaSelectionGroup.mediaSelectionOptions(from: group.options, filteredAndSortedAccordingToPreferredLanguages: [language])
        if let option = options.first {
            item.select(option, in: group)
        }
    }

    /* -------------------------------------------------- EVENTS ------------------------------------------------ */
    private func observe(_ item: AVPlayerItem) {
        statusObservation = item.observe(\.status) { [weak self] item, _ in
            let status = item.status
            let message = item.error?.localizedDescription ?? "AVPlayerItem.failed"
            Task { @MainActor in
                if status == .readyToPlay {
                    self?.start()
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
    private func start() {
        guard !started, !closed else { return }
        started = true
        let time = CMTime(seconds: max(0, config.startAt), preferredTimescale: 600)
        player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            Task { @MainActor in
                guard let self, !self.closed else { return }
                self.player.play()
            }
        }
    }

    private func fail(_ message: String) {
        guard !closed else { return }
        onError(message)
    }

    /// Progress saved like the website: every 15 s after the first 5 minutes, complete near the end (the credits)
    private func tick(_ position: Double) {
        guard !closed, position.isFinite else { return }
        subtitles.update(position)

        if let duration = player.currentItem?.duration.seconds, duration.isFinite, duration > 0 {
            fullDuration = duration
        }
        if config.trackProgress && !completeSent && fullDuration > 0 {
            let seconds = position.rounded(.down)
            let completeBefore = config.isEpisode ? 3 * 60.0 : 15 * 60.0
            if position + completeBefore > fullDuration {
                completeSent = true
                onProgress(seconds, 100, true)
            } else if seconds > MIN_5 && abs(seconds - lastSent) >= 15 {
                lastSent = seconds
                onProgress(seconds, min(100, (position / fullDuration * 100).rounded(.up)), false)
            }
        }

        // The "next episode" button of the website, over the video during the last 5 minutes
        let next = hasNext()
        let showNext = next && fullDuration > 0 && position + MIN_5 > fullDuration
        if showNext != nextShown {
            nextShown = showNext
            viewController.contextualActions = showNext ? [nextAction()] : []
            if showNext {
                onNextShown()
            }
        }
        if next != hadNext {
            hadNext = next
            updateMenus()
        }
    }

    private func nextAction() -> UIAction {
        UIAction(title: L("media_next_episode"), image: UIImage(systemName: "forward.end.fill")) { [weak self] _ in
            self?.onNext()
        }
    }

    /// Subtitles and next episode in the transport bar, next to the audio menu of tvOS
    private func updateMenus() {
        var items: [UIMenuElement] = []
        if let menu = subtitles.menu() {
            items.append(menu)
        }
        if hasNext() {
            items.append(nextAction())
        }
        viewController.transportBarCustomMenuItems = items
    }

    /* -------------------------------------------------- CLOSE ------------------------------------------------- */
    nonisolated func playerViewControllerShouldDismiss(_ playerViewController: AVPlayerViewController) -> Bool {
        true
    }

    /// The Menu button of the remote closed the player (the delegate is called on the main thread)
    nonisolated func playerViewControllerDidEndDismissalTransition(_ playerViewController: AVPlayerViewController) {
        MainActor.assumeIsolated { closedByUser() }
    }

    private func closedByUser() {
        guard !closed else { return }
        closed = true
        cleanUp()
        onClose()
    }

    private func cleanUp() {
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

    /// Closes the player on screen, whatever page it belongs to
    static func dismissCurrent() {
        current?.dismiss()
    }

    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
        var top = window?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }
}

/// The player of tvOS, telling when it left the screen: the dismissal delegate is the main signal, this one the safety net
final class HTPlayerViewController: AVPlayerViewController {
    var onDismissed: () -> Void = {}

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController == nil {
            onDismissed()
        }
    }
}
