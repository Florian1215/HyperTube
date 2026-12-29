import Foundation

enum ServerConfig {
    static let defaultServerURL = "https://hypertube.bajeanno.com"

    static let serverURL: String = {
        if let custom = UserDefaults.standard.string(forKey: "serverURL"), !custom.isEmpty {
            return custom.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        }
        return defaultServerURL
    }()

    static let apiURL = serverURL + "/api/v1/"

    static func fileURL(_ path: String?) -> URL? {
        guard let path, !path.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        let full: String
        if path.hasPrefix("http://") || path.hasPrefix("https://") {
            full = path
        } else if path.hasPrefix("//") {
            full = "https:" + path
        } else if path.hasPrefix("/") {
            full = serverURL + path
        } else {
            full = apiURL + path
        }
        return URL(string: full)
    }
}

let supportedLanguages = ["en", "fr", "de"]

func currentLanguage() -> String {
    let code = Locale.current.language.languageCode?.identifier ?? "en"
    return supportedLanguages.contains(code) ? code : "en"
}
