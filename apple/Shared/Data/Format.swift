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

func formatDate(_ value: String?) -> String? {
    parseDate(value)?.formatted(date: .long, time: .omitted)
}

func isFuture(_ value: String?) -> Bool {
    guard let date = parseDate(value) else { return false }
    return date > Calendar.current.startOfDay(for: Date())
}

func formatTime(_ seconds: Double) -> String {
    let total = max(0, Int(seconds))
    let h = total / 3600, m = (total % 3600) / 60, s = total % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
}

func formatRuntime(_ minutes: Int) -> String {
    String(format: "%dh%02d", minutes / 60, minutes % 60)
}

func displayCountry(_ code: String) -> String {
    Locale.current.localizedString(forRegionCode: code) ?? code
}

func formatMoney(_ value: Int?) -> String? {
    guard let value, value > 0 else { return nil }
    return value.formatted(.currency(code: "USD").precision(.fractionLength(0)))
}

func starText(_ value: Double) -> String {
    String(repeating: "★", count: Int(value)) + (value.truncatingRemainder(dividingBy: 1) == 0 ? "" : "½")
}

private let TMDB_CANTONESE = "cn"
private let CANTONESE = "yue"

func displayLanguage(_ code: String?) -> String? {
    guard var code, !code.isEmpty, code != "und" else { return nil }
    if code == TMDB_CANTONESE {
        code = CANTONESE
    }
    return Locale.current.localizedString(forLanguageCode: code)?.capitalized(with: Locale.current) ?? code
}
