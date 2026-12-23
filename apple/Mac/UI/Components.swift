import SwiftUI

/// Width of a card of the rows, 16:9 like the backdrops of the website
let CARD_WIDTH: CGFloat = 300
let PAGE_PADDING: CGFloat = 32

/* ----------------------------------------------------- BACKGROUND -------------------------------------------------- */
/// The color of the mode with the soft blobs of the six colors of HyperTube, and the blurred backdrop of the media shown
/// at the top: the glass of the toolbar and of the sidebar has something to refract, like on the website
struct AppBackground: View {
    var ambient: String? = nil
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ZStack(alignment: .top) {
            Color.dWhite
            GeometryReader { geometry in
                let size = geometry.size
                ZStack {
                    blob(.htPurple, x: 0.15, y: 0.05, size: size)
                    blob(.htPink, x: 0.85, y: 0.15, size: size)
                    blob(.htBlue, x: 0.6, y: 0.75, size: size)
                    blob(.htGreen, x: 0.05, y: 0.9, size: size)
                }
                .blur(radius: 120)
                .opacity(scheme == .dark ? 0.22 : 0.3)
            }
            if let ambient {
                RemoteImage(path: ambient)
                    .frame(height: 520)
                    .blur(radius: 80)
                    .opacity(scheme == .dark ? 0.45 : 0.35)
                    .mask(LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom))
                    .transition(.opacity)
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func blob(_ color: Color, x: CGFloat, y: CGFloat, size: CGSize) -> some View {
        Circle()
            .fill(color)
            .frame(width: size.width * 0.45, height: size.width * 0.45)
            .position(x: size.width * x, y: size.height * y)
    }
}

/* ------------------------------------------------------ PROFILES --------------------------------------------------- */
/// Picture of the user, or its initials on its color
struct ProfilePicture: View {
    let user: User
    var size: CGFloat = 40

    var body: some View {
        ZStack {
            Circle().fill(Color.named(user.color))
            if user.profilePicture?.isEmpty == false {
                RemoteImage(path: user.profilePicture)
            } else {
                Text(String(user.username.prefix(2)).uppercased())
                    .font(HTFont.condensed(size * 0.45))
                    .foregroundStyle(Color.htBlack)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay { Circle().strokeBorder(.white.opacity(0.35), lineWidth: max(1, size / 40)) }
        .accessibilityLabel(user.username)
    }
}

struct GuestPicture: View {
    var size: CGFloat = 40

    var body: some View {
        Image(systemName: "person.fill")
            .font(.system(size: size * 0.5))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Circle().fill(Color.htGray))
            .accessibilityLabel(L("nav_guest"))
    }
}

struct AvatarStack: View {
    let users: [User]
    var size: CGFloat = 28

    var body: some View {
        HStack(spacing: -size * 0.3) {
            ForEach(Array(users.enumerated()), id: \.element.id) { index, user in
                ProfilePicture(user: user, size: size).zIndex(Double(-index))
            }
        }
    }
}

/* -------------------------------------------------------- TEXTS ---------------------------------------------------- */
/// Big title of the website with its exponent (the year of a media, the number of seasons...)
struct BigTitle: View {
    let title: String
    var exponent: String? = nil
    var size: CGFloat = 44

    var body: some View {
        HStack(alignment: .top, spacing: 6) {
            Text(title.uppercased()).font(HTFont.condensed(size))
            if let exponent, !exponent.isEmpty {
                Text(exponent).font(HTFont.hairline(size * 0.42))
            }
        }
        .foregroundStyle(Color.dBlack)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// Title of a row, with the link to the whole list
struct SectionHeader: View {
    let title: String
    var action: (() -> Void)? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title.uppercased())
                .font(HTFont.wide(15))
                .foregroundStyle(Color.dBlack)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            if let action {
                Button(L("mac_show_all"), action: action)
                    .buttonStyle(.link)
                    .font(.callout)
            }
        }
    }
}

/* ------------------------------------------------------ LOADING ---------------------------------------------------- */
/// The shape of the content to come, breathing while it loads
struct Placeholder: View {
    var radius: CGFloat = 14
    @State private var on = false

    var body: some View {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
            .fill(Color.dBlack.opacity(on ? 0.09 : 0.04))
            .onAppear {
                withAnimation(.easeInOut(duration: 0.9).repeatForever()) { on = true }
            }
            .accessibilityHidden(true)
    }
}

/// Progress of the media at the bottom of its image, in the accent of the user
struct ProgressLine: View {
    let fraction: Double
    var height: CGFloat = 4
    @Environment(\.accent) private var accent

    var body: some View {
        GeometryReader { geometry in
            ZStack(alignment: .leading) {
                Rectangle().fill(.white.opacity(0.3))
                Rectangle().fill(accent).frame(width: geometry.size.width * min(1, max(0, fraction)))
            }
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }
}

/// The error of a page with the button to load it again
struct ErrorView: View {
    let retry: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label(L("error_unknown"), systemImage: "exclamationmark.triangle")
        } actions: {
            Button(L("retry"), action: retry).buttonStyle(.glass)
        }
    }
}

/* ------------------------------------------------------- NOTICES --------------------------------------------------- */
/// The notifications of the website: a capsule of glass at the bottom of the window
struct NoticeView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack {
            if let notice = app.notice {
                Label(notice.text, systemImage: notice.error ? "exclamationmark.circle.fill" : "checkmark.circle.fill")
                    .font(.callout.weight(.medium))
                    .foregroundStyle(notice.error ? Color.htRed : Color.dBlack)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 11)
                    .glassEffect(.regular, in: Capsule())
                    .padding(.bottom, 24)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .id(notice.id)
                    .accessibilityAddTraits(.updatesFrequently)
            }
        }
        .animation(.spring(response: 0.35, dampingFraction: 0.8), value: app.notice)
    }
}

/* -------------------------------------------------------- HOVER ---------------------------------------------------- */
/// The hover of the website: the card lifts a little under the pointer
struct HoverLift: ViewModifier {
    var scale: CGFloat = 1.03
    @State private var hovered = false

    func body(content: Content) -> some View {
        content
            .scaleEffect(hovered ? scale : 1)
            .shadow(color: .black.opacity(hovered ? 0.25 : 0.12), radius: hovered ? 18 : 8, y: hovered ? 10 : 4)
            .animation(.spring(response: 0.3, dampingFraction: 0.75), value: hovered)
            .onHover { hovered = $0 }
    }
}

extension View {
    func hoverLift(_ scale: CGFloat = 1.03) -> some View {
        modifier(HoverLift(scale: scale))
    }
}

/// The plain button of the cards: no bezel, the card is the button
struct CardButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.85 : 1)
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
    }
}
