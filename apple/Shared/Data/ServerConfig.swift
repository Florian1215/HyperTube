import Foundation

enum ServerConfig {
    /// The debug builds talk to a local server, the release to the production.
    /// A launch argument overrides it for a run (scheme > Run > Arguments): `-serverURL http://192.168.1.30:8080`
    static let serverURL: String = {
        if let custom = UserDefaults.standard.string(forKey: "serverURL"), !custom.isEmpty {
            return custom.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        }
        #if DEBUG
        // The simulator reaches the Mac on localhost, use the LAN IP of the Mac for a real Apple TV
        return "http://localhost:8080"
        #else
        return "https://hypertube.bajeanno.com"
        #endif
    }()

    static let apiURL = serverURL + "/api/v1/"

    /// Same rules as getApiFileUrl on the website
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

/// Language of the API answers (Accept-Language), the one of the device when the website has it
func currentLanguage() -> String {
    let code = Locale.current.language.languageCode?.identifier ?? "en"
    return supportedLanguages.contains(code) ? code : "en"
}
