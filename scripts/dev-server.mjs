import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import checkout from '../api/checkout.mjs';
import superProducts from '../api/super-admin/products.mjs';
import superProduct from '../api/super-admin/product.mjs';
import superCategories from '../api/super-admin/categories.mjs';
import superAudit from '../api/super-admin/audit.mjs';
import superUpload from '../api/super-admin/upload.mjs';
import superAccounts from '../api/super-admin/accounts.mjs';
import superEmailJobs from '../api/super-admin/email-jobs.mjs';
import sendEmail from '../api/send-email.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 5175);
const publicFolders = new Set(['admin', 'delivery', 'super-admin', 'franchise', 'js', 'css', 'images', 'assets']);
const apiRoutes = {
  '/api/checkout': checkout,
  '/api/super-admin/products': superProducts,
  '/api/super-admin/product': superProduct,
  '/api/super-admin/categories': superCategories,
  '/api/super-admin/audit': superAudit,
  '/api/super-admin/upload': superUpload,
  '/api/super-admin/accounts': superAccounts,
  '/api/super-admin/email-jobs': superEmailJobs
};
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
    if (url.pathname === '/api/send-email') {
      let statusCode = 200;
      const response = {
        status(code) { statusCode = code; return this; },
        json(data) { res.writeHead(statusCode, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); }
      };
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16000) { res.writeHead(413).end('Request too large'); return; }
        chunks.push(chunk);
      }
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); }
      catch { res.writeHead(400).end('Invalid JSON'); return; }
      await sendEmail({ method: req.method, headers: req.headers, body }, response);
      return;
    }
    if (apiRoutes[url.pathname]) {
      const chunks = [];
      let size = 0;
      const maxBody = url.pathname === '/api/super-admin/upload' ? 3 * 1024 * 1024 : 65536;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBody) {
          res.writeHead(413, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Request is too large.' }));
          return;
        }
        chunks.push(chunk);
      }
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body: Buffer.concat(chunks) })
      });
      const response = await apiRoutes[url.pathname].fetch(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }

    const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
    if (parts.length === 0) parts.push('index.html');
    else if (url.pathname.endsWith('/') || (parts.length === 1 && publicFolders.has(parts[0]))) parts.push('index.html');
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
