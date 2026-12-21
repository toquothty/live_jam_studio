import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const JAM_PATH = path.join(__dirname, 'jam.json');
const PORT = Number(process.env.PORT || 3333);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const clients = new Set();
let lastValidJamRaw = '';
let patchSeq = 1;

function loadJam() {
  const raw = fs.readFileSync(JAM_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  return { raw, parsed };
}

try {
  lastValidJamRaw = loadJam().raw;
} catch (err) {
  console.error('Initial jam.json load error:', err.message);
}

function broadcastJam(parsed) {
  const payload = JSON.stringify({
    seq: ++patchSeq,
    timestamp: Date.now(),
    jam: parsed,
  });
  for (const res of clients) {
    res.write(`event: jam\ndata: ${payload}\n\n`);
  }
}

let debounceTimer = null;
fs.watch(JAM_PATH, { persistent: true }, () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    try {
      const { raw, parsed } = loadJam();
      if (raw === lastValidJamRaw) return;
      lastValidJamRaw = raw;
      console.log(`[patch #${patchSeq + 1}] ${parsed.patchNote || parsed.title || 'jam.json updated'}`);
      broadcastJam(parsed);
    } catch (err) {
      // Ignore partial writes while editing
      console.warn('[watch] waiting for valid JSON:', err.message);
    }
  }, 40);
});

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    clients.add(res);
    try {
      const { parsed } = loadJam();
      res.write(`event: jam\ndata: ${JSON.stringify({ seq: patchSeq, timestamp: Date.now(), jam: parsed })}\n\n`);
    } catch {}
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);
    req.on('close', () => {
      clearInterval(keepAlive);
      clients.delete(res);
    });
    return;
  }

  if (url.pathname === '/api/jam' && req.method === 'GET') {
    try {
      const { parsed } = loadJam();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(parsed));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  let filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Live Jam Studio listening on http://127.0.0.1:${PORT}`);
});
