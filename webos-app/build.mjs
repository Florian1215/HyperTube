// Assembles dist/: the sources, the libraries, and the fonts and texts shared with the Android app (tv-app)
import {cpSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'acorn';

const root = dirname(fileURLToPath(import.meta.url));
const res = join(root, '../tv-app/app/src/main/res');
const dist = join(root, 'dist');
const server = (process.env.SERVER_URL ?? 'https://hypertube.bajeanno.com').replace(/\/$/, '');

rmSync(dist, {recursive: true, force: true});
rmSync(join(root, 'build'), {recursive: true, force: true});
mkdirSync(join(dist, 'fonts'), {recursive: true});
cpSync(join(root, 'src'), dist, {recursive: true});
cpSync(join(root, 'node_modules/hls.js/dist/hls.min.js'), join(dist, 'hls.min.js'));
cpSync(join(root, 'node_modules/qrcode-generator/dist/qrcode.js'), join(dist, 'qrcode.js'));
for (const font of ['light', 'regular', 'bold', 'wide_bold', 'condensed', 'hairline'])
    cpSync(join(res, `font/calhern_${font}.ttf`), join(dist, `fonts/${font}.ttf`));

const unescape = (text) => text.replace(/\\(['"@?])/g, '$1').replace(/\\n/g, '\n')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const strings = {};
for (const [lang, dir] of [['en', 'values'], ['fr', 'values-fr'], ['de', 'values-de']]) {
    const xml = readFileSync(join(res, dir, 'strings.xml'), 'utf8');
    strings[lang] = Object.fromEntries([...xml.matchAll(/<string name="(\w+)"[^>]*>([\s\S]*?)<\/string>/g)].map((m) => [m[1], unescape(m[2])]));
    for (const [, name, items] of xml.matchAll(/<plurals name="(\w+)">([\s\S]*?)<\/plurals>/g))
        for (const [, quantity, text] of items.matchAll(/<item quantity="(\w+)">([\s\S]*?)<\/item>/g))
            strings[lang][`${name}_${quantity}`] = unescape(text);
}
writeFileSync(join(dist, 'config.js'), `window.CONFIG = ${JSON.stringify({server})};\nwindow.STRINGS = ${JSON.stringify(strings)};\n`);

// webOS 4 is Chrome 53: the build fails on a syntax it does not know
parse(readFileSync(join(dist, 'app.js'), 'utf8'), {ecmaVersion: 2016});
console.log(`dist/ ready, server: ${server}`);
