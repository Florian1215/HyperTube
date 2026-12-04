import Foundation

private let dayFormatter: DateFormatter = {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter
}()

func parseDate(_ value: String?) -> Date? {
    guard let value, value.count >= 10 else { return nil }
    return dayFormatter.date(from: String(value.prefix(10)))
}

/// "4 December 2026" in the language of the device
func formatDate(_ value: String?) -> String? {
    parseDate(value)?.formatted(date: .long, time: .omitted)
}

func isFuture(_ value: String?) -> Bool {
    guard let date = parseDate(value) else { return false }
    return date > Calendar.current.startOfDay(for: Date())
}

/// "1:02:03" or "2:03", like formatTime on the website
func formatTime(_ seconds: Double) -> String {
    let total = max(0, Int(seconds))
    let h = total / 3600, m = (total % 3600) / 60, s = total % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
}

func formatRuntime(_ minutes: Int) -> String {
    String(format: "%dh%02d", minutes / 60, minutes % 60)
}

func displayLanguage(_ code: String?) -> String? {
    guard let code, !code.isEmpty, code != "und" else { return nil }
    return Locale.current.localizedString(forLanguageCode: code)?.capitalized(with: Locale.current) ?? code
}
