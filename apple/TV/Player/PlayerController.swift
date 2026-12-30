import AVKit
import UIKit

@MainActor
final class PlayerController: NSObject, AVPlayerViewControllerDelegate {
    typealias Config = PlaybackSession.Config

    var onClose: () -> Void = {}
    var onNext: () -> Void = {}
    let session: PlaybackSession

    private let viewController = HTPlayerViewController()
    private let subtitleLabel = SubtitleLabel()
    private let waitingLabel = WaitingLabel()
    private var closed = false
    private var observing = true

    private(set) static weak var current: PlayerController?

    init(config: Config, repository: Repository) {
        session = PlaybackSession(config: config, api: repository.api)
        super.init()
    }

    func present(attempt: Int = 0) {
        guard !closed else { return }
        guard let presenter = Self.topViewController() else { return }
        if presenter.presentedViewController?.isBeingDismissed == true || presenter.isBeingDismissed {
            if attempt < 20 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in self?.present(attempt: attempt + 1) }
            }
            return
        }

        session.start { item in item.externalMetadata = metadata() }
        viewController.player = session.player
        viewController.delegate = self
        viewController.onDismissed = { [weak self] in self?.closedByUser() }
        viewController.modalPresentationStyle = .overFullScreen
        viewController.loadViewIfNeeded()
        if let overlay = viewController.contentOverlayView {
            subtitleLabel.attach(to: overlay)
            waitingLabel.attach(to: overlay)
        }
        session.subtitles.onText = { [weak self] text in self?.subtitleLabel.text = text }
        session.subtitles.onChange = { [weak self] in self?.updateMenus() }
        updateMenus()
        observeSession()

        presenter.present(viewController, animated: true)
        Self.current = self
    }

    func dismiss() {
        guard !closed else { return }
        closed = true
        observing = false
        session.stop()
        if viewController.presentingViewController != nil {
            viewController.dismiss(animated: true)
        }
    }

    private func observeSession() {
        guard observing else { return }
        withObservationTracking {
            _ = session.nextVisible
            _ = session.hasFollowing
            _ = session.resumePoint
            _ = session.resumeAnnounced
            _ = session.waitingResume
        } onChange: { [weak self] in
            Task { @MainActor in
                guard let self, self.observing else { return }
                self.updateContextualActions()
                self.updateMenus()
                self.observeSession()
            }
        }
    }

    private func updateContextualActions() {
        let waiting = session.waitingResume
        waitingLabel.text = waiting ? L("resume_at", formatTime(session.config.startAt)) + "\n"
            + L(session.config.isEpisode ? "resume_waiting_series" : "resume_waiting_movie") : nil
        let resume = session.resumeAnnounced ? resumeAction() : nil
        viewController.contextualActions = waiting ? [startAction()] : session.nextVisible ? [nextAction()] : [resume].compactMap { $0 }
    }

    private func startAction() -> UIAction {
        UIAction(title: L("resume_start"), image: UIImage(systemName: "backward.end.fill")) { [weak self] _ in
            self?.session.startFromBeginning()
        }
    }

    private func metadata() -> [AVMetadataItem] {
        let config = session.config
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

    private func nextAction() -> UIAction {
        UIAction(title: L("media_next_episode"), image: UIImage(systemName: "forward.end.fill")) { [weak self] _ in
            self?.onNext()
        }
    }

    private func resumeAction() -> UIAction? {
        guard let point = session.resumePoint else { return nil }
        return UIAction(title: L("player_go_to", formatTime(point)), image: UIImage(systemName: "arrow.uturn.forward")) { [weak self] _ in
            self?.session.goToResumePoint()
        }
    }

    private func updateMenus() {
        var items: [UIMenuElement] = []
        let subtitles = session.subtitles
        if !subtitles.options.isEmpty {
            let off = UIAction(title: L("player_subtitles_off"), state: subtitles.selected == nil ? .on : .off) { _ in subtitles.select(nil) }
            let tracks = subtitles.options.map { option in
                UIAction(title: option.label, state: subtitles.selected == option.index ? .on : .off) { _ in subtitles.select(option.index) }
            }
            items.append(UIMenu(title: L("player_subtitles"), image: UIImage(systemName: "captions.bubble"), options: .singleSelection, children: [off] + tracks))
        }
        if let resume = resumeAction() {
            items.append(resume)
        }
        if session.hasFollowing {
            items.append(nextAction())
        }
        viewController.transportBarCustomMenuItems = items
    }

    nonisolated func playerViewControllerShouldDismiss(_ playerViewController: AVPlayerViewController) -> Bool {
        true
    }

    nonisolated func playerViewControllerDidEndDismissalTransition(_ playerViewController: AVPlayerViewController) {
        MainActor.assumeIsolated { closedByUser() }
    }

    private func closedByUser() {
        guard !closed else { return }
        closed = true
        observing = false
        session.stop()
        onClose()
    }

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

final class HTPlayerViewController: AVPlayerViewController {
    var onDismissed: () -> Void = {}

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController == nil {
            onDismissed()
        }
    }
}
