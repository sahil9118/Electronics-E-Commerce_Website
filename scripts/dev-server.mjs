import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import checkout from '../api/checkout.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 5175);
const publicFolders = new Set(['admin', 'delivery', 'js', 'css', 'images', 'assets']);
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2'
};

try {
  const credentials = await readFile(path.join(root, 'serviceAccountKey.json'), 'utf8');
  if (JSON.parse(credentials).project_id !== 'electronics-ecommerce-c05da') {
    throw new Error('Local Firebase credential belongs to a different project.');
  }
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = credentials;
} catch (error) {
  console.error(`Local checkout setup failed: ${error.message}`);
  process.exit(1);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname === '/api/checkout') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) {
          res.writeHead(413, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Checkout request is too large.' }));
          return;
        }
        chunks.push(chunk);
      }
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body: Buffer.concat(chunks) })
      });
      const response = await checkout.fetch(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }

    const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
    if (parts.length === 0) parts.push('index.html');
    if (parts.some((part) => part === '.' || part === '..' || part.startsWith('.')) ||
        (parts.length > 1 && !publicFolders.has(parts[0])) ||
        !contentTypes[path.extname(parts.at(-1))]) {
      res.writeHead(404).end('Not found');
      return;
    }
    const filePath = path.join(root, ...parts);
    if (!(await stat(filePath)).isFile()) throw new Error('Not a file');
    res.writeHead(200, {
      'Content-Type': contentTypes[path.extname(filePath)],
      'Cache-Control': 'no-store'
    });
    res.end(await readFile(filePath));
  } catch (error) {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`ElectroMart local site: http://127.0.0.1:${port}/index.html`);
});
