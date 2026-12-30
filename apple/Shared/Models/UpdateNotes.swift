import Foundation

struct UpdateNote: Identifiable {
    enum Kind {
        case heading, paragraph, picture
    }

    let id: Int
    let kind: Kind
    let text: String

    var styled: AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
    }
}

extension SiteUpdate {
    var notes: [UpdateNote] {
        content.split(separator: "\n").filter { !$0.allSatisfy(\.isWhitespace) }.enumerated().map { index, line in
            if let picture = line.firstMatch(of: /^!\[[^\]]*\]\(([^)\s]+)/) {
                return UpdateNote(id: index, kind: .picture, text: String(picture.1))
            }
            if let heading = line.firstMatch(of: /^#+\s+(.*)/) {
                return UpdateNote(id: index, kind: .heading, text: String(heading.1))
            }
            return UpdateNote(id: index, kind: .paragraph, text: String(line.replacing(/^\s*[-*]\s+/, with: "• ")))
        }
    }
}
