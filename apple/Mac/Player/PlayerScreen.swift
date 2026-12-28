import SwiftUI
import AVKit

/// Port of the website VideoPlayer: the player of macOS (AVPlayerView and its floating controls of glass, with the audio
/// tracks of the playlist) over the whole window, the subtitles of tracks.json drawn over the video, and around it the
/// controls of the app on glass: back to the page, subtitles, full screen, next episode. Esc goes back to the page
struct PlayerScreen: View {
    let playing: Playing
    @Environment(Navigation.self) private var navigation
    @State private var controlsVisible = true
    @State private var hideTask: Task<Void, Never>?

    private var session: PlaybackSession { playing.session }

    var body: some View {
        ZStack {
            Color.black
            PlayerLayer(player: session.player)
            subtitles
            controls
                .opacity(controlsVisible ? 1 : 0)
                .animation(.easeInOut(duration: 0.25), value: controlsVisible)
            resumeButton
        }
        .ignoresSafeArea()
        .onContinuousHover { phase in
            if case .active = phase { showControls() }
        }
        .onAppear {
            session.start()
            showControls()
        }
        .onDisappear {
            hideTask?.cancel()
        }
        .navigationTitle(session.config.title)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(session.config.title)
    }

    /* ---------------------------------------------- SUBTITLES ------------------------------------------------- */
    private var subtitles: some View {
        VStack {
            Spacer()
            if let text = session.subtitles.text {
                Text(text)
                    .font(HTFont.bold(30))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .shadow(color: .black, radius: 4, y: 1)
                    .shadow(color: .black.opacity(0.6), radius: 10)
                    .padding(.horizontal, 60)
                    .accessibilityAddTraits(.updatesFrequently)
            }
        }
        .padding(.bottom, controlsVisible ? 120 : 60)
        .animation(.easeInOut(duration: 0.25), value: controlsVisible)
        .allowsHitTesting(false)
    }

    /* ----------------------------------------------- CONTROLS ------------------------------------------------- */
    private var controls: some View {
        VStack {
            HStack(alignment: .top, spacing: 12) {
                GlassEffectContainer(spacing: 10) {
                    HStack(spacing: 10) {
                        Button(action: close) {
                            Label(L("player_close"), systemImage: "chevron.backward")
                        }
                        .keyboardShortcut(.cancelAction)
                        .help(L("player_close") + " (Esc)")
                        VStack(alignment: .leading, spacing: 2) {
                            Text(session.config.title).font(.headline)
                            if let subtitle = session.config.subtitle {
                                Text(subtitle).font(.subheadline).foregroundStyle(.white.opacity(0.75))
                            }
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 7)
                        .glassEffect(.regular.tint(.black.opacity(0.2)), in: Capsule())
                    }
                }
                Spacer()
                GlassEffectContainer(spacing: 10) {
                    HStack(spacing: 10) {
                        if !session.subtitles.options.isEmpty {
                            subtitleMenu
                        }
                        Button(action: toggleFullScreen) {
                            Label(L(navigation.fullScreen ? "mac_exit_fullscreen" : "mac_fullscreen"),
                                  systemImage: navigation.fullScreen ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                        }
                        .keyboardShortcut("f", modifiers: [.command, .control])
                        .help(L(navigation.fullScreen ? "mac_exit_fullscreen" : "mac_fullscreen"))
                    }
                }
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.glass)
            .controlSize(.large)
            Spacer()
            if session.nextVisible || session.hasFollowing {
                HStack {
                    Spacer()
                    Button {
                        playing.model.playFollowing()
                    } label: {
                        Label(L("media_next_episode"), systemImage: "forward.end.fill")
                    }
                    .buttonStyle(.glassProminent)
                    .controlSize(.extraLarge)
                    .keyboardShortcut("n", modifiers: [.command, .shift])
                    .opacity(session.nextVisible ? 1 : 0)
                    .allowsHitTesting(session.nextVisible)
                }
                .padding(.bottom, 90)
            }
        }
        .padding(.top, navigation.fullScreen ? 20 : 34)
        .padding(.horizontal, 20)
    }

    /// Where the user stopped, once it's transcoded: shown by itself for a moment, then with the controls
    @ViewBuilder private var resumeButton: some View {
        if let point = session.resumePoint, !session.nextVisible {
            let visible = controlsVisible || session.resumeAnnounced
            VStack {
                Spacer()
                HStack {
                    Spacer()
                    Button(action: session.goToResumePoint) {
                        Label(L("player_go_to", formatTime(point)), systemImage: "arrow.uturn.forward")
                    }
                    .buttonStyle(.glassProminent)
                    .controlSize(.extraLarge)
                }
            }
            .padding(.bottom, 90)
            .padding(.horizontal, 20)
            .opacity(visible ? 1 : 0)
            .allowsHitTesting(visible)
            .animation(.easeInOut(duration: 0.25), value: visible)
        }
    }

    private var subtitleMenu: some View {
        Menu {
            Picker(L("player_subtitles"), selection: Binding(get: { session.subtitles.selected }, set: { session.subtitles.select($0) })) {
                Text(L("player_subtitles_off")).tag(Int?.none)
                ForEach(session.subtitles.options) { option in
                    Text(option.label).tag(Int?.some(option.index))
                }
            }
            .pickerStyle(.inline)
        } label: {
            Label(L("player_subtitles"), systemImage: session.subtitles.selected == nil ? "captions.bubble" : "captions.bubble.fill")
        }
        .menuIndicator(.hidden)
        .help(L("player_subtitles"))
    }

    /* ------------------------------------------------ ACTIONS ------------------------------------------------- */
    private func showControls() {
        controlsVisible = true
        hideTask?.cancel()
        hideTask = Task {
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { controlsVisible = false }
        }
    }

    private func close() {
        if navigation.fullScreen {
            toggleFullScreen()
        }
        session.stop()
        navigation.playing = nil
        playing.model.closePlayer()
    }

    private func toggleFullScreen() {
        NSApp.keyWindow?.toggleFullScreen(nil)
    }
}

/// AVPlayerView of AppKit: its floating controls of glass (play, scrubbing, volume, audio, picture in picture).
/// Its own full screen is off: the window goes full screen instead, so the controls of the app stay over the video
private struct PlayerLayer: NSViewRepresentable {
    let player: AVPlayer

    func makeNSView(context: Context) -> AVPlayerView {
        let view = AVPlayerView()
        view.player = player
        view.controlsStyle = .floating
        view.showsFullScreenToggleButton = false
        view.allowsPictureInPicturePlayback = true
        view.showsSharingServiceButton = false
        view.updatesNowPlayingInfoCenter = true
        view.videoGravity = .resizeAspect
        DispatchQueue.main.async { view.window?.makeFirstResponder(view) }
        return view
    }

    func updateNSView(_ view: AVPlayerView, context: Context) {
        if view.player !== player {
            view.player = player
        }
    }

    static func dismantleNSView(_ view: AVPlayerView, coordinator: ()) {
        view.player = nil
    }
}
