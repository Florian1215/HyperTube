# HyperTube

Movie and series streaming platform with a social side: profiles, friends' activity, ratings, comments, Letterboxd sync.
One API, one website and native TV and desktop apps. The production is used by real people.

## Hard rules

- **Never add a comment to the code.** No `#`, `//`, `/* */`, JSX comments or docstrings, in any language.
  - This holds even where comments still exist: they are being removed, so never imitate them, and never add a new one.
  - Use clear names and small functions instead. Explain the reasoning in your reply, not in the file.
  - Before finishing, check your diff: no added line may contain a comment.
  - Only exceptions: functional directives (`eslint-disable`, `noinspection`, `noqa`, `@Suppress`, shebang) when unavoidable, and the comments already in the `Makefile`,
    which can stay.
  - Generated files (`next-env.d.ts`, `gradlew`, `project.pbxproj`) keep theirs.
- **Commit format: `action(where): message`**, on a single line, nothing else.
  - No body, no footer, no `Co-Authored-By`, no mention of Claude or AI, in commits or pull requests.
    Older commits have them and no `(where)`: do not imitate them.
  - `action`: `feat`, `fix`, `refactor`, `perf`, `style`, `test`, `remove`, `chore`
  - `where`: the feature or the app, always present: `player`, `search`, `profile`, `activity`, `downloads`, `letterboxd`,
    `auth`, `admin`, `transcode`, `android-tv`, `apple`, `webos`, `nginx`...
  - Example: `fix(player): keep the subtitles after a seek`
  - One short message. If it needs several clauses, make several commits.
- **Commit or push only when asked.**
- **`MODE` defaults to `prod`** in this Makefile. Always pass `MODE=dev` when working locally.
- **Never run `make fclean`, `make vre` or `make prune` without asking.** `fclean` and `vre` delete the database, but
  keep the videos in `medias/`. Dev and prod share the same database volume (`api-db-volume`) on a same machine.
- Never print or commit `srcs/.env`, `keystore.properties` or a signing key.

## Parts

| Folder | What | Stack |
|---|---|---|
| `srcs/requirements/api` | API, admin, background tasks | Django 6.1, DRF, Celery, Redis, PostgreSQL 16 |
| `srcs/requirements/frontend` | Website | Next.js 16, React 19, Tailwind v4, next-intl |
| `srcs/requirements/transcode` | Video to HLS, **runs on the host, not in Docker** | Flask, ffmpeg |
| `srcs/requirements/nginx` | Routing: `/api` and `/admin` to Django, the rest to Next.js | |
| `tv-app` | Android TV | Kotlin, Compose for TV |
| `apple` | Apple TV and Mac, sharing `Shared/` | Swift, SwiftUI |
| `webos-app` | LG TVs | Plain JavaScript, ES2016 at most |

Each app has a `README.md` that maps its screens to the pages of the website: read it before working there.

## Commands

| Command | Use |
|---|---|
| `make detach MODE=dev` | Start in the background, on `:8080`. Does not rebuild: `make build MODE=dev` first if needed |
| `docker compose -f srcs/docker-compose.dev.yml logs --tail=100 api` | Read logs (`make logs` never exits). Also `celery` |
| `docker compose -f srcs/docker-compose.dev.yml exec api python manage.py test` | All tests (add `users.tests_login` for one module) |
| `docker compose -f srcs/docker-compose.dev.yml exec api python manage.py makemigrations` | Create migrations |
| `docker compose -f srcs/docker-compose.dev.yml restart celery` | **Needed after changing a task**: the worker does not reload |
| `make transcode` | Start the transcoder on the host |
| `npm run lint` and `npx tsc --noEmit` | Website checks, from `srcs/requirements/frontend` |
| `./gradlew assembleDebug` | Android TV, from `tv-app` |
| `xcodebuild -project HyperTube.xcodeproj -scheme "HyperTube Mac" -destination 'platform=macOS' build` | From `apple`. Also `HyperTube TV` |
| `npm run build` | webOS, from `webos-app` |

Restarting `celery` interrupts the downloads in progress. Before saying a change is done: run the checks of each part changed.

## The API is a contract with five clients

Installed TV apps are updated late, or never. Before changing a response:

- Search for the field in `frontend`, `tv-app`, `apple` and `webos-app`.
- Add fields, do not rename or remove them.
- A new feature starts on the website. Say in your answer which apps do not have it, instead of porting it unasked.

## API (`srcs/requirements/api/django`)

| Subject | Where |
|---|---|
| Movies and series, search, progress | `medias/` (`fetch.py`, `progress.py`), `series/` |
| Downloads, choice of the source, disk space | `torrents/` (`tasks.py`, `selection.py`, `storage.py`) |
| Playlists for Apple devices | `torrents/native_hls.py` |
| Accounts, sessions, follows, history | `users/` (`authentication.py`, `visibility.py`, `watching.py`, `library.py`) |
| Letterboxd | `users/letterboxd*.py` |
| Sign in and cast on a TV | `users/tv_login.py`, `users/tv_cast.py` |
| Admin panel of the website | `users/admin_api.py` |
| Shared: errors, cache, limits, alerts | `config/` |

- Routes start with `/api/v1/` and end with `/`: `APPEND_SLASH` is off, a missing slash is a 404. The exception is
  `stream/<id>/<file>`.
- **Views are public by default**, because guests can watch. Set `permission_classes` for anything that needs an account, and
  `IsSiteAdmin` for the admin.
- **Another user's activity always goes through `users/visibility.py`** (`history_visible`, `can_see_history`): private
  histories and blocked users must never leak, including in counts and lists.
- **Movies come from TMDB and are cached in the database**, refreshed according to their age (`config/cache.py`). Use
  `get_or_fetch_media`. The primary key of `Media` is not the TMDB id: the URLs use `tmdb_id` with the type.
- Titles and summaries are stored per language (`MediaLanguage`, `EpisodeLanguage`): pass on the language of the request.
- Calls to an outside service go inside `external_service(...)`, which turns failures into clean errors. In tests, mock them.
- Error messages are constants in `config/errors.py`. `notify` is only for what has to be fixed, not for expected failures.
- Files are deleted by signals on `DownloadMedia`: delete the row, never the folder.
- Celery tasks can be interrupted or run late: keep them safe to run again. Daily jobs are in `CELERY_BEAT_SCHEDULE`.

Download flow: a click on Watch → `start_download` → `download_and_transcode` (Celery) → `POST /transcode` on the host →
HLS files in `medias/streams/<id>/` (`stream.m3u8`, `tracks.json`) → served by `TorrentHLSApiView`. A stream can be watched
while it is still being made.

## Website (`srcs/requirements/frontend/src`)

- **API**: one function and one hook per call in `services/*.service.ts`, built on `apiClient` and `useApiQuery` or
  `useApiInfiniteQuery`. Never call `fetch` in a component.
- **Nothing is refetched by itself** (`staleTime: Infinity`). After a change, update the cache with `updateQuery`, `addQuery`,
  `removeQuery` or `updateMedia`, or invalidate the key. Forgetting it is the most common bug here.
- Changes go through `useApiMutation().execute`, which handles errors, notifications and the sign in window.
- **Texts are in `messages/en.json`, `fr.json` and `de.json`**: add every key to all three. The language comes from the browser
  and is never in the URL.
- Windows are opened with `openModal({type})`: declare the type in `ModalContext`, and mount the component in `app/layout.tsx`.
- Rights are checked with `hasPerm`, and always again in the API.
- Reuse `components/ui/` and `components/Icons.tsx`.
- Style: 4 spaces, `{useState}` without spaces, types prefixed with `i` (objects) or `t` (unions).

## Apps

- **Texts**: the source is `tv-app/app/src/main/res/values*/strings.xml` (en, fr, de). webOS reads it at build time; the
  Apple `Localizable.xcstrings` has the same keys. A new text goes in every language.
- **Apple**: folders are synchronized with Xcode, so adding a file is enough. What both apps need goes in `Shared/`.
- **webOS**: Chrome 53. No optional chaining, no `??`, no `async`. The build refuses newer syntax.
- **TV**: everything must work with the arrows and OK, with a visible focus.
- Apple and release builds talk to the **production**: do not test destructive actions with them.

## Recipes

- **New environment variable**: both compose files (`x-api-environment`), then `config/settings.py`. There is no `.env.example`.
- **nginx**: change both `dev` and `prod` templates.
- **Update announced on the site**: texts in `update-notes/<version>/{en,fr,de}.md`, published from the admin.
