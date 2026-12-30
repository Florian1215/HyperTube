# HyperTube for Apple TV and Mac

The Apple apps of HyperTube, native Swift + SwiftUI for tvOS 26 and macOS 26 with the Liquid Glass design of the website.
One Xcode project, two targets sharing the API, the accounts, the models of the pages and the playback:

| Target | Folders | |
| --- | --- | --- |
| `HyperTube TV` | `Shared/` + `TV/` | Apple TV, same features as the Android TV app (`../tv-app`), ported screen by screen |
| `HyperTube Mac` | `Shared/` + `Mac/` | Mac, the website as a Mac app: sidebar, toolbar search, menus and shortcuts, settings |

## Run

1. Open `HyperTube.xcodeproj` in Xcode 26 or later.
2. In each target > Signing & Capabilities, choose your team (bundle ids `com.hypertube.tv` and `com.hypertube.mac`).
3. Choose the scheme `HyperTube TV` (Apple TV simulator, or an Apple TV
   paired with Xcode in Window > Devices and Simulators) or `HyperTube Mac` (My Mac) and run.

Debug and release builds both talk to the production, `https://hypertube.bajeanno.com`, over https only
(`Shared/Data/ServerConfig.swift`). To use another server for a run, give it as a launch argument
(Product > Scheme > Edit Scheme > Run > Arguments): `-serverURL https://...`, or in the settings of the Mac app.

From the command line:

```sh
xcodebuild -project HyperTube.xcodeproj -scheme "HyperTube TV" -destination 'platform=tvOS Simulator,name=Apple TV 4K (3rd generation)' build
xcodebuild -project HyperTube.xcodeproj -scheme "HyperTube Mac" -destination 'platform=macOS' build
```

The folders are synchronized: every file added to `Shared/` is part of both apps, to `TV/` or `Mac/` of one of them,
nothing to add in Xcode.

## Code

| Folder | |
| --- | --- |
| `Shared/Data/` | API client (tokens refreshed on a 401 like the website), models, accounts in the keychain (`TokenStore`), `AppModel` (session, mode, navigation, notifications, cast from the website), port of `groupActivities` |
| `Shared/Models/` | The state of each page (home, search, media, profile, person, sign in), the filters and sorts of the library (`Library`), the lists loaded page by page (`PagedModel`), and the actions of the right click menu |
| `Shared/Player/` | `PlaybackSession`: resume, progress saved like the website, audio language, next episode, and the subtitles of `tracks.json` (`SubtitleStore`, `WebVTT`) |
| `Shared/UI/` | Colors and fonts of the website, logo, picture cache, stars, and the content of the menus of both apps (`Menus`) |
| `Shared/Resources/` | FT Calhern, and `Localizable.xcstrings`: English, French and German, generated from the `strings.xml` of the Android TV app (same keys, plus the ones only used here) |
| `TV/` | The views of the Apple TV: glass components and focus styles, one file per page, `AVPlayerViewController` |
| `Mac/` | The views of the Mac: window, sidebar, menus, settings, one file per page, `AVPlayerView` |
| `Config/` | The sandbox of the Mac app (network client only) |

## Mac

Built with the conventions of the Mac apps of Apple (Human Interface Guidelines, macOS 26):

- **Window**: one main window with a `NavigationSplitView`. The sidebar of glass holds the pages of the navbar (home,
  movies, series, people, users) and, signed in, the library (continue watching, coming soon, friends activity,
  watchlist, history). The pages opened from it stack up, with back / forward in the toolbar.
- **Liquid Glass**: the system draws the sidebar, the toolbar, the menus and the controls of the player in glass. The
  backdrops of the hero and of the media page extend under the sidebar (`backgroundExtensionEffect`). The app only adds
  glass to the controls floating over the images: play (`.glassProminent` tinted with the accent of the user),
  secondary buttons (`.glass`), grouped in a `GlassEffectContainer`, and the notifications. The content itself (cards,
  lists, texts) stays plain, as the guidelines ask.
- **Search**: the search field of the toolbar (`searchable`), with movies / series scopes on the lists of the home page.
- **Menus and shortcuts**: Go (⌘1 to ⌘0 for the pages of the sidebar, ⌘[ back), Account (profiles, guest, add an account
  ⇧⌘L, log out), ⌘F search, ⌘R reload, ⌘, settings. Right click on any media for the menu of the website (watch,
  watchlist, log a view, pause a series, hide from “Continue watching”, watched, clear progress, feature).
- **Comments**: read, write, edit and delete, from the toolbar of the media page. The profiles show the comments, the
  following, the followers and the blocked users.
- **Sign in**: a sheet with username and password, filled from the passwords of the keychain (AutoFill). Several
  accounts and the guest, like on the TV.
- **Settings**: appearance (system, light, dark), the accounts, the server URL, and the preferences of the profile (color, audio version, privacy,
  other devices).
- **Player**: `AVPlayerView` with its floating controls (scrubbing, volume, audio tracks, picture in picture) over the
  window; the app adds back (Esc), the subtitles of `tracks.json`, full screen (⌃⌘F) and next episode (⇧⌘N).
- **Security**: App Sandbox with outgoing connections only, hardened runtime, tokens in the keychain.
- The cast from the website ("Watch on TV") is for the TV only.

## Apple TV screens

| Website | Apple TV app |
| --- | --- |
| `src/app/page.tsx` | `TV/Screens/Home.swift`: hero of the featured medias (auto slide every 6 s, the whole hero is focusable: select opens the media, left/right change the slide), friends activity (stacks of episodes, the focused one comes to the front), continue watching, featured, popular, top rated, coming soon, direct streaming. Each row ends with a "See all" card. Notes of the last update |
| `src/app/search/page.tsx` | `TV/Screens/Search.swift`: movies / series / people / users (3 big cards per line), the "see all" lists of the home page, follow and block users, genre filter, sort, infinite scroll |
| `src/app/[type]/[id]/page.tsx` | `TV/Screens/MediaView.swift`: watch / resume (best source chosen automatically, or by hand), wait for the part to resume, preview, watchlist, torrent request, information, watched by, seasons and episodes, collection. `Comments.swift` and `Credits.swift` are pages of their own |
| `src/app/users/[id]/page.tsx` | `TV/Screens/Profiles.swift`: profile, follow, block, history, watchlist and comments with search, filters and sort. `Users.swift`: following, followers |
| `src/app/people/[id]/page.tsx` | `TV/Screens/Profiles.swift`: biography, medias by role |
| `src/components/ui/VideoPlayer.tsx` | `TV/Player/`: resume, progress saved like the website, audio tracks of the playlist, subtitles of `tracks.json`, next episode (downloaded as soon as the button shows up, played at the end) |
| Sign in modal | `TV/Screens/Login.swift`: QR code to sign in with a phone (same backend as the Android TV app, see `../tv-app/README.md`) |
| Navbar account menu | Profiles dialog: several accounts signed in at once, the guest (watches without an account), add an account, light / dark mode, log out |

The right click menu of the website (watchlist, log a view, pause a series, hide from “Continue watching”, watched / not watched, clear progress, feature) is the context menu of tvOS:
**press and hold select** on any media card, hero, episode or part of a collection.

The "Watch on TV" button of the website works with the Apple TV too: while the app is in the foreground with an account,
it polls `GET /api/v1/tv/poll/` like the Android TV app (see `../tv-app/README.md`, "Cast from the website").

Left out on both: the password, the picture, the username, the Letterboxd settings, and the admin pages. The other settings
of the account, the blocked users and writing a comment are only on the Mac.
Not ported from Android TV: the Watch Next row of the home screen (on tvOS it would be a Top Shelf extension).

## Apple TV remote

The player is the one of tvOS: click to play / pause, swipe or press left / right to seek (±10 s), swipe down for the
info, audio, subtitles and next episode, Menu to go back to the page. The subtitles are WebVTT files next to the playlist,
not in it: the app reads them (again every 20 s while transcoding, they grow) and draws them over the video.
The stream is a growing playlist while transcoding, so the transport bar may show it as live until the transcoding ends.

## Apple TV design

The Liquid Glass of the website (branch `test/liquid-glass`) with the material of tvOS 26:

- every page is set on the color of the mode with soft blobs of the six colors of HyperTube, and under the top of the page
  the blurred backdrop of the media shown, so the glass has something to refract;
- the navbar is a capsule of glass, the buttons are glass (the primary ones tinted with the accent of the user), the
  filters and tabs are glass chips;
- the images are framed like glass (bright rim, soft lift), their texts sit on frosted plates;
- the focus (the hover of the website) lifts the element and rings it with the accent;
- the dialogs (profiles, feature, watched by, player error) are panes of glass over a frosted scrim.

The icon and the top shelf images are in `TV/Assets.xcassets`: the logo on a plate of glass in front of the six colors,
on two layers for the parallax of the tvOS home screen. The icon of the Mac (`Mac/Assets.xcassets`) is the H of the logo
on the same plate of glass, in the shape of the icons of macOS.
