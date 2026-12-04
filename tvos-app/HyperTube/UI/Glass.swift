import SwiftUI

// Liquid Glass of the website (liquid-glass branch), with the material of tvOS 26: glassEffect and the glass button styles.
// The glass carries the color: primary is tinted with the accent, secondary is clear glass; the images are framed like glass,
// with a bright rim and a soft lift, and the focus (the hover of the website) lifts the element and rings it with the accent.

/* ------------------------------------------------------ BACKGROUND ------------------------------------------------- */
/// Background of every page: the color of the mode with soft blobs of the six colors of HyperTube for the glass to refract,
/// and, under the top of the page, the blurred backdrop of the media shown (the ambient light of the Apple TV app)
struct AppBackground: View {
    var ambient: String? = nil
    @Environment(\.accent) private var accent
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ZStack {
            Color.dWhite
            GeometryReader { geometry in
                let size = geometry.size
                ZStack {
                    blob(accent, size: size.width * 0.55).position(x: size.width * 0.12, y: size.height * 0.1)
                    blob(.htBlue, size: size.width * 0.45).position(x: size.width * 0.92, y: size.height * 0.25)
                    blob(.htPink, size: size.width * 0.4).position(x: size.width * 0.7, y: size.height * 1.0)
                    blob(.htGreen, size: size.width * 0.3).position(x: size.width * 0.05, y: size.height * 0.95)
                }
            }
            if let ambient {
                RemoteImage(path: ambient)
                    .blur(radius: 80)
                    .opacity(scheme == .dark ? 0.55 : 0.4)
                    .mask(LinearGradient(colors: [.black, .black.opacity(0.6), .clear], startPoint: .top, endPoint: .bottom))
                    .id(ambient)
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.8), value: ambient)
        .ignoresSafeArea()
    }

    private func blob(_ color: Color, size: CGFloat) -> some View {
        Circle()
            .fill(color.opacity(scheme == .dark ? 0.22 : 0.3))
            .frame(width: size, height: size)
            .blur(radius: size * 0.25)
    }
}

/* --------------------------------------------------------- BUTTONS ------------------------------------------------- */
enum ButtonVariant {
    /// Glass tinted with the accent
    case primary
    /// Clear glass
    case secondary
}

/// Button of the website made of glass: the glass styles of tvOS lift and light it up on focus
struct GlassButton: View {
    let title: String?
    var icon: String? = nil
    var variant: ButtonVariant = .secondary
    var enabled = true
    let action: () -> Void
    @Environment(\.accent) private var accent

    var body: some View {
        let label = HStack(spacing: 14) {
            if let icon {
                Image(systemName: icon).font(.system(size: 28, weight: .semibold))
            }
            if let title {
                Text(title.uppercased()).font(HTText.bold)
            }
        }
        .padding(.horizontal, title == nil ? 4 : 12)
        .padding(.vertical, 4)

        Group {
            switch variant {
            case .primary:
                Button(action: action) { label.foregroundStyle(Color.htBlack) }
                    .buttonStyle(.glassProminent)
                    .tint(accent)
            case .secondary:
                Button(action: action) { label }
                    .buttonStyle(.glass)
            }
        }
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.6)
    }
}

/// Filters and tabs: a capsule of glass, tinted with the accent when selected. The count of a tab is in exponent
struct GlassChip: View {
    let title: String
    var count: Int? = nil
    let selected: Bool
    let action: () -> Void
    @Environment(\.accent) private var accent

    var body: some View {
        let label = HStack(alignment: .top, spacing: 6) {
            Text(title.uppercased()).font(HTText.bold)
            if let count {
                Text("\(count)").font(HTFont.bold(20)).opacity(0.7)
            }
        }
        .padding(.horizontal, 10)

        if selected {
            Button(action: action) { label.foregroundStyle(Color.htBlack) }
                .buttonStyle(.glassProminent)
                .tint(accent)
        } else {
            Button(action: action) { label }
                .buttonStyle(.glass)
        }
    }
}

/// Images that can be focused (media cards, hero, backdrops): framed like glass, the focus lifts them and rings them
/// with the accent
struct GlassCardStyle: ButtonStyle {
    var radius: CGFloat = 28
    var focusScale: CGFloat = 1.06

    func makeBody(configuration: Configuration) -> some View {
        CardBody(configuration: configuration, radius: radius, focusScale: focusScale)
    }

    private struct CardBody: View {
        let configuration: Configuration
        let radius: CGFloat
        let focusScale: CGFloat
        @Environment(\.isFocused) private var focused
        @Environment(\.accent) private var accent

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
            configuration.label
                .clipShape(shape)
                .overlay { GlassRim(shape: shape) }
                .overlay { shape.strokeBorder(accent, lineWidth: focused ? 5 : 0) }
                .scaleEffect(configuration.isPressed ? focusScale * 0.97 : focused ? focusScale : 1)
                .shadow(color: .black.opacity(focused ? 0.45 : 0.18), radius: focused ? 36 : 14, y: focused ? 24 : 8)
                .animation(.spring(response: 0.3, dampingFraction: 0.75), value: focused)
                .animation(.spring(response: 0.2, dampingFraction: 0.8), value: configuration.isPressed)
        }
    }
}

/// Rows of the lists (episodes, people, users, profiles): a pane of glass that lights up with the accent on focus
struct GlassRowStyle: ButtonStyle {
    var radius: CGFloat = 32
    var focusScale: CGFloat = 1.02

    func makeBody(configuration: Configuration) -> some View {
        RowBody(configuration: configuration, radius: radius, focusScale: focusScale)
    }

    private struct RowBody: View {
        let configuration: Configuration
        let radius: CGFloat
        let focusScale: CGFloat
        @Environment(\.isFocused) private var focused
        @Environment(\.accent) private var accent

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
            configuration.label
                .glassEffect(focused ? .regular.tint(accent.opacity(0.25)) : .regular, in: shape)
                .overlay { shape.strokeBorder(accent, lineWidth: focused ? 4 : 0) }
                .scaleEffect(configuration.isPressed ? focusScale * 0.98 : focused ? focusScale : 1)
                .shadow(color: .black.opacity(focused ? 0.3 : 0), radius: 30, y: 18)
                .animation(.spring(response: 0.3, dampingFraction: 0.75), value: focused)
        }
    }
}

/// Text buttons of the top bar: a capsule that fills on focus, a light one for the selected page
struct PillStyle: ButtonStyle {
    var selected = false

    func makeBody(configuration: Configuration) -> some View {
        PillBody(configuration: configuration, selected: selected)
    }

    private struct PillBody: View {
        let configuration: Configuration
        let selected: Bool
        @Environment(\.isFocused) private var focused
        @Environment(\.accent) private var accent

        var body: some View {
            configuration.label
                .foregroundStyle(focused ? Color.htBlack : selected ? accent : Color.dBlack)
                .padding(.horizontal, 26)
                .padding(.vertical, 12)
                .background {
                    Capsule().fill(focused ? AnyShapeStyle(accent) : selected ? AnyShapeStyle(Color.dBlack.opacity(0.08)) : AnyShapeStyle(.clear))
                }
                .scaleEffect(focused ? 1.1 : 1)
                .shadow(color: .black.opacity(focused ? 0.25 : 0), radius: 16, y: 8)
                .animation(.spring(response: 0.25, dampingFraction: 0.7), value: focused)
        }
    }
}

/// Light catching the upper-left and lower-right edges, like .glass-card on the website
struct GlassRim<S: InsettableShape>: View {
    let shape: S

    var body: some View {
        shape
            .strokeBorder(
                LinearGradient(colors: [.white.opacity(0.6), .white.opacity(0.08), .white.opacity(0.08), .white.opacity(0.35)],
                               startPoint: .topLeading, endPoint: .bottomTrailing),
                lineWidth: 1.5
            )
            .allowsHitTesting(false)
    }
}

/// A small frosted plate for the texts over the images (.glass-caption of the website)
extension View {
    func glassCaption(radius: CGFloat = 22) -> some View {
        glassEffect(.regular.tint(.black.opacity(0.25)), in: RoundedRectangle(cornerRadius: radius, style: .continuous))
    }

    /// A pane of glass behind the content
    func glassPanel(radius: CGFloat = 40, padding: CGFloat = 40) -> some View {
        self.padding(padding)
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
    }
}

/* --------------------------------------------------------- DIALOGS ------------------------------------------------- */
/// Modal of the website made of glass, over a frosted scrim. The page behind is disabled so the focus stays in the
/// dialog, the Menu button of the remote closes it
struct GlassDialog<Content: View>: View {
    var title: String?
    var maxWidth: CGFloat = 1100
    let onDismiss: () -> Void
    @ViewBuilder let content: () -> Content

    var body: some View {
        ZStack {
            Rectangle()
                .fill(.ultraThinMaterial)
                .overlay(Color.black.opacity(0.25))
                .ignoresSafeArea()
            VStack(alignment: .leading, spacing: 32) {
                if let title {
                    Text(title.uppercased()).font(HTText.title).lineLimit(2)
                }
                content()
            }
            .frame(maxWidth: maxWidth, alignment: .leading)
            .glassPanel(radius: 56, padding: 56)
            .focusSection()
        }
        .onExitCommand(perform: onDismiss)
    }
}

extension View {
    /// Shows the dialog over the page while the item is set
    func dialog<Item, Dialog: View>(_ item: Item?, @ViewBuilder content: @escaping (Item) -> Dialog) -> some View {
        modifier(DialogHost(item: item, dialog: content))
    }
}

private struct DialogHost<Item, Dialog: View>: ViewModifier {
    let item: Item?
    let dialog: (Item) -> Dialog

    func body(content: Content) -> some View {
        ZStack {
            content.disabled(item != nil)
            if let item {
                dialog(item)
                    .transition(.opacity.combined(with: .scale(scale: 0.96)))
                    .zIndex(1)
            }
        }
        .animation(.spring(response: 0.35, dampingFraction: 0.85), value: item != nil)
    }
}

/* --------------------------------------------------------- NOTICES ------------------------------------------------- */
/// Notifications of the website: a capsule of glass in the bottom right corner, with the color of the result
struct NoticeView: View {
    let notice: Notice

    var body: some View {
        HStack(spacing: 18) {
            Circle().fill(notice.error ? Color.htRed : Color.htGreen).frame(width: 18, height: 18)
            Text(notice.text).font(HTText.body).foregroundStyle(Color.dBlack).lineLimit(3)
        }
        .padding(.horizontal, 36)
        .padding(.vertical, 24)
        .frame(maxWidth: 900, alignment: .leading)
        .glassEffect(.regular, in: Capsule())
    }
}
