import SwiftUI

struct CommentsView: View {
    let type: String
    let id: String
    @Environment(AppModel.self) private var app
    @State private var comments: PagedModel<Comment>?

    var body: some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 40) {
                TopBar()
                BigTitle(title: L("comments_title"))
                if let comments {
                    CommentList(comments: comments)
                }
            }
        }
        .scrollClipDisabled()
        .background(AppBackground())
        .task {
            guard comments == nil else { return }
            let repository = app.repository
            comments = PagedModel { try await repository.comments(type, id, page: $0) }
        }
    }
}

struct CommentList: View {
    let comments: PagedModel<Comment>

    var body: some View {
        if comments.items.isEmpty && comments.loading {
            Placeholder(radius: 40).frame(height: 180)
        } else if comments.error {
            ErrorMessage { comments.reload() }
        } else if comments.items.isEmpty {
            CenteredMessage(text: L("comments_none"))
        } else {
            LazyVStack(spacing: 28) {
                ForEach(comments.items) { comment in
                    CommentRow(comment: comment, onChanged: comments.reload)
                        .onAppear { if comment.id == comments.items.last?.id { comments.loadMore() } }
                }
            }
        }
    }
}

private struct CommentRow: View {
    let comment: Comment
    let onChanged: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        if let media = comment.media {
            button.mediaMenu(MenuTarget(media))
        } else {
            button.userMenu(comment.user) { _ in onChanged() }
        }
    }

    private var button: some View {
        Button(action: open) {
            HStack(alignment: .top, spacing: 36) {
                if let media = comment.media {
                    RemoteImage(path: media.backdropUrl ?? media.posterUrl)
                        .frame(width: 280, height: 168)
                        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                } else {
                    ProfilePicture(user: comment.user, size: 88)
                }
                VStack(alignment: .leading, spacing: 10) {
                    Text(comment.media?.title ?? comment.user.username).font(HTText.bold)
                    SmallText([formatDate(comment.updatedAt), comment.edited ? L("comments_edited") : nil].compactMap { $0 }.joined(separator: " · "))
                    Text(comment.content).font(HTText.body).multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .foregroundStyle(Color.dBlack)
            .padding(28)
        }
        .buttonStyle(GlassRowStyle(radius: 40, focusScale: 1.01))
    }

    private func open() {
        if let media = comment.media {
            app.open(.media(type: media.type, id: media.id))
        } else {
            app.open(.user(id: comment.user.id))
        }
    }
}
