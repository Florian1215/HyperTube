import SwiftUI

private let STAR_COUNT = 5

struct Stars: View {
    let value: Double
    var size: CGFloat = 14
    var empty: Color = .htGray
    @Environment(\.accent) private var accent

    var body: some View {
        row(empty)
            .overlay {
                GeometryReader { geometry in
                    row(accent)
                        .frame(width: geometry.size.width * fraction, alignment: .leading)
                        .clipped()
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(L("media_rated", String(format: "%.1f", value)))
    }

    private var fraction: Double { min(1, max(0, (value * 4).rounded() / 4 / Double(STAR_COUNT))) }

    private func row(_ color: Color) -> some View {
        HStack(spacing: size * 0.1) {
            ForEach(0..<STAR_COUNT, id: \.self) { _ in
                Image(systemName: "star.fill").font(.system(size: size))
            }
        }
        .foregroundStyle(color)
        .fixedSize()
    }
}

struct OpinionBadges: View {
    let liked: Bool
    var commented = false
    var size: CGFloat = 14

    var body: some View {
        Group {
            if liked {
                Image(systemName: "heart.fill").accessibilityLabel(L("media_liked"))
            }
            if commented {
                Image(systemName: "text.bubble.fill").accessibilityLabel(L("media_commented"))
            }
        }
        .font(.system(size: size))
    }
}
