// Opcjonalny serwer (Render / VPS): udostępnia aplikację i synchronizuje dane.
// Uruchomienie: node server.js   (bez dodatkowych paczek)
// UWAGA: brak logowania, każdy kto zna adres widzi i może zmieniać dane.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const PUBLIC = /^\/(index\.html|sw\.js|manifest\.webmanifest|(css|js|icons|fonts)\/[\w.-]+)$/;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2',
};
const FIELDS = ['name', 'category', 'maker', 'serial', 'qty', 'price', 'bought', 'warranty', 'state', 'place', 'notes', 'deleted', 'updatedAt'];

const items = new Map();
if (fs.existsSync(DATA_FILE)) {
  for (const item of JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))) items.set(item.id, item);
}

function mergeItems(incoming) {
  for (const raw of incoming) {
    if (typeof raw?.id !== 'string' || !Number.isFinite(raw.updatedAt)) continue;
    const current = items.get(raw.id);
    if (current && current.updatedAt >= raw.updatedAt) continue;
    const item = { id: raw.id.slice(0, 64) };
    for (const key of FIELDS) {
      const v = raw[key];
      if (typeof v === 'string') item[key] = v.slice(0, 500);
      else if (typeof v === 'number' || typeof v === 'boolean') item[key] = v;
    }
    items.set(item.id, item);
  }
  fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify([...items.values()]));
  fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
}

http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');

  if (pathname === '/api/sync' && req.method === 'POST') {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2_000_000) req.destroy();
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!Array.isArray(body.items)) throw new Error('items');
        mergeItems(body.items);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ items: [...items.values()] }));
      } catch {
        res.writeHead(400).end();
      }
    });
    return;
  }

  const file = pathname === '/' ? '/index.html' : pathname;
  if (req.method !== 'GET' || !PUBLIC.test(file)) return res.writeHead(404).end();
  fs.readFile(path.join(__dirname, file), (error, content) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain', 'Cache-Control': 'no-cache' });
    res.end(content);
  });
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
