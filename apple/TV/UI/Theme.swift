import SwiftUI
import UIKit

/// Text styles of the Android TV app, twice bigger: tvOS lays out 1920 points where Android TV lays out 960 dp
enum HTText {
    static let hero = HTFont.condensed(132)
    static let title = HTFont.condensed(88)
    static let section = HTFont.wide(30)
    static let tag = HTFont.condensed(42)
    static let body = HTFont.light(30)
    static let bold = HTFont.bold(30)
    static let label = HTFont.hairline(40)
    static let small = HTFont.light(24)
}

/// Wider than 16:9 so the top bar and the next row stay visible around the heroes
let HERO_RATIO: CGFloat = 2.4
let CARD_WIDTH: CGFloat = 520

extension HTFont {
    static func uiBold(_ size: CGFloat) -> UIFont { UIFont(name: "FTCalhern-Bold", size: size) ?? .boldSystemFont(ofSize: size) }
}
