import SwiftUI

struct MediaMenuItems: View {
    let target: MenuTarget
    let app: AppModel

    var body: some View {
        let media = target.media
        let isSeries = media.type == SERIES

        if media.requested {
            Button(L("media_hide_continue"), systemImage: "eye.slash") { app.hideFromContinue(media) }
        }
        if let state = media.watchState {
            let paused = state == WATCH_PAUSED
            Button(L(paused ? "media_resume_series" : "media_pause_series"), systemImage: paused ? "play" : "pause") { app.setPaused(media, !paused) }
        }
        let inWatchlist = media.inWatchlist == true
        Button(L(inWatchlist ? "media_remove_watchlist" : "media_add_watchlist"), systemImage: inWatchlist ? "bookmark.slash" : "bookmark") {
            app.setWatchlist(media, !inWatchlist)
        }
        if !target.isWholeSeries {
            Button(L(isSeries ? "media_log_episode" : "media_log_movie") + "…", systemImage: "calendar.badge.plus") { app.dialog = .log(target) }
        }
        if app.user?.hasPerm(PERM_RECOMMEND) == true {
            Button(L("media_set_feature") + "…", systemImage: "star") { app.dialog = .feature(media, nil) }
        }
        if target.complete {
            Button(clearTitle, systemImage: target.deletesLog ? "trash" : "eye.slash") { app.clearProgress(target) }
        } else {
            Button(L("media_set_watched"), systemImage: "checkmark") { app.setWatched(target) }
        }
        if target.hasProgress {
            Button(L("media_clear_progress"), systemImage: "arrow.counterclockwise") { app.clearProgress(target) }
        }
    }

    private var clearTitle: String {
        guard target.deletesLog else { return L("media_set_not_watched") }
        return L(target.media.type == SERIES ? "media_delete_log_episode" : "media_delete_log_movie")
    }
}

struct UserMenuItems: View {
    let user: User
    let app: AppModel
    let onChanged: (User) -> Void

    var body: some View {
        if app.user != nil && app.user?.id != user.id {
            let blocked = user.isBlocked == true
            let following = user.isFollowing == true
            if !blocked {
                Button(L(following ? "unfollow" : "follow"), systemImage: following ? "person.badge.minus" : "person.badge.plus") {
                    app.setFollow(user, !following, onChanged: onChanged)
                }
            }
            Button(L(blocked ? "profile_unblock" : "profile_block", user.username), systemImage: "hand.raised") {
                app.setBlock(user, !blocked, onChanged: onChanged)
            }
        }
    }
}

struct GenreMenu: View {
    let selected: Set<Int>
    let onChange: (Set<Int>) -> Void

    var body: some View {
        Menu {
            Toggle(L("filter_all_genres"), isOn: Binding(get: { selected.isEmpty }, set: { _ in onChange([]) }))
            Divider()
            ForEach(genres().sorted { $0.name.localizedCompare($1.name) == .orderedAscending }, id: \.id) { genre in
                Toggle(genre.name, isOn: Binding(get: { selected.contains(genre.id) }, set: { on in
                    onChange(on ? selected.union([genre.id]) : selected.subtracting([genre.id]))
                }))
            }
        } label: {
            FilterLabel(title: selected.isEmpty ? L("filter_genre") : genres(of: Array(selected)).map(\.name).joined(separator: ", "), active: !selected.isEmpty)
        }
    }
}

struct SortMenu<Value: Hashable>: View {
    let options: [(value: Value, name: String)]
    let selected: Value
    let reversed: Bool
    let onSelect: (Value) -> Void

    var body: some View {
        Menu {
            ForEach(options, id: \.value) { option in
                Button { onSelect(option.value) } label: {
                    if option.value == selected {
                        Label(option.name, systemImage: arrow)
                    } else {
                        Text(option.name)
                    }
                }
            }
        } label: {
            FilterLabel(title: options.first { $0.value == selected }?.name ?? L("filter_sort"), icon: arrow, active: selected != options.first?.value || reversed)
        }
    }

    private var arrow: String { reversed ? "arrow.up" : "arrow.down" }
}

struct LibraryMenus: View {
    let model: UserModel

    var body: some View {
        SortMenu(options: model.sorts, selected: model.sort, reversed: model.reversed, onSelect: model.setSort)
        GenreMenu(selected: model.filters.genres) { genres in change { $0.genres = genres } }
        ForEach(model.choices) { choice in
            Menu {
                Picker(choice.title, selection: Binding(get: { model.filters[keyPath: choice.id] }, set: { value in change { $0[keyPath: choice.id] = value } })) {
                    ForEach(choice.options, id: \.value) { option in
                        Text(option.name).tag(option.value)
                    }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            } label: {
                FilterLabel(title: choice.label(model.filters), active: model.filters[keyPath: choice.id] != nil)
            }
        }
        if model.options.hasLetterboxd {
            Button { change { $0.liked.toggle() } } label: {
                FilterLabel(title: L("filter_liked"), icon: model.filters.liked ? "heart.fill" : "heart", active: model.filters.liked)
            }
        }
        if model.filters.isActive {
            Button { model.setFilters(LibraryFilters()) } label: {
                FilterLabel(title: L("filter_reset"), icon: "xmark", active: false)
            }
        }
    }

    private func change(_ edit: (inout LibraryFilters) -> Void) {
        var filters = model.filters
        edit(&filters)
        model.setFilters(filters)
    }
}

struct FilterLabel: View {
    let title: String
    var icon: String? = nil
    let active: Bool

    var body: some View {
        HStack(spacing: 8) {
            if let icon {
                Image(systemName: icon)
            }
            Text(title).lineLimit(1)
        }
        .fontWeight(active ? .bold : .regular)
    }
}
