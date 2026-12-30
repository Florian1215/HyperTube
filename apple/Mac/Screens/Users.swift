import SwiftUI

struct UsersView: View {
    let list: UserList
    let userId: Int
    @Environment(AppModel.self) private var app
    @State private var model: PagedModel<User>?

    var body: some View {
        ScrollView {
            if let model {
                LazyVStack(spacing: 8) {
                    ForEach(model.items) { user in
                        UserRow(user: user, onChanged: model.replace)
                            .onAppear { if user.id == model.items.last?.id { model.loadMore() } }
                    }
                    if model.loading {
                        ProgressView().controlSize(.small).padding()
                    }
                }
                .padding(PAGE_PADDING)
            }
        }
        .background(AppBackground())
        .overlay {
            if let model, !model.loading {
                if model.error {
                    ErrorView { model.reload() }
                } else if model.items.isEmpty {
                    ContentUnavailableView(list.emptyText, systemImage: "person.2")
                }
            }
        }
        .navigationTitle(list.title)
        .task {
            guard model == nil else { return }
            let repository = app.repository
            model = PagedModel { try await repository.users(list, of: userId, page: $0) }
        }
    }
}

struct UserRow: View {
    let user: User
    let onChanged: (User) -> Void
    @Environment(AppModel.self) private var app
    @State private var hovered = false

    var body: some View {
        HStack(spacing: 14) {
            Button { app.open(.user(id: user.id)) } label: {
                HStack(spacing: 14) {
                    ProfilePicture(user: user, size: 44)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(user.username).font(.title3.weight(.semibold))
                        if user.isBlocked == true {
                            Text(L("profile_blocked", user.username)).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                }
                .foregroundStyle(Color.dBlack)
                .contentShape(Rectangle())
            }
            .buttonStyle(CardButtonStyle())
            if app.user != nil && app.user?.id != user.id && user.isBlocked != true {
                FollowButton(following: user.isFollowing == true) { app.setFollow(user, user.isFollowing != true, onChanged: onChanged) }
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.dBlack.opacity(hovered ? 0.07 : 0.03)))
        .onHover { hovered = $0 }
        .contextMenu { UserMenuItems(user: user, app: app, onChanged: onChanged) }
    }
}

struct FollowButton: View {
    let following: Bool
    let action: () -> Void

    var body: some View {
        if following {
            Button(L("unfollow"), action: action).buttonStyle(.glass)
        } else {
            Button(L("follow"), action: action).buttonStyle(.glassProminent)
        }
    }
}
