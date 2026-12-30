import SwiftUI

private let MAX_COMMENT = 1000

struct CommentsView: View {
    let type: String
    let id: String
    @Environment(AppModel.self) private var app
    @State private var comments: PagedModel<Comment>?
    @State private var draft = ""
    @State private var sending = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if app.user != nil {
                    CommentEditor(text: $draft, submit: L("mac_comment_publish"), busy: sending, onSubmit: publish)
                }
                if let comments {
                    CommentList(comments: comments)
                }
            }
            .frame(maxWidth: 820)
            .frame(maxWidth: .infinity)
            .padding(PAGE_PADDING)
        }
        .background(AppBackground())
        .navigationTitle(L("comments_title"))
        .task {
            guard comments == nil else { return }
            let repository = app.repository
            comments = PagedModel { try await repository.comments(type, id, page: $0) }
        }
    }

    private func publish() {
        sending = true
        app.attempt {
            defer { sending = false }
            try await app.repository.publishComment(type, id, content: draft.trimmingCharacters(in: .whitespacesAndNewlines))
            draft = ""
            comments?.reload()
            app.notifyChanged()
        }
    }
}

private struct CommentEditor: View {
    @Binding var text: String
    let submit: String
    var busy = false
    var onCancel: (() -> Void)? = nil
    let onSubmit: () -> Void

    var body: some View {
        let length = text.trimmingCharacters(in: .whitespacesAndNewlines).count

        VStack(alignment: .trailing, spacing: 10) {
            TextField(L("mac_comment_write"), text: $text, axis: .vertical)
                .textFieldStyle(.roundedBorder)
                .lineLimit(3...10)
            HStack(spacing: 10) {
                Text("\(length)/\(MAX_COMMENT)").font(.caption).monospacedDigit().foregroundStyle(length > MAX_COMMENT ? Color.htRed : .secondary)
                if let onCancel {
                    Button(L("cancel"), action: onCancel)
                }
                Button(submit, action: onSubmit)
                    .buttonStyle(.glassProminent)
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(length == 0 || length > MAX_COMMENT || busy)
            }
        }
    }
}

struct CommentList: View {
    let comments: PagedModel<Comment>

    var body: some View {
        if comments.error {
            ErrorView { comments.reload() }.frame(maxWidth: .infinity)
        } else if comments.items.isEmpty && !comments.loading {
            ContentUnavailableView(L("comments_none"), systemImage: "text.bubble").frame(maxWidth: .infinity).padding(.top, 40)
        } else {
            LazyVStack(spacing: 12) {
                ForEach(comments.items) { comment in
                    CommentRow(comment: comment, onChanged: comments.reload)
                        .onAppear { if comment.id == comments.items.last?.id { comments.loadMore() } }
                }
                if comments.loading {
                    ProgressView().controlSize(.small)
                }
            }
        }
    }
}

private struct CommentRow: View {
    let comment: Comment
    let onChanged: () -> Void
    @Environment(AppModel.self) private var app
    @State private var edited: String?
    @State private var confirmsDelete = false

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Button(action: open) {
                if let media = comment.media {
                    RemoteImage(path: media.backdropUrl ?? media.posterUrl)
                        .frame(width: 128, height: 72)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                } else {
                    ProfilePicture(user: comment.user, size: 38)
                }
            }
            .buttonStyle(CardButtonStyle())
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline) {
                    Button(comment.media?.title ?? comment.user.username, action: open).buttonStyle(.plain).font(.headline)
                    Text([formatDate(comment.updatedAt), comment.edited ? L("comments_edited") : nil].compactMap { $0 }.joined(separator: " · "))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    Spacer()
                    if isMine && edited == nil {
                        ownMenu
                    }
                }
                if let edited {
                    CommentEditor(text: Binding(get: { edited }, set: { self.edited = $0 }), submit: L("save"), onCancel: { self.edited = nil }, onSubmit: save)
                } else {
                    Text(comment.content).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .foregroundStyle(Color.dBlack)
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.dBlack.opacity(0.03)))
        .contextMenu {
            if !isMine {
                UserMenuItems(user: comment.user, app: app) { _ in onChanged() }
            }
        }
        .confirmationDialog(L("mac_comment_delete_confirm"), isPresented: $confirmsDelete) {
            Button(L("mac_comment_delete"), role: .destructive, action: delete)
            Button(L("cancel"), role: .cancel) {}
        }
    }

    private var isMine: Bool { app.user?.id == comment.user.id }

    private var ownMenu: some View {
        Menu {
            Button(L("mac_comment_edit"), systemImage: "pencil") { edited = comment.content }
            Button(L("mac_comment_delete"), systemImage: "trash", role: .destructive) { confirmsDelete = true }
        } label: {
            Image(systemName: "ellipsis")
        }
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .fixedSize()
    }

    private func open() {
        if let media = comment.media {
            app.open(.media(type: media.type, id: media.id))
        } else {
            app.open(.user(id: comment.user.id))
        }
    }

    private func save() {
        guard let content = edited?.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
        app.attempt {
            try await app.repository.editComment(comment.id, content: content)
            edited = nil
            onChanged()
        }
    }

    private func delete() {
        app.attempt {
            try await app.repository.deleteComment(comment.id)
            onChanged()
            app.notifyChanged()
        }
    }
}
