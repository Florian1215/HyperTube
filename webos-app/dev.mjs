// Serves dist/ on a computer. The API is proxied: unlike an app installed on a TV, a browser enforces CORS
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname, extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), 'dist');
const target = (process.env.SERVER_URL ?? 'https://hypertube.bajeanno.com').replace(/\/$/, '');
const port = Number(process.env.PORT ?? 4300);
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.json': 'application/json'};

createServer(async (req, res) => {
    try {
        const path = new URL(req.url, 'http://localhost').pathname;
        if (path.startsWith('/api/')) {
            const chunks = [];
            for await (const chunk of req)
                chunks.push(chunk);
            const headers = {};
            for (const name of ['authorization', 'accept-language', 'content-type', 'range'])
                if (req.headers[name])
                    headers[name] = req.headers[name];
            const answer = await fetch(target + req.url, {method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined});
            res.writeHead(answer.status, {'content-type': answer.headers.get('content-type') ?? 'application/octet-stream'});
            res.end(Buffer.from(await answer.arrayBuffer()));
            return;
        }
        const file = join(dist, normalize(path === '/' ? '/index.html' : path));
        let content = await readFile(file);
        if (path === '/config.js')
            content = content.toString().replace(JSON.stringify(target), '""');
        res.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store'});
        res.end(content);
    } catch (error) {
        res.writeHead(error.code === 'ENOENT' ? 404 : 502).end(String(error.message));
    }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
