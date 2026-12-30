import SwiftUI

struct UsersView: View {
    let list: UserList
    let userId: Int
    @Environment(AppModel.self) private var app
    @State private var model: PagedModel<User>?

    var body: some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 40) {
                TopBar()
                BigTitle(title: list.title)
                if let model {
                    content(model)
                }
            }
        }
        .scrollClipDisabled()
        .background(AppBackground())
        .task {
            guard model == nil else { return }
            let repository = app.repository
            model = PagedModel { try await repository.users(list, of: userId, page: $0) }
        }
    }

    @ViewBuilder
    private func content(_ model: PagedModel<User>) -> some View {
        if model.items.isEmpty && model.loading {
            Placeholder(radius: 70).frame(height: 140)
        } else if model.error {
            ErrorMessage { model.reload() }
        } else if model.items.isEmpty {
            CenteredMessage(text: list.emptyText)
        } else {
            ForEach(model.items) { user in
                UserRow(user: user, onChanged: model.replace)
                    .onAppear { if user.id == model.items.last?.id { model.loadMore() } }
            }
        }
    }
}

struct UserRow: View {
    let user: User
    let onChanged: (User) -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        let canAct = app.user != nil && app.user?.id != user.id

        HStack(spacing: 32) {
            Button { app.open(.user(id: user.id)) } label: {
                HStack(spacing: 32) {
                    ProfilePicture(user: user, size: 100)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(user.username).font(HTFont.bold(38))
                        if user.isBlocked == true {
                            SmallText(L("profile_blocked", user.username))
                        }
                    }
                    Spacer()
                }
                .foregroundStyle(Color.dBlack)
                .padding(20)
            }
            .buttonStyle(GlassRowStyle(radius: 70))
            .userMenu(user, onChanged: onChanged)
            if canAct && user.isBlocked != true {
                FollowButton(user: user) { app.setFollow(user, user.isFollowing != true, onChanged: onChanged) }
            }
        }
        .focusSection()
    }
}

struct FollowButton: View {
    let user: User
    var enabled = true
    let action: () -> Void

    var body: some View {
        let following = user.isFollowing == true
        GlassButton(title: L(following ? "unfollow" : "follow"), variant: following ? .secondary : .primary, enabled: enabled, action: action)
    }
}

extension View {
    func userMenu(_ user: User, onChanged: @escaping (User) -> Void) -> some View {
        modifier(UserMenuModifier(user: user, onChanged: onChanged))
    }
}

private struct UserMenuModifier: ViewModifier {
    let user: User
    let onChanged: (User) -> Void
    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
        if app.user != nil && app.user?.id != user.id {
            content.contextMenu { UserMenuItems(user: user, app: app, onChanged: onChanged) }
        } else {
            content
        }
    }
}
