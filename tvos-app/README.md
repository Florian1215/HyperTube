# HyperTube Apple TV

Apple TV app of HyperTube, native Swift + SwiftUI for tvOS 26, with the Liquid Glass design of the website
(`glassEffect`, the `.glass` / `.glassProminent` button styles and the glass transport bar of the tvOS player).
Same features as the Android TV app (`../tv-app`), which it ports screen by screen.

## Run

1. Open `HyperTube.xcodeproj` in Xcode 26 or later.
2. In the `HyperTube` target > Signing & Capabilities, choose your team (the bundle id is `com.hypertube.tv`).
3. Start HyperTube (`make` at the root of the repo) and run on an Apple TV simulator, or on an Apple TV paired with Xcode
   (Window > Devices and Simulators).

The debug builds talk to `http://localhost:8080` (the Mac, seen from the simulator) over plain http
(`Config/Info-Debug.plist` allows it), the release to the production `https://hypertube.bajeanno.com` over https only
(`Data/ServerConfig.swift`). For a real Apple TV in debug, give the LAN IP of the Mac as a launch argument
(Product > Scheme > Edit Scheme > Run > Arguments): `-serverURL http://192.168.1.30:8080`.

From the command line:

```sh
xcodebuild -project HyperTube.xcodeproj -scheme HyperTube -destination 'platform=tvOS Simulator,name=Apple TV 4K (3rd generation)' build
```

The project uses a synchronized folder: every file added to `HyperTube/` is part of the app, nothing to add in Xcode.

## Code

| Folder | |
| --- | --- |
| `Data/` | API client (tokens refreshed on a 401 like the website), models, accounts in the keychain (`TokenStore`), `AppModel` (session, mode, navigation, notifications, cast from the website), ports of `getBestTorrent` and `groupActivities` |
| `UI/` | Colors and fonts of the website (`Theme`), the glass components (`Glass`: background, buttons, chips, focus styles, dialogs, notifications), media card and its menu, top bar and profiles |
| `Screens/` | One file per page of the website |
| `Player/` | `AVPlayerViewController` and the subtitles |
| `Localizable.xcstrings` | English, French and German, generated from the `strings.xml` of the Android TV app (same keys) |

## Screens

| Website | Apple TV app |
| --- | --- |
| `src/app/page.tsx` | `Screens/Home.swift`: hero of the featured medias (auto slide every 6 s, the whole hero is focusable: select opens the media, left/right change the slide), friends activity (stacks of episodes, the focused one comes to the front), continue watching, featured, popular, top rated, coming soon, direct streaming. Each row ends with a "See all" card |
| `src/app/search/page.tsx` | `Screens/Search.swift`: movies / series / people / users (3 big cards per line), the "see all" lists of the home page, follow users, infinite scroll |
| `src/app/[type]/[id]/page.tsx` | `Screens/MediaView.swift`: watch / resume (best source chosen automatically), watchlist, feature, torrent request, information, watched by, seasons and episodes, collection |
| `src/app/users/[id]/page.tsx` | `Screens/Profiles.swift`: profile, follow, history (movies, series, watchlist) |
| `src/app/people/[id]/page.tsx` | `Screens/Profiles.swift`: biography, medias by role |
| `src/components/ui/VideoPlayer.tsx` | `Player/`: resume, progress saved like the website, audio tracks of the playlist, subtitles of `tracks.json`, next episode (downloaded as soon as the button shows up, played at the end) |
| Sign in modal | `Screens/Login.swift`: QR code to sign in with a phone (same backend as the Android TV app, see `../tv-app/README.md`) |
| Navbar account menu | Profiles dialog: several accounts signed in at once, the guest (watches without an account), add an account, light / dark mode, log out |

The right click menu of the website (watchlist, watched / not watched, clear progress, feature) is the context menu of tvOS:
**press and hold select** on any media card, hero, episode or part of a collection.

The "Watch on TV" button of the website works with the Apple TV too: while the app is in the foreground with an account,
it polls `GET /api/v1/tv/poll/` like the Android TV app (see `../tv-app/README.md`, "Cast from the website").

Left out, like on Android TV: comments, sorting the search results, the credits modal, the manual source selection.
Not ported from Android TV: the Watch Next row of the home screen (on tvOS it would be a Top Shelf extension).

## Remote

The player is the one of tvOS: click to play / pause, swipe or press left / right to seek (±10 s), swipe down for the
info, audio, subtitles and next episode, Menu to go back to the page. The subtitles are WebVTT files next to the playlist,
not in it: the app reads them (again every 20 s while transcoding, they grow) and draws them over the video.
The stream is a growing playlist while transcoding, so the transport bar may show it as live until the transcoding ends.

## Design

The Liquid Glass of the website (branch `test/liquid-glass`) with the material of tvOS 26:

- every page is set on the color of the mode with soft blobs of the six colors of HyperTube, and under the top of the page
  the blurred backdrop of the media shown, so the glass has something to refract;
- the navbar is a capsule of glass, the buttons are glass (the primary ones tinted with the accent of the user), the
  filters and tabs are glass chips;
- the images are framed like glass (bright rim, soft lift), their texts sit on frosted plates;
- the focus (the hover of the website) lifts the element and rings it with the accent;
- the dialogs (profiles, feature, watched by, player error) are panes of glass over a frosted scrim.

The icon and the top shelf images are in `Assets.xcassets`: the logo on a plate of glass in front of the six colors,
on two layers for the parallax of the tvOS home screen.
