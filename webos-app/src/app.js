/* HyperTube for LG TVs (webOS): port of tv-app. Plain JavaScript without a framework, the TVs of 2018 run Chrome 53 */
(function () {
'use strict';

const SERVER = window.CONFIG.server;
const API = SERVER + '/api/v1/';
const LANG = ['en', 'fr', 'de'].find((lang) => (navigator.language || '').toLowerCase().indexOf(lang) === 0) || 'en';
const KEY = {LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESC: 27, PLAY: 415, PAUSE: 19, STOP: 413, FORWARD: 417, REWIND: 412};
const POLL = 3000;

/* ------------------------------------------------------ TOOLS ------------------------------------------------------ */
function t(key, ...args) {
    const text = window.STRINGS[LANG][key] || window.STRINGS.en[key] || key;
    return text.replace(/%(?:(\d)\$)?[ds]/g, (_, n) => args[n ? n - 1 : 0]);
}

// Elements are built with text nodes only: nothing from the API is read as HTML
function h(tag, props, ...children) {
    const parts = tag.split('.');
    const el = document.createElement(parts[0] || 'div');
    el.className = parts.slice(1).join(' ');
    Object.keys(props || {}).forEach((name) => {
        const value = props[name];
        if (value === undefined || value === null)
            return;
        if (name === 'style')
            el.style.cssText = value;
        else
            el[name] = value;
    });
    if (el.classList.contains('f') && tag.indexOf('input') !== 0)
        el.tabIndex = -1;
    add(el, children);
    return el;
}

function add(el, children) {
    children.forEach((child) => {
        if (Array.isArray(child))
            add(el, child);
        else if (child !== null && child !== undefined && child !== false && child !== '')
            el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return el;
}

function fill(el, ...children) {
    el.textContent = '';
    return add(el, children);
}

const ICONS = {
    play: 'M7 4v16l13-8z',
    pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
    next: 'M5 4v16l10-8zM16 4h3v16h-3z',
    search: 'M10 3a7 7 0 1 0 4.2 12.6l5.1 5.1 1.4-1.4-5.1-5.1A7 7 0 0 0 10 3zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10z',
    eye: 'M12 5C6 5 2.5 10 1.5 12 2.5 14 6 19 12 19s9.5-5 10.5-7C21.5 10 18 5 12 5zm0 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
    check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
    plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
    person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3 0-8 1.5-8 4.5V20h16v-1.5c0-3-5-4.5-8-4.5z',
    audio: 'M4 9v6h4l5 5V4L8 9zM16 8a5 5 0 0 1 0 8z',
    subtitles: 'M3 5h18v14H3zm3 7v2h4v-2zm6 0v2h6v-2zm-6 3v2h8v-2zm10 0v2h2v-2z',
};
const LOGO = 'M7.04 7.319H19.92V0H26.96V20H19.92V12.52H7.04V20H0V0H7.04V7.319ZM44.897 7.84L51.977 0H60.816L48.377 12.279V20H41.337V12.279L28.897 0H37.736L44.897 7.84ZM79.214 0C85.454 0 89.094 1.88 89.094 6.439C89.094 10.999 85.454 12.88 79.054 12.88H69.814V20H62.773V0H79.214ZM69.814 7.96H78.934C80.934 7.96 82.094 7.639 82.094 6.439C82.094 5.24 80.933 4.96 78.934 4.96H69.814V7.96ZM116.953 4.96H98.993V7.479H116.233V12.44H98.993V15.04H116.953V20H91.953V0H116.953V4.96ZM137.651 0C143.891 0 147.531 1.36 147.531 5.76C147.531 8.96 144.971 10.28 141.931 10.8C144.811 11.04 146.171 11.96 146.691 14.52L147.291 17.48C147.531 18.679 147.651 19.24 148.011 19.64V20H141.051C140.491 19.32 140.411 18.52 140.171 17.6L139.531 15.04C139.131 13.32 138.451 12.6 135.931 12.6H128.251V20H121.211V0H137.651ZM128.251 8.199H137.131C139.371 8.199 140.531 7.88 140.531 6.56C140.531 5.2 139.371 4.96 137.131 4.96H128.251V8.199ZM174.521 5.199H165.682V20H158.722V5.199H149.882V0H174.521V5.199ZM306.618 0C312.418 0 316.298 1.28 316.298 5.119C316.298 7.319 314.658 8.519 312.018 9.079C315.138 9.599 317.138 10.92 317.138 14.04C317.137 18.32 312.977 20 307.098 20H290.218V0H306.618ZM297.218 15.04H307.018C308.978 15.04 310.138 14.8 310.138 13.6C310.138 12.36 308.978 12.119 307.018 12.119H297.218V15.04ZM297.218 7.68H306.778C308.618 7.68 309.818 7.479 309.818 6.279C309.818 5.16 308.618 4.96 306.778 4.96H297.218V7.68ZM346.038 4.96H328.078V7.479H345.318V12.44H328.078V15.04H346.038V20H321.038V0H346.038V4.96ZM190.862 15.04C185.982 15.04 184.422 13.08 184.422 9.56V0H177.422V9.56C177.422 16.28 180.942 20.199 190.862 20.199H272.643C282.522 20.199 286.002 16.28 286.002 9.56V0H279.082V9.56C279.082 13.011 277.583 14.961 272.925 15.036L190.862 15.04Z';

function svg(path, viewBox, width, height) {
    const ns = 'http://www.w3.org/2000/svg';
    const el = document.createElementNS(ns, 'svg');
    const shape = document.createElementNS(ns, 'path');
    el.setAttribute('viewBox', viewBox);
    el.setAttribute('width', width);
    el.setAttribute('height', height);
    shape.setAttribute('d', path);
    shape.setAttribute('fill-rule', 'evenodd');
    el.appendChild(shape);
    return el;
}
const icon = (name, size) => svg(ICONS[name], '0 0 24 24', size || 36, size || 36);

const store = {
    get(key) {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch (error) {
            return null;
        }
    },
    set(key, value) {
        try {
            if (value === null)
                localStorage.removeItem(key);
            else
                localStorage.setItem(key, JSON.stringify(value));
        } catch (error) { /* full or disabled: only kept for this launch */ }
    },
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const orNull = (promise) => promise.catch(() => null);

function fileUrl(path) {
    if (!path)
        return null;
    if (/^https?:/.test(path))
        return path;
    if (path.indexOf('//') === 0)
        return 'https:' + path;
    return path[0] === '/' ? SERVER + path : API + path;
}

// The original images of TMDB are in 4K: too heavy for the memory of a TV
function image(path, size) {
    const url = fileUrl(path);
    return url && url.replace(/(image\.tmdb\.org\/t\/p\/)(original|w\d+)\//, '$1' + size + '/');
}
const background = (url) => url ? 'background-image:url("' + encodeURI(decodeURI(url)).replace(/"/g, '%22') + '")' : undefined;

const isFuture = (date) => !!date && date.slice(0, 10) > new Date().toISOString().slice(0, 10);

function formatDate(value) {
    const date = value ? new Date(value.slice(0, 10) + 'T12:00:00') : null;
    return date && !isNaN(date) ? date.toLocaleDateString(LANG, {year: 'numeric', month: 'long', day: 'numeric'}) : null;
}

function formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));
    const two = (n) => (n < 10 ? '0' : '') + n;
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total % 3600 / 60);
    return (hours ? hours + ':' + two(minutes) : minutes) + ':' + two(total % 60);
}

const LANGUAGES = {en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español', it: 'Italiano', pt: 'Português', ja: '日本語', ko: '한국어', zh: '中文', ru: 'Русский', ar: 'العربية', nl: 'Nederlands', sv: 'Svenska', no: 'Norsk', da: 'Dansk', fi: 'Suomi', pl: 'Polski', tr: 'Türkçe'};

function trackLabel(track, index) {
    let name = null;
    if (track.language && track.language !== 'und') {
        try {
            name = new Intl.DisplayNames([LANG], {type: 'language'}).of(track.language);
            name = name[0].toUpperCase() + name.slice(1);
        } catch (error) {
            name = LANGUAGES[track.language] || track.language;
        }
    }
    name = name || t('player_track', index + 1);
    const details = [track.title, track.forced && t('player_forced')].filter((text) => text && text.toLowerCase() !== name.toLowerCase());
    return details.length ? name + ' (' + details.join(', ') + ')' : name;
}

const GENRES = {
    28: ['Action', 'Action', 'Action'], 12: ['Adventure', 'Aventure', 'Abenteuer'], 16: ['Animation', 'Animation', 'Animation'],
    35: ['Comedy', 'Comédie', 'Komödie'], 80: ['Crime', 'Crime', 'Krimi'], 99: ['Documentary', 'Documentaire', 'Dokumentarfilm'],
    18: ['Drama', 'Drame', 'Drama'], 10751: ['Family', 'Familial', 'Familie'], 14: ['Fantasy', 'Fantastique', 'Fantasy'],
    36: ['History', 'Histoire', 'Historie'], 27: ['Horror', 'Horreur', 'Horror'], 10402: ['Music', 'Musique', 'Musik'],
    9648: ['Mystery', 'Mystère', 'Mystery'], 10749: ['Romance', 'Romance', 'Liebesfilm'], 878: ['Science Fiction', 'Science-Fiction', 'Science Fiction'],
    10770: ['TV Movie', 'Téléfilm', 'TV-Film'], 53: ['Thriller', 'Thriller', 'Thriller'], 10752: ['War', 'Guerre', 'Kriegsfilm'], 37: ['Western', 'Western', 'Western'],
};
const genreTags = (ids) => (ids || []).filter((id) => GENRES[id]).slice(0, 3).map((id) => h('span.tag', null, GENRES[id][['en', 'fr', 'de'].indexOf(LANG)]));

/* ------------------------------------------------------- API ------------------------------------------------------- */
let session = store.get('session');
// Increased when the lists are out of date (progress, watchlist, sign in): the pages reload when they come back
let changes = 0;
let refreshing = null;

function send(method, url, body, token) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, url);
        xhr.timeout = 60000;
        xhr.setRequestHeader('Accept-Language', LANG);
        if (token)
            xhr.setRequestHeader('Authorization', 'Bearer ' + token);
        if (body)
            xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.onload = () => {
            let data = xhr.responseText;
            try {
                data = JSON.parse(data);
            } catch (error) { /* a playlist, subtitles or an empty answer */ }
            if (xhr.status >= 200 && xhr.status < 300)
                resolve(data);
            else
                reject({status: xhr.status, data});
        };
        xhr.onerror = xhr.ontimeout = () => reject({status: 0});
        xhr.send(body ? JSON.stringify(body) : null);
    });
}

// Only a refused refresh token signs out, a network error keeps the session
function refreshToken() {
    if (!refreshing) {
        const used = session;
        refreshing = send('POST', API + 'auth/refresh/', {refresh: used.refresh}).then((data) => {
            session = Object.assign({}, used, {access: data.access, refresh: data.refresh || used.refresh});
            store.set('session', session);
        }).catch((error) => {
            if (error.status >= 400 && error.status < 500)
                setSession(null);
            else
                throw error;
        });
        const done = () => { refreshing = null; };
        refreshing.then(done, done);
    }
    return refreshing;
}

function api(path, method, body) {
    const token = session && session.access;
    const call = () => send(method || 'GET', API + path, body, session && session.access);
    return call().catch((error) => {
        if (error.status !== 401 || !token)
            throw error;
        if (session && session.access !== token)
            return call();
        return session ? refreshToken().then(call) : call();
    });
}

const query = (params) => {
    const parts = Object.keys(params).filter((key) => params[key] !== undefined && params[key] !== null).map((key) => key + '=' + encodeURIComponent(params[key]));
    return parts.length ? '?' + parts.join('&') : '';
};
const results = (path) => orNull(api(path)).then((page) => page ? page.results : null);

function errorText(error) {
    if (!error || !error.status)
        return t('error_network');
    if (error.status >= 500)
        return t('error_server');
    const data = error.data;
    if (data && typeof data === 'object') {
        const text = data.detail || data.message || data[Object.keys(data)[0]];
        if (text)
            return String(Array.isArray(text) ? text[0] : text);
    }
    return t('error_unknown');
}

const COLORS = {yellow: '#FFD600', pink: '#FFA5F5', green: '#00F475', purple: '#747AF5', blue: '#AEF0FF', red: '#FF4742'};
const user = () => session && session.user;

function setSession(value) {
    session = value;
    store.set('session', value);
    changes++;
    applyAccent();
}
function applyAccent() {
    document.documentElement.style.setProperty('--accent', COLORS[user() && user().color] || COLORS.purple);
}

/* ------------------------------------------------------ NOTICES ---------------------------------------------------- */
let noticeTimer;
function notify(text) {
    const el = document.getElementById('notice');
    el.textContent = text;
    el.style.display = 'block';
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { el.style.display = 'none'; }, 4000);
}

/* ------------------------------------------------------- FOCUS ----------------------------------------------------- */
const screens = [];
const modals = [];
const current = () => screens[screens.length - 1];
// The dialog on top, else the player, else the page
const scope = () => modals.length ? modals[modals.length - 1].el : current().scope && current().scope() || current().el;

function closest(el, className) {
    while (el && !(el.classList && el.classList.contains(className)))
        el = el.parentNode;
    return el;
}

function focus(el) {
    if (!el)
        return;
    // Chrome 53 has no preventScroll: the scroll is set right after
    const boxes = [closest(el, 'row'), closest(el, 'scroll'), closest(el, 'screen')].filter(Boolean);
    const before = boxes.map((box) => [box.scrollLeft, box.scrollTop]);
    el.focus();
    boxes.forEach((box, i) => {
        box.scrollLeft = before[i][0];
        box.scrollTop = before[i][1];
    });
    boxes.forEach((box) => {
        const inner = el.getBoundingClientRect();
        const outer = box.getBoundingClientRect();
        if (box.classList.contains('row')) {
            box.last = el;
            if (inner.left < outer.left + 96)
                box.scrollLeft += inner.left - outer.left - 96;
            else if (inner.right > outer.right - 96)
                box.scrollLeft += inner.right - outer.right + 96;
        } else if (closest(el, 'stage'))
            box.scrollTop = 0;
        else
            box.scrollTop += inner.top + inner.height / 2 - outer.top - outer.height / 2;
    });
    scope().last = el;
}

const focusables = () => [].filter.call(scope().querySelectorAll('.f'), (el) => el.offsetWidth > 0);

function move(key) {
    const list = focusables();
    const from = document.activeElement;
    if (list.indexOf(from) < 0)
        return focus(list[0]);
    const a = from.getBoundingClientRect();
    const horizontal = key === KEY.LEFT || key === KEY.RIGHT;
    const row = closest(from, 'row');
    let best = null;
    let bestScore = Infinity;
    list.forEach((el) => {
        if (el === from || horizontal && closest(el, 'row') !== row || !horizontal && row && closest(el, 'row') === row)
            return;
        const b = el.getBoundingClientRect();
        const distance = {[KEY.LEFT]: a.left - b.right, [KEY.RIGHT]: b.left - a.right, [KEY.UP]: a.top - b.bottom, [KEY.DOWN]: b.top - a.bottom}[key];
        if (distance < -8)
            return;
        const gap = horizontal ? Math.max(0, a.top - b.bottom, b.top - a.bottom) : Math.max(0, a.left - b.right, b.left - a.right);
        const offset = horizontal ? Math.abs(a.top + a.bottom - b.top - b.bottom) : Math.abs(a.left + a.right - b.left - b.right);
        // Without a row, the sides stay on the same line
        if (horizontal && gap > 0)
            return;
        const score = Math.max(0, distance) * 4 + gap + offset / 20;
        if (score < bestScore) {
            bestScore = score;
            best = el;
        }
    });
    if (!best)
        return undefined;
    const target = !horizontal && closest(best, 'row');
    if (target) {
        // A row gives the focus back to its last element, or to its selected or first one
        const inside = list.filter((el) => closest(el, 'row') === target);
        best = inside.indexOf(target.last) >= 0 ? target.last : inside.find((el) => el.classList.contains('on'))
            || (target.classList.contains('top') ? target.querySelector('.links .f') : inside[0]);
    }
    return focus(best);
}

function openModal(content, onClose) {
    const el = h('div', null, content);
    const modal = {el, before: document.activeElement, close() {
        const index = modals.indexOf(modal);
        if (index < 0)
            return;
        modals.splice(index, 1);
        el.parentNode.removeChild(el);
        if (document.body.contains(modal.before))
            focus(modal.before);
        if (onClose)
            onClose();
    }};
    modals.push(modal);
    document.getElementById('modal').appendChild(el);
    focus(el.querySelector('.selected') || el.querySelector('.f'));
    return modal;
}

function openMenu(title, actions, onClose) {
    const modal = openModal(h('div.box', null, h('div.big', {style: 'font-size:64px;line-height:68px'}, title), h('div.scroll', null, actions.map((action) =>
        h('div.item.f' + (action.selected ? '.selected' : ''), {onclick() {
            modal.close();
            action.run();
        }}, h('span.check', null, action.selected && icon('check')), action.name)))), onClose);
}

/* ---------------------------------------------------- NAVIGATION --------------------------------------------------- */
function open(create) {
    const previous = current();
    if (previous) {
        previous.el.last = document.activeElement;
        previous.scroll = previous.el.scrollTop;
        previous.el.style.display = 'none';
        if (previous.hide)
            previous.hide();
    }
    const el = h('div.screen');
    const screen = create(el);
    screen.el = el;
    screen.changes = changes;
    document.getElementById('screens').appendChild(el);
    screens.push(screen);
    screen.load();
}

function drop() {
    const screen = screens.pop();
    screen.closed = true;
    if (screen.hide)
        screen.hide();
    screen.el.parentNode.removeChild(screen.el);
}

function back() {
    if (modals.length)
        return modals[modals.length - 1].close();
    if (current().back && current().back())
        return undefined;
    if (screens.length === 1) {
        // The home of the TV
        if (window.webOSSystem && window.webOSSystem.platformBack)
            window.webOSSystem.platformBack();
        else if (window.PalmSystem && window.PalmSystem.platformBack)
            window.PalmSystem.platformBack();
        else
            window.close();
        return undefined;
    }
    drop();
    return show();
}

function show() {
    const screen = current();
    screen.el.style.display = '';
    screen.el.scrollTop = screen.scroll || 0;
    if (screen.changes !== changes) {
        screen.changes = changes;
        screen.load();
    } else if (screen.show)
        screen.show();
    if (screen.el.last && document.body.contains(screen.el.last))
        focus(screen.el.last);
    else
        focusFirst(screen);
}

// The main button of the page, or its first element under the top bar
function focusFirst(screen) {
    if (screen !== current() || modals.length)
        return;
    const el = screen.el;
    focus(el.querySelector('.main') || [].find.call(el.querySelectorAll('.f'), (item) => !closest(item, 'top')) || el.querySelector('.f'));
}

function home() {
    while (screens.length)
        drop();
    open(HomeScreen);
}

function topLevel(create) {
    while (screens.length > 1)
        drop();
    open(create);
}

const openMedia = (media, options) => open((el) => MediaScreen(el, media.type, String(media.id), options || {}));

/* ---------------------------------------------------- COMPONENTS --------------------------------------------------- */
function button(text, iconName, onclick, outline, extra) {
    return h('div.btn.f' + (outline ? '.o' : '') + (extra || ''), {onclick}, iconName && icon(iconName), text);
}

function avatar(person) {
    const url = fileUrl(person.profile_picture);
    return url ? h('img.avatar', {src: url}) : h('span.avatar', {style: 'background:' + (COLORS[person.color] || COLORS.purple)}, (person.username || '?')[0].toUpperCase());
}

function topBar(selected) {
    const link = (name, key, type) => h('div.f' + (selected === key ? '.on' : ''), {onclick: () => topLevel((el) => SearchScreen(el, type, null, null, key))}, key === 'search' && icon('search'), name);
    const me = user();
    return h('div.top.row', null,
        h('div.f.logo', {onclick: home}, svg(LOGO, '0 0 347 21', 430, 26)),
        h('div.links', null, link(t('nav_search'), 'search', 'movies'), link(t('nav_movies'), 'movies', 'movies'), link(t('nav_series'), 'series', 'series')),
        h('div.account', null, me
            ? h('div.f', {onclick: () => open((el) => UserScreen(el, me))}, avatar(me))
            : h('div.f', {onclick: () => open(LoginScreen)}, icon('person', 48), ' ' + t('nav_signin'))));
}

const colorsBar = () => h('div.colors', null, Object.keys(COLORS).map((name) => h('i', {style: 'background:' + COLORS[name]})));
const spinner = () => h('i.spin');
const progressLine = (item) => !item.complete && item.pourcent > 0 && h('div.line', {style: 'width:' + Math.min(100, item.pourcent) + '%'});

function mediaCard(media, options) {
    const opts = options || {};
    const episode = opts.episode && media.episode;
    const picture = image(episode && episode.poster_url || media.backdrop_url || media.poster_url, episode && episode.poster_url ? 'w500' : 'w780');
    return h('div.card.f' + (media.complete && !opts.noProgress ? '.done' : ''), {
        style: background(picture),
        onclick: () => openMedia(media),
        onhold: () => mediaMenu(media, episode ? {season: episode.season_number, episode: episode.episode_number} : {}),
    },
    h('div.grad'),
    media.complete && !opts.noProgress && h('div.eye', null, icon('eye', 40)),
    h('div.txt', null,
        opts.label && h('small', null, opts.label(media)),
        episode && h('small', null, t('serie_season_episode', episode.season_number, episode.episode_number)),
        h('div.name.clamp2', null, media.title, h('sup', null, media.year))),
    !opts.noProgress && progressLine(media));
}

function section(title, medias, options, seeAll) {
    if (!medias || !medias.length)
        return null;
    return h('div.section', null, h('h2', null, title), h('div.row.cards', null, medias.map((media) => mediaCard(media, options)),
        seeAll && h('div.card.more.f', {onclick: () => open((el) => SearchScreen(el, seeAll[0], seeAll[1], title))}, h('div.name', null, title + ' →'))));
}

function message(text, retry) {
    return h('div.center', null, h('div.b', null, text), retry && h('div', null, button(t('retry'), null, retry)));
}

// Long press on OK: watchlist, watched state and progress
function mediaMenu(media, target) {
    if (!user())
        return;
    const place = {season_number: target.season, episode_number: target.episode};
    const state = target.state || media;
    const wholeSeries = media.type === 'series' && target.episode === undefined;
    const path = media.type + '/' + media.id + (wholeSeries ? '/watched/' : '/progress/');
    const run = (promise, errorKey) => promise.then(() => {
        changes++;
        current().changes = changes;
        current().load();
    }, (error) => notify(t(errorKey, errorText(error))));
    const clear = () => run(api(path, 'DELETE', place), 'error_progress');
    const actions = [{
        name: t(media.in_watchlist ? 'media_remove_watchlist' : 'media_add_watchlist'),
        run: () => run(api(media.type + '/' + media.id + '/watchlist/', media.in_watchlist ? 'DELETE' : 'POST'), 'error_watchlist'),
    }, state.complete ? {name: t('media_set_not_watched'), run: clear} : {name: t('media_set_watched'), run: () => {
        const body = Object.assign({progress: 0, pourcent: 100, complete: true}, place);
        if (!(state.progress > 0))
            body.watched_at = null;
        run(wholeSeries ? api(path, 'POST', place) : api(path, 'PATCH', body), 'error_progress');
    }}];
    if (!state.complete && state.pourcent > 0 && state.pourcent < 100)
        actions.push({name: t('media_clear_progress'), run: clear});
    openMenu(target.title || media.title, actions);
}

/* ------------------------------------------------------- HOME ------------------------------------------------------ */
function shuffle(list, seed) {
    let value = seed;
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i--) {
        value = (value * 16807) % 2147483647;
        const j = value % (i + 1);
        const item = copy[i];
        copy[i] = copy[j];
        copy[j] = item;
    }
    return copy;
}

function HomeScreen(el) {
    const seed = 1 + Math.floor(Math.random() * 1e9);
    let timer;
    let slides = [];
    let index = 0;
    let slide = () => {};

    const start = () => {
        clearInterval(timer);
        if (slides.length > 1)
            timer = setInterval(() => slide(1), 6000);
    };
    const unwatched = (medias) => (medias || []).filter((media) => !media.complete && media.backdrop_url);
    const newest = (key) => (a, b) => (b[key] || '').localeCompare(a[key] || '');

    function hero(featured) {
        slides = featured.slice(0, 5);
        index = 0;
        const bgs = slides.map(() => h('div.bg'));
        const text = h('div');
        const dots = h('div.dots', null, slides.map(() => h('i')));
        const watch = button(t('media_watch'), 'play', () => openMedia(slides[index], {play: true}), false, '.main');
        slide = (side) => {
            index = (index + side + slides.length) % slides.length;
            const media = slides[index];
            bgs.forEach((bg, i) => {
                // Loaded when it is shown, or next
                if (i === index || i === (index + 1) % slides.length)
                    bg.style.backgroundImage = 'url("' + image(slides[i].backdrop_url, 'w1280') + '")';
                bg.classList.toggle('on', i === index);
                dots.children[i].classList.toggle('on', i === index);
            });
            fill(text, bigTitle(media), h('div.facts', {style: 'margin-top:24px'}, rating(media), genreTags(media.genres)));
        };
        watch.onarrow = (key) => {
            if (slides.length < 2 || key !== KEY.LEFT && key !== KEY.RIGHT)
                return false;
            slide(key === KEY.LEFT ? -1 : 1);
            start();
            return true;
        };
        if (slides.length)
            slide(0);
        return h('div.stage', null, bgs, h('div.shade'), topBar(), slides.length > 0 && h('div.stagetext', null, text, h('div.row.buttons', null, watch, slides.length > 1 && dots)));
    }

    const screen = {
        load() {
            const me = user();
            if (!el.firstChild)
                fill(el, topBar(), h('div.center', null, spinner()));
            Promise.all([
                results('movies/featured/'), results('series/featured/'), results('movies/'), results('series/'), results('movies/top-rated/'),
                results('movies/directstream/'), results('series/directstream/'),
                me && results('users/' + me.id + '/continue-watching/'), me && results('users/' + me.id + '/coming-soon/'), me && results('users/following/activity/'),
            ]).then((lists) => {
                if (screen.closed)
                    return;
                if (!lists[0] && !lists[2]) {
                    fill(el, topBar(), message(t('error_network'), screen.load));
                    focusFirst(screen);
                    return;
                }
                const featured = unwatched(lists[0]).concat(unwatched(lists[1])).sort(newest('feature_at'));
                const popular = shuffle(unwatched(lists[2]).concat(unwatched(lists[3])), seed);
                const direct = unwatched(lists[5]).concat(unwatched(lists[6])).sort(newest('last_watched_at'));
                const seen = {};
                const friends = (lists[9] || []).filter((media) => {
                    const key = [media.type, media.id, media.episode && media.episode.id].join('-');
                    const first = !seen[key] && media.backdrop_url;
                    seen[key] = true;
                    return first;
                });
                const typeOf = (list) => list && list[0] ? list[0].type : 'movies';
                fill(el, hero(featured),
                    section(t('home_friends_activity'), friends, {episode: true, label: (media) => media.user && media.user.username}, [typeOf(friends), 'friends-activity']),
                    section(t('home_continue_watching'), lists[7], {episode: true}, [typeOf(lists[7]), 'continue-watching']),
                    section(t('home_featured'), featured.slice(5, 10), null, ['movies', 'featured']),
                    section(t('home_popular'), popular, null, [typeOf(popular), '']),
                    section(t('home_most_rated'), shuffle(unwatched(lists[4]), seed), null, ['movies', 'top-rated']),
                    section(t('home_coming_soon'), lists[8], {episode: true, noProgress: true, label: (media) => formatDate(media.release_date)}, [typeOf(lists[8]), 'upcoming']),
                    section(t('home_direct_stream'), direct, null, [typeOf(direct), 'directstream']),
                    colorsBar());
                if (screen === current()) {
                    start();
                    focusFirst(screen);
                }
            });
        },
        show: start,
        hide: () => clearInterval(timer),
    };
    return screen;
}

function bigTitle(media) {
    const length = media.title.length;
    return h('h1.clamp2' + (length > 34 ? '.s' : length > 18 ? '.m' : ''), null, media.title, h('sup', null, media.year));
}
const rating = (media) => media.rating > 0 && h('span.rating', null, '★ ' + Number(media.rating).toFixed(1));

/* ------------------------------------------------------ SEARCH ----------------------------------------------------- */
// list: one of the lists of the home page instead of a search
function SearchScreen(el, initialType, list, title, navKey) {
    let type = initialType;
    let special = list || null;
    let page = 0;
    let more = false;
    let loading = false;
    let request = 0;
    let timer;
    const input = h('input.f', {type: 'text', oninput() {
        special = null;
        clearTimeout(timer);
        timer = setTimeout(reload, 400);
    }});
    const chips = h('div.row.chips');
    const grid = h('div.grid');
    const status = h('div.center');

    // the API already filters the movies with few votes
    const relevant = (media) => media.poster_url && media.backdrop_url && (type === 'movies' || media.vote_count > 50 || !media.release_date || isFuture(media.release_date));

    function drawChips() {
        input.placeholder = t('search_placeholder_' + type);
        const types = special ? ['movies', 'series'] : ['movies', 'series', 'people'];
        const hadFocus = chips.contains(document.activeElement);
        fill(chips, types.map((name) => h('div.chip.f' + (name === type ? '.on' : ''), {onclick() {
            if (type === name)
                return;
            type = name;
            drawChips();
            reload();
        }}, t('search_type_' + name))));
        chips.last = null;
        if (hadFocus)
            focus(chips.querySelector('.on'));
    }

    function reload() {
        page = 0;
        more = false;
        fill(grid);
        return next();
    }

    function next() {
        const id = ++request;
        const search = input.value.trim().toLowerCase();
        loading = true;
        fill(status, spinner());
        const path = special ? type + '/' + special + '/' + query({page: page + 1}) : type + '/' + query({page: page + 1, search: search || (type === 'people' ? '' : null)});
        return api(path).then((res) => {
            if (id !== request || screen.closed)
                return;
            page++;
            more = !!res.next;
            loading = false;
            const items = type === 'people' ? res.results.map(personCard) : res.results.filter((media) => special || relevant(media)).map((media) => mediaCard(media, {episode: !!special}));
            add(grid, items);
            fill(status, !grid.firstChild && !more && t(type === 'people' ? 'search_no_people' : 'search_no_results'));
            if (special && page === 1)
                focusFirst(screen);
            // A page whose medias were all filtered out has nothing to scroll to
            if (more && grid.children.length < 8)
                next();
        }, (error) => {
            if (id !== request || screen.closed)
                return;
            loading = false;
            fill(status, message(errorText(error), next));
        });
    }

    const screen = {
        load() {
            if (!el.firstChild) {
                fill(el, topBar(navKey), special ? h('h2', {style: 'padding:0 96px'}, title) : h('div.search', null, input), chips, grid, status);
                el.onscroll = () => {
                    if (more && !loading && el.scrollTop + 2200 > el.scrollHeight)
                        next();
                };
            }
            drawChips();
            reload();
            focusFirst(screen);
        },
    };
    return screen;
}

function personCard(person) {
    return h('div.person.f', {onclick: () => open((el) => PersonScreen(el, person.id))},
        h('div.pic', {style: background(image(person.picture, 'w300'))}, !person.picture && person.name[0]),
        h('b', null, person.name), h('small', null, person.character || (person.department ? t('dept_' + person.department.replace(/ /g, '_')) : '')));
}

/* ------------------------------------------------------ PEOPLE ----------------------------------------------------- */
// Tabs of medias of the person and profile pages: load(tab, page) gives a page of medias
function mediaTabs(screen, tabs, load, emptyText) {
    let tab = tabs[0].key;
    let request = 0;
    const chips = h('div.row.chips');
    const grid = h('div.grid');
    const status = h('div.center');
    const next = (page) => {
        const id = ++request;
        fill(status, spinner());
        load(tab, page).then((res) => {
            if (id !== request || screen.closed)
                return;
            add(grid, res.results.map((media) => mediaCard(media, {episode: !!media.episode})));
            fill(status, res.next ? button('+', null, () => {
                focus(grid.lastChild);
                next(page + 1);
            }, true) : !grid.firstChild && emptyText(tab));
        }, (error) => id === request && fill(status, errorText(error)));
    };
    const draw = () => {
        const hadFocus = chips.contains(document.activeElement);
        fill(chips, tabs.map((item) => h('div.chip.f' + (item.key === tab ? '.on' : ''), {onclick() {
            if (tab === item.key)
                return;
            tab = item.key;
            draw();
        }}, item.name)));
        chips.last = null;
        if (hadFocus)
            focus(chips.querySelector('.on'));
        fill(grid);
        next(1);
    };
    draw();
    return [chips, grid, status];
}

function PersonScreen(el, id) {
    const screen = {
        load() {
            fill(el, topBar(), h('div.center', null, spinner()));
            Promise.all([api('people/' + id + '/'), api('people/' + id + '/medias/' + query({role: 'cast', page: 1}))]).then((res) => {
                if (screen.closed)
                    return;
                const person = res[0];
                const counts = res[1].counts || {};
                const tabs = ['cast', 'directing', 'writing', 'crew'].filter((role) => counts[role]).map((role) => ({key: role, name: t('people_' + role) + ' ' + counts[role]}));
                const dates = [person.birthday && t('people_born') + ' : ' + formatDate(person.birthday), person.deathday && t('people_died') + ' : ' + formatDate(person.deathday), person.place_of_birth].filter(Boolean);
                fill(el, topBar(),
                    h('div.head', null, person.picture && h('div.pic', {style: background(image(person.picture, 'w500'))}),
                        h('div', null, h('div.big', null, person.name), h('p.gray', {style: 'margin:16px 0'}, dates.join(' · ')), h('p', {className: 'clamp2', style: '-webkit-line-clamp:5'}, person.biography))),
                    h('div', {style: 'height:32px'}),
                    tabs.length ? mediaTabs(screen, tabs, (role, page) => api('people/' + id + '/medias/' + query({role, page})), () => t('people_no_medias')) : h('div.center', null, t('people_no_medias')));
                focusFirst(screen);
            }).catch((error) => {
                if (screen.closed)
                    return;
                fill(el, topBar(), message(error.status === 404 ? t('error_not_found_person') : errorText(error), error.status !== 404 && screen.load));
                focusFirst(screen);
            });
        },
    };
    return screen;
}

function UserScreen(el, person) {
    const screen = {
        load() {
            if (!user())
                return home();
            const tabs = ['movies', 'series', 'watchlist'].map((key) => ({key, name: t('profile_tab_' + key)}));
            fill(el, topBar(), h('div.head', {style: 'align-items:center'}, avatar(person), h('div', null,
                h('div.big', null, person.username),
                person.created_at && h('p.gray', null, t('profile_member_since', formatDate(person.created_at))),
                h('div', {style: 'display:flex;margin-top:20px'}, button(t('nav_logout'), null, () => {
                    setSession(null);
                    home();
                }, true)))),
            h('div', {style: 'height:32px'}),
            mediaTabs(screen, tabs, (tab, page) => api('users/' + person.id + (tab === 'watchlist' ? '/watchlist/' + query({page}) : '/history/' + query({type: tab, page}))), (tab) => t(tab === 'watchlist' ? 'profile_no_watchlist' : 'profile_no_medias')));
            return focusFirst(screen);
        },
    };
    return screen;
}

/* ------------------------------------------------------ SIGN IN ---------------------------------------------------- */
// The TV shows a QR code, the phone approves it on the website, then the TV gets its tokens
function LoginScreen(el) {
    let running = false;
    const qr = h('div.qr');
    const address = h('p.gray');

    function draw(url) {
        const code = window.qrcode(0, 'M');
        code.addData(url);
        code.make();
        const count = code.getModuleCount();
        let path = '';
        for (let y = 0; y < count; y++)
            for (let x = 0; x < count; x++)
                if (code.isDark(y, x))
                    path += 'M' + x + ' ' + y + 'h1v1h-1z';
        const el2 = svg(path, '0 0 ' + count + ' ' + count, 448, 448);
        el2.style.color = '#000';
        fill(qr, el2);
        fill(address, url);
    }

    function wait(code) {
        if (!running)
            return undefined;
        return orNull(api('auth/tv/' + code + '/')).then((status) => {
            if (!running)
                return undefined;
            if (status && status.status === 'approved')
                return finish(status);
            if (status && status.status === 'expired')
                return begin();
            return delay(POLL).then(() => wait(code));
        });
    }

    function begin() {
        if (!running)
            return undefined;
        return orNull(send('POST', API + 'auth/tv/')).then((login) => {
            if (!login)
                return delay(POLL).then(begin);
            draw(login.url);
            return wait(login.code);
        });
    }

    function finish(tokens) {
        return send('GET', API + 'users/me/', null, tokens.access).then((me) => {
            setSession({access: tokens.access, refresh: tokens.refresh, user: me});
            if (running)
                home();
        }, (error) => {
            notify(errorText(error));
            return delay(POLL).then(begin);
        });
    }

    return {
        load() {
            running = true;
            fill(el, topBar(), h('div.login', null, qr, h('div', null, h('div.big', null, t('login_title')),
                h('p', null, t('login_step_scan')), h('p', null, t('login_step_signin')), h('p', null, t('login_step_confirm')), address)));
            fill(qr, spinner());
            focus(el.querySelector('.account .f'));
            begin();
        },
        hide: () => { running = false; },
    };
}

/* ------------------------------------------------------- MEDIA ----------------------------------------------------- */
// Port of getBestTorrent of the website
function bestTorrent(torrents, series, episodeCount) {
    const statuses = {completed: 3000, transcoding: 2000, downloading: 1000};
    const qualities = {'2160p': 100, '1080p': 70, '720p': 40, '480p': 20};
    const languages = {MULTI: 30, TRUEFRENCH: 25, FRENCH: 20, VOSTFR: 10};
    const expected = (torrent) => {
        if (!series)
            return [1.5, 2.5, 3.5];
        if (!torrent.is_season_pack)
            return [0.3, 1, 1.5];
        return episodeCount ? [0.3 * episodeCount, episodeCount, 1.5 * episodeCount] : null;
    };
    const rank = (strict) => {
        let best = null;
        let bestScore = -1;
        (torrents || []).forEach((torrent) => {
            const size = expected(torrent);
            const status = statuses[torrent.status] || 0;
            if (strict && size && !status && (torrent.size < size[0] || torrent.size > size[2]))
                return;
            const score = status + (qualities[torrent.quality] || 0) + (languages[torrent.language] || 0) + Math.log10((torrent.seeders || 0) + 1) * 30
                + (size ? 30 * (1 - Math.min(1, Math.abs(torrent.size - size[1]) / (size[2] - size[0]))) : 0);
            if (score > bestScore) {
                bestScore = score;
                best = torrent;
            }
        });
        return best;
    };
    return rank(true) || rank(false);
}

function MediaScreen(el, type, id, options) {
    const base = type + '/' + id + '/';
    const series = type === 'series';
    const seasons = {};
    const failed = {};
    let media = null;
    // The episode to play
    let watched = options.season ? {season: options.season, episode: options.episode, progress: 0} : null;
    let chosen = false;
    let autoPlay = !!options.play;
    let torrents = null;
    let request = null;
    let starting = 0;
    let startCount = 0;
    let startError = null;
    let tab = null;
    let collection = null;
    let player = null;
    let episodeJob = 0;
    let preloaded = null;

    const stage = h('div.stage');
    const info = h('div');
    const list = h('div');

    const episodes = () => seasons[watched.season] ? seasons[watched.season].episodes : [];
    const details = () => series ? episodes().find((episode) => episode.episode_number === watched.episode) : null;
    const episodeKey = () => series ? watched.season + '-' + watched.episode : 'movie';
    const place = (target) => series ? {season_number: target.season, episode_number: target.episode} : {};
    const best = () => {
        const excluded = failed[episodeKey()] || [];
        const left = (torrents || []).filter((torrent) => excluded.indexOf(torrent.id) < 0);
        return bestTorrent(left.length ? left : torrents, series, episodes().length);
    };
    const resumeAt = () => series ? watched.progress : media.complete ? 0 : media.progress || 0;

    const getSeason = (number, force) => seasons[number] && !force ? Promise.resolve(seasons[number]) : orNull(api(base + 'season/' + number + '/')).then((season) => {
        if (season)
            seasons[number] = season;
        return seasons[number];
    });

    function following() {
        if (!series || !seasons[watched.season])
            return null;
        const next = episodes().filter((episode) => episode.episode_number > watched.episode).sort((a, b) => a.episode_number - b.episode_number)[0];
        if (next)
            return isFuture(next.release_date) ? null : {season: watched.season, episode: next.episode_number, progress: next.complete ? 0 : next.progress};
        return watched.season < (media.number_of_seasons || 0) ? {season: watched.season + 1, episode: 1, progress: 0} : null;
    }

    /* ---------------------------------------------- PLAYBACK ---------------------------------------------- */
    function play() {
        const torrent = best();
        if (starting || !torrents)
            return;
        if (!torrent) {
            notify(t('error_torrent_not_found'));
            return;
        }
        const job = starting = ++startCount;
        const body = series ? {episode_number: watched.episode} : {};
        startError = null;
        drawStage();

        // Starts the download, then waits until the playlist answers
        const wait = (stream) => {
            if (job !== starting || screen.closed)
                return undefined;
            const url = API + stream.stream;
            return (stream.stream ? send('GET', url).then(() => true, () => false) : Promise.resolve(false)).then((ready) => {
                if (job !== starting || screen.closed)
                    return undefined;
                if (ready) {
                    starting = 0;
                    return startPlayer(url);
                }
                if (stream.status === 'error')
                    throw {stream: true, text: stream.error, down: stream.error_code === 'transcode_unreachable'};
                return delay(2000).then(() => job === starting ? api('torrents/' + torrent.id + '/' + query(body)) : null).then((status) => status && wait(status));
            });
        };
        api('torrents/' + torrent.id + '/', 'POST', body).then(wait).catch((error) => {
            if (job !== starting || screen.closed)
                return;
            starting = 0;
            startError = error.down ? t('media_transcode_down') : t('media_start_error', (error.stream ? error.text : errorText(error)) || t('media_start_error_unknown')) + ' ' + t('media_retry_other');
            // The next try takes another source, unless the transcode server is down
            if (!error.down)
                failed[episodeKey()] = (failed[episodeKey()] || []).concat(torrent.id);
            loadEpisode();
        });
    }

    function startPlayer(url) {
        const episode = details();
        const me = user();
        const target = watched;
        // OK was pressed while a menu was open: the video goes over it
        modals.slice().forEach((modal) => modal.close());
        player = Player({
            url,
            startAt: resumeAt(),
            runtime: (series ? episode && episode.runtime : media.runtime) || 0,
            title: media.title,
            subtitle: series ? t('serie_season_episode', target.season, target.episode) + (episode && episode.name ? ' · ' + episode.name : '') : null,
            language: me ? me.preferred_language === 'vf' ? 'fr' : media.original_language : null,
            completeBefore: series ? 180 : 900,
            hasNext: !!following(),
            onProgress: me ? (progress, pourcent, complete) => {
                orNull(api(base + 'progress/', 'PATCH', Object.assign({progress, pourcent, complete}, place(target))));
            } : null,
            onNextShown: preload,
            onNext: () => select(following(), true),
            onEnded: () => following() ? select(following(), true) : closePlayer(),
            onClose: closePlayer,
        });
        el.style.display = 'none';
        document.getElementById('screens').appendChild(player.el);
        player.start();
    }

    function stopPlayer() {
        if (!player)
            return;
        player.destroy();
        player = null;
        el.style.display = '';
        el.scrollTop = 0;
    }

    function closePlayer() {
        stopPlayer();
        changes++;
        screen.changes = changes;
        drawStage();
        focusFirst(screen);
        // The last progress is being saved
        delay(500).then(() => {
            if (!screen.closed)
                screen.load();
        });
    }

    // Downloads the next episode while the end of the current one is playing
    function preload() {
        const next = following();
        if (!next || preloaded === next.season + '-' + next.episode)
            return;
        preloaded = next.season + '-' + next.episode;
        Promise.all([getSeason(next.season), results(base + 'torrents/' + query(place(next)))]).then((res) => {
            const torrent = bestTorrent(res[1], true, res[0] ? res[0].episodes.length : 0);
            if (torrent)
                orNull(api('torrents/' + torrent.id + '/', 'POST', {episode_number: next.episode}));
        });
    }

    function select(target, start) {
        stopPlayer();
        watched = target;
        chosen = true;
        starting = 0;
        startError = null;
        autoPlay = !!start;
        el.scrollTop = 0;
        loadEpisode();
        focusFirst(screen);
    }

    /* ------------------------------------------------ PAGE ------------------------------------------------ */
    function drawStage() {
        const episode = details();
        const statuses = {'Rumored': 'rumored', 'Planned': 'planned', 'In Production': 'in_production', 'Post Production': 'post_production', 'Canceled': 'canceled', 'Returning Series': 'returning', 'Ended': 'ended', 'Pilot': 'pilot'};
        const hours = media.runtime > 0 && !series ? Math.floor(media.runtime / 60) + 'h' + ('0' + media.runtime % 60).slice(-2) : null;
        const picture = chosen && episode && episode.poster_url || media.backdrop_url;
        const unavailable = torrents && !best();
        const suffix = series ? 'series' : 'movie';
        const summary = episode && episode.overview || media.summary;
        const hadFocus = stage.contains(document.activeElement);
        // The same button after a redraw
        const buttons = stage.querySelectorAll('.stagetext .f');
        const focusedName = document.activeElement.name2;
        const named = (name, item) => {
            item.name2 = name;
            return item;
        };
        const topFocused = hadFocus && buttons.length > 0 && !focusedName;

        const text = h('div.stagetext', null, bigTitle(media),
            h('div.facts', null, rating(media), hours && h('span', null, hours), statuses[media.status] && h('span', null, t('status_' + statuses[media.status])), genreTags(media.genres)),
            series && h('p.b', null, t('serie_season_episode', watched.season, watched.episode) + (episode && episode.name ? ' · ' + episode.name : '')),
            startError ? h('div.banner', null, startError) : summary && h('p.clamp2', null, summary),
            starting > 0 && h('div.status', null, spinner(), h('span', null, t('media_downloading_' + suffix))),
            unavailable && !starting && h('div.status', null, t((request && request.requested ? 'torrent_requested_' : 'torrent_unavailable_') + suffix)),
            h('div.row.buttons', null,
                named('play', button(t(resumeAt() > 0 ? 'media_resume' : 'media_watch'), 'play', play, false, '.main' + (torrents && !unavailable && !starting ? '' : '.dim'))),
                starting > 0 && named('cancel', button(t('cancel'), null, () => {
                    starting = 0;
                    drawStage();
                }, true)),
                unavailable && request && named('request', button(t(request.requested ? 'torrent_cancel_request' : series ? 'torrent_request_series' : 'torrent_request'), null, toggleRequest, true)),
                user() && named('watchlist', button(t('media_watchlist'), media.in_watchlist ? 'check' : 'plus', toggleWatchlist, true))));
        const top = stage.querySelector('.top');
        if (topFocused && top) {
            stage.replaceChild(text, stage.querySelector('.stagetext'));
            return;
        }
        fill(stage, h('div.bg.on', {style: background(image(picture, 'w1280'))}), h('div.shade'), topBar(), text);
        if (hadFocus && screen === current() && !player)
            focus([].find.call(stage.querySelectorAll('.stagetext .f'), (item) => item.name2 === focusedName) || stage.querySelector('.main'));
    }

    function drawInfo() {
        const names = (job) => {
            const seen = {};
            return (media.crew || []).filter((person) => person.job === job && !seen[person.id] && (seen[person.id] = true)).map((person) => person.name).join(', ');
        };
        const facts = [['media_release', formatDate(media.release_date)], ['media_directors', names('Director')], ['media_creators', names('Creator')],
            ['media_watched_by', (media.watched_by || []).map((viewer) => viewer.username).join(', ')]].filter((fact) => fact[1]);
        const seen = {};
        const cast = (media.cast || []).filter((person) => !seen[person.id] && (seen[person.id] = true)).slice(0, 15);
        fill(info,
            h('div.info.f', null, h('div', null, h('div.label', null, t('media_synopsis')), media.summary), h('div', null, facts.map((fact) => h('div', {style: 'margin-bottom:20px'}, h('div.label', null, t(fact[0])), fact[1])))),
            cast.length > 0 && h('div.section', null, h('h2', null, t('media_stars')), h('div.row.cards', null, cast.map(personCard))));
    }

    function mediaRow(item) {
        return h('div.ep.f' + (item.selected ? '.on' : ''), {onclick: item.onclick, onhold: item.onhold}, h('div.mark'), h('div.num', null, item.number),
            h('div.thumb' + (item.state.complete ? '.done' : ''), {style: background(image(item.picture, 'w500'))}, item.state.complete && icon('eye', 36), progressLine(item.state)),
            h('div.t', null, h('b', null, item.title), item.subtitle && h('div.small.gray', null, item.subtitle), item.overview && h('div.small.clamp2', null, item.overview)));
    }

    function drawList() {
        if (!series) {
            const parts = collection && collection.name && collection.parts.length > 1 ? collection.parts : [];
            fill(list, parts.length > 0 && h('div.big', {style: 'margin:48px 96px 24px'}, collection.name, h('sup', null, parts.length)), parts.map((part, i) => mediaRow({
                number: i + 1, title: part.title, subtitle: part.year, overview: part.summary, picture: part.backdrop_url || part.poster_url, state: part, selected: String(part.id) === id,
                onclick: () => String(part.id) !== id && openMedia(Object.assign({type: 'movies'}, part)),
                onhold: () => mediaMenu(Object.assign({type: 'movies'}, part), {}),
            })), colorsBar());
            return;
        }
        const season = seasons[tab];
        const chips = [];
        const rowIndex = [].indexOf.call(list.querySelectorAll('.ep'), document.activeElement);
        const chipFocused = document.activeElement.classList.contains('chip') && list.contains(document.activeElement);
        for (let number = 1; number <= (media.number_of_seasons || 0); number++)
            chips.push(h('div.chip.f' + (number === tab ? '.on' : ''), {onclick() {
                tab = number;
                drawList();
                getSeason(number).then(() => tab === number && !screen.closed && drawList());
            }}, t('serie_season_number', number)));
        const row = h('div.row.chips', null, chips);
        const scroll = list.querySelector('.chips') ? list.querySelector('.chips').scrollLeft : 0;
        fill(list, h('div.big', {style: 'margin:48px 96px 8px'}, t('serie_seasons'), h('sup', null, media.number_of_seasons)), row,
            season ? [
                season.overview && h('p.small.clamp3', {style: 'margin:8px 96px 16px'}, season.overview),
                season.episodes.map((episode) => mediaRow({
                    number: episode.episode_number, title: episode.name, overview: episode.overview, picture: episode.poster_url, state: episode,
                    subtitle: [episode.runtime && t('serie_minutes', episode.runtime), formatDate(episode.release_date)].filter(Boolean).join(' - '),
                    selected: season.season_number === watched.season && episode.episode_number === watched.episode,
                    onclick: () => select({season: season.season_number, episode: episode.episode_number, progress: episode.complete ? 0 : episode.progress}),
                    onhold: () => mediaMenu(media, {season: season.season_number, episode: episode.episode_number, state: episode, title: episode.name}),
                })),
            ] : h('div.center', null, spinner()), colorsBar());
        row.scrollLeft = scroll;
        if (chipFocused)
            focus(row.querySelector('.on'));
        else if (rowIndex >= 0)
            focus(list.querySelectorAll('.ep')[rowIndex] || row.querySelector('.on'));
    }

    function toggleWatchlist() {
        api(base + 'watchlist/', media.in_watchlist ? 'DELETE' : 'POST').then((state) => {
            media.in_watchlist = state && state.in_watchlist !== undefined ? state.in_watchlist : !media.in_watchlist;
            changes++;
            screen.changes = changes;
            drawStage();
        }, (error) => notify(t('error_watchlist', errorText(error))));
    }

    // A series is requested by season, never by episode
    const requestPlace = () => series ? {season_number: watched.season} : {};

    function toggleRequest() {
        api(base + 'torrents/request/' + query(requestPlace()), request.requested ? 'DELETE' : 'POST').then((state) => {
            request = state && state.requested !== undefined ? state : {requested: false};
            drawStage();
        }, (error) => notify(errorText(error)));
    }

    // Season, sources and request of the episode to play
    function loadEpisode() {
        const job = ++episodeJob;
        torrents = null;
        request = null;
        if (tab === null || seasons[watched.season] && tab !== watched.season)
            tab = watched.season;
        drawStage();
        drawList();
        const old = () => job !== episodeJob || screen.closed;
        (series ? getSeason(watched.season) : Promise.resolve()).then(() => {
            if (old())
                return null;
            drawStage();
            drawList();
            return results(base + 'torrents/' + query(place(watched)));
        }).then((found) => {
            if (old())
                return;
            torrents = found || [];
            const start = autoPlay;
            autoPlay = false;
            drawStage();
            if (start && screen === current())
                play();
            if (!best() && user())
                orNull(api(base + 'torrents/request/' + query(requestPlace()))).then((state) => {
                    if (old() || !state)
                        return;
                    request = state;
                    drawStage();
                });
        });
    }

    const screen = {
        load() {
            const first = !media;
            if (first)
                fill(el, topBar(), h('div.center', null, spinner()));
            const loaded = Object.keys(seasons).map((number) => getSeason(number, true));
            Promise.all([api(base)].concat(loaded)).then((res) => {
                if (screen.closed || player || starting)
                    return;
                media = Object.assign(res[0], {type});
                if (!watched || !chosen && !options.season) {
                    const next = media.next_episode || {};
                    watched = {season: next.season_number || 1, episode: next.episode_number || 1, progress: next.progress || 0};
                } else if (details())
                    watched.progress = details().complete ? 0 : details().progress;
                if (first)
                    fill(el, stage, info, list);
                drawInfo();
                loadEpisode();
                if (first || !document.activeElement || document.activeElement === document.body)
                    focusFirst(screen);
                if (!series)
                    orNull(api(base + 'collection/')).then((data) => {
                        collection = data;
                        if (!screen.closed)
                            drawList();
                    });
            }, (error) => {
                if (screen.closed || !first)
                    return;
                fill(el, topBar(), message(error.status === 404 ? t('error_not_found_' + (series ? 'series' : 'movie')) : errorText(error), error.status !== 404 && screen.load));
                focusFirst(screen);
            });
        },
        back() {
            if (!player)
                return false;
            player.back();
            return true;
        },
        key: (key) => player ? player.key(key) : false,
        hide() {
            starting = 0;
            stopPlayer();
        },
        sleep: () => player && player.sleep(),
        wake: () => player && player.wake(),
        scope: () => player && player.el,
    };
    return screen;
}

/* ------------------------------------------------------- PLAYER ---------------------------------------------------- */
function parseTime(text) {
    return text.trim().split(/\s/)[0].split(':').reduce((total, part) => total * 60 + parseFloat(part), 0);
}

function parseVtt(text) {
    const area = document.createElement('textarea');
    return text.replace(/\r/g, '').split(/\n{2,}/).map((block) => {
        const lines = block.split('\n');
        const timing = lines.findIndex((line) => line.indexOf('-->') >= 0);
        if (timing < 0)
            return null;
        const times = lines[timing].split('-->');
        // Tags and ASS styles are removed, then the entities are decoded (a textarea never runs its content)
        area.innerHTML = lines.slice(timing + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '');
        return {start: parseTime(times[0]), end: parseTime(times[1]), text: area.value};
    }).filter((cue) => cue && cue.text);
}

function Player(options) {
    const dir = options.url.slice(0, options.url.lastIndexOf('/') + 1);
    let hls = null;
    let video = null;
    let position = options.startAt;
    let available = 0;
    let duration = options.runtime * 60;
    let ended = false;
    let ready = false;
    let destroyed = false;
    let seekTarget = null;
    let seekTotal = 0;
    let seekTimer;
    let hideTimer;
    let ticker;
    let lastSent = 0;
    let completeSent = false;
    let nextShown = false;
    let retries = 0;
    let audio = [];
    let audioIndex = -1;
    let subtitles = [];
    let subtitleIndex = -1;
    let cues = [];
    let cuesAt = 0;
    let trackInfo = null;
    let error = null;

    const holder = h('div');
    const subs = h('div.subs');
    const seekText = h('div.seek');
    const playButton = h('div.pplay.f', {onclick: toggle}, icon('pause', 68));
    const loadedBar = h('i');
    const playedBar = h('i');
    const bar = h('div.bar.f', {onclick(event) {
        if (!event.detail)
            return toggle();
        // Click of the pointer of the Magic Remote
        const box = bar.getBoundingClientRect();
        return seekTo((event.clientX - box.left) / box.width * total());
    }}, h('div', null, loadedBar, playedBar));
    bar.onarrow = (key) => {
        if (key !== KEY.LEFT && key !== KEY.RIGHT)
            return false;
        seekBy(key === KEY.LEFT ? -60 : 60);
        return true;
    };
    const time = h('div.time');
    const audioButton = button(t('player_audio'), 'audio', audioMenu, true);
    const subtitleButton = button(t('player_subtitles'), 'subtitles', subtitleMenu, true);
    const nextButton = options.hasNext && button(t('media_next_episode'), 'next', () => options.onNext(), true);
    const endButton = options.hasNext && button(t('media_next_episode'), 'next', () => options.onNext(), false);
    audioButton.style.display = subtitleButton.style.display = 'none';
    if (endButton)
        endButton.style.display = 'none';
    const el = h('div.player.show.wait', {onmousemove: showControls}, holder, subs, h('i.spin.pspin'),
        h('div.controls', null, h('div.ptitle', null, h('div.big', null, options.title), options.subtitle && h('div', null, options.subtitle)),
            endButton && h('div.pnext', null, endButton), playButton,
            h('div.pbottom', null, bar, h('div.row.pactions', null, time, audioButton, subtitleButton, nextButton))), seekText);

    const total = () => Math.max(duration, available);
    const visible = () => el.classList.contains('show');

    /* ------------------------------------------------ STREAM ------------------------------------------------ */
    function init(startAt) {
        ready = false;
        el.classList.add('wait');
        video = h('video', {
            onplaying: () => el.classList.remove('wait'),
            onwaiting: () => el.classList.add('wait'),
            onseeked: () => { seekTarget = null; },
            onplay: drawPlay,
            onpause: drawPlay,
            onended: () => ended && options.onEnded(),
        });
        fill(holder, video);
        // Small buffers: the memory of a TV is limited
        const instance = hls = new window.Hls({startPosition: 0, maxBufferLength: 40, maxMaxBufferLength: 60, maxBufferSize: 40000000, backBufferLength: 20});
        hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
            trackInfo.then((info) => {
                if (instance !== hls)
                    return;
                const titles = info && info.audio || [];
                audio = hls.audioTracks.map((track, i) => ({language: track.lang || '', title: titles[i] ? titles[i].title : ''}));
                if (audioIndex < 0)
                    audioIndex = audio.findIndex((track) => options.language && track.language === options.language);
                if (audioIndex >= 0 && audioIndex !== hls.audioTrack)
                    hls.audioTrack = audioIndex;
                audioIndex = audioIndex >= 0 ? audioIndex : hls.audioTrack;
                audioButton.style.display = audio.length > 1 ? '' : 'none';
            });
            const playing = video.play();
            if (playing)
                playing.catch(drawPlay);
        });
        hls.on(window.Hls.Events.LEVEL_LOADED, (_, data) => {
            available = data.details.totalduration;
            if (!ready) {
                ready = true;
                if (startAt > 0 && startAt < available)
                    video.currentTime = startAt;
            }
            // The playlist grows while the server transcodes
            if (!data.details.live) {
                ended = true;
                duration = available;
            }
        });
        hls.on(window.Hls.Events.FRAG_BUFFERED, () => { retries = 0; });
        hls.on(window.Hls.Events.ERROR, (_, data) => {
            if (!data.fatal || instance !== hls)
                return;
            if (retries++ < 3) {
                if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR)
                    hls.recoverMediaError();
                else
                    delay(1500).then(() => instance === hls && (ready ? hls.startLoad() : hls.loadSource(options.url)));
                return;
            }
            fail(data.details);
        });
        hls.loadSource(options.url);
        hls.attachMedia(video);
    }

    function release() {
        if (hls) {
            const old = hls;
            hls = null;
            old.destroy();
        }
        if (video) {
            video.onended = null;
            video.removeAttribute('src');
            video.load();
            video = null;
        }
        fill(holder);
    }

    function fail(details) {
        if (error || destroyed)
            return;
        const at = position;
        let reload = false;
        release();
        error = openModal(h('div.box', {style: 'text-align:center'}, h('div.b', null, t(options.subtitle ? 'media_error_series' : 'media_error_movie')), h('p.small.gray', {style: 'margin:20px 0 32px'}, details),
            h('div.row.buttons', {style: 'justify-content:center'}, button(t('media_reload_player'), null, () => {
                reload = true;
                error.close();
            }), button(t('cancel'), null, () => error.close(), true))), () => {
            error = null;
            if (destroyed)
                return;
            retries = 0;
            if (reload)
                init(at);
            else
                options.onClose();
        });
    }

    /* ----------------------------------------------- SUBTITLES ---------------------------------------------- */
    function loadCues() {
        const track = subtitles[subtitleIndex];
        cuesAt = Date.now();
        if (!track)
            return;
        orNull(send('GET', dir + track.file)).then((text) => {
            if (typeof text === 'string' && subtitles[subtitleIndex] === track)
                cues = parseVtt(text);
        });
    }

    function subtitleMenu() {
        const choose = (index) => {
            subtitleIndex = index;
            cues = [];
            store.set('subtitles', index < 0 ? 'off' : subtitles[index].language || 'off');
            loadCues();
        };
        openMenu(t('player_subtitles'), [{name: t('player_subtitles_off'), selected: subtitleIndex < 0, run: () => choose(-1)}].concat(
            subtitles.map((track, i) => ({name: trackLabel(track, i), selected: i === subtitleIndex, run: () => choose(i)}))), showControls);
    }

    function audioMenu() {
        openMenu(t('player_audio'), audio.map((track, i) => ({name: trackLabel(track, i), selected: i === audioIndex, run() {
            audioIndex = i;
            if (hls)
                hls.audioTrack = i;
        }})), showControls);
    }

    /* ----------------------------------------------- CONTROLS ----------------------------------------------- */
    function drawPlay() {
        fill(playButton, icon(video && !video.paused ? 'pause' : 'play', 68));
        showControls();
    }

    function toggle() {
        if (!video)
            return;
        if (video.paused)
            video.play();
        else
            video.pause();
    }

    function showControls() {
        if (destroyed)
            return;
        if (!visible()) {
            el.classList.add('show');
            focus(playButton);
        }
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
            if (video && !video.paused && !modals.length)
                el.classList.remove('show');
        }, 4000);
    }

    // The position is only changed once the key is released for a moment: a TV seeks slowly
    function seekTo(seconds) {
        if (!video || !available)
            return;
        seekTarget = Math.max(0, Math.min(seconds, available - 1));
        clearTimeout(seekTimer);
        seekTimer = setTimeout(() => {
            if (video && seekTarget !== null)
                video.currentTime = seekTarget;
            seekTotal = 0;
            fill(seekText);
        }, 500);
        tick();
        if (visible())
            showControls();
    }

    function seekBy(seconds) {
        seekTotal = seekTotal * seconds > 0 ? seekTotal + seconds : seconds;
        const amount = Math.abs(seekTotal);
        const label = amount < 60 ? amount + 's' : Math.floor(amount / 60) + 'min' + (amount % 60 ? ' ' + amount % 60 + 's' : '');
        seekText.style.cssText = seconds > 0 ? 'right:320px' : 'left:320px';
        fill(seekText, seconds > 0 ? '+' + label + ' »' : '« -' + label);
        seekTo((seekTarget === null ? position : seekTarget) + seconds);
    }

    /* ----------------------------------------------- PROGRESS ----------------------------------------------- */
    function report() {
        const seconds = Math.floor(position);
        if (!options.onProgress || completeSent || !ready || !duration)
            return;
        if (position + options.completeBefore > duration) {
            completeSent = true;
            options.onProgress(seconds, 100, true);
        } else if (seconds > 300 && Math.abs(seconds - lastSent) >= 15) {
            lastSent = seconds;
            options.onProgress(seconds, Math.min(100, Math.ceil(position / duration * 100)), false);
        }
    }

    function tick() {
        if (!video)
            return;
        // Until the resume position is reached, the video is at 0
        if (ready && !video.seeking && video.readyState > 1)
            position = video.currentTime;
        const shown = seekTarget === null ? position : seekTarget;
        const all = total() || 1;
        loadedBar.style.width = Math.min(100, available / all * 100) + '%';
        playedBar.style.width = Math.min(100, shown / all * 100) + '%';
        fill(time, formatTime(shown) + ' / ' + formatTime(total()));
        const cue = cues.filter((item) => item.start <= position && item.end > position).map((item) => item.text).join('\n');
        if (subs.textContent !== cue)
            subs.textContent = cue;
        if (subtitleIndex >= 0 && !(ended && cues.length) && Date.now() - cuesAt > 15000)
            loadCues();
        if (video.readyState > 1 && !video.paused)
            report();
        const showNext = options.hasNext && duration > 0 && position + 300 > duration;
        if (endButton) {
            endButton.style.display = showNext ? '' : 'none';
            if (showNext && !nextShown) {
                nextShown = true;
                options.onNextShown();
            }
        }
    }

    return {
        el,
        start() {
            trackInfo = Promise.race([orNull(send('GET', dir + 'tracks.json')), delay(4000)]);
            trackInfo.then((info) => {
                if (destroyed)
                    return;
                subtitles = info && info.subtitles || [];
                subtitleButton.style.display = subtitles.length ? '' : 'none';
                const saved = store.get('subtitles');
                const same = subtitles.filter((track) => saved && saved !== 'off' && track.language === saved);
                subtitleIndex = subtitles.indexOf(same.find((track) => !track.forced) || same[0]);
                loadCues();
            });
            if (window.Hls.isSupported())
                init(options.startAt);
            else
                fail('MSE');
            ticker = setInterval(tick, 200);
            focus(playButton);
            showControls();
        },
        back() {
            if (visible() && video && !video.paused)
                el.classList.remove('show');
            else
                options.onClose();
        },
        key(key) {
            if (key === KEY.PLAY && video) {
                video.play();
                return true;
            }
            if (key === KEY.PAUSE && video) {
                video.pause();
                return true;
            }
            if (key === KEY.STOP) {
                options.onClose();
                return true;
            }
            if (key === KEY.FORWARD || key === KEY.REWIND) {
                seekBy(key === KEY.FORWARD ? 60 : -60);
                return true;
            }
            if (visible()) {
                showControls();
                return false;
            }
            if (key === KEY.LEFT || key === KEY.RIGHT)
                seekBy(key === KEY.LEFT ? -15 : 15);
            else if (key === KEY.OK || key === KEY.UP || key === KEY.DOWN)
                showControls();
            else
                return false;
            return true;
        },
        // The TV takes the decoder back when the app goes to the background
        sleep: release,
        wake() {
            if (!error && !destroyed && !video)
                init(position);
        },
        destroy() {
            report();
            destroyed = true;
            clearInterval(ticker);
            clearTimeout(hideTimer);
            clearTimeout(seekTimer);
            release();
            if (error)
                error.close();
            el.parentNode.removeChild(el);
        },
    };
}

/* -------------------------------------------------------- KEYS ----------------------------------------------------- */
let pressed = null;
let holdTimer;

document.addEventListener('keydown', (event) => {
    const key = event.keyCode;
    const active = document.activeElement;
    const typing = active && active.tagName === 'INPUT';
    if (key === KEY.BACK || key === KEY.ESC) {
        event.preventDefault();
        if (!event.repeat)
            back();
        return;
    }
    if (!modals.length && current().key && current().key(key)) {
        event.preventDefault();
        return;
    }
    if (key === KEY.OK) {
        if (typing) {
            // The keyboard closes, the focus goes to the results
            if (active.value) {
                active.blur();
                focus(active);
                move(KEY.DOWN);
            }
            return;
        }
        event.preventDefault();
        if (event.repeat || pressed)
            return;
        pressed = active;
        holdTimer = setTimeout(() => {
            if (pressed && pressed.onhold && user()) {
                const target = pressed;
                pressed = document;
                target.onhold();
            }
        }, 600);
        return;
    }
    if (key < KEY.LEFT || key > KEY.DOWN || typing && (key === KEY.LEFT || key === KEY.RIGHT))
        return;
    event.preventDefault();
    if (!modals.length && active && active.onarrow && active.onarrow(key))
        return;
    move(key);
});

// The click is on the release: a long press opens the menu instead
document.addEventListener('keyup', (event) => {
    if (event.keyCode !== KEY.OK)
        return;
    clearTimeout(holdTimer);
    const target = pressed;
    pressed = null;
    if (target && target !== document && target === document.activeElement && target !== document.body)
        target.click();
});

// Pointer of the Magic Remote: what is under it has the focus, without scrolling
document.addEventListener('mouseover', (event) => {
    const el = closest(event.target, 'f');
    if (!el || el.tagName === 'INPUT' || el === document.activeElement || !scope().contains(el))
        return;
    const boxes = [closest(el, 'row'), closest(el, 'scroll'), closest(el, 'screen')].filter(Boolean);
    const before = boxes.map((box) => [box.scrollLeft, box.scrollTop]);
    el.focus();
    boxes.forEach((box, i) => {
        box.scrollLeft = before[i][0];
        box.scrollTop = before[i][1];
    });
});
document.addEventListener('wheel', (event) => {
    if (!modals.length)
        current().el.scrollTop += event.deltaY;
});

/* ------------------------------------------------------- LAUNCH ---------------------------------------------------- */
document.addEventListener('visibilitychange', () => {
    const screen = current();
    if (document.hidden && screen.sleep)
        screen.sleep();
    if (!document.hidden && screen.wake)
        screen.wake();
});

// Medias sent by the website signed in with the same account
const device = store.get('device') || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
store.set('device', device);
function pollCast() {
    (user() && !document.hidden ? orNull(api('tv/poll/?device=' + device)) : Promise.resolve()).then((res) => {
        const cast = res && res.cast;
        if (cast) {
            modals.slice().forEach((modal) => modal.close());
            topLevel((el) => MediaScreen(el, cast.type, String(cast.id), {play: true, season: cast.season && cast.episode ? cast.season : null, episode: cast.episode}));
        }
    }).catch(() => {}).then(() => delay(POLL)).then(pollCast);
}

document.documentElement.lang = LANG;
applyAccent();
home();
pollCast();
if (user())
    api('users/me/').then((me) => {
        if (session) {
            session.user = me;
            store.set('session', session);
            applyAccent();
        }
    }, () => {});
}());
