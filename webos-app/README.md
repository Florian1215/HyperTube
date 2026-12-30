# HyperTube for LG TVs (webOS)

Port of `tv-app` in plain HTML / JavaScript: webOS only runs web apps, the Kotlin code cannot be reused.
Written for webOS 4 (2018, Chrome 53) and later. The build refuses a JavaScript syntax newer than ES2016.

```sh
npm install
npm run build   # build/com.hypertube.tv_<version>_all.ipk, talks to https://hypertube.bajeanno.com
npm run dev     # http://localhost:4300 in a browser, with the API proxied (arrows, Enter, Escape = back)
```

`SERVER_URL=http://192.168.1.30:8080 npm run build` uses another server.
Increase `version` in `src/appinfo.json` for each new version.
The texts and the fonts are taken from `tv-app` by `build.mjs`.

The app runs from `file://`: webOS lets installed apps call any server, so the API needs no CORS header.

Several accounts can be used on the same TV: the round picture at the top right switches between them.
A long press on a movie, a series, an episode or a user opens its menu.

Not ported: light mode, writing a comment, the settings of the account (Letterboxd included), and the admin pages.
