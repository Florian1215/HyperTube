import Foundation

/// A string of Localizable.xcstrings (the keys are the names of the Android TV app strings)
func L(_ key: String) -> String {
    NSLocalizedString(key, comment: "")
}

/// A string with arguments: %lld for the numbers, %@ for the strings
func L(_ key: String, _ args: CVarArg...) -> String {
    String(format: NSLocalizedString(key, comment: ""), locale: Locale.current, arguments: args)
}
