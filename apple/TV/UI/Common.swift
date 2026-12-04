import SwiftUI
import UIKit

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
