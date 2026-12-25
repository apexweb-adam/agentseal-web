/** Static server for the built site, on 127.0.0.1 only. It sends the same CORS header GitHub Pages does. */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.tgz': 'application/gzip' };

export const serve = (root: string, port = 0, prefix = '/'): Promise<{ url: string; close: () => void }> =>
  new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      const file = join(root, normalize(path.slice(prefix.length - 1)), path.endsWith('/') ? 'index.html' : '');
      const found = path.startsWith(prefix) && (file === root || file.startsWith(root + sep)) && (await stat(file).then((s) => s.isFile(), () => false));
      res.writeHead(found ? 200 : 404, { 'access-control-allow-origin': '*', 'content-type': TYPES[extname(file)] ?? 'text/plain; charset=utf-8' });
      if (found) createReadStream(file).pipe(res);
      else res.end('Not found');
    });
    server.listen(port, '127.0.0.1', () => {
      const { port: bound } = server.address() as { port: number };
      resolve({ url: `http://127.0.0.1:${bound}${prefix}`, close: () => server.close() });
    });
  });

if (import.meta.main) console.log((await serve(join(import.meta.dirname, '../dist'), Number(process.env.PORT ?? 4173))).url);
