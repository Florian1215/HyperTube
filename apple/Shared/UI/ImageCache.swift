import SwiftUI
#if canImport(UIKit)
import UIKit
typealias PlatformImage = UIImage
#else
import AppKit
typealias PlatformImage = NSImage
#endif

/// Pictures of the API, kept in memory once decoded: the rows of the home page come back to the same pictures often
@MainActor
final class ImageCache {
    static let shared = ImageCache()
    private let cache = NSCache<NSURL, PlatformImage>()
    private var loading: [URL: Task<PlatformImage?, Never>] = [:]

    init() {
        cache.totalCostLimit = 300 << 20
    }

    func cached(_ url: URL) -> PlatformImage? {
        cache.object(forKey: url as NSURL)
    }

    func image(_ url: URL) async -> PlatformImage? {
        if let image = cached(url) { return image }
        if let task = loading[url] { return await task.value }
        let task = Task.detached(priority: .userInitiated) { () -> PlatformImage? in
            guard let (data, _) = try? await URLSession.shared.data(from: url), let image = PlatformImage(data: data) else { return nil }
            #if canImport(UIKit)
            return await image.byPreparingForDisplay() ?? image
            #else
            return image
            #endif
        }
        loading[url] = task
        let image = await task.value
        loading[url] = nil
        if let image {
            cache.setObject(image, forKey: url as NSURL, cost: Int(image.size.width * image.size.height * 4))
        }
        return image
    }
}

extension Image {
    init(platformImage: PlatformImage) {
        #if canImport(UIKit)
        self.init(uiImage: platformImage)
        #else
        self.init(nsImage: platformImage)
        #endif
    }
}

/// Picture of the API (a path or a full URL), fading in once loaded over a soft placeholder
struct RemoteImage: View {
    let path: String?
    var contentMode: ContentMode = .fill
    @State private var image: PlatformImage?

    var body: some View {
        let url = ServerConfig.fileURL(path)
        ZStack {
            Rectangle().fill(Color.dWhiteLight.opacity(0.6))
            if let image = image ?? url.flatMap({ ImageCache.shared.cached($0) }) {
                Image(platformImage: image)
                    .resizable()
                    .aspectRatio(contentMode: contentMode)
                    .transition(.opacity)
            }
        }
        .clipped()
        .task(id: url) {
            guard let url else {
                image = nil
                return
            }
            let loaded = await ImageCache.shared.image(url)
            withAnimation(.easeOut(duration: 0.25)) { image = loaded }
        }
    }
}
