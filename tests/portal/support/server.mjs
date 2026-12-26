// A stand-in for a game portal: unpacks release/zintori-portal-<version>.zip
// into a temporary directory and serves it from /play/zintori/, a directory of
// its own rather than the site's root. `/` is the portal's page, taller than
// any window, with the game in an 800x600 iframe. Opened on `localhost` while
// the iframe is on 127.0.0.1, the two are different origins, as on a portal.
// Started by playwright.portal.config.ts.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';

const PORT = Number(process.env.PORTAL_PORT);
const HOST = '127.0.0.1';
const GAME_PATH = '/play/zintori/';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const PORTAL_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Portal</title>
    <link rel="icon" href="data:," />
    <style>body { margin: 0; height: 4000px; } iframe { display: block; border: 0; }</style>
  </head>
  <body>
    <iframe id="game" src="http://${HOST}:${PORT}${GAME_PATH}index.html" width="800" height="600"></iframe>
    <p>Portal page</p>
  </body>
</html>`;

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const zip = join(process.cwd(), 'release', `zintori-portal-${version}.zip`);
const gameDir = mkdtempSync(join(tmpdir(), 'zintori-portal-'));
process.on('exit', () => rmSync(gameDir, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

const unzip = spawnSync('unzip', ['-q', zip, '-d', gameDir], { encoding: 'utf8' });
if (unzip.status !== 0) {
  console.error(unzip.stderr || String(unzip.error));
  console.error('Run npm run build:portal and npm run zip:portal first.');
  process.exit(1);
}

/** The file of the unpacked zip a request path names, or null for none. */
function gameFile(pathname) {
  if (!pathname.startsWith(GAME_PATH)) return null;
  const path = normalize(join(gameDir, decodeURIComponent(pathname.slice(GAME_PATH.length))));
  if (!path.startsWith(gameDir + sep)) return null;
  try {
    return { body: readFileSync(path), type: TYPES[extname(path)] ?? 'application/octet-stream' };
  } catch {
    return null;
  }
}

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', `http://${HOST}`);
  const file = pathname === '/' ? { body: PORTAL_PAGE, type: TYPES['.html'] } : gameFile(pathname);
  response.writeHead(file ? 200 : 404, { 'content-type': file?.type ?? 'text/plain' });
  response.end(file?.body ?? 'not found');
}).listen(PORT, HOST);
