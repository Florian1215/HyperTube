import SwiftUI
import UIKit

/* -------------------------------------------------------- LOGO ----------------------------------------------------- */
/// Logo of the website (ic_logo of the Android TV app), drawn from its SVG path
struct Logo: View {
    var height: CGFloat = 36
    /// The color of the text around it when nil
    var color: Color? = nil

    var body: some View {
        LogoShape()
            .fill(color.map { AnyShapeStyle($0) } ?? AnyShapeStyle(.foreground), style: FillStyle(eoFill: true))
            .frame(width: height * 347 / 21, height: height)
            .accessibilityLabel("HyperTube")
    }
}

struct LogoShape: Shape {
    private static let paths = [
        "M7.04004 7.31934H19.9199V0H26.96V20H19.9199V12.5195H7.04004V20H0V0H7.04004V7.31934Z",
        "M44.8965 7.83984L51.9766 0H60.8164L48.377 12.2793V20H41.3369V12.2793L28.8965 0H37.7363L44.8965 7.83984Z",
        "M79.2139 0C85.4536 8.58141e-05 89.0937 1.87964 89.0938 6.43945C89.0938 10.9994 85.4535 12.8798 79.0537 12.8799H69.8135V20H62.7734V0H79.2139ZM69.8135 7.95996H78.9336C80.9335 7.95994 82.0938 7.63942 82.0938 6.43945C82.0937 5.23958 80.9334 4.95998 78.9336 4.95996H69.8135V7.95996Z",
        "M116.953 4.95996H98.9932V7.47949H116.233V12.4395H98.9932V15.04H116.953V20H91.9531V0H116.953V4.95996Z",
        "M137.651 0C143.891 6.20791e-05 147.531 1.35987 147.531 5.75977C147.531 8.95963 144.971 10.2798 141.931 10.7998C144.811 11.0398 146.171 11.9595 146.691 14.5195L147.291 17.4795C147.531 18.6794 147.651 19.2397 148.011 19.6396V20H141.051C140.491 19.32 140.411 18.5196 140.171 17.5996L139.531 15.04C139.131 13.32 138.451 12.5996 135.931 12.5996H128.251V20H121.211V0H137.651ZM128.251 8.19922H137.131C139.371 8.19922 140.531 7.87957 140.531 6.55957C140.531 5.19957 139.371 4.95996 137.131 4.95996H128.251V8.19922Z",
        "M174.521 5.19922H165.682V20H158.722V5.19922H149.882V0H174.521V5.19922Z",
        "M306.618 0C312.418 2.13266e-05 316.298 1.27951 316.298 5.11914C316.298 7.31914 314.658 8.5191 312.018 9.0791C315.138 9.5991 317.138 10.92 317.138 14.04C317.137 18.3197 312.977 20 307.098 20H290.218V0H306.618ZM297.218 15.04H307.018C308.978 15.04 310.138 14.7996 310.138 13.5996C310.138 12.3596 308.978 12.1191 307.018 12.1191H297.218V15.04ZM297.218 7.67969H306.778C308.618 7.67967 309.818 7.47923 309.818 6.2793C309.818 5.1596 308.618 4.95998 306.778 4.95996H297.218V7.67969Z",
        "M346.038 4.95996H328.078V7.47949H345.318V12.4395H328.078V15.04H346.038V20H321.038V0H346.038V4.95996Z",
        "M190.862 15.04C185.982 15.04 184.422 13.0796 184.422 9.55957V0H177.422V9.55957C177.422 16.2796 180.942 20.1992 190.862 20.1992H272.643C282.522 20.1992 286.002 16.2795 286.002 9.55957V0H279.082V9.55957C279.082 13.0107 277.583 14.9611 272.925 15.0361L190.862 15.04Z",
    ]

    private static let unit: Path = {
        var path = Path()
        for data in paths {
            path.addPath(svgPath(data))
        }
        return path
    }()

    func path(in rect: CGRect) -> Path {
        Self.unit.applying(CGAffineTransform(translationX: rect.minX, y: rect.minY).scaledBy(x: rect.width / 347, y: rect.height / 21))
    }

    /// The absolute commands of the logo: M, L, H, V, C and Z
    private static func svgPath(_ data: String) -> Path {
        var path = Path()
        let scanner = Scanner(string: data)
        scanner.charactersToBeSkipped = CharacterSet(charactersIn: " ,")
        var command: Character = "M"
        var current = CGPoint.zero
        let letters = CharacterSet.letters

        func number() -> CGFloat? { scanner.scanDouble().map { CGFloat($0) } }

        while !scanner.isAtEnd {
            if let letter = scanner.scanCharacters(from: letters) {
                command = letter.last!
                if command == "Z" {
                    path.closeSubpath()
                    continue
                }
            }
            switch command {
            case "M":
                guard let x = number(), let y = number() else { return path }
                current = CGPoint(x: x, y: y)
                path.move(to: current)
                command = "L"
            case "L":
                guard let x = number(), let y = number() else { return path }
                current = CGPoint(x: x, y: y)
                path.addLine(to: current)
            case "H":
                guard let x = number() else { return path }
                current.x = x
                path.addLine(to: current)
            case "V":
                guard let y = number() else { return path }
                current.y = y
                path.addLine(to: current)
            case "C":
                guard let x1 = number(), let y1 = number(), let x2 = number(), let y2 = number(), let x = number(), let y = number() else { return path }
                current = CGPoint(x: x, y: y)
                path.addCurve(to: current, control1: CGPoint(x: x1, y: y1), control2: CGPoint(x: x2, y: y2))
            default:
                return path
            }
        }
        return path
    }
}

/// The six color stripes of the website
struct ColorsBar: View {
    var height: CGFloat = 16

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Color.stripes.indices, id: \.self) { Color.stripes[$0] }
        }
        .frame(height: height)
        .clipShape(Capsule())
    }
}

/* ------------------------------------------------------- IMAGES ---------------------------------------------------- */
/// Pictures of the API, kept in memory once decoded: the rows of the home page come back to the same pictures often
@MainActor
final class ImageCache {
    static let shared = ImageCache()
    private let cache = NSCache<NSURL, UIImage>()
    private var loading: [URL: Task<UIImage?, Never>] = [:]

    init() {
        cache.totalCostLimit = 300 << 20
    }

    func cached(_ url: URL) -> UIImage? {
        cache.object(forKey: url as NSURL)
    }

    func image(_ url: URL) async -> UIImage? {
        if let image = cached(url) { return image }
        if let task = loading[url] { return await task.value }
        let task = Task.detached(priority: .userInitiated) { () -> UIImage? in
            guard let (data, _) = try? await URLSession.shared.data(from: url), let image = UIImage(data: data) else { return nil }
            return await image.byPreparingForDisplay() ?? image
        }
        loading[url] = task
        let image = await task.value
        loading[url] = nil
        if let image {
            cache.setObject(image, forKey: url as NSURL, cost: Int(image.size.width * image.size.height * image.scale * image.scale * 4))
        }
        return image
    }
}

/// Picture of the API (a path or a full URL), fading in once loaded over a soft placeholder
struct RemoteImage: View {
    let path: String?
    var contentMode: ContentMode = .fill
    @State private var image: UIImage?

    var body: some View {
        let url = ServerConfig.fileURL(path)
        ZStack {
            Rectangle().fill(Color.dWhiteLight.opacity(0.6))
            if let image = image ?? url.flatMap({ ImageCache.shared.cached($0) }) {
                Image(uiImage: image)
                    .resizable()
                    .aspectRatio(contentMode: contentMode)
                    .transition(.opacity)
            }
        }
        .clipped()
        .task(id: url) {
            guard let url else {
                image = nil
                return
            }
            let loaded = await ImageCache.shared.image(url)
            withAnimation(.easeOut(duration: 0.25)) { image = loaded }
        }
    }
}

/* ------------------------------------------------------ PROFILES --------------------------------------------------- */
/// Picture of the user, or its initials on its color, with a rim of glass
struct ProfilePicture: View {
    let user: User
    var size: CGFloat = 80

    var body: some View {
        ZStack {
            Circle().fill(Color.named(user.color))
            if user.profilePicture?.isEmpty == false {
                RemoteImage(path: user.profilePicture)
            } else {
                Text(String(user.username.prefix(2)).uppercased())
                    .font(HTFont.condensed(size * 0.45))
                    .tracking(size * 0.01)
                    .foregroundStyle(Color.htBlack)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay { GlassRim(shape: Circle()) }
    }
}

/// The guest has no picture: a gray circle with the person icon
struct GuestPicture: View {
    var size: CGFloat = 80

    var body: some View {
        Image(systemName: "person.fill")
            .font(.system(size: size * 0.45))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Circle().fill(Color.htGray))
            .overlay { GlassRim(shape: Circle()) }
    }
}

struct AvatarStack: View {
    let users: [User]
    var size: CGFloat = 56

    var body: some View {
        HStack(spacing: -size * 0.3) {
            ForEach(Array(users.enumerated()), id: \.element.id) { index, user in
                ProfilePicture(user: user, size: size).zIndex(Double(-index))
            }
        }
    }
}

/* -------------------------------------------------------- TEXTS ---------------------------------------------------- */
struct EpisodeLabel: View {
    let season: Int
    let episode: Int
    var color: Color = .dBlack

    var body: some View {
        Text(L("serie_season_episode", season, episode)).font(HTText.small).foregroundStyle(color)
    }
}

/// Title of a section of the home page
struct SectionTitle: View {
    let title: String

    var body: some View {
        Text(title.uppercased()).font(HTText.section).foregroundStyle(Color.dBlack)
    }
}

/// Big title of the website with its exponent (the year of a media, the number of seasons...)
struct BigTitle: View {
    let title: String
    var exponent: String? = nil
    var font: Font = HTText.title

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Text(title.uppercased()).font(font).multilineTextAlignment(.center)
            if let exponent, !exponent.isEmpty {
                Text(exponent).font(HTText.label)
            }
        }
        .foregroundStyle(Color.dBlack)
    }
}

struct SmallText: View {
    let text: String
    var color: Color = .htGray

    init(_ text: String, color: Color = .htGray) {
        self.text = text
        self.color = color
    }

    var body: some View {
        Text(text).font(HTText.small).foregroundStyle(color)
    }
}

/// A pane of glass that breathes while its content loads
struct Placeholder: View {
    var radius: CGFloat = 28
    @State private var on = false

    var body: some View {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
            .fill(Color.dBlack.opacity(on ? 0.1 : 0.04))
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .onAppear {
                withAnimation(.easeInOut(duration: 0.9).repeatForever()) { on = true }
            }
    }
}

/// Watched part of a media, at the bottom of its picture
struct ProgressLine: View {
    let fraction: Double
    @Environment(\.accent) private var accent

    var body: some View {
        GeometryReader { geometry in
            ZStack(alignment: .leading) {
                Rectangle().fill(.white.opacity(0.25))
                Rectangle().fill(accent).frame(width: geometry.size.width * min(1, max(0, fraction)))
            }
        }
        .frame(height: 8)
    }
}

struct CenteredMessage<Action: View>: View {
    let text: String
    @ViewBuilder var action: () -> Action

    var body: some View {
        VStack(spacing: 32) {
            Text(text).font(HTText.body).foregroundStyle(Color.htGray).multilineTextAlignment(.center)
            action()
        }
        .frame(maxWidth: .infinity)
        .padding(80)
    }
}

extension CenteredMessage where Action == EmptyView {
    init(text: String) {
        self.text = text
        action = { EmptyView() }
    }
}

/// Network error with its retry button
struct ErrorMessage: View {
    let retry: () -> Void

    var body: some View {
        CenteredMessage(text: L("error_network")) {
            GlassButton(title: L("retry"), icon: "arrow.clockwise", variant: .primary, action: retry)
        }
    }
}
