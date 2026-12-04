import SwiftUI
import UIKit
import CoreText

// Colors of the website (globals.css). black and white are fixed (over the images, in the player),
// the d colors follow the mode like light-dark() on the website: dBlack is the text, dWhite the background
extension Color {
    static let htBlack = Color(hex: 0x191919)
    static let htBlackLight = Color(hex: 0x292929)
    static let htWhite = Color.white
    static let htWhiteLight = Color(hex: 0xDCDCDC)
    static let htGray = Color(hex: 0x878787)

    static let htYellow = Color(hex: 0xFFD600)
    static let htPink = Color(hex: 0xFFA5F5)
    static let htGreen = Color(hex: 0x00F475)
    static let htPurple = Color(hex: 0x747AF5)
    static let htBlue = Color(hex: 0xAEF0FF)
    static let htRed = Color(hex: 0xFF4742)

    static let dBlack = Color(uiColor: .dynamic(dark: 0xFFFFFF, light: 0x191919))
    static let dBlackLight = Color(uiColor: .dynamic(dark: 0xDCDCDC, light: 0x292929))
    static let dWhite = Color(uiColor: .dynamic(dark: 0x191919, light: 0xFFFFFF))
    static let dWhiteLight = Color(uiColor: .dynamic(dark: 0x292929, light: 0xDCDCDC))

    static let stripes: [Color] = [.htYellow, .htPink, .htGreen, .htPurple, .htBlue, .htRed]

    static func named(_ name: String?) -> Color {
        switch name {
        case "yellow": .htYellow
        case "pink": .htPink
        case "green": .htGreen
        case "blue": .htBlue
        case "red": .htRed
        default: .htPurple
        }
    }

    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: opacity)
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }

    static func dynamic(dark: UInt32, light: UInt32) -> UIColor {
        UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) }
    }
}

/* ------------------------------------------------------ FONTS ----------------------------------------------------- */
/// FT Calhern, the fonts of the website, registered at launch
enum HTFont {
    static func register() {
        let urls = Bundle.main.urls(forResourcesWithExtension: "ttf", subdirectory: nil) ?? []
        let nested = Bundle.main.urls(forResourcesWithExtension: "ttf", subdirectory: "Fonts") ?? []
        for url in urls + nested {
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
        }
    }

    static func light(_ size: CGFloat) -> Font { .custom("FTCalhern-Light", fixedSize: size) }
    static func regular(_ size: CGFloat) -> Font { .custom("FTCalhern", fixedSize: size) }
    static func bold(_ size: CGFloat) -> Font { .custom("FTCalhern-Bold", fixedSize: size) }
    static func wide(_ size: CGFloat) -> Font { .custom("FTCalhern-WideBold", fixedSize: size) }
    static func condensed(_ size: CGFloat) -> Font { .custom("FTCalhern-CondensedRegular", fixedSize: size) }
    static func hairline(_ size: CGFloat) -> Font { .custom("FTCalhern-Hairline", fixedSize: size) }

    static func uiBold(_ size: CGFloat) -> UIFont { UIFont(name: "FTCalhern-Bold", size: size) ?? .boldSystemFont(ofSize: size) }
}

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

/* ---------------------------------------------------- ACCENT ------------------------------------------------------ */
private struct AccentKey: EnvironmentKey {
    static let defaultValue: Color = .htPurple
}

extension EnvironmentValues {
    /// Color of the signed in user, random while nobody is signed in, like the website
    var accent: Color {
        get { self[AccentKey.self] }
        set { self[AccentKey.self] = newValue }
    }
}
