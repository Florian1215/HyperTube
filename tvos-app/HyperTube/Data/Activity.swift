import Foundation

func activityKey(_ activity: Media) -> String {
    "\(activity.type)-\(activity.id)" + (activity.episode.map { "-\($0.id)" } ?? "")
}

/// Port of groupActivities (src/components/FriendsActivity.tsx): the episodes of a series
/// watched by exactly the same friends end up in the same stack
func groupActivities(_ activities: [Media]) -> [[Media]] {
    var episodeOrder: [String] = []
    var episodes: [String: [Media]] = [:]
    for activity in activities {
        let key = activityKey(activity)
        if episodes[key] == nil {
            episodeOrder.append(key)
            episodes[key] = []
        }
        if !episodes[key]!.contains(where: { $0.user?.id == activity.user?.id }) {
            episodes[key]!.append(activity)
        }
    }

    var stackOrder: [String] = []
    var stacks: [String: [Media]] = [:]
    for key in episodeOrder {
        let episode = episodes[key]!
        let users = episode.compactMap { $0.user?.id }.sorted().map(String.init).joined(separator: ",")
        let stackKey = "\(episode[0].type)-\(episode[0].id)/\(users)"
        if stacks[stackKey] == nil {
            stackOrder.append(stackKey)
            stacks[stackKey] = []
        }
        stacks[stackKey]! += episode
    }
    return stackOrder.map { stacks[$0]! }
}
