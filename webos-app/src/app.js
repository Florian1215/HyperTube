(function () {
'use strict';

const SERVER = window.CONFIG.server;
const API = SERVER + '/api/v1/';
const LANG = ['en', 'fr', 'de'].find((lang) => (navigator.language || '').toLowerCase().indexOf(lang) === 0) || 'en';
const KEY = {LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESC: 27, PLAY: 415, PAUSE: 19, STOP: 413, FORWARD: 417, REWIND: 412};
const POLL = 3000;

function t(key, ...args) {
    const text = window.STRINGS[LANG][key] || window.STRINGS.en[key] || key;
    return text.replace(/%(?:(\d)\$)?[ds]/g, (_, n) => args[n ? n - 1 : 0]);
}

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
    heart: 'M12 21 4.2 13.2a5.2 5.2 0 0 1 7.4-7.4l.4.4.4-.4a5.2 5.2 0 0 1 7.4 7.4z',
    comment: 'M3 4h18v13H11l-5 4v-4H3z',
    star: 'M12 2.5l2.9 6.3 6.8.8-5 4.7 1.3 6.8-6-3.4-6 3.4 1.3-6.8-5-4.7 6.8-.8z',
    filter: 'M3 5h18v2.5l-7 7V21l-4-2v-4.5l-7-7z',
    list: 'M3 5h3v3H3zm5 0h13v3H8zM3 10.5h3v3H3zm5 0h13v3H8zM3 16h3v3H3zm5 0h13v3H8z',
    more: 'M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z',
    rewatch: 'M12 5V1L6 6l6 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z',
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
        } catch (error) {}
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

function shortDate(value) {
    const date = value ? new Date(value) : null;
    return date && !isNaN(date) ? date.toLocaleDateString(LANG, {year: 'numeric', month: 'short', day: 'numeric'}) : null;
}

const plural = (name, count) => t(name + (count === 1 || LANG === 'fr' && count === 0 ? '_one' : '_other'), count);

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
const genreName = (id) => GENRES[id][['en', 'fr', 'de'].indexOf(LANG)];
const genreTags = (ids) => (ids || []).filter((id) => GENRES[id]).slice(0, 3).map((id) => h('span.tag', null, genreName(id)));

function codeName(code, type) {
    try {
        const name = new Intl.DisplayNames([LANG], {type}).of(code === 'cn' ? 'yue' : code) || code;
        return name[0].toUpperCase() + name.slice(1);
    } catch (error) {
        return type === 'language' && LANGUAGES[code] || code;
    }
}

let session = store.get('session');
let accounts = store.get('accounts') || (session ? [session] : []);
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
            } catch (error) {}
            if (xhr.status >= 200 && xhr.status < 300)
                resolve(data);
            else
                reject({status: xhr.status, data});
        };
        xhr.onerror = xhr.ontimeout = () => reject({status: 0});
        xhr.send(body ? JSON.stringify(body) : null);
    });
}

function refreshToken() {
    if (!refreshing) {
        const used = session;
        refreshing = send('POST', API + 'auth/refresh/', {refresh: used.refresh}).then((data) => {
            updateAccount(used, {access: data.access, refresh: data.refresh || used.refresh});
        }).catch((error) => {
            if (error.status === 400 || error.status === 401)
                forget(used);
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
const sameAccount = (a, b) => !!a && !!b && a.user.id === b.user.id;

function can(perm) {
    const perms = (user() && user().perm || '').split(',');
    return perms.indexOf('admin') >= 0 || perms.indexOf(perm) >= 0;
}

function setSession(value) {
    session = value;
    store.set('session', value);
    if (value) {
        accounts = accounts.filter((account) => !sameAccount(account, value)).concat(value);
        store.set('accounts', accounts);
    }
    changes++;
    applyAccent();
}

function updateAccount(account, values) {
    const updated = Object.assign({}, account, values);
    accounts = accounts.filter((other) => !sameAccount(other, account)).concat(updated);
    store.set('accounts', accounts);
    if (sameAccount(session, account)) {
        session = updated;
        store.set('session', updated);
        applyAccent();
    }
}

function forget(account) {
    accounts = accounts.filter((other) => !sameAccount(other, account));
    store.set('accounts', accounts);
    if (sameAccount(session, account))
        setSession(null);
}

function refreshUser() {
    const account = session;
    if (account)
        api('users/me/').then((me) => updateAccount(sameAccount(session, account) ? session : account, {user: me}), () => {});
}

function logout() {
    orNull(send('POST', API + 'auth/logout/', {refresh: session && session.refresh}));
    forget(session);
    home();
}

function accountMenu() {
    const me = user();
    openMenu(me.username, [
        {name: t('nav_my_profile'), icon: 'person', run: () => open((el) => UserScreen(el, me.id))},
    ].concat(accounts.filter((account) => !sameAccount(account, session)).map((account) => ({name: account.user.username, icon: 'person', run() {
        setSession(account);
        home();
        refreshUser();
    }})), {name: t('nav_add_account'), icon: 'plus', run: () => open(LoginScreen)}, {name: t('nav_logout'), run: logout}));
}
function applyAccent() {
    document.documentElement.style.setProperty('--accent', COLORS[user() && user().color] || COLORS.purple);
}

let noticeTimer;
function notify(text) {
    const el = document.getElementById('notice');
    el.textContent = text;
    el.style.display = 'block';
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { el.style.display = 'none'; }, 4000);
}

const screens = [];
const modals = [];
const current = () => screens[screens.length - 1];
const scope = () => modals.length ? modals[modals.length - 1].el : current().scope && current().scope() || current().el;

function closest(el, className) {
    while (el && !(el.classList && el.classList.contains(className)))
        el = el.parentNode;
    return el;
}

function focus(el) {
    if (!el)
        return;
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
        }}, h('span.check', null, action.selected ? icon('check') : action.icon && icon(action.icon)), h('span.fill', null, action.name), action.value && h('span.value', null, action.value))))), onClose);
    return modal;
}

function openPanel(title, content, onClose) {
    return openModal(h('div.box.wide', null, h('div.big', {style: 'font-size:64px;line-height:68px'}, title), h('div.scroll', null, content)), onClose);
}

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
            ? h('div.f', {onclick: accountMenu}, avatar(me))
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
        h('div.name.clamp2', null, media.title, h('sup', null, media.year)),
        opts.extra && h('div.extra', null, opts.extra(media))),
    !opts.noProgress && progressLine(media));
}

function section(title, medias, options, seeAll) {
    if (!medias || !medias.length)
        return null;
    return h('div.section', null, h('h2', null, title), h('div.row.cards', null, medias.map((media) => mediaCard(media, options)),
        seeAll && seeAllCard(title, seeAll)));
}

const seeAllCard = (title, search) => h('div.card.more.f', {onclick: () => open((el) => SearchScreen(el, search[0], search[1], title))}, h('div.name', null, title + ' →'));

function message(text, retry) {
    return h('div.center', null, h('div.b', null, text), retry && h('div', null, button(t('retry'), null, retry)));
}

function mediaMenu(media, target) {
    if (!user())
        return;
    const base = media.type + '/' + media.id + '/';
    const place = {season_number: target.season, episode_number: target.episode};
    const state = target.state || media;
    const wholeSeries = media.type === 'series' && target.episode === undefined;
    const kind = media.type === 'series' ? 'episode' : 'movie';
    const path = media.type + '/' + media.id + (wholeSeries ? '/watched/' : '/progress/');
    const run = (promise, errorKey) => promise.then(() => {
        changes++;
        current().changes = changes;
        current().load();
    }, (error) => notify(errorKey ? t(errorKey, errorText(error)) : errorText(error)));
    const clear = () => run(api(path, 'DELETE', place), 'error_progress');
    const actions = [];
    if (media.requested)
        actions.push({name: t('media_hide_continue'), run: () => run(api(base + 'continue-watching/', 'DELETE'))});
    if (media.watch_state)
        actions.push({name: t(media.watch_state === 'paused' ? 'media_resume_series' : 'media_pause_series'), icon: media.watch_state === 'paused' ? 'play' : 'pause',
            run: () => run(api(base + 'pause/', media.watch_state === 'paused' ? 'DELETE' : 'POST'))});
    actions.push({
        icon: media.in_watchlist ? 'check' : 'plus',
        name: t(media.in_watchlist ? 'media_remove_watchlist' : 'media_add_watchlist'),
        run: () => run(api(base + 'watchlist/', media.in_watchlist ? 'DELETE' : 'POST'), 'error_watchlist'),
    });
    if (!wholeSeries)
        actions.push({name: t('media_log_' + kind), run: () => logDialog(target.title || media.title, !!state.complete, (date, rewatch) =>
            run(api(path, 'PATCH', Object.assign({progress: 0, pourcent: 100, complete: true, watched_at: date, rewatch}, place)), 'error_progress'))});
    if (can('medias.can_recommend_medias'))
        actions.push({name: t('media_set_feature'), icon: 'star', run: () => featureDialog(media, run)});
    actions.push(state.complete ? {name: t(state.watched_at && !wholeSeries ? 'media_delete_log_' + kind : 'media_set_not_watched'), run: clear} : {name: t('media_set_watched'), icon: 'eye', run: () => {
        const body = Object.assign({progress: 0, pourcent: 100, complete: true}, place);
        if (!(state.progress > 0))
            body.watched_at = null;
        run(wholeSeries ? api(path, 'POST', place) : api(path, 'PATCH', body), 'error_progress');
    }});
    if (!state.complete && state.pourcent > 0 && state.pourcent < 100)
        actions.push({name: t('media_clear_progress'), run: clear});
    openMenu(target.title || media.title, actions);
}

function movedDate(date, unit, step) {
    const now = new Date();
    const next = new Date(date);
    if (unit === 'day')
        next.setDate(next.getDate() + step);
    else {
        const day = next.getDate();
        next.setDate(1);
        next.setMonth(next.getMonth() + (unit === 'year' ? 12 * step : step));
        next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
    }
    return next > now ? now : next;
}

function logDialog(title, watchedBefore, save) {
    let date = new Date();
    let rewatch = watchedBefore;
    const units = [['day', 'log_day'], ['month', 'log_month'], ['year', 'filter_year']];
    const shown = h('div.b.logdate');
    const values = units.map(() => h('span.value'));
    const check = h('span.tick');
    const draw = () => {
        fill(shown, date.toLocaleDateString(LANG, {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'}));
        units.forEach((unit, i) => fill(values[i], date.toLocaleDateString(LANG, {[unit[0]]: unit[0] === 'month' ? 'long' : 'numeric'})));
        fill(check, rewatch && icon('check', 32));
    };
    const steps = units.map((unit, i) => {
        const change = (step) => {
            date = movedDate(date, unit[0], step);
            draw();
        };
        return h('div.item.f', {onarrow(key) {
            if (key !== KEY.LEFT && key !== KEY.RIGHT)
                return false;
            change(key === KEY.LEFT ? -1 : 1);
            return true;
        }}, h('span.fill', null, t(unit[1])), h('span.step', {onclick: () => change(-1)}, '‹'), values[i], h('span.step', {onclick: () => change(1)}, '›'));
    });
    const modal = openPanel(t('log_title'), [
        h('div.b', null, title), h('div.label', null, t('log_date')), shown, steps,
        h('div.item.f', {onclick() {
            rewatch = !rewatch;
            draw();
        }}, check, t('log_rewatch')),
        h('div.row.buttons', {style: 'margin-top:32px'}, button(t('save'), null, () => {
            const today = date.toDateString() === new Date().toDateString();
            if (!today)
                date.setHours(12, 0, 0, 0);
            modal.close();
            save((today ? new Date() : date).toISOString(), rewatch);
        }, false, '.selected'), button(t('cancel'), null, () => modal.close(), true)),
    ]);
    draw();
}

function featureDialog(media, run) {
    api(media.type + '/' + media.id + '/').then((details) => {
        let feature = !!details.feature;
        const save = (backdrop) => {
            modal.close();
            run(api(media.type + '/' + media.id + '/feature/', 'PATCH', {feature, backdrop_url: backdrop}));
        };
        const check = h('span.tick', null, feature && icon('check', 32));
        const modal = openPanel(t('feature_title'), [
            h('div.item.f', {onclick() {
                feature = !feature;
                fill(check, feature && icon('check', 32));
            }}, check, t('feature_toggle')),
            h('div.row.buttons', {style: 'margin:24px 0'}, button(t('feature_save'), null, () => save(details.backdrop_url))),
            h('div.label', null, t('feature_choose_backdrop')),
            h('div.backdrops', null, (details.backdrops_url || []).map((url) => h('div.backdrop.f' + (url === details.backdrop_url ? '.on' : ''), {style: background(image(url, 'w500')), onclick: () => save(url)}))),
        ]);
    }, (error) => notify(errorText(error)));
}

const badges = (item) => [
    item.has_like && h('span.badge.like', {title: t('media_liked')}, icon('heart', 26)),
    item.has_comment && h('span.badge', {title: t('media_commented')}, icon('comment', 26)),
];

const personRow = (person, details, onclick, onhold) => h('div.item.f', {onclick, onhold}, avatar(person), h('span.fill.name', null, person.username), details);

function watchedByDialog(people) {
    const views = [];
    people.forEach((person) => (person.views || [null]).forEach((date, i, all) => views.push({person, date, rewatch: i < all.length - 1})));
    views.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const modal = openPanel(t('media_watched_by'), views.map((view) => personRow(view.person, [
        badges(view.person), view.person.stars && stars(view.person.stars), view.rewatch && h('span.badge', {title: t('media_rewatch')}, icon('rewatch', 26)),
        h('span.value', null, shortDate(view.date)),
    ], () => {
        modal.close();
        open((el) => UserScreen(el, view.person.id));
    })));
}

function userMenu(person, done) {
    if (!user() || user().id === person.id)
        return;
    const act = (path, method) => api('users/' + person.id + path, method).then((updated) => {
        changes++;
        current().changes = changes;
        done(Object.assign({}, person, updated));
        return true;
    }, (error) => notify(errorText(error)));
    const actions = person.is_blocked ? [] : [{name: t(person.is_following ? 'unfollow' : 'follow'), icon: person.is_following ? 'check' : 'plus', run: () => act('/follow/', person.is_following ? 'DELETE' : 'POST')}];
    openMenu(person.username, actions.concat({name: t(person.is_blocked ? 'profile_unblock' : 'profile_block', person.username), run: () =>
        act('/block/', person.is_blocked ? 'DELETE' : 'POST').then((changed) => changed && notify(t(person.is_blocked ? 'profile_unblocked' : 'profile_blocked', person.username)))}));
}

function userCard(person) {
    const card = h('div.person.user.f', {onclick: () => open((el) => UserScreen(el, person.id)), onhold: () => userMenu(person, (updated) => {
        const fresh = userCard(updated);
        card.parentNode.replaceChild(fresh, card);
        focus(fresh);
    })}, avatar(person), h('b', null, person.username), h('small', null, person.is_blocked ? t('profile_blocked', person.username) : person.is_following && t('profile_following')));
    return card;
}

function markdown(text) {
    const inline = (line) => line.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').split('**').map((part, i) => i % 2 ? h('b', null, part) : part);
    return text.replace(/\r/g, '').split('\n').filter((line) => line.trim()).map((line) => {
        const picture = line.match(/^!\[[^\]]*\]\(([^)\s]+)[^)]*\)/);
        if (picture)
            return h('img.note.f', {src: fileUrl(picture[1])});
        const heading = line.match(/^#+\s+(.*)/);
        if (heading)
            return h('div.label.note.f', null, inline(heading[1]));
        return h('div.note.f', null, inline(line.replace(/^\s*[-*]\s+/, '• ')));
    });
}

function groupActivities(activities) {
    const byEpisode = {};
    const stacks = {};
    activities.forEach((activity) => {
        const key = [activity.type, activity.id, activity.episode && activity.episode.id].join('-');
        const views = byEpisode[key] = byEpisode[key] || [];
        if (!views.some((other) => other.user.id === activity.user.id))
            views.push(activity);
    });
    Object.keys(byEpisode).forEach((episode) => {
        const views = byEpisode[episode];
        const media = views[0];
        const key = [media.type, media.id, media.episode && media.episode.season_number, views.map((view) => view.user.id).sort().join(',')].join('/');
        stacks[key] = (stacks[key] || []).concat(views);
    });
    return Object.keys(stacks).map((key) => stacks[key]);
}

function friendCard(activities) {
    const media = activities[0];
    const place = (activity) => activity.episode ? {season: activity.episode.season_number, episode: activity.episode.episode_number} : {};
    const people = activities.filter((activity, i) => activities.findIndex((other) => other.user.id === activity.user.id) === i);
    const episodes = activities.filter((activity, i) => activity.episode && activities.findIndex((other) => other.episode.id === activity.episode.id) === i);
    const card = mediaCard(media, {episode: true});
    card.onclick = () => episodes.length < 2 ? openMedia(media, place(media)) : openMenu(media.title, episodes.map((activity) => ({
        name: t('serie_season_episode', activity.episode.season_number, activity.episode.episode_number) + (activity.episode.name ? ' · ' + activity.episode.name : ''),
        run: () => openMedia(activity, place(activity)),
    })));
    card.appendChild(h('div.friends', null, people.slice(0, 5).map((activity) => h('span.friend', null, avatar(activity.user), badges(activity))),
        people.length > 5 && h('span.b', null, '+' + (people.length - 5)), people.length === 1 && h('span.names', null, h('b', null, media.user.username), media.stars && stars(media.stars))));
    if (episodes.length > 1)
        card.appendChild(h('div.count', null, plural('serie_episodes_count', episodes.length)));
    return card;
}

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

function updateNotice(update) {
    const notice = h('div.row.buttons.notice', null, button(t('update_new', update.version), 'star', () => {
        const modal = openPanel(t('update_title', update.version), [h('div.gray.note.f', null, formatDate(update.published_at)), markdown(update.content),
            h('div.row.buttons', {style: 'margin-top:32px'}, button(t('update_hide'), null, () => {
                store.set('update', update.version);
                modal.close();
                notice.parentNode.removeChild(notice);
                focusFirst(current());
            }), button(t('close'), null, () => modal.close(), true))]);
    }, true));
    return notice;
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
    const HERO_COUNT = 5;
    const withBackdrop = (medias) => (medias || []).filter((media) => media.backdrop_url);
    const unwatched = (medias) => withBackdrop(medias).filter((media) => !media.complete);
    const newest = (key) => (a, b) => (b[key] || '').localeCompare(a[key] || '');

    function hero(medias) {
        slides = medias;
        index = 0;
        const bgs = slides.map(() => h('div.bg'));
        const text = h('div');
        const dots = h('div.dots', null, slides.map(() => h('i')));
        const watch = button(t('media_watch'), 'play', () => openMedia(slides[index], {play: true}), false, '.main');
        slide = (side) => {
            index = (index + side + slides.length) % slides.length;
            const media = slides[index];
            bgs.forEach((bg, i) => {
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
                orNull(api('updates/current/')),
            ]).then((lists) => {
                if (screen.closed)
                    return;
                if (!lists[0] && !lists[2]) {
                    fill(el, topBar(), message(t('error_network'), screen.load));
                    focusFirst(screen);
                    return;
                }
                const featured = withBackdrop(lists[0]).concat(withBackdrop(lists[1])).sort(newest('feature_at'));
                const popular = shuffle(unwatched(lists[2]).concat(unwatched(lists[3])), seed);
                const direct = unwatched(lists[5]).concat(unwatched(lists[6])).sort(newest('last_watched_at'));
                const friends = (lists[9] || []).filter((media) => media.backdrop_url && media.user);
                const update = lists[10] && lists[10].update;
                const typeOf = (list) => list && list[0] ? list[0].type : 'movies';
                fill(el, hero(featured.slice(0, HERO_COUNT)), update && store.get('update') !== update.version && updateNotice(update),
                    friends.length > 0 && h('div.section', null, h('h2', null, t('home_friends_activity')), h('div.row.cards', null, groupActivities(friends).map(friendCard),
                        seeAllCard(t('home_friends_activity'), [typeOf(friends), 'friends-activity']))),
                    section(t('home_continue_watching'), lists[7], {episode: true}, [typeOf(lists[7]), 'continue-watching']),
                    section(t('home_featured'), unwatched(featured.slice(HERO_COUNT)).slice(0, 5), null, ['movies', 'featured']),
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
const stars = (value) => h('span.stars', {title: t('media_rated', value)}, '★★★★★', h('i', {style: 'width:' + Math.round(value * 4) * 5 + '%'}, '★★★★★'));
const starText = (value) => '★'.repeat(Math.floor(value)) + (value % 1 ? '½' : '');
const rating = (media) => media.rating > 0 && h('span.rating', null, (media.rating / 2).toLocaleString(LANG, {minimumFractionDigits: 1, maximumFractionDigits: 1}), stars(media.rating / 2));

const SORTS = {
    title: (a, b) => a.title.localeCompare(b.title),
    year: (a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0),
    grade: (a, b) => b.rating - a.rating,
};

function sortMenu(options, state, done) {
    openMenu(t('filter_sort'), options.map((option) => {
        const selected = state.sort === option[0];
        return {name: option[1], selected, value: selected && (state.reversed ? '↑' : '↓'), run() {
            state.reversed = selected && !state.reversed;
            state.sort = option[0];
            done();
        }};
    }));
}

function genreMenu(genres, done, at) {
    const known = Object.keys(GENRES).map(Number).sort((a, b) => genreName(a).localeCompare(genreName(b)));
    openMenu(t('filter_genre'), [{name: t('filter_all_genres'), selected: !genres.length, run: () => done([])}].concat(known.map((id) => ({
        name: genreName(id), selected: at === undefined ? genres[0] === id : at === id, value: genres.indexOf(id) >= 0 && '✓', run() {
            const chosen = genres.indexOf(id) < 0 ? genres.concat(id) : genres.filter((genre) => genre !== id);
            done(chosen);
            genreMenu(chosen, done, id);
        },
    }))));
}

const genresLabel = (genres) => genres.length ? genres.map(genreName).join(', ') : t('filter_all_genres');

function SearchScreen(el, initialType, list, title, navKey) {
    let type = initialType;
    let special = list || null;
    let page = 0;
    let more = false;
    let loading = false;
    let request = 0;
    let emptyPages = 0;
    let timer;
    let loaded = [];
    let genres = [];
    const order = {sort: '', reversed: false};
    const input = h('input.f', {type: 'text', oninput() {
        special = null;
        clearTimeout(timer);
        timer = setTimeout(reload, 400);
    }});
    const chips = h('div.row.chips');
    const grid = h('div.grid');
    const status = h('div.center');

    const isMedia = () => type === 'movies' || type === 'series';
    const relevant = (media) => media.poster_url && media.backdrop_url && (type === 'movies' || media.vote_count > 10 || !media.release_date || isFuture(media.release_date));

    function drawChips() {
        input.placeholder = t('search_placeholder_' + type);
        const types = special ? ['movies', 'series'] : ['movies', 'series', 'people', 'users'];
        const focused = chips.contains(document.activeElement) && [].indexOf.call(chips.children, document.activeElement);
        const sorts = [['', t('sort_default')], ['title', t('sort_title')], ['year', t('sort_year')], ['grade', t('filter_rating')]];
        fill(chips, types.map((name) => h('div.chip.f' + (name === type ? '.on' : ''), {onclick() {
            if (type === name)
                return;
            type = name;
            drawChips();
            reload();
        }}, t('search_type_' + name))),
        isMedia() && h('div.chip.f.tool' + (genres.length ? '.on' : ''), {onclick: () => genreMenu(genres, (chosen) => {
            genres = chosen;
            arrange();
        })}, icon('filter', 32), genres.length ? genresLabel(genres) : t('filter_genre')),
        isMedia() && h('div.chip.f.tool' + (order.sort ? '.on' : ''), {onclick: () => sortMenu(sorts, order, arrange)}, order.sort ? sorts.find((sort) => sort[0] === order.sort)[1] + (order.reversed ? ' ↑' : ' ↓') : t('filter_sort')));
        chips.last = null;
        if (focused !== false && !modals.length)
            focus(chips.children[focused] || chips.querySelector('.on'));
    }

    function drawGrid(added) {
        if (!isMedia() || !genres.length && !order.sort && !order.reversed && added)
            return add(grid, added.map((item) => item.card));
        const focused = grid.contains(document.activeElement) && document.activeElement;
        const shown = loaded.filter((item) => genres.every((id) => (item.media.genres || []).indexOf(id) >= 0));
        if (order.sort)
            shown.sort((a, b) => SORTS[order.sort](a.media, b.media) * (order.reversed ? -1 : 1));
        else if (order.reversed)
            shown.reverse();
        fill(grid, shown.map((item) => item.card));
        if (focused && grid.contains(focused) && !modals.length)
            focus(focused);
        return grid;
    }

    function complete() {
        if (more && grid.children.length < 8 && emptyPages < 5)
            next();
        else
            fill(status, !grid.firstChild && t({people: 'search_no_people', users: 'search_no_users'}[type] || 'search_no_results'));
    }

    function arrange() {
        emptyPages = 0;
        drawChips();
        drawGrid();
        if (!loading)
            complete();
    }

    function reload() {
        page = 0;
        more = false;
        emptyPages = 0;
        loaded = [];
        fill(grid);
        return next();
    }

    function card(item) {
        if (type === 'people')
            return personCard(item);
        if (type === 'users')
            return userCard(item);
        if (special !== 'friends-activity')
            return mediaCard(item, {episode: !!special});
        return mediaCard(item, {episode: true, label: (media) => [media.user && media.user.username, shortDate(media.watched_at)].filter(Boolean).join(' · '), extra: (media) => [media.stars && stars(media.stars), badges(media)]});
    }

    function next() {
        const id = ++request;
        const search = input.value.trim().toLowerCase();
        loading = true;
        fill(status, spinner());
        const path = special ? type + '/' + special + '/' + query({page: page + 1}) : type + '/' + query({page: page + 1, search: search || (isMedia() ? null : '')});
        return api(path).then((res) => {
            if (id !== request || screen.closed)
                return;
            page++;
            more = !!res.next;
            loading = false;
            const before = grid.children.length;
            const added = res.results.filter((item) => !isMedia() || special || relevant(item)).map((item) => ({media: item, card: card(item)}));
            loaded = loaded.concat(added);
            drawGrid(added);
            emptyPages = grid.children.length > before ? 0 : emptyPages + 1;
            if (special && page === 1)
                focusFirst(screen);
            complete();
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
        h('b', null, person.name), h('small', null, person.character || person.job || (person.department ? t('dept_' + person.department.replace(/ /g, '_')) : '')));
}

function pager(screen, load, card, emptyText, className) {
    let request = 0;
    const grid = h(className || 'div.grid');
    const status = h('div.center');
    const next = (page) => {
        const id = ++request;
        fill(status, spinner());
        load(page).then((res) => {
            if (id !== request || screen.closed)
                return;
            add(grid, res.results.map(card));
            fill(status, res.next ? button('+', null, () => {
                focus(grid.lastChild);
                next(page + 1);
            }, true) : !grid.firstChild && emptyText());
        }, (error) => id === request && fill(status, errorText(error)));
    };
    return {els: [grid, status], start() {
        fill(grid);
        next(1);
    }};
}

function chipRow(items, selected, choose) {
    const row = h('div.row.chips');
    const draw = (key) => {
        const hadFocus = row.contains(document.activeElement);
        fill(row, items.map((item) => h('div.chip.f' + (item.key === key ? '.on' : ''), {onclick() {
            if (item.key === key)
                return;
            draw(item.key);
            choose(item.key);
        }}, item.name)));
        row.last = null;
        if (hadFocus)
            focus(row.querySelector('.on'));
    };
    draw(selected);
    return row;
}

function mediaTabs(screen, tabs, load, emptyText) {
    let tab = tabs[0].key;
    const list = pager(screen, (page) => load(tab, page), (media) => mediaCard(media, {episode: !!media.episode}), () => emptyText(tab));
    list.start();
    return [chipRow(tabs, tab, (key) => {
        tab = key;
        list.start();
    }), list.els];
}

function commentRow(comment, onclick) {
    const media = comment.media;
    return h('div.ep.comment.f', {onclick, onhold: () => userMenu(comment.user, () => current().load())}, media && h('div.thumb', {style: background(image(media.backdrop_url || media.poster_url, 'w500'))}), !media && avatar(comment.user),
        h('div.t', null, h('b', null, media ? media.title : comment.user.username), h('div.small.gray', null, shortDate(comment.updated_at), comment.edited && ' · ' + t('comments_edited')),
            h('div.small.text', null, comment.content)));
}

function CommentsScreen(el, media) {
    const screen = {
        load() {
            const list = pager(screen, (page) => api(media.type + '/' + media.id + '/comments/' + query({ordering: '-updated_at', page})),
                (comment) => commentRow(comment, () => open((next) => UserScreen(next, comment.user.id))), () => t('comments_none'), 'div');
            fill(el, topBar(), h('div.big', {style: 'margin:24px 96px'}, t('comments_title')), h('p.gray', {style: 'margin:0 96px 24px'}, media.title), list.els);
            list.start();
            focusFirst(screen);
        },
    };
    return screen;
}

function CreditsScreen(el, media) {
    const unique = (people) => (people || []).filter((person, i, all) => all.findIndex((other) => other.id === person.id && other.job === person.job) === i);
    const cast = unique(media.cast);
    const crew = unique(media.crew);
    const body = h('div');
    const money = (value) => value && Number(value).toLocaleString(LANG, {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
    const series = media.type === 'series';
    const facts = [
        ['info_original_title', media.original_title],
        ['info_original_language', media.original_language && codeName(media.original_language, 'language')],
        [series ? 'info_start' : 'media_release', formatDate(media.release_date)],
        ['info_end', series && ['Ended', 'Canceled'].indexOf(media.status) >= 0 && formatDate(media.end_date)],
        ['serie_seasons', series && media.number_of_seasons],
        ['info_episodes', series && media.number_of_episodes],
        ['info_countries', (media.production_countries || []).map((code) => codeName(code, 'region')).join(', ')],
        ['info_companies', (media.production_companies || []).join(', ')],
        ['info_budget', money(media.budget)],
        ['info_revenue', money(media.revenue)],
    ].filter((fact) => fact[1]);
    const draw = (tab) => fill(body, tab === 'info'
        ? [h('p.synopsis.f', null, media.summary), facts.map((fact) => h('div.fact.f', null, h('div.label', null, t(fact[0])), h('div', null, fact[1])))]
        : h('div.grid', null, (tab === 'cast' ? cast : crew).map(personCard)));
    const screen = {
        load() {
            if (el.firstChild)
                return;
            fill(el, topBar(), h('div.big', {style: 'margin:24px 96px'}, media.title),
                chipRow([{key: 'info', name: t('credits_info')}, {key: 'cast', name: t('credits_cast') + ' ' + cast.length}, {key: 'crew', name: t('credits_crew') + ' ' + crew.length}], 'info', draw), body);
            draw('info');
            focusFirst(screen);
        },
    };
    return screen;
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

const NO_FILTERS = {type: '', genres: [], year: '', rating: '', user_rating: '', language: '', viewed: '', liked: ''};

function Library(screen, person, name, type) {
    const self = !!user() && user().id === person.id;
    const history = name === 'history';
    let filters = Object.assign({}, NO_FILTERS);
    let facts = {};
    let search = '';
    let timer;
    const order = {sort: '', reversed: false};
    const tools = h('div.row.chips');
    const input = h('input.f', {type: 'text', placeholder: t('filter_search'), oninput() {
        search = input.value.trim();
        clearTimeout(timer);
        timer = setTimeout(() => list.start(), 400);
    }});
    const sorts = () => [['', t(history ? 'sort_watched_date' : 'sort_added_date')], ['title', t('sort_title')], ['year', t('sort_year')], ['grade', t('sort_general_rating')],
        facts.has_user_ratings && ['user_rating', t('filter_your_rating')], facts.has_owner_ratings && !self && ['owner_rating', t('filter_owner_rating', person.username)]].filter(Boolean);
    const params = (page) => ({
        search: search || null, type: type || filters.type || null, genres: filters.genres.join(',') || null, year: filters.year || null, rating: filters.rating || null,
        user_rating: filters.user_rating || null, language: filters.language || null, viewed: filters.viewed || null, liked: filters.liked || null,
        sort: order.sort || null, order: order.sort ? ((order.sort === 'title') === order.reversed ? 'desc' : 'asc') : order.reversed ? 'asc' : null, page,
    });
    const list = pager(screen, (page) => api('users/' + person.id + '/library/' + name + '/' + query(params(page))).then((res) => {
        facts = res;
        drawTools();
        return res;
    }), (media) => mediaCard(media, {
        label: () => type === 'series' && history ? t('library_episodes', (media.watched_episodes || 0) + '/' + (media.number_of_episodes || '?')) : shortDate(history ? (media.views || []).filter(Boolean)[0] : media.listed_at),
        extra: () => {
            const given = self ? media.user_rating : media.owner_rating;
            return [given ? stars(given) : null, self && media.liked && h('span.badge.like', null, icon('heart', 26))];
        },
    }), () => t(history ? 'profile_no_medias' : 'profile_no_watchlist'));

    const set = (key, value) => {
        filters = Object.assign({}, filters, {[key]: value});
        list.start();
    };
    const pick = (key, title, options) => openMenu(title, options.map((option) => ({name: option[1], selected: filters[key] === option[0], run: () => set(key, option[0])})));
    const years = () => {
        const options = [['', t('filter_any_year')]];
        (facts.years || []).forEach((year) => {
            const decade = String(year).slice(0, 3) + '0';
            if (!options.some((option) => option[0] === decade + 's'))
                options.push([decade + 's', t('filter_decade', decade)]);
            options.push([String(year), String(year)]);
        });
        return options;
    };
    const minRating = (value) => t('filter_min_rating', starText(value / 2));

    function filterMenu() {
        const entries = [
            !type && ['type', t('filter_title'), [['', t('filter_all')], ['movies', t('search_type_movies')], ['series', t('search_type_series')]]],
            ['year', t('filter_year'), years()],
            ['rating', t('filter_rating'), [['', t('filter_any_rating')]].concat(['9', '8', '7', '6', '5'].map((value) => [value, minRating(value)]))],
            self && history && facts.has_letterboxd && ['user_rating', t('filter_your_rating'), [['', t('filter_any_your_rating')]].concat(
                ['5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1', '0.5'].map((value) => [value, starText(Number(value))]), [['none', t('filter_not_rated')]])],
            ['language', t('filter_language'), [['', t('filter_any_language')]].concat((facts.languages || []).map((code) => [code, codeName(code, 'language')]).sort((a, b) => a[1].localeCompare(b[1])))],
            history && ['viewed', t('filter_viewed_year'), [['', t('filter_any_viewed_year')]].concat((facts.viewed_years || []).map((year) => [String(year), t('filter_viewed_in', year)]))],
        ].filter(Boolean);
        const labelOf = (entry) => (entry[2].find((option) => option[0] === filters[entry[0]]) || [null, filters[entry[0]]])[1];
        openMenu(t('filter_title'), [{name: t('filter_genre'), value: genresLabel(filters.genres), run: () => genreMenu(filters.genres, (genres) => set('genres', genres))}]
            .concat(entries.map((entry) => ({name: entry[0] === 'type' ? t('search_type_movies') + ' / ' + t('search_type_series') : entry[1], value: labelOf(entry), run: () => pick(entry[0], entry[1], entry[2])})),
                facts.has_letterboxd ? {name: t('filter_liked'), icon: filters.liked ? 'check' : 'heart', run: () => set('liked', filters.liked ? '' : '1')} : [],
                {name: t('filter_reset'), run() {
                    filters = Object.assign({}, NO_FILTERS);
                    list.start();
                }}));
    }

    function drawTools() {
        const focused = tools.contains(document.activeElement) && [].indexOf.call(tools.children, document.activeElement);
        const active = Object.keys(filters).filter((key) => filters[key].length).length;
        fill(tools, h('div.chip.f.tool' + (active ? '.on' : ''), {onclick: filterMenu}, icon('filter', 32), t('filter_title') + (active ? ' ' + active : '')),
            h('div.chip.f.tool' + (order.sort || order.reversed ? '.on' : ''), {onclick: () => sortMenu(sorts(), order, () => list.start())},
                (sorts().find((sort) => sort[0] === order.sort) || sorts()[0])[1] + (order.reversed ? ' ↑' : ' ↓')),
            facts.count !== undefined && h('span.total', null, plural('library_count', facts.count)));
        tools.last = null;
        if (focused !== false && !modals.length)
            focus(tools.children[focused]);
    }

    drawTools();
    list.start();
    return [h('div.search.small-search', null, input), tools, list.els];
}

function UserScreen(el, id) {
    let tab = 'movies';
    const screen = {
        load() {
            const first = !el.firstChild;
            if (first)
                fill(el, topBar(), h('div.center', null, spinner()));
            api('users/' + id + '/').then((person) => !screen.closed && draw(person), (error) => {
                if (screen.closed)
                    return;
                fill(el, topBar(), message(error.status === 404 ? t('error_not_found_user') : errorText(error), error.status !== 404 && screen.load));
                focusFirst(screen);
            });
        },
    };

    function draw(person) {
        const me = user();
        const self = !!me && me.id === person.id;
        const visible = self || person.can_see_history !== false;
        const body = h('div');
        const drawTab = (key) => {
            tab = key;
            if (!visible)
                return fill(body, h('div.center', null, t({watchlist: 'profile_private_watchlist', comments: 'profile_private_comments'}[key] || 'profile_private_history')));
            if (key !== 'comments')
                return fill(body, Library(screen, person, key === 'watchlist' ? 'watchlist' : 'history', key === 'watchlist' ? null : key));
            const list = pager(screen, (page) => api('users/' + person.id + '/comments/' + query({ordering: '-updated_at', page})), (comment) => commentRow(comment, () => openMedia(comment.media)), () => t('comments_none'), 'div');
            fill(body, list.els);
            return list.start();
        };
        const changed = (updated) => draw(Object.assign({}, person, updated));
        const people = (kind, count) => button(plural('profile_' + kind + '_count', count || 0), null, () => open((next) => PeopleListScreen(next, person.username + ' · ' + t('profile_' + kind), 'users/' + person.id + '/' + kind + '/', 'profile_no_' + kind)), true);
        const follow = () => api('users/' + person.id + '/follow/', person.is_following ? 'DELETE' : 'POST').then((updated) => {
            changes++;
            screen.changes = changes;
            changed(updated);
        }, (error) => notify(errorText(error)));
        fill(el, topBar(), h('div.head', {style: 'align-items:center'}, avatar(person), h('div', null,
            h('div.big', null, person.username),
            person.created_at && h('p.gray', null, t('profile_member_since', formatDate(person.created_at))),
            h('div.row.buttons', {style: 'margin-top:20px'},
                me && !self && !person.is_blocked && button(t(person.is_following ? 'unfollow' : 'follow'), person.is_following ? 'check' : 'plus', follow),
                people('following', person.following_count), people('followers', person.followers_count),
                me && !self && button(t(person.is_blocked ? 'profile_unblock' : 'profile_block', person.username), null, () => userMenu(person, changed), true),
                self && button(t('nav_logout'), null, logout, true)))),
        h('div', {style: 'height:32px'}), chipRow(['movies', 'series', 'watchlist', 'comments'].map((key) => ({key, name: t('profile_tab_' + key)})), tab, drawTab), body);
        drawTab(tab);
        focusFirst(screen);
    }
    return screen;
}

function PeopleListScreen(el, title, path, emptyKey) {
    const screen = {
        load() {
            const list = pager(screen, (page) => api(path + query({page})), userCard, () => t(emptyKey));
            fill(el, topBar(), h('div.big', {style: 'margin:24px 96px'}, title), list.els);
            list.start();
            focusFirst(screen);
        },
    };
    return screen;
}

function LoginScreen(el) {
    let running = false;
    const qr = h('div.qr');
    const address = h('p.gray');
    const tvCode = h('div.big');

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
            fill(tvCode, login.code);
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
                h('p', null, t('login_step_scan')), h('p', null, t('login_step_signin')), h('p', null, t('login_step_confirm')), tvCode, address)));
            fill(qr, spinner());
            focus(el.querySelector('.account .f'));
            begin();
        },
        hide: () => { running = false; },
    };
}

function joinPreview(torrentId, place) {
    const viewer = [1, 2, 3, 4].map(() => Math.floor(Math.random() * 4294967296).toString(36)).join('-');
    const path = 'torrents/' + torrentId + '/preview/';
    let joined = false;
    let stopped = false;
    let pending = Promise.resolve();
    let timer;
    const beat = () => {
        joined = true;
        pending = orNull(api(path, 'POST', Object.assign({viewer}, place))).then((res) => {
            stopped = stopped || !!res && !res.is_preview && res.status !== 'not-downloaded';
            if (!stopped)
                timer = setTimeout(beat, 30000);
        });
    };
    timer = setTimeout(beat, 1000);
    return () => {
        stopped = true;
        clearTimeout(timer);
        if (joined)
            pending.then(() => orNull(api(path, 'DELETE', {viewer})));
    };
}

const selectedTorrent = (torrents) => (torrents || []).filter((torrent) => torrent.is_selected)[0] || (torrents || [])[0] || null;

function MediaScreen(el, type, id, options) {
    const base = type + '/' + id + '/';
    const series = type === 'series';
    const seasons = {};
    const failed = {};
    let media = null;
    let watched = options.season ? {season: options.season, episode: options.episode, progress: 0} : null;
    let chosen = false;
    let autoPlay = !!options.play;
    let torrents = null;
    let torrentsError = null;
    let request = null;
    let resumeMissing = false;
    let fromStart = false;
    let previewed = null;
    let leavePreview = () => {};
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
    const best = () => selectedTorrent(torrents);
    const resumeAt = () => series ? watched.progress : media.complete ? 0 : media.progress || 0;

    function preview(torrent) {
        const key = torrent ? torrent.id + '/' + episodeKey() : null;
        if (key === previewed)
            return;
        leavePreview();
        previewed = key;
        leavePreview = torrent ? joinPreview(torrent.id, place(watched)) : () => {};
    }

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

    function play(chosenTorrent) {
        const torrent = chosenTorrent || best();
        if (starting || !torrents)
            return;
        if (!torrent) {
            notify(t('error_torrent_not_found'));
            return;
        }
        const job = starting = ++startCount;
        const body = place(watched);
        startError = null;
        resumeMissing = false;
        fromStart = false;
        if (user())
            preview(best() && best().id === torrent.id ? torrent : null);
        drawStage();

        const poll = (left) => api('torrents/' + torrent.id + '/' + query(body)).catch((error) => {
            if (error.status || !left || job !== starting)
                throw error;
            return delay(2000).then(() => poll(left - 1));
        });
        const wait = (stream) => {
            if (job !== starting || screen.closed)
                return undefined;
            const url = API + stream.stream;
            if (stream.ready) {
                starting = 0;
                return startPlayer(url);
            }
            if (stream.status === 'error' || stream.status === 'not-downloaded')
                throw {stream: true, text: stream.error, down: stream.error_code === 'transcode_unreachable'};
            return delay(2000).then(() => job === starting ? poll(4) : null).then((status) => status && wait(status));
        };
        api('torrents/' + torrent.id + '/', 'POST', body).then((stream) => {
            if (job === starting && !stream.ready && stream.status !== 'error' && resumeAt() > 0) {
                resumeMissing = true;
                drawStage();
            }
            return wait(stream);
        }).catch((error) => {
            if (job !== starting || screen.closed)
                return;
            starting = 0;
            resumeMissing = false;
            const offline = !error.stream && !error.status;
            const text = (error.stream ? error.text : errorText(error)) || t('media_start_error_unknown');
            startError = error.down ? t('media_transcode_down') : error.status === 429 ? t('media_download_limit')
                : t('media_start_error', text) + ' ' + t(offline ? 'media_retry_launch' : error.status === 503 ? 'retry' : 'media_retry_other');
            if (!error.down && !offline && error.status !== 503 && error.status !== 429)
                failed[episodeKey()] = (failed[episodeKey()] || []).concat(torrent.id);
            loadEpisode();
        });
    }

    function startPlayer(url) {
        const episode = details();
        const me = user();
        const target = watched;
        modals.slice().forEach((modal) => modal.close());
        player = Player({
            url,
            startAt: resumeAt(),
            fromStart,
            series,
            runtime: (series ? episode && episode.runtime : media.runtime) || 0,
            title: media.title,
            subtitle: series ? t('serie_season_episode', target.season, target.episode) + (episode && episode.name ? ' · ' + episode.name : '') : null,
            language: me ? me.preferred_language === 'vf' ? 'fr' : media.original_language : null,
            hasNext: !!following(),
            onProgress: me ? (progress, pourcent, minutes, length) => orNull(api(base + 'progress/', 'PATCH',
                Object.assign({progress, pourcent, watched_minutes: minutes, duration: length}, place(target)))) : null,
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
        delay(500).then(() => {
            if (!screen.closed)
                screen.load();
        });
    }

    function preload() {
        const next = following();
        if (!next || preloaded === next.season + '-' + next.episode)
            return;
        preloaded = next.season + '-' + next.episode;
        results(base + 'torrents/' + query(place(next))).then((found) => {
            const torrent = selectedTorrent(found);
            if (torrent)
                orNull(api('torrents/' + torrent.id + '/', 'POST', place(next)));
        });
    }

    function select(target, start) {
        stopPlayer();
        watched = target;
        chosen = true;
        starting = 0;
        startError = null;
        resumeMissing = false;
        preview(null);
        autoPlay = !!start;
        el.scrollTop = 0;
        loadEpisode();
        focusFirst(screen);
    }

    function drawStage() {
        const episode = details();
        const statuses = {'Rumored': 'rumored', 'Planned': 'planned', 'In Production': 'in_production', 'Post Production': 'post_production', 'Canceled': 'canceled', 'Returning Series': 'returning', 'Ended': 'ended', 'Pilot': 'pilot'};
        const hours = media.runtime > 0 && !series ? Math.floor(media.runtime / 60) + 'h' + ('0' + media.runtime % 60).slice(-2) : null;
        const picture = chosen && episode && episode.poster_url || media.backdrop_url;
        const waitingResume = starting > 0 && resumeMissing && !fromStart;
        const sourcesDown = torrents && !best() && torrentsError;
        const unavailable = torrents && !best() && !torrentsError;
        const suffix = series ? 'series' : 'movie';
        const summary = episode && episode.overview || media.summary;
        const hadFocus = stage.contains(document.activeElement);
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
            waitingResume ? h('p', null, h('b', null, t('resume_at', formatTime(resumeAt()))), h('br'), t('resume_waiting_' + suffix)) : startError ? h('div.banner', null, startError) : summary && h('p.clamp2', null, summary),
            starting > 0 && !waitingResume && h('div.status', null, spinner(), h('span', null, t('media_downloading_' + suffix))),
            sourcesDown && !starting && h('div.status', null, t(sourcesDown.status >= 500 && sourcesDown.data && String(sourcesDown.data.detail).indexOf('C411') === 0 ? 'media_c411_down' : 'media_sources_down')),
            unavailable && !starting && h('div.status', null, t((request && request.requested ? 'torrent_requested_' : 'torrent_unavailable_') + suffix)),
            h('div.row.buttons', null,
                named('play', button(t(resumeAt() > 0 ? 'media_resume' : 'media_watch'), 'play', () => play(), false, '.main' + (best() && !starting ? '' : '.dim'))),
                waitingResume && named('start', button(t('resume_start'), null, () => {
                    fromStart = true;
                    drawStage();
                }, true)),
                starting > 0 && named('cancel', button(t('cancel'), null, () => {
                    starting = 0;
                    drawStage();
                }, true)),
                sourcesDown && named('retry', button(t('retry'), null, loadEpisode, true)),
                torrents && torrents.length > 0 && !starting && named('sources', button(startError ? t('source_button') : '', 'list', sourcesDialog, true, startError ? '' : '.only')),
                unavailable && request && named('request', button(t(request.requested ? 'torrent_cancel_request' : series ? 'torrent_request_series' : 'torrent_request'), null, toggleRequest, true)),
                user() && named('watchlist', button(t('media_watchlist'), media.in_watchlist ? 'check' : 'plus', toggleWatchlist, true)),
                user() && named('more', button('', 'more', () => mediaMenu(media, episode ? {season: watched.season, episode: watched.episode, state: episode, title: episode.name} : {}), true, '.only'))));
        const top = stage.querySelector('.top');
        if (topFocused && top) {
            stage.replaceChild(text, stage.querySelector('.stagetext'));
            return;
        }
        fill(stage, h('div.bg.on', {style: background(image(picture, 'w1280'))}), h('div.shade'), topBar(), text);
        if (hadFocus && screen === current() && !player)
            focus([].find.call(stage.querySelectorAll('.stagetext .f'), (item) => item.name2 === focusedName) || stage.querySelector('.main'));
    }

    function sourcesDialog() {
        const canSetDefault = can('torrents.can_set_default_torrent');
        const setDefault = (torrent) => {
            modal.close();
            api(base + 'torrents/default/' + query(place(watched)), torrent.is_default ? 'DELETE' : 'PUT', torrent.is_default ? null : {torrent_id: torrent.id}).then(loadEpisode, (error) => notify(errorText(error)));
        };
        const sorted = torrents.slice().sort((a, b) => (b.seeders || 0) - (a.seeders || 0));
        const hasDefault = torrents.some((torrent) => torrent.is_default);
        const modal = openPanel(t('source_title'), sorted.map((torrent) => h('div.source' + (torrent === best() ? '.on' : ''), null,
            h('div.item.f' + (torrent === best() ? '.selected' : ''), {onclick() {
                modal.close();
                play(torrent);
            }}, h('span.fill', null, h('div.name', null, torrent.title), h('div.small', null, [
                torrent.quality, torrent.size > 0 && t('source_size', Math.round(torrent.size)), torrent.language, t('source_seeds', torrent.seeders || 0), torrent.status,
                torrent.is_default ? t('source_default') : !hasDefault && torrent === best() && t('source_auto'),
            ].filter(Boolean).join(' · ')))),
            canSetDefault && h('div.item.f.pin' + (torrent.is_default ? '.on' : ''), {title: t(torrent.is_default ? 'source_remove_default' : 'source_set_default'), onclick: () => setDefault(torrent)}, icon('star', 36)))));
    }

    function drawInfo() {
        const names = (job) => {
            const seen = {};
            return (media.crew || []).filter((person) => person.job === job && !seen[person.id] && (seen[person.id] = true)).map((person) => person.name).join(', ');
        };
        const viewers = (series ? details() && details().watched_by : media.watched_by) || [];
        const focused = info.contains(document.activeElement) && [].indexOf.call(info.querySelectorAll('.f'), document.activeElement);
        const facts = [['media_release', formatDate(media.release_date)], ['media_directors', names('Director')], ['media_creators', names('Creator')],
            ['media_watched_by', viewers.map((viewer) => viewer.username).join(', ')]].filter((fact) => fact[1]);
        const seen = {};
        const cast = (media.cast || []).filter((person) => !seen[person.id] && (seen[person.id] = true)).slice(0, 15);
        fill(info,
            h('div.info.f', null, h('div', null, h('div.label', null, t('media_synopsis')), media.summary), h('div', null, facts.map((fact) => h('div', {style: 'margin-bottom:20px'}, h('div.label', null, t(fact[0])), fact[1])))),
            h('div.row.buttons.actions', null, button(t('media_more_info'), 'list', () => open((el) => CreditsScreen(el, media)), true),
                viewers.length > 0 && button(t('media_watched_by') + ' ' + viewers.length, 'eye', () => watchedByDialog(viewers), true),
                button(t('comments_title'), 'comment', () => open((el) => CommentsScreen(el, media)), true)),
            cast.length > 0 && h('div.section', null, h('h2', null, t('media_stars')), h('div.row.cards', null, cast.map(personCard))));
        if (focused !== false)
            focus(info.querySelectorAll('.f')[focused] || info.querySelector('.f'));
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

    const requestPlace = () => series ? {season_number: watched.season} : {};

    function toggleRequest() {
        api(base + 'torrents/request/' + query(requestPlace()), request.requested ? 'DELETE' : 'POST').then((state) => {
            request = state && state.requested !== undefined ? state : {requested: false};
            drawStage();
        }, (error) => notify(errorText(error)));
    }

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
            drawInfo();
            drawList();
            const excluded = failed[episodeKey()];
            return api(base + 'torrents/' + query(Object.assign({exclude: excluded && excluded.join(',')}, place(watched)))).then((page) => {
                torrentsError = null;
                return page.results;
            }, (error) => {
                torrentsError = error.status === 404 ? null : error;
                return [];
            });
        }).then((found) => {
            if (old())
                return;
            torrents = found;
            if (user() && screen === current())
                preview(best());
            const start = autoPlay;
            autoPlay = false;
            drawStage();
            if (start && screen === current())
                play();
            if (!best() && !torrentsError && user())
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
        show() {
            if (media && torrents && user())
                preview(best());
        },
        hide() {
            starting = 0;
            resumeMissing = false;
            if (media)
                preview(null);
            stopPlayer();
        },
        sleep() {
            if (player)
                player.sleep();
            else if (media)
                preview(null);
        },
        wake() {
            if (player)
                player.wake();
            else
                screen.show();
        },
        scope: () => player && player.el,
    };
    return screen;
}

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
    let finished = false;
    let tracked = null;
    const secondsPlayed = {};
    const minutesPlayed = {};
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
    let resumeTarget = null;
    let waiting = false;
    let fromStart = !!options.fromStart;

    const holder = h('div');
    const subs = h('div.subs');
    const seekText = h('div.seek');
    const playButton = h('div.pplay.f', {onclick: toggle}, icon('pause', 68));
    const loadedBar = h('i');
    const playedBar = h('i');
    const marker = h('u');
    const bar = h('div.bar.f', {onclick(event) {
        if (!event.detail)
            return toggle();
        const box = bar.getBoundingClientRect();
        return seekTo((event.clientX - box.left) / box.width * total());
    }}, h('div', null, loadedBar, playedBar, marker));
    bar.onarrow = (key) => {
        if (key !== KEY.LEFT && key !== KEY.RIGHT)
            return false;
        seekBy(key === KEY.LEFT ? -60 : 60);
        return true;
    };
    const time = h('div.time');
    const goButton = button('', 'next', () => resumeReady() && goToResume(), true);
    const startButton = button(t('resume_start'), null, () => {
        fromStart = true;
        stopWaiting();
    }, false);
    const resumeText = h('div.big');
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
            h('div.pbottom', null, bar, h('div.row.pactions', null, time, goButton, audioButton, subtitleButton, nextButton))),
        h('div.resume', null, resumeText, h('p', null, t(options.series ? 'resume_waiting_series' : 'resume_waiting_movie')), startButton), seekText);

    const total = () => Math.max(duration, available);
    const playbackThreshold = () => Math.min(300, duration * 0.2);
    const visible = () => el.classList.contains('show');
    const resumeReady = () => resumeTarget !== null && (ended ? available > resumeTarget : available >= resumeTarget + 5);

    function stopWaiting() {
        if (!waiting)
            return;
        waiting = false;
        el.classList.remove('waiting');
        if (video)
            video.play();
        focus(playButton);
        showControls();
    }

    function goToResume() {
        const target = resumeTarget;
        resumeTarget = null;
        if (video)
            video.currentTime = target;
        stopWaiting();
        focus(playButton);
    }

    function checkResume() {
        if (resumeTarget === null)
            return;
        if (ended && available > 0 && !resumeReady()) {
            resumeTarget = null;
            stopWaiting();
        } else if (waiting && resumeReady())
            goToResume();
    }

    function waitForResume(target) {
        resumeTarget = target;
        if (fromStart)
            return;
        waiting = true;
        fill(resumeText, t('resume_at', formatTime(target)));
        el.classList.add('waiting');
        video.pause();
        if (!modals.length)
            focus(startButton);
    }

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
            const playing = !waiting && video.play();
            if (playing)
                playing.catch(drawPlay);
        });
        hls.on(window.Hls.Events.LEVEL_LOADED, (_, data) => {
            available = data.details.totalduration;
            if (!ready) {
                ready = true;
                if (startAt > 0 && !fromStart && startAt < available)
                    video.currentTime = startAt;
                else if (startAt > 0 && data.details.live)
                    waitForResume(startAt);
            }
            if (!data.details.live) {
                ended = true;
                duration = available;
            }
            checkResume();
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

    function drawPlay() {
        fill(playButton, icon(video && !video.paused ? 'pause' : 'play', 68));
        showControls();
    }

    function toggle() {
        if (!video || waiting)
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

    function seekTo(seconds) {
        if (!video || !available || waiting)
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

    function report() {
        const step = tracked === null ? 0 : position - tracked;
        if (step > 0 && step <= 3) {
            for (let second = Math.floor(tracked); second < Math.floor(position); second++) {
                if (secondsPlayed[second])
                    continue;
                secondsPlayed[second] = true;
                const minute = Math.floor(second / 60);
                minutesPlayed[minute] = (minutesPlayed[minute] || 0) + 1;
            }
        }
        tracked = position;

        const seconds = Math.floor(position);
        if (!options.onProgress || finished || !ready || !(duration > 0) || seconds <= playbackThreshold() || Math.abs(seconds - lastSent) < 15)
            return;
        const minutes = Object.keys(minutesPlayed).filter((minute) => minutesPlayed[minute] >= 30).map(Number);
        if (!minutes.length)
            return;
        lastSent = seconds;
        options.onProgress(seconds, Math.min(100, Math.ceil(position / duration * 100)), minutes, Math.round(duration)).then((saved) => {
            finished = finished || !!(saved && saved.finished);
        });
    }

    function tick() {
        if (!video)
            return;
        if (ready && !video.seeking && video.readyState > 1)
            position = video.currentTime;
        const shown = seekTarget === null ? position : seekTarget;
        const all = total() || 1;
        loadedBar.style.width = Math.min(100, available / all * 100) + '%';
        playedBar.style.width = Math.min(100, shown / all * 100) + '%';
        fill(time, formatTime(shown) + ' / ' + formatTime(total()));
        marker.style.display = resumeTarget === null ? 'none' : '';
        marker.style.left = Math.min(100, (resumeTarget || 0) / all * 100) + '%';
        goButton.style.display = resumeTarget === null || waiting ? 'none' : '';
        goButton.classList.toggle('dim', !resumeReady());
        if (resumeTarget !== null && goButton.lastChild.textContent !== t('player_go_to', formatTime(resumeTarget)))
            fill(goButton, icon('next'), h('span', null, t('player_go_to', formatTime(resumeTarget))));
        const cue = cues.filter((item) => item.start <= position && item.end > position).map((item) => item.text).join('\n');
        if (subs.textContent !== cue)
            subs.textContent = cue;
        if (subtitleIndex >= 0 && !(ended && cues.length) && Date.now() - cuesAt > 15000)
            loadCues();
        if (video.readyState > 1 && !video.paused)
            report();
        const showNext = options.hasNext && duration > 0 && position + playbackThreshold() > duration;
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
            if (waiting && key !== KEY.STOP)
                return false;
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
        sleep: release,
        wake() {
            if (!error && !destroyed && !video) {
                const target = waiting ? resumeTarget : position;
                waiting = false;
                resumeTarget = null;
                el.classList.remove('waiting');
                init(target);
            }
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
    if (active && active.onarrow && active.onarrow(key))
        return;
    move(key);
});

document.addEventListener('keyup', (event) => {
    if (event.keyCode !== KEY.OK)
        return;
    clearTimeout(holdTimer);
    const target = pressed;
    pressed = null;
    if (target && target !== document && target === document.activeElement && target !== document.body)
        target.click();
});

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

document.addEventListener('visibilitychange', () => {
    const screen = current();
    if (document.hidden && screen.sleep)
        screen.sleep();
    if (!document.hidden && screen.wake)
        screen.wake();
});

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
refreshUser();
}());
